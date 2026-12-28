package com.rehearse.provider.voice;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.json.Json;
import com.rehearse.model.Audio;
import com.rehearse.service.Upstream;

import java.io.IOException;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Cartesia Sonic (VOICE-14): its Free plan gives 20,000 credits a month, one per character, no overage. */
public final class CartesiaTts extends BaseTts {

    /** Cartesia's API version (docs.cartesia.ai, read on 2026-12-26) and model. */
    public static final String VERSION = "2026-08-14";
    static final String MODEL = "sonic-3.6";

    public CartesiaTts(Upstream upstream) {
        // no default voice is known, so the first of the list is used and saved
        super(upstream, "cartesia", "Cartesia", "", "https://play.cartesia.ai/keys");
    }

    @Override
    public String base(ObjectNode sc) {
        return "https://api.cartesia.ai";
    }

    @Override
    public String limitEvery() {
        return "month";
    }

    @Override
    public boolean creditService() {
        return true;
    }

    @Override
    public Long free(String type) {
        return 20_000L;
    }

    private static Map<String, String> headers(String key) {
        Map<String, String> h = bearer(key);
        h.put("Cartesia-Version", VERSION);
        return h;
    }

    /** The voices with an Indian English or Hindi accent (pages of 100, at most 5 a language). */
    @Override
    public List<Map<String, String>> voices(String base, String key) {
        Map<String, Map<String, String>> out = new LinkedHashMap<>();
        Map<String, String> h = headers(key);
        for (String lang : List.of("en_IN", "hi")) {
            String after = "";
            for (int page = 0; page < 5; page++) {
                JsonNode j = upstream.getJson(base + "/voices?limit=100&language=" + lang
                        + (after.isEmpty() ? ""
                        : "&starting_after=" + URLEncoder.encode(after, StandardCharsets.UTF_8)), h, name());
                for (JsonNode v : j.path("data")) {
                    String id = v.path("id").asText("");
                    String where = "";
                    for (JsonNode a : v.path("accents")) {
                        String loc = a.path("locale").asText("").replace('_', '-');
                        if (loc.equalsIgnoreCase("en-IN") || (where.isEmpty() && loc.equalsIgnoreCase("hi-IN"))) {
                            where = loc.equalsIgnoreCase("en-IN") ? "en-IN" : "hi-IN";
                        }
                    }
                    if (where.isEmpty() && v.path("language").asText("").equals("hi")) {
                        where = "hi-IN";
                    }
                    if (!id.isEmpty() && !where.isEmpty() && !out.containsKey(id)
                            && !v.path("status").asText("active").equals("archived")) {
                        String g = v.path("gender").asText("");
                        out.put(id, voice(id, v.path("name").asText(id), where,
                                g.equals("feminine") ? "female" : g.equals("masculine") ? "male" : ""));
                    }
                }
                after = j.path("has_more").asBoolean(false) ? j.path("next_page").asText("") : "";
                if (after.isEmpty()) {
                    break;
                }
            }
        }
        List<Map<String, String>> list = new ArrayList<>(out.values());
        list.sort(Comparator.comparing(v -> v.get("lang").equals("en-IN") ? 0 : 1));
        return list;
    }

    /** POST /tts/bytes: MP3; English or Hindi; speed 0.6–1.5. */
    @Override
    public Audio speak(SpeakCall c) throws IOException {
        ObjectNode req = Json.MAPPER.createObjectNode();
        req.put("model_id", MODEL);
        req.put("transcript", c.text());
        req.putObject("voice").put("id", c.voice());
        req.putObject("output_format").put("container", "mp3").put("sample_rate", 44100).put("bit_rate", 128000);
        req.put("language", c.lang().startsWith("hi") ? "hi" : "en");
        req.putObject("generation_config").put("speed", Math.max(0.6, Math.min(1.5, c.rate())));
        return audio(c.base() + "/tts/bytes", req, headers(c.key()), "audio/mpeg");
    }
}
