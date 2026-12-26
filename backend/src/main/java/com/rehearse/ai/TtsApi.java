package com.rehearse.ai;

import com.rehearse.ApiException;
import com.rehearse.ai.Tts;
import com.rehearse.http.Req;
import com.rehearse.http.Res;
import com.rehearse.http.Router;
import com.sun.net.httpserver.HttpExchange;

import java.io.IOException;
import java.io.OutputStream;
import java.util.Map;

/**
 * The optional voice service (docs/api/08-voice.md): GET/POST /api/tts/config, GET /api/tts/voices and
 * POST /api/tts. Like the AI settings these touch config.json, not the data folder, so any window may call them.
 * Nothing about the text or the audio is logged (PRIV-07); the server logs only the path and the error code.
 */
public final class TtsApi {

    private final Tts tts;

    public TtsApi(Tts tts) {
        this.tts = tts;
    }

    public void register(Router r) {
        r.get("/api/tts/config", req -> Res.ok(tts.view()));
        r.add("POST", "/api/tts/config", Router.Access.OPEN, req -> {
            tts.save(req.json(16 * 1024));
            return Res.ok(Map.of("ok", true));
        });
        r.get("/api/tts/voices", this::voices);
        r.add("POST", "/api/tts/check/{service}", Router.Access.OPEN, req -> Res.ok(tts.check(req.param("service"))));
        r.add("POST", "/api/tts", Router.Access.OPEN, this::speak);
    }

    /** HTTP 200 either way, like /api/models: {"voices": [...]} or {"error": "..."}. */
    private Res voices(Req req) {
        try {
            return Res.ok(tts.voices(req.query("service")));
        } catch (ApiException e) {
            return Res.ok(Map.of("error", e.getMessage()));
        }
    }

    private Res speak(Req req) throws IOException {
        Tts.Audio audio = tts.speak(req.json(8 * 1024));
        HttpExchange ex = req.exchange();
        ex.getResponseHeaders().set("Content-Type", audio.contentType());
        ex.getResponseHeaders().set("Cache-Control", "no-store");
        ex.getResponseHeaders().set("X-Content-Type-Options", "nosniff");
        ex.sendResponseHeaders(200, audio.bytes().length);
        try (OutputStream out = ex.getResponseBody()) {
            out.write(audio.bytes());
        }
        return Res.SENT;
    }
}
