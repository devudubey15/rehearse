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
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * ElevenLabs Flash v2.5 (VOICE-14). Its Free plan's characters a month; once the app has read the exact count, limit
 * and reset day from ElevenLabs, those count instead of the app's own.
 */
public final class ElevenLabsTts extends BaseTts {

    static final String MODEL = "eleven_flash_v2_5";

    private final VoiceSettings settings;

    public ElevenLabsTts(Upstream upstream, VoiceSettings settings) {
        // no default voice is known, so the first of the list is used and saved
        super(upstream, "elevenlabs", "ElevenLabs", "", "https://elevenlabs.io/app/settings/api-keys");
        this.settings = settings;
    }

    @Override
    public String base(ObjectNode sc) {
        return "https://api.elevenlabs.io";
    }

    @Override
    public String limitEvery() {
        return "month";
    }

    @Override
    public boolean creditService() {
        return true;
    }

    /** Its Free plan, until the app has read the exact limit from ElevenLabs. */
    @Override
    public Long free(String type) {
        return 10_000L;
    }

    @Override
    public void usage(ObjectNode u, ObjectNode conf, ObjectNode sc, Long free, long now) {
        if (!sc.path("balance").has("limit")) {
            UsagePolicy.monthlyUsage(this, u, sc, free, now);
            return;
        }
        // the exact count, limit and reset day from ElevenLabs
        JsonNode b = sc.path("balance");
        u.put("period", "month");
        u.put("chars", b.path("used").asLong(0));
        u.put("free", b.path("limit").asLong(0));
        u.put("stopAt", UsagePolicy.stopAt(b.path("limit").asLong(0)));
        u.put("resetAt", b.path("resetAt").asLong(0));
        u.put("exact", true);
        u.put("creditGone", UsagePolicy.creditGone(sc, now));
    }

    @Override
    public void checkLimit(ObjectNode conf, ObjectNode sc, String lang, String text, String type, Long free, long now) {
        JsonNode b = sc.path("balance");
        if (b.has("limit") && b.path("resetAt").asLong(0) > now) {
            // the exact count and limit from ElevenLabs: never past 90% of it
            if (b.path("used").asLong(0) + text.length() > UsagePolicy.stopAt(b.path("limit").asLong(0))) {
                throw (AiError) new AiError("rate_limited",
                        "90% of ElevenLabs' characters for this month are used, so the next voice speaks until "
                        + "it resets.", 429, 0, "free_limit").with("retryAt", b.path("resetAt").asLong());
            }
        }
        if (!b.has("limit")) {
            UsagePolicy.checkMonthly(this, conf, text, type, free, now);
        }
    }

    @Override
    public boolean readsBalance() {
        return true;
    }

    /**
     * The exact count, limit and reset day (GET /v1/user/subscription), kept as "balance"; nothing changes when it
     * fails.
     */
    @Override
    public void readBalance(String base, String key) {
        try {
            JsonNode j = upstream.getJson(base + "/v1/user/subscription", Map.of("xi-api-key", key), name(),
                    Duration.ofSeconds(20));
            if (!j.path("character_limit").isNumber()) {
                return;
            }
            long now = System.currentTimeMillis();
            ObjectNode b = Json.MAPPER.createObjectNode();
            b.put("used", j.path("character_count").asLong(0));
            b.put("limit", j.path("character_limit").asLong(0));
            long reset = j.path("next_character_count_reset_unix").asLong(0) * 1000;
            b.put("resetAt", reset > 0 ? reset : UsagePolicy.nextMonth(now));
            b.put("at", now);
            settings.putBalance(id(), key, b);
        } catch (RuntimeException e) {
            // not this time: the app's own count stays
        }
    }

    /** The voices this key may use (its default voices on Free), Indian accent first, then British. */
    @Override
    public List<Map<String, String>> voices(String base, String key) {
        List<Map<String, String>> out = new ArrayList<>();
        String token = "";
        for (int page = 0; page < 3; page++) {
            JsonNode j = upstream.getJson(base + "/v2/voices?page_size=100"
                    + (token.isEmpty() ? "" : "&next_page_token=" + URLEncoder.encode(token, StandardCharsets.UTF_8)),
                    Map.of("xi-api-key", key), name());
            for (JsonNode v : j.path("voices")) {
                String id = v.path("voice_id").asText("");
                if (id.isEmpty()) {
                    continue;
                }
                String accent = v.path("labels").path("accent").asText("").toLowerCase(Locale.ROOT);
                String lang = accent.contains("indian") ? "en-IN" : accent.contains("british") ? "en-GB"
                        : accent.contains("australian") ? "en-AU"
                        : accent.contains("american") ? "en-US" : "";
                out.add(voice(id, v.path("name").asText(id), lang, v.path("labels").path("gender").asText("")));
            }
            token = j.path("has_more").asBoolean(false) ? j.path("next_page_token").asText("") : "";
            if (token.isEmpty()) {
                break;
            }
        }
        List<String> rank = List.of("en-IN", "en-GB", "en-AU", "en-US");
        out.sort(Comparator.comparing(v -> rank.indexOf(v.get("lang")) < 0 ? 9 : rank.indexOf(v.get("lang"))));
        return out;
    }

    /** POST /v1/text-to-speech/{voice}: MP3; English or Hindi; speed 0.7–1.2. */
    @Override
    public Audio speak(SpeakCall c) throws IOException {
        ObjectNode req = Json.MAPPER.createObjectNode();
        req.put("text", c.text());
        req.put("model_id", MODEL);
        req.put("language_code", c.lang().startsWith("hi") ? "hi" : "en");
        req.putObject("voice_settings").put("speed", Math.max(0.7, Math.min(1.2, c.rate())));
        String url = c.base() + "/v1/text-to-speech/" + URLEncoder.encode(c.voice(), StandardCharsets.UTF_8)
                + "?output_format=mp3_44100_128";
        return audio(url, req, Map.of("xi-api-key", c.key()), "audio/mpeg");
    }
}
