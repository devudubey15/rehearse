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

import static com.rehearse.common.http.Router.Access.OPEN;

/**
 * The mic's speech-to-text service (VOICE-12, docs/api/08-voice.md, "Mic: speech-to-text service"):
 * the settings, the key check, and one live stream per answer. Like the voice settings these touch config.json,
 * not the data folder, so any window may call them. Nothing the user says is logged (PRIV-07).
 */
public final class MicController {

    /** The largest JSON body this controller reads. */
    private static final long SETTINGS_BODY = 8 * 1024;

    private final MicService stt;

    public MicController(MicService stt) {
        this.stt = stt;
    }

    public void register(Router r) {
        r.get("/api/stt/config", this::settings);
        r.post("/api/stt/config", OPEN, this::saveSettings);
        r.delete("/api/stt/config/" + stt.serviceId() + "/key", OPEN, this::removeKey);
        r.post("/api/stt/check/" + stt.serviceId(), OPEN, this::checkKey);
        r.post("/api/stt/streams", OPEN, this::openStream);
        r.post("/api/stt/streams/{id}/audio", OPEN, this::addAudio);
        r.get("/api/stt/streams/{id}/words", OPEN, this::words);
        r.delete("/api/stt/streams/{id}", OPEN, this::endStream);
    }

    /** The mic's settings: Chrome or the service, and whether its key is set. */
    private Response settings(Request req) throws IOException {
        return Response.ok(stt.view());
    }

    /** Saves the mic's choice and the service's key. */
    private Response saveSettings(Request req) throws IOException {
        stt.save(req.json(SETTINGS_BODY));
        return Response.done();
    }

    /** Removes the service's key; the mic goes back to Chrome. */
    private Response removeKey(Request req) throws IOException {
        stt.removeKey();
        return Response.done();
    }

    /** Tests the key and reads the credit left. */
    private Response checkKey(Request req) throws IOException {
        return Response.ok(stt.check());
    }

    /** Starts hearing one answer: a live stream to the service. */
    private Response openStream(Request req) throws IOException {
        return Response.created(Map.of("id", stt.open(req.json(Request.SMALL_BODY))));
    }

    /** One piece of the answer's audio. */
    private Response addAudio(Request req) throws IOException {
        stt.audio(req.id("id"), req.body(MicService.MAX_AUDIO_PART));
        return Response.empty();
    }

    /** The answer ended: closes the stream. */
    private Response endStream(Request req) throws IOException {
        stt.end(req.id("id"));
        return Response.empty();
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
