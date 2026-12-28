package com.rehearse.provider.mic;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.json.Json;
import com.rehearse.service.AiError;
import com.rehearse.service.SttProvider;
import com.rehearse.service.Upstream;

import java.net.URI;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.Map;

/**
 * Deepgram Nova-3 streaming (VOICE-12, docs/api/08-voice.md, "Mic: speech-to-text service"). The same key and credit
 * also speak Deepgram's voice (VOICE-13).
 */
public final class DeepgramStt implements SttProvider {

    /**
     * Draft numbers (2026-12-26, deepgram.com/pricing): the one-time credit, Nova-3 streaming plus keyterm prompting.
     */
    static final double CREDIT_USD = 200;
    static final double USD_PER_MINUTE = 0.0048 + 0.0013;
    /**
     * Deepgram's Aura-2 voice, pay as you go (deepgram.com/pricing, 2026-12-26): the same account as the mic
     * (VOICE-13).
     */
    public static final double VOICE_USD_PER_1000 = 0.030;

    private final Upstream upstream;

    public DeepgramStt(Upstream upstream) {
        this.upstream = upstream;
    }

    @Override
    public String id() {
        return "deepgram";
    }

    @Override
    public String name() {
        return "Deepgram";
    }

    @Override
    public String keyUrl() {
        return "https://console.deepgram.com/";
    }

    @Override
    public String base() {
        return "https://api.deepgram.com";
    }

    @Override
    public Map<String, String> auth(String key) {
        return Map.of("Authorization", "Token " + key);
    }

    @Override
    public void usage(ObjectNode u, ObjectNode conf, ObjectNode sc) {
        u.put("period", "once");
        u.put("seconds", sc.path("seconds").asLong(0));
        u.put("creditUsd", CREDIT_USD);
        u.put("usdPerMinute", USD_PER_MINUTE);
        u.put("free", Math.round(CREDIT_USD / USD_PER_MINUTE * 60));
        u.put("creditGone", sc.path("creditGone").asBoolean(false));
        // the voice's share of the same credit (VOICE-13): characters spoken since the key was saved
        u.put("voiceChars", conf.path("tts").path("services").path(id()).path("spent").asLong(0));
        u.put("voiceUsdPer1000", VOICE_USD_PER_1000);
        if (sc.path("balance").has("usd")) {
            u.put("balanceUsd", sc.path("balance").path("usd").asDouble());
            u.put("balanceAt", sc.path("balance").path("at").asLong());
        }
    }

    /** The same key speaks Deepgram's voice (VOICE-13): its check and count start again too. */
    @Override
    public void onNewKey(ObjectNode conf) {
        if (conf.path("tts").path("services").get(id()) instanceof ObjectNode t) {
            t.remove("checked");
            t.put("spent", 0);
        }
    }

    /** The key's projects: no audio, no credit used. */
    @Override
    public JsonNode check(String base, String key) {
        return upstream.getJson(base + "/v1/projects", auth(key), name(), Duration.ofSeconds(20));
    }

    /** The credit left, when this key may read it (the docs do not say which keys may). */
    @Override
    public Double balanceUsd(String base, String key, JsonNode projects) {
        String pid = projects.path("projects").path(0).path("project_id").asText("");
        if (!pid.matches("[A-Za-z0-9-]{1,100}")) {
            return null;
        }
        try {
            JsonNode b = upstream.getJson(base + "/v1/projects/" + pid + "/balances", auth(key), name(),
                    Duration.ofSeconds(20));
            double usd = 0;
            boolean any = false;
            for (JsonNode x : b.path("balances")) {
                if (x.path("units").asText("").equalsIgnoreCase("usd") && x.path("amount").isNumber()) {
                    usd += x.path("amount").asDouble();
                    any = true;
                }
            }
            return any ? usd : null;
        } catch (AiError e) {
            return null; // not allowed for this key, or not there: the app's estimate stays
        }
    }

    @Override
    public String language(String lang) {
        return switch (lang) {
            case "en-IN" -> "en-IN";
            case "hi-IN" -> "hi";
            default -> null;
        };
    }

    @Override
    public URI streamUri(String base, String language, List<String> terms) {
        StringBuilder q = new StringBuilder("model=nova-3&language=").append(language)
                .append("&interim_results=true&smart_format=true&punctuate=true&mip_opt_out=true");
        for (String t : terms) {
            q.append("&keyterm=").append(URLEncoder.encode(t, StandardCharsets.UTF_8).replace("+", "%20"));
        }
        return URI.create(base.replaceFirst("^http", "ws") + "/v1/listen?" + q);
    }

    /** Deepgram closes after ~10 s of nothing. */
    @Override
    public String keepAlive() {
        return "{\"type\":\"KeepAlive\"}";
    }

    @Override
    public String closeStream() {
        return "{\"type\":\"CloseStream\"}";
    }

    @Override
    public Heard read(JsonNode m) {
        String type = m.path("type").asText("");
        if (type.equals("Error")) {
            return new Heard(null, "Deepgram stopped: " + Upstream.clip(m.path("description").asText("an error"), 200),
                    0);
        }
        if (!type.equals("Results")) {
            return Heard.NOTHING; // Metadata, SpeechStarted, UtteranceEnd: nothing for the page
        }
        double end = m.path("start").asDouble(0) + m.path("duration").asDouble(0);
        JsonNode alt = m.path("channel").path("alternatives").path(0);
        String transcript = alt.path("transcript").asText("");
        if (transcript.isBlank()) {
            return new Heard(null, null, end);
        }
        ObjectNode out = Json.MAPPER.createObjectNode();
        out.put("text", transcript);
        out.put("final", m.path("is_final").asBoolean(false));
        ArrayNode words = out.putArray("words");
        for (JsonNode w : alt.path("words")) {
            ObjectNode o = words.addObject();
            o.put("w", w.path("punctuated_word").asText(w.path("word").asText("")));
            o.put("c", Math.round(w.path("confidence").asDouble(0) * 100) / 100.0);
        }
        return new Heard(out.toString(), null, end);
    }
}
