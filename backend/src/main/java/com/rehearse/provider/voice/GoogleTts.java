package com.rehearse.provider.voice;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.json.Json;
import com.rehearse.model.Audio;
import com.rehearse.service.Upstream;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Google Cloud Text-to-Speech: a free amount each month per voice type (VOICE-07). */
public final class GoogleTts extends BaseTts {

    /** Google's voice types by name part, as in en-IN-Wavenet-A; anything else (Gemini-TTS…) is "other". */
    private static final Pattern TYPE = Pattern.compile(
            "^[a-z]{2}-[A-Z]{2}-(Standard|Wavenet|Neural2|Chirp3-HD|Chirp-HD|Studio|Polyglot)-");

    public GoogleTts(Upstream upstream) {
        super(upstream, "google", "Google Cloud Text-to-Speech", "en-IN-Neural2-A",
                "https://console.cloud.google.com/apis/credentials");
    }

    @Override
    public String base(ObjectNode sc) {
        return "https://texttospeech.googleapis.com";
    }

    @Override
    public String limitEvery() {
        return "month";
    }

    @Override
    public String type(String voice) {
        Matcher m = TYPE.matcher(voice == null ? "" : voice);
        if (!m.find()) {
            return "other";
        }
        String t = m.group(1).toLowerCase(Locale.ROOT);
        return t.startsWith("chirp") ? "chirp" : t;
    }

    /** From Google's pricing page of 2026-12-23. A type with no free amount (Gemini-TTS) is 0, so it never speaks. */
    @Override
    public Long free(String type) {
        return switch (type) {
            case "standard", "wavenet" -> 4_000_000L;
            case "neural2", "chirp", "studio", "polyglot" -> 1_000_000L;
            default -> 0L;
        };
    }

    @Override
    public List<Map<String, String>> voices(String base, String key) {
        List<Map<String, String>> out = new ArrayList<>();
        for (String lang : List.of("en-IN", "hi-IN")) {
            JsonNode j = upstream.getJson(base + "/v1/voices?languageCode=" + lang, Map.of("X-Goog-Api-Key", key),
                    name());
            for (JsonNode v : j.path("voices")) {
                String id = v.path("name").asText("");
                // only the types with a free amount; never Gemini-TTS (VOICE-07)
                if (!id.isEmpty() && free(type(id)) > 0) {
                    out.add(voice(id, id.replaceFirst("^[a-z]{2}-[A-Z]{2}-", ""), lang,
                            v.path("ssmlGender").asText("")));
                }
            }
        }
        return out;
    }

    @Override
    public Audio speak(SpeakCall c) throws IOException {
        // The voice name starts with its language, such as en-IN-Neural2-A; the language must match it.
        String voiceLang = c.voice().matches("^[a-z]{2}-[A-Z]{2}-.*") ? c.voice().substring(0, 5) : c.lang();
        ObjectNode req = Json.MAPPER.createObjectNode();
        req.putObject("input").put("text", c.text());
        req.putObject("voice").put("languageCode", voiceLang).put("name", c.voice());
        req.putObject("audioConfig").put("audioEncoding", "MP3").put("speakingRate", c.rate());
        JsonNode j = postJson(c.base() + "/v1/text:synthesize", req, Map.of("X-Goog-Api-Key", c.key()));
        return new Audio(decode(j.path("audioContent").asText("")), "audio/mpeg");
    }
}
