package com.rehearse.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.json.Json;
import com.rehearse.repository.ConfigFile;
import com.rehearse.worker.SpeechHelper;

import java.time.Duration;
import java.util.List;

/**
 * Rehearse voice and mic on local system (VOICE-15 to VOICE-17): whether the local engine is set up, and the line for
 * Settings › System check. The voice and the mic send their requests through {@link #ask}.
 */
public final class SpeechService implements AutoCloseable {

    private static final Duration PING = Duration.ofSeconds(10);

    /** The helper's answer: its JSON line and the bytes after it, if any. */
    public record Reply(JsonNode json, byte[] data) {
    }

    /** No answer: "not_set_up", "models_missing", "timeout", "failed", or the helper's own error code. */
    public static final class Failed extends RuntimeException {
        private final String code;

        Failed(String code) {
            super(code);
            this.code = code;
        }

        public String code() {
            return code;
        }
    }

    private final SpeechHelper helper;
    private final ConfigFile config;

    /** @param config config.json, where "speech.placed" says the local voice and mic were put first once */
    public SpeechService(SpeechHelper helper, ConfigFile config) {
        this.helper = helper;
        this.config = config;
    }

    /**
     * The first time the local engine is found ready, {@code place} puts the voice on local system at the top of the
     * voices and chooses the mic on local system (the user's choice on 2026-12-28); "speech.placed" in config.json
     * makes it happen only once, so the user's later choices stay.
     */
    public void placeOnce(Runnable place) {
        if (!ready()) {
            return;
        }
        synchronized (config) {
            ObjectNode conf = config.read();
            if (conf.path("speech").path("placed").asBoolean(false)) {
                return;
            }
            ObjectNode sp = conf.get("speech") instanceof ObjectNode o ? o : conf.putObject("speech");
            sp.put("placed", true);
            config.write(conf);
        }
        place.run();
    }

    /** One request to the helper; a reply with "ok": false throws {@link Failed} with its code. */
    public Reply ask(ObjectNode request, byte[] data, Duration limit) {
        SpeechHelper.Reply r;
        try {
            r = helper.call(request, data, limit);
        } catch (SpeechHelper.Failed e) {
            throw new Failed(e.code());
        }
        if (!r.json().path("ok").asBoolean()) {
            throw new Failed(r.json().path("code").asText("failed"));
        }
        return new Reply(r.json(), r.data());
    }

    /** "ready", "not_set_up" or "models_missing", from the files alone. */
    public String state() {
        return helper.setup().state();
    }

    public boolean ready() {
        return state().equals("ready");
    }

    /** The command that sets it up, shown when it is not ready. */
    public String setupCommand() {
        return "bash " + helper.setup().script().resolveSibling("setup.sh");
    }

    /**
     * The System check line (APP-14, docs/api/12-system.md): ready, not set up, which model is missing, or that the
     * helper did not answer. The helper is asked only when it is already running, so the check starts nothing.
     */
    public ObjectNode systemItem() {
        String state = state();
        String detail;
        boolean ok = false;
        switch (state) {
            case "ready" -> {
                ok = true;
                detail = "ready";
                if (helper.running()) {
                    try {
                        boolean answered = helper.call(Json.MAPPER.createObjectNode().put("op", "ping"), PING)
                                .json().path("ok").asBoolean();
                        ok = answered;
                        detail = answered ? "ready (running)" : "the helper did not start (failed)";
                    } catch (SpeechHelper.Failed e) {
                        ok = false;
                        detail = "the helper did not start (" + e.code() + ")";
                    }
                }
            }
            case "models_missing" -> {
                List<String> missing = helper.setup().missingModels();
                detail = "models missing: " + String.join(", ", missing.subList(0, Math.min(3, missing.size())))
                        + (missing.size() > 3 ? " and " + (missing.size() - 3) + " more" : "");
            }
            default -> detail = "not set up";
        }
        ObjectNode o = Json.MAPPER.createObjectNode();
        o.put("id", "speech");
        o.put("name", "Voice and mic on local system");
        o.put("ok", ok);
        o.put("required", false);
        o.put("detail", detail);
        o.put("neededFor", "Rehearse voice and mic, and the words that were not clear");
        o.put("install", setupCommand());
        return o;
    }

    @Override
    public void close() {
        helper.close();
    }
}
