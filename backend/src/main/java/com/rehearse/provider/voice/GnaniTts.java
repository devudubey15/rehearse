package com.rehearse.provider.voice;

import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.json.Json;
import com.rehearse.model.Audio;
import com.rehearse.service.AiError;
import com.rehearse.service.Upstream;
import com.rehearse.service.UsagePolicy;
import com.rehearse.service.VoiceSettings;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * Gnani's Timbre v3.0 voices (docs.gnani.ai, read on 2026-12-26; it has no voice list to ask for): each speaks Indian
 * English and Hindi. ₹5,000 of credit once at sign-up, ₹18 per 10,000 characters; the app counts every character
 * since the key was saved.
 */
public final class GnaniTts extends BaseTts {

    static final String MODEL = "timbre-v3.0";
    static final List<String[]> VOICES = List.of(
            new String[]{"Shivani", "female"}, new String[]{"Anitasingh", "female"}, new String[]{"Chetana", "female"},
            new String[]{"Kalpana", "female"},
            new String[]{"Lakshmi", "female"}, new String[]{"Lakshmidevi", "female"}, new String[]{"Neelam", "female"},
            new String[]{"Priyasharm", "female"},
            new String[]{"Rajni", "female"}, new String[]{"Rekha", "female"}, new String[]{"Riyaa", "female"},
            new String[]{"Shruthi", "female"},
            new String[]{"Sneha", "female"}, new String[]{"Sohini", "female"}, new String[]{"Sunaina", "female"},
            new String[]{"Swathi", "female"},
            new String[]{"Tarika", "female"}, new String[]{"Vasudha", "female"},
            new String[]{"Arko", "male"}, new String[]{"Avinash", "male"}, new String[]{"Devansh", "male"},
            new String[]{"Harshad", "male"},
            new String[]{"Mahendra", "male"}, new String[]{"Manjunath", "male"}, new String[]{"Nitin", "male"},
            new String[]{"Prakash", "male"},
            new String[]{"Rahulmehta", "male"}, new String[]{"Rajeev", "male"}, new String[]{"Rakesh", "male"},
            new String[]{"Santosh", "male"},
            new String[]{"Shubham", "male"}, new String[]{"Vikramdasu", "male"}, new String[]{"Vinod", "male"},
            new String[]{"Yashraj", "male"});
    static final long CREDIT_INR = 5000;
    static final double INR_PER_1000 = 1.8;
    public static final long CREDIT_CHARS = Math.round(CREDIT_INR / INR_PER_1000 * 1000);

    public GnaniTts(Upstream upstream) {
        super(upstream, "gnani", "Gnani", "Shivani", "https://app.gnani.ai/voice");
    }

    @Override
    public String base(ObjectNode sc) {
        return "https://api.vachana.ai";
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
        u.put("creditInr", CREDIT_INR);
        u.put("inrPer1000", INR_PER_1000);
        u.put("creditGone", UsagePolicy.creditGone(sc, now));
    }

    @Override
    public void checkFirst(ObjectNode sc, String lang, String text) {
        if (sc.path("spent").asLong(0) + text.length() > UsagePolicy.stopAt(CREDIT_CHARS)) {
            throw new AiError("rate_limited",
                    "90% of Gnani's free credit is used (the app's count), so the next voice speaks."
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
            out.add(voice(v[0], v[0], "en-IN", v[1]));
        }
        return out;
    }

    /** POST /api/v1/tts/inference: MP3; speed only 0.8, 1.0 or 1.2, sent only when not 1.0. */
    @Override
    public Audio speak(SpeakCall c) throws IOException {
        ObjectNode req = Json.MAPPER.createObjectNode();
        req.put("text", c.text());
        req.put("voice", c.voice());
        req.put("model", MODEL);
        req.put("language", c.lang());
        double speed = c.rate() < 0.9 ? 0.8 : c.rate() > 1.1 ? 1.2 : 1.0;
        if (speed != 1.0) {
            req.put("speed", speed);
        }
        req.putObject("audio_config").put("sample_rate", 24000).put("container", "mp3").put("bitrate", "128k");
        return audio(c.base() + "/api/v1/tts/inference", req, Map.of("X-API-Key-ID", c.key()), "audio/mpeg");
    }
}
