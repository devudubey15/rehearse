package com.rehearse.provider.voice;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.json.Json;
import com.rehearse.model.Audio;
import com.rehearse.service.Upstream;
import com.rehearse.service.UsagePolicy;
import com.rehearse.service.VoiceSettings;

import java.io.IOException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Gemini 3.8 Flash TTS (ai.google.dev/gemini-api/docs/speech-generation, read on 2026-12-26): free on the free tier,
 * 10 requests (lines) a day by Google's 429 reply of 2026-12-26; the day ends at midnight Pacific time. It uses the
 * Gemini key of Settings › AI unless a key is saved for the voice.
 */
public final class GeminiTts extends BaseTts {

    public static final String MODEL = "gemini-3.8-flash-tts";
    static final int LINES_PER_DAY = 10;

    /** Its 30 prebuilt voices: id, style, gender. */
    static final List<String[]> VOICES = List.of(
            new String[]{"Kore", "Firm", "female"}, new String[]{"Charon", "Informative", "male"},
            new String[]{"Aoede", "Breezy", "female"},
            new String[]{"Puck", "Upbeat", "male"}, new String[]{"Zephyr", "Bright", "female"},
            new String[]{"Fenrir", "Excitable", "male"},
            new String[]{"Leda", "Youthful", "female"}, new String[]{"Orus", "Firm", "male"},
            new String[]{"Callirrhoe", "Easy-going", "female"},
            new String[]{"Autonoe", "Bright", "female"}, new String[]{"Enceladus", "Breathy", "male"},
            new String[]{"Iapetus", "Clear", "male"},
            new String[]{"Umbriel", "Easy-going", "male"}, new String[]{"Algieba", "Smooth", "male"},
            new String[]{"Despina", "Smooth", "female"},
            new String[]{"Erinome", "Clear", "female"}, new String[]{"Algenib", "Gravelly", "male"},
            new String[]{"Rasalgethi", "Informative", "male"},
            new String[]{"Laomedeia", "Upbeat", "female"}, new String[]{"Achernar", "Soft", "female"},
            new String[]{"Alnilam", "Firm", "male"},
            new String[]{"Schedar", "Even", "male"}, new String[]{"Gacrux", "Mature", "female"},
            new String[]{"Pulcherrima", "Forward", "female"},
            new String[]{"Achird", "Friendly", "male"}, new String[]{"Zubenelgenubi", "Casual", "male"},
            new String[]{"Vindemiatrix", "Gentle", "female"},
            new String[]{"Sadachbia", "Lively", "male"}, new String[]{"Sadaltager", "Knowledgeable", "male"},
            new String[]{"Sulafat", "Warm", "female"});

    public GeminiTts(Upstream upstream) {
        super(upstream, "gemini", "Gemini", "Kore", "https://aistudio.google.com/apikey");
    }

    @Override
    public String base(ObjectNode sc) {
        return "https://generativelanguage.googleapis.com";
    }

    @Override
    public String limitEvery() {
        return "day";
    }

    @Override
    public boolean knowsVoice(String voice) {
        return VOICES.stream().anyMatch(v -> v[0].equals(voice));
    }

    @Override
    public void usage(ObjectNode u, ObjectNode conf, ObjectNode sc, Long free, long now) {
        u.put("period", "day");
        u.putNull("free");
        u.putNull("stopAt");
        u.put("perDay", LINES_PER_DAY);
        JsonNode d = sc.path("day");
        u.put("linesToday",
                d.path("date").asText("").equals(UsagePolicy.pacificDay(now)) ? d.path("lines").asInt(0) : 0);
    }

    /** Lines today, against its 10 requests a day. */
    @Override
    public void count(ObjectNode conf, long chars, long now) {
        ObjectNode sc = VoiceSettings.service(conf, id());
        String day = UsagePolicy.pacificDay(now);
        ObjectNode d = sc.get("day") instanceof ObjectNode o
                && day.equals(o.path("date").asText()) ? o : sc.putObject("day").put("date", day).put("lines", 0);
        d.put("lines", d.path("lines").asInt(0) + 1);
    }

    /** The Gemini key of Settings › AI, unless a key is saved for the voice. */
    @Override
    public ObjectNode adjustSaved(ObjectNode conf, ObjectNode sc) {
        if (sc.path("key").asText("").isEmpty()) {
            String ai = conf.path("providers").path("gemini").path("key").asText("");
            if (!ai.isEmpty()) {
                sc = sc.deepCopy();
                sc.put("key", ai);
                sc.put("fromAi", true);
            }
        }
        return sc;
    }

    @Override
    public void viewExtra(ObjectNode v, ObjectNode sc) {
        v.put("fromAi", sc.path("fromAi").asBoolean(false));
    }

    @Override
    public List<Map<String, String>> voices(String base, String key) {
        List<Map<String, String>> out = new ArrayList<>();
        for (String[] v : VOICES) {
            out.add(voice(v[0], v[0] + " (" + v[1] + ")", "en-IN", v[2]));
        }
        return out;
    }

    /**
     * POST /v1beta/interactions: base64 audio in the model's output, WAV 24 kHz by default (raw 16-bit PCM is wrapped
     * as
     * WAV). It finds English or Hindi by itself; the pace goes in the style.
     */
    @Override
    public Audio speak(SpeakCall c) throws IOException {
        ObjectNode req = Json.MAPPER.createObjectNode();
        req.put("model", MODEL);
        ObjectNode part = req.putArray("input").addObject().put("type", "user_input").putArray("content").addObject();
        part.put("type", "text").put("text", c.text());
        String pace = c.rate() < 0.95 ? " a little slowly" : c.rate() > 1.05 ? " a little quickly" : "";
        part.putArray("annotations").addObject().put("type", "speech_metadata")
                .put("style",
                "a calm, clear job interviewer"
                + (c.lang().startsWith("hi") ? ", in Hindi" : ", with an Indian English accent") + ", speaking" + pace);
        req.putObject("response_format").put("type", "audio");
        req.putObject("generation_config").putArray("speech_config").addObject().put("voice", c.voice());
        Map<String, String> h = new LinkedHashMap<>();
        h.put("x-goog-api-key", c.key());
        h.put("Content-Type", "application/json");
        JsonNode j;
        try (Upstream.Stream r = upstream.send(c.base() + "/v1beta/interactions", Json.MAPPER.writeValueAsBytes(req),
                h, name(), Duration.ofSeconds(60))) {
            j = Json.MAPPER.readTree(r.readBytes(MAX_AUDIO * 2));
        }
        String b64 = "", mime = "";
        for (JsonNode step : j.path("steps")) {
            for (JsonNode part2 : step.path("content")) {
                if (part2.path("type").asText("").equals("audio") && !part2.path("data").asText("").isEmpty()) {
                    b64 = part2.path("data").asText();
                    mime = part2.path("mime_type").asText(part2.path("mimeType").asText(""));
                }
            }
        }
        byte[] audio = decode(b64);
        if (startsWith(audio, "RIFF")) {
            return new Audio(audio, "audio/wav");
        }
        if (mime.contains("mpeg") || mime.contains("mp3") || startsWith(audio, "ID3")) {
            return new Audio(audio, "audio/mpeg");
        }
        return new Audio(wav(audio, 24000), "audio/wav");   // raw PCM, 16-bit mono
    }
}
