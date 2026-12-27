package com.rehearse.controller;

import com.rehearse.common.http.Request;
import com.rehearse.common.http.Response;
import com.rehearse.common.http.Router;
import com.rehearse.service.Lines;
import com.rehearse.service.MicService;
import com.sun.net.httpserver.HttpExchange;

import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Map;

/**
 * The mic's speech-to-text service (VOICE-12, docs/api/08-voice.md, "Mic: speech-to-text service"):
 * the settings, the key check, and one live stream per answer. Like the voice settings these touch config.json,
 * not the data folder, so any window may call them. Nothing the user says is logged (PRIV-07).
 */
public final class MicController {

    private final MicService stt;

    public MicController(MicService stt) {
        this.stt = stt;
    }

    public void register(Router r) {
        r.get("/api/stt/config", req -> Response.ok(stt.view()));
        r.add("POST", "/api/stt/config", Router.Access.OPEN, req -> {
            stt.save(req.json(8 * 1024));
            return Response.ok(Map.of("ok", true));
        });
        r.add("DELETE", "/api/stt/config/" + stt.serviceId() + "/key", Router.Access.OPEN, req -> {
            stt.removeKey();
            return Response.ok(Map.of("ok", true));
        });
        r.add("POST", "/api/stt/check/" + stt.serviceId(), Router.Access.OPEN, req -> Response.ok(stt.check()));
        r.add("POST", "/api/stt/streams", Router.Access.OPEN, req -> Response.created(Map.of("id", stt.open(req.json(16 * 1024)))));
        r.add("POST", "/api/stt/streams/{id}/audio", Router.Access.OPEN, req -> {
            stt.audio(req.id("id"), req.body(MicService.MAX_AUDIO_PART));
            return Response.empty();
        });
        r.add("GET", "/api/stt/streams/{id}/words", Router.Access.OPEN, this::words);
        r.add("DELETE", "/api/stt/streams/{id}", Router.Access.OPEN, req -> {
            stt.end(req.id("id"));
            return Response.empty();
        });
    }

    /** One JSON object per line, sent as it comes, until the stream ends. */
    private Response words(Request req) throws IOException {
        Lines lines = stt.words(req.id("id")); // an unknown stream is a plain 404 before any byte
        HttpExchange ex = req.exchange();
        var h = ex.getResponseHeaders();
        h.set("Content-Type", "application/x-ndjson; charset=utf-8");
        h.set("Cache-Control", "no-store");
        h.set("X-Content-Type-Options", "nosniff");
        ex.sendResponseHeaders(200, 0); // 0 = length not known: the lines are sent in chunks
        try (OutputStream out = ex.getResponseBody()) {
            while (true) {
                String line = lines.next();
                if (line == null) {
                    break;
                }
                if (!line.isEmpty()) {
                    out.write((line + "\n").getBytes(StandardCharsets.UTF_8));
                    out.flush();
                }
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } catch (IOException e) {
            // the page has gone away; the stream itself ends with DELETE or after 30 seconds without audio
        }
        return Response.SENT;
    }
}
