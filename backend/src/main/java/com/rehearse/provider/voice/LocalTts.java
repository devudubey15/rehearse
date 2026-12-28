package com.rehearse.provider.voice;

import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.json.Json;
import com.rehearse.model.Audio;
import com.rehearse.service.AiError;
import com.rehearse.service.SpeechService;
import com.rehearse.service.TtsProvider;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * Rehearse voice, on local system (VOICE-15): Kokoro and Piper through the speech helper. No key, no account, no limit
 * and no internet. All its voices are English with a US accent, so a Hindi line goes to the next voice.
 */
public final class LocalTts implements TtsProvider {

    public static final String ID = "local";

    /** id, name, gender; Kokoro's Michael first, the user's choice on 2026-12-28. */
    static final List<String[]> VOICES = List.of(
            new String[]{"kokoro:am_michael", "Michael", "male"},
            new String[]{"kokoro:af_heart", "Heart", "female"},
            new String[]{"piper:en_US-ryan-medium", "Ryan", "male"},
            new String[]{"piper:en_US-lessac-medium", "Lessac", "female"});

    /** One piece may take this long (draft); Kokoro needs 6–8 s for an 11-second line on local system. */
    static final Duration PIECE_LIMIT = Duration.ofSeconds(15);

    private final SpeechService speech;

    public LocalTts(SpeechService speech) {
        this.speech = speech;
    }

    @Override
    public String id() {
        return ID;
    }

    @Override
    public String name() {
        return "Rehearse voice (on local system)";
    }

    @Override
    public boolean needsKey() {
        return false;
    }

    @Override
    public boolean available() {
        return speech.ready();
    }

    @Override
    public String defaultVoice() {
        return VOICES.get(0)[0];
    }

    @Override
    public String keyUrl() {
        return "";
    }

    @Override
    public String base(ObjectNode sc) {
        return "local";
    }

    @Override
    public String limitEvery() {
        return "none";
    }

    @Override
    public boolean knowsVoice(String voice) {
        return VOICES.stream().anyMatch(v -> v[0].equals(voice));
    }

    @Override
    public List<Map<String, String>> voices(String base, String key) {
        List<Map<String, String>> out = new ArrayList<>();
        for (String[] v : VOICES) {
            out.add(Map.of("id", v[0], "name", v[1], "lang", "en-US", "gender", v[2]));
        }
        return out;
    }

    @Override
    public void checkFirst(ObjectNode sc, String lang, String text) {
        if (!lang.startsWith("en")) {
            throw new AiError("setup", "Rehearse voice speaks English only, so the next voice speaks this line.", 400);
        }
    }

    @Override
    public void checkLimit(ObjectNode conf, ObjectNode sc, String lang, String text, String type, Long free,
            long now) {
        // no limit: it runs on local system
    }

    @Override
    public void viewExtra(ObjectNode v, ObjectNode sc) {
        if (!speech.ready()) {
            v.put("setupCommand", speech.setupCommand());
        }
    }

    /** One line to WAV with the helper; the speed is the interviewer's rate (0.8–1.3). */
    @Override
    public Audio speak(SpeakCall c) {
        ObjectNode req = Json.MAPPER.createObjectNode();
        req.put("op", "speak");
        req.put("voice", c.voice());
        req.put("text", c.text());
        req.put("speed", c.rate());
        SpeechService.Reply r;
        try {
            r = speech.ask(req, null, PIECE_LIMIT);
        } catch (SpeechService.Failed e) {
            throw failed(e.code());
        }
        if (r.data() == null) {
            throw failed("failed");
        }
        return new Audio(r.data(), "audio/wav");
    }

    private AiError failed(String code) {
        return switch (code) {
            case "not_set_up", "models_missing" ->
                    new AiError("setup", name() + " is not set up on local system.", 400);
            case "timeout" -> new AiError("upstream_error", name() + " took too long, so the next voice speaks.", 502);
            default -> new AiError("upstream_error", name() + " stopped, so the next voice speaks.", 502);
        };
    }
}
