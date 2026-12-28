package com.rehearse.controller;

import com.rehearse.common.error.ApiException;
import com.rehearse.common.http.Request;
import com.rehearse.common.http.Response;
import com.rehearse.common.http.Router;
import com.rehearse.model.Audio;
import com.rehearse.service.VoiceService;
import com.sun.net.httpserver.HttpExchange;

import java.io.IOException;
import java.io.OutputStream;
import java.util.Map;

import static com.rehearse.common.http.Router.Access.OPEN;

/**
 * The optional voice service (docs/api/08-voice.md): GET/POST /api/tts/config, GET /api/tts/voices and
 * POST /api/tts. Like the AI settings these touch config.json, not the data folder, so any window may call them.
 * Nothing about the text or the audio is logged (PRIV-07); the server logs only the path and the error code.
 */
public final class VoiceController {

    /** The largest line to speak, with its voice. */
    private static final long LINE_BODY = 8 * 1024;

    private final VoiceService voices;

    public VoiceController(VoiceService voices) {
        this.voices = voices;
    }

    public void register(Router r) {
        r.get("/api/tts/config", this::settings);
        r.post("/api/tts/config", OPEN, this::saveSettings);
        r.get("/api/tts/voices", this::voices);
        r.post("/api/tts/check/{service}", OPEN, this::checkKey);
        r.post("/api/tts", OPEN, this::speak);
    }

    /** Every voice with its status and what is left of its free amount. */
    private Response settings(Request req) throws IOException {
        return Response.ok(voices.view());
    }

    /** Saves the voice list's order and a service's key. */
    private Response saveSettings(Request req) throws IOException {
        voices.save(req.json(Request.SMALL_BODY));
        return Response.done();
    }

    /** Tests a voice service's key. */
    private Response checkKey(Request req) throws IOException {
        return Response.ok(voices.check(req.param("service")));
    }

    /** HTTP 200 either way, like /api/models: {"voices": [...]} or {"error": "..."}. */
    private Response voices(Request req) {
        try {
            return Response.ok(voices.voices(req.query("service")));
        } catch (ApiException e) {
            return Response.ok(Map.of("error", e.getMessage()));
        }
    }

    private Response speak(Request req) throws IOException {
        Audio audio = voices.speak(req.json(LINE_BODY));
        HttpExchange ex = req.exchange();
        ex.getResponseHeaders().set("Content-Type", audio.contentType());
        ex.getResponseHeaders().set("Cache-Control", "no-store");
        ex.getResponseHeaders().set("X-Content-Type-Options", "nosniff");
        ex.sendResponseHeaders(200, audio.bytes().length);
        try (OutputStream out = ex.getResponseBody()) {
            out.write(audio.bytes());
        }
        return Response.SENT;
    }
}
