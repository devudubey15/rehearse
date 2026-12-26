package com.rehearse.features.voice.provider;

import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.json.Json;
import com.rehearse.features.ai.AiError;
import com.rehearse.features.ai.Upstream;
import com.rehearse.features.voice.Audio;
import com.rehearse.features.voice.UsagePolicy;
import com.rehearse.features.voice.VoiceSettings;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * Speechmatics' preview voices (docs.speechmatics.com/text-to-speech/quickstart, read on 2026-12-26). English only,
 * no speed setting. Its $100 sign-up credit (shared with its speech-to-text) at $0.011 per 1,000 characters; the app
 * counts every character since the key was saved.
 */
public final class SpeechmaticsTts extends BaseTts {

    /** id, accent, gender. */
    static final List<String[]> VOICES = List.of(
            new String[]{"sarah", "en-GB", "female"}, new String[]{"theo", "en-GB", "male"},
            new String[]{"megan", "en-US", "female"}, new String[]{"jack", "en-US", "male"});
    static final long CREDIT_USD = 100;
    static final double USD_PER_1000 = 0.011;
    static final long CREDIT_CHARS = Math.round(CREDIT_USD / USD_PER_1000 * 1000);

    public SpeechmaticsTts(Upstream upstream) {
        super(upstream, "speechmatics", "Speechmatics", "sarah", "https://portal.speechmatics.com/settings/api-keys");
    }

    @Override
    public String base(ObjectNode sc) {
        return "https://preview.tts.speechmatics.com";
    }

    @Override
    public boolean creditService() {
        return true;
    }

    @Override
    public boolean onceCredit() {
        return true;
    }

    @Override
    public boolean knowsVoice(String voice) {
        return VOICES.stream().anyMatch(v -> v[0].equals(voice));
    }

    @Override
    public void usage(ObjectNode u, ObjectNode conf, ObjectNode sc, Long free, long now) {
        u.put("period", "once");
        u.put("chars", sc.path("spent").asLong(0));
        u.put("free", CREDIT_CHARS);
        u.put("stopAt", UsagePolicy.stopAt(CREDIT_CHARS));
        u.put("creditUsd", CREDIT_USD);
        u.put("usdPer1000", USD_PER_1000);
        u.put("creditGone", UsagePolicy.creditGone(sc, now));
    }

    @Override
    public void checkFirst(ObjectNode sc, String lang, String text) {
        if (!lang.startsWith("en")) {
            throw new AiError("setup", "Speechmatics has no Hindi voice, so the next voice speaks this line.", 400);
        }
        if (sc.path("spent").asLong(0) + text.length() > UsagePolicy.stopAt(CREDIT_CHARS)) {
            throw new AiError("rate_limited", "90% of Speechmatics' free credit is used (the app's count), so the next voice speaks."
                    + " Save another account's key to use it again.", 429, 0, "free_limit");
        }
    }

    @Override
    public void count(ObjectNode conf, long chars, long now) {
        ObjectNode sc = VoiceSettings.service(conf, id());
        sc.put("spent", sc.path("spent").asLong(0) + chars);
    }

    @Override
    public void onNewKey(ObjectNode sc) {
        sc.put("spent", 0);
    }

    @Override
    public List<Map<String, String>> voices(String base, String key) {
        List<Map<String, String>> out = new ArrayList<>();
        for (String[] v : VOICES) {
            out.add(voice(v[0], capitalized(v[0]), v[1], v[2]));
        }
        return out;
    }

    /** POST /generate/{voice}: WAV 16 kHz. */
    @Override
    public Audio speak(SpeakCall c) throws IOException {
        ObjectNode req = Json.MAPPER.createObjectNode();
        req.put("text", c.text());
        return audio(c.base() + "/generate/" + c.voice() + "?output_format=wav_16000", req, bearer(c.key()), "audio/wav");
    }
}
