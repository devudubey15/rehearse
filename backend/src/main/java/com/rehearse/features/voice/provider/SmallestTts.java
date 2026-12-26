package com.rehearse.features.voice.provider;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.json.Json;
import com.rehearse.features.ai.Upstream;
import com.rehearse.features.voice.Audio;
import com.rehearse.features.voice.UsagePolicy;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/** Smallest.ai Lightning v3.1 Pro (VOICE-14): no free plan; it costs money from the first line, and the app does not stop it. */
public final class SmallestTts extends BaseTts {

    static final String MODEL = "lightning_v3.1_pro";
    /** About $0.0195 per 1,000 characters (smallest.ai/pricing, 2026-12-26). */
    static final double USD_PER_1000 = 0.0195;

    public SmallestTts(Upstream upstream) {
        super(upstream, "smallest", "Smallest.ai", "meher", "https://smallest.ai/");
    }

    @Override
    public String base(ObjectNode sc) {
        return "https://api.smallest.ai";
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
        u.put("period", "paid");
        u.put("free", 0);
        u.putNull("stopAt");
        u.put("usdPer1000", USD_PER_1000);
        u.put("creditGone", UsagePolicy.creditGone(sc, now));
    }

    /** Only the Indian voices: they speak English with an Indian accent and Hindi. */
    @Override
    public List<Map<String, String>> voices(String base, String key) {
        List<Map<String, String>> out = new ArrayList<>();
        JsonNode j = upstream.getJson(base + "/waves/v1/lightning-v3.1-pro/get_voices", bearer(key), name());
        for (JsonNode v : j.path("voices")) {
            String id = v.path("voiceId").asText("");
            if (!id.isEmpty() && v.path("tags").path("accent").asText("").equalsIgnoreCase("indian")) {
                out.add(voice(id, v.path("displayName").asText(id), "en-IN", v.path("tags").path("gender").asText("")));
            }
        }
        return out;
    }

    /** POST /waves/v1/tts: MP3; "hi" is Indian English and Hindi; speed 0.5–2. */
    @Override
    public Audio speak(SpeakCall c) throws IOException {
        ObjectNode req = Json.MAPPER.createObjectNode();
        req.put("text", c.text());
        req.put("voice_id", c.voice());
        req.put("model", MODEL);
        req.put("sample_rate", 24000);
        req.put("speed", Math.max(0.5, Math.min(2.0, c.rate())));
        req.put("language", "hi");
        req.put("output_format", "mp3");
        Map<String, String> h = bearer(c.key());
        h.put("Accept", "audio/mpeg");
        return audio(c.base() + "/waves/v1/tts", req, h, "audio/mpeg");
    }
}
