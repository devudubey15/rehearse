package com.rehearse.provider.voice;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.json.Json;
import com.rehearse.model.Audio;
import com.rehearse.service.AiError;
import com.rehearse.service.Upstream;
import com.rehearse.service.UsagePolicy;
import com.rehearse.service.VoiceSettings;

import java.io.IOException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * Vartaloop (vartaloop.ai, read on 2026-12-26): prepaid, 10 paise per 1,000 characters plus GST; the exact balance from
 * GET /v1/balance.
 */
public final class VartaloopTts extends BaseTts {

    static final double INR_PER_1000 = 0.1;
    private static final Pattern VOICE = Pattern.compile("^[A-Za-z0-9._:-]{1,100}$");

    private final VoiceSettings settings;

    public VartaloopTts(Upstream upstream, VoiceSettings settings) {
        super(upstream, "vartaloop", "Vartaloop", "saanvi", "https://tts.vartaloop.ai/");
        this.settings = settings;
    }

    @Override
    public String base(ObjectNode sc) {
        return "https://api.vartaloop.ai";
    }

    @Override
    public String limitEvery() {
        return "paid";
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
    public void usage(ObjectNode u, ObjectNode conf, ObjectNode sc, Long free, long now) {
        u.put("period", "prepaid");
        u.put("free", 0);
        u.putNull("stopAt");
        u.put("inrPer1000", INR_PER_1000);
        if (sc.path("balance").has("chars")) {
            u.put("balanceChars", sc.path("balance").path("chars").asLong(0));
            u.put("balanceAt", sc.path("balance").path("at").asLong(0));
        }
        u.put("creditGone", UsagePolicy.creditGone(sc, now));
    }

    @Override
    public void checkFirst(ObjectNode sc, String lang, String text) {
        if (sc.path("balance").has("chars") && sc.path("balance").path("chars").asLong(0) < text.length()) {
            throw new AiError("rate_limited",
                    "Vartaloop's balance is used up, so the next voice speaks. Add credit on Vartaloop and press "
                    + "Check.",
                    429, 0, "free_limit");
        }
    }

    @Override
    public boolean readsBalance() {
        return true;
    }

    /** The exact balance (GET /v1/balance), kept as "balance"; nothing changes when it fails. */
    @Override
    public void readBalance(String base, String key) {
        try {
            JsonNode j = upstream.getJson(base + "/v1/balance", Map.of("x-api-key", key), name(),
                    Duration.ofSeconds(20));
            if (!j.path("balance_chars").isNumber()) {
                return;
            }
            ObjectNode b = Json.MAPPER.createObjectNode();
            b.put("chars", j.path("balance_chars").asLong(0));
            b.put("at", System.currentTimeMillis());
            settings.putBalance(id(), key, b);
        } catch (RuntimeException e) {
            // not this time
        }
    }

    /** Only the voices that speak Indian English, Hinglish ones first. */
    @Override
    public List<Map<String, String>> voices(String base, String key) {
        JsonNode j = upstream.getJson(base + "/v1/voices", Map.of("x-api-key", key), name());
        List<Map<String, String>> mixed = new ArrayList<>(), english = new ArrayList<>();
        for (JsonNode v : j.path("voices")) {
            String id = v.path("name").asText("");
            String lang = v.path("language").asText("");
            if (id.isEmpty() || !VOICE.matcher(id).matches() || !lang.contains("en-IN")) {
                continue;
            }
            boolean hinglish = lang.contains("hi-IN");
            (hinglish ? mixed : english)
                    .add(voice(id, capitalized(id) + (hinglish ? " (Hinglish)" : ""), "en-IN",
                    v.path("gender").asText("")));
        }
        List<Map<String, String>> out = new ArrayList<>(mixed);
        out.addAll(english);
        return out;
    }

    /** POST /v1/tts: WAV 24 kHz; the voice sets the language; speed 0.5–2. */
    @Override
    public Audio speak(SpeakCall c) throws IOException {
        ObjectNode req = Json.MAPPER.createObjectNode();
        req.put("text", c.text());
        req.put("voice", c.voice());
        req.put("format", "wav");
        req.put("sample_rate", 24000);
        req.put("speed", Math.max(0.5, Math.min(2.0, c.rate())));
        req.put("stream", false);
        return audio(c.base() + "/v1/tts", req, Map.of("x-api-key", c.key()), "audio/wav");
    }
}
