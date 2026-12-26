package com.rehearse.ai;

import com.rehearse.http.Req;
import com.rehearse.http.Res;
import com.rehearse.http.Router;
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
public final class SttApi {

    private final Stt stt;

    public SttApi(Stt stt) {
        this.stt = stt;
    }

    public void register(Router r) {
        r.get("/api/stt/config", req -> Res.ok(stt.view()));
        r.add("POST", "/api/stt/config", Router.Access.OPEN, req -> {
            stt.save(req.json(8 * 1024));
            return Res.ok(Map.of("ok", true));
        });
        r.add("DELETE", "/api/stt/config/deepgram/key", Router.Access.OPEN, req -> {
            stt.removeKey();
            return Res.ok(Map.of("ok", true));
        });
        r.add("POST", "/api/stt/check/deepgram", Router.Access.OPEN, req -> Res.ok(stt.check()));
        r.add("POST", "/api/stt/streams", Router.Access.OPEN, req -> Res.created(Map.of("id", stt.open(req.json(16 * 1024)))));
        r.add("POST", "/api/stt/streams/{id}/audio", Router.Access.OPEN, req -> {
            stt.audio(req.id("id"), req.body(Stt.MAX_AUDIO_PART));
            return Res.empty();
        });
        r.add("GET", "/api/stt/streams/{id}/words", Router.Access.OPEN, this::words);
        r.add("DELETE", "/api/stt/streams/{id}", Router.Access.OPEN, req -> {
            stt.end(req.id("id"));
            return Res.empty();
        });
    }

    /** One JSON object per line, sent as it comes, until the stream ends. */
    private Res words(Req req) throws IOException {
        Stt.Lines lines = stt.words(req.id("id")); // an unknown stream is a plain 404 before any byte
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
        return Res.SENT;
    }
}
