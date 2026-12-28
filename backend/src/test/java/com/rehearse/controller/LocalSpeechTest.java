package com.rehearse.controller;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.rehearse.app.Ai;
import com.rehearse.app.Api;
import com.rehearse.app.ApiTestBase;
import com.rehearse.app.AppContext;
import com.rehearse.common.env.Env;
import com.rehearse.common.json.Json;

import java.net.URI;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.Test;

/**
 * Rehearse voice and mic on local system (VOICE-15, VOICE-16) through the real endpoints, with a small fake helper.py
 * in place of the real one: it speaks fixed bytes and writes one piece per audio part, so no model is loaded.
 */
class LocalSpeechTest extends ApiTestBase {

    static final String FAKE = """
            import json, sys
            inp, out = sys.stdin.buffer, sys.stdout.buffer
            def send(o, data=b""):
                if data:
                    o["bytes"] = len(data)
                out.write((json.dumps(o) + "\\n").encode()); out.write(data); out.flush()
            def piece(text, start):
                return {"text": text, "start": start, "end": start + 1.0,
                        "words": [{"w": w, "start": start, "end": start + 0.5, "c": 0.4 if w == "hashmap" else 0.95}
                                  for w in text.split()]}
            fed = 0
            while True:
                line = inp.readline()
                if not line:
                    break
                req = json.loads(line)
                data = inp.read(req["bytes"]) if req.get("bytes") else b""
                op = req["op"]
                if op == "speak":
                    if "fail" in req["text"]:
                        send({"ok": False, "code": "failed", "message": "no"})
                    else:
                        send({"ok": True, "rate": 24000}, b"RIFF" + req["voice"].encode() + b"|" + req["text"].encode())
                elif op == "open":
                    fed = 0
                    send({"ok": True, "id": "7"})
                elif op == "feed":
                    fed += 1
                    send({"ok": True, "pieces": [piece("a hashmap stores keys", fed)] if len(data) >= 8000 else []})
                elif op == "close":
                    send({"ok": True, "pieces": [piece("last words", 9.0)]})
                elif op == "listen":
                    if req.get("format") != "webm" or data[:4] != bytes([0x1a, 0x45, 0xdf, 0xa3]):
                        send({"ok": False, "code": "bad_request", "message": "no"})
                    elif data[4] == 9:
                        send({"ok": False, "code": "failed", "message": "no"})
                    else:
                        send({"ok": True, "text": "a hash map", "words": [
                            {"w": "a", "start": 0.1, "end": 0.2, "c": 0.9}, {"w": "hash", "start": 0.3, "end": 0.5},
                            {"w": "map", "start": 0.5, "end": 0.8, "c": 0.3}, {"w": "broken"}]})
                else:
                    send({"ok": True})
                if op == "quit":
                    break
            """;

    boolean setUp = true;

    @Override
    protected Api api(AppContext app) {
        try {
            Path root = app.dirs.root();
            // the test Api's problem bank is app/problems, so its speech/ code is app/speech
            Path code = Files.createDirectories(root.resolve("app").resolve("speech"));
            Files.writeString(code.resolve("helper.py"), FAKE);
            Files.writeString(code.resolve("models.txt"), "m/a.bin 3 0000 https://example.com/a.bin\n");
            Files.writeString(code.resolve("setup.sh"), "true\n");
            if (setUp) {
                Path bin = Files.createDirectories(root.resolve("speech").resolve("venv").resolve("bin"));
                Files.createSymbolicLink(bin.resolve("python"), Path.of("/usr/bin/python3"));
                Files.createDirectories(root.resolve("speech").resolve("models").resolve("m"));
                Files.writeString(root.resolve("speech").resolve("models").resolve("m").resolve("a.bin"), "abc");
            }
        } catch (java.io.IOException e) {
            throw new IllegalStateException(e);
        }
        return new Api(app, new Ai(new Env(Map.of("PATH", "/usr/bin:/bin"), tmp.resolve("home")),
                app.dirs.configFile(), 8000));
    }

    HttpResponse<byte[]> tts(Object body) throws Exception {
        HttpRequest r = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + server.port() + "/api/tts"))
                .header("X-MI-Token", server.token()).header("X-MI-Window", WINDOW)
                .header("Content-Type", "application/json").timeout(Duration.ofSeconds(20))
                .POST(HttpRequest.BodyPublishers.ofString(Json.MAPPER.writeValueAsString(body))).build();
        return http.send(r, HttpResponse.BodyHandlers.ofByteArray());
    }

    int audio(String id, byte[] part) throws Exception {
        HttpRequest r = HttpRequest.newBuilder(
                        URI.create("http://127.0.0.1:" + server.port() + "/api/stt/streams/" + id + "/audio"))
                .header("X-MI-Token", server.token()).timeout(Duration.ofSeconds(20))
                .POST(HttpRequest.BodyPublishers.ofByteArray(part)).build();
        return http.send(r, HttpResponse.BodyHandlers.discarding()).statusCode();
    }

    CompletableFuture<HttpResponse<String>> words(String id) {
        HttpRequest r = HttpRequest.newBuilder(
                        URI.create("http://127.0.0.1:" + server.port() + "/api/stt/streams/" + id + "/words"))
                .header("X-MI-Token", server.token()).timeout(Duration.ofSeconds(30)).GET().build();
        return http.sendAsync(r, HttpResponse.BodyHandlers.ofString());
    }

    static JsonNode service(JsonNode view, String id) {
        for (JsonNode s : view.path("services")) {
            if (s.path("id").asText().equals(id)) {
                return s;
            }
        }
        throw new AssertionError("no " + id + " in " + view);
    }

    @Test
    void onceSetUpTheVoiceAndTheMicOnThisLaptopComeFirstOnce() throws Exception {
        JsonNode voice = get("/api/tts/config").json();
        assertEquals("local", voice.path("order").get(0).asText());
        assertEquals("local", voice.path("selected").asText());
        JsonNode local = service(voice, "local");
        assertFalse(local.path("needsKey").asBoolean());
        assertTrue(local.path("hasKey").asBoolean());
        assertEquals("ok", local.path("check").asText());
        assertEquals("none", local.path("limitEvery").asText());
        assertEquals("kokoro:am_michael", local.path("voice").asText());
        assertFalse(local.has("usage"), "nothing is counted");

        assertEquals("local", get("/api/stt/config").json().path("use").asText());

        // the user puts the browser voice first and the mic back to Chrome: that stays
        assertEquals(200, post("/api/tts/config", j("{order:['browser','local']}")).status());
        assertEquals(200, post("/api/stt/config", j("{use:'chrome'}")).status());
        assertEquals("browser", get("/api/tts/config").json().path("order").get(0).asText());
        assertEquals("chrome", get("/api/stt/config").json().path("use").asText());
        assertTrue(Files.readString(app.dirs.configFile()).contains("\"placed\""));
    }

    @Test
    void theVoiceSpeaksEnglishLinesAndPassesHindiOn() throws Exception {
        get("/api/tts/config");
        HttpResponse<byte[]> r = tts(Map.of("text", "Tell me about yourself.", "lang", "en-IN", "rate", 1.1));
        assertEquals(200, r.statusCode());
        assertEquals("audio/wav", r.headers().firstValue("Content-Type").orElse(""));
        assertArrayEquals("RIFFkokoro:am_michael|Tell me about yourself.".getBytes(StandardCharsets.UTF_8),
                r.body());

        assertEquals(200, post("/api/tts/config", j("{service:'local', voice:'piper:en_US-ryan-medium'}")).status());
        assertTrue(new String(tts(Map.of("text", "Hello.", "lang", "en-IN")).body(), StandardCharsets.UTF_8)
                .contains("piper:en_US-ryan-medium"));

        HttpResponse<byte[]> hindi = tts(Map.of("text", "Namaste.", "lang", "hi-IN"));
        assertEquals(400, hindi.statusCode(), "no other voice is set up, so the page speaks it");
        assertEquals("setup", Json.MAPPER.readTree(hindi.body()).path("code").asText());

        HttpResponse<byte[]> failed = tts(Map.of("text", "This will fail.", "lang", "en-IN", "service", "local"));
        assertEquals(502, failed.statusCode());
        assertEquals("upstream_error", Json.MAPPER.readTree(failed.body()).path("code").asText());

        assertEquals("ok", post("/api/tts/check/local", "{}").json().path("state").asText());
        assertFalse(Files.readString(app.dirs.configFile()).contains("\"used\""), "no characters are counted");
    }

    @Test
    void theMicWritesEachPieceAsAFinalLine() throws Exception {
        get("/api/stt/config");
        Reply open = post("/api/stt/streams", j("{lang:'en-IN', keyterms:['HashMap']}"));
        assertEquals(201, open.status(), open.text());
        String id = open.json().path("id").asText();
        CompletableFuture<HttpResponse<String>> words = words(id);
        assertEquals(204, audio(id, new byte[8000]));
        assertEquals(204, audio(id, new byte[100]));
        assertEquals(204, delete("/api/stt/streams/" + id).status());
        HttpResponse<String> w = words.get(20, TimeUnit.SECONDS);
        assertEquals(200, w.statusCode());
        List<JsonNode> lines = new ArrayList<>();
        for (String l : w.body().split("\n")) {
            if (!l.isBlank()) {
                lines.add(Json.MAPPER.readTree(l));
            }
        }
        assertEquals(2, lines.size(), w.body());
        assertEquals("a hashmap stores keys", lines.get(0).path("text").asText());
        assertTrue(lines.get(0).path("final").asBoolean());
        assertEquals(0.4, lines.get(0).path("words").get(1).path("c").asDouble(), 1e-9);
        assertEquals("last words", lines.get(1).path("text").asText());
        assertFalse(Files.readString(app.dirs.configFile()).contains("\"seconds\""), "no seconds are counted");
    }

    @Test
    void theMicListensInEnglishOnly() throws Exception {
        get("/api/stt/config");
        Reply r = post("/api/stt/streams", j("{lang:'hi-IN'}"));
        assertEquals(400, r.status());
        assertEquals("setup", r.code());
    }

    /** ENG-07: the second listen of a saved answer; the helper's words come back with their times. */
    @Test
    void theSecondListenGivesTheWordsOfARecording() throws Exception {
        put("/api/interview", j("{id:'sc7', status:'live'}"));
        HttpRequest.Builder up = HttpRequest.newBuilder(
                        URI.create("http://127.0.0.1:" + server.port() + "/api/interview/recordings/2"))
                .header("X-MI-Token", server.token()).header("X-MI-Window", WINDOW)
                .header("Content-Type", "audio/webm");
        assertEquals(204, http.send(up.PUT(HttpRequest.BodyPublishers.ofByteArray(RecordingControllerTest.webm(64, 1)))
                .build(), HttpResponse.BodyHandlers.discarding()).statusCode());
        HttpRequest.Builder bad = HttpRequest.newBuilder(
                        URI.create("http://127.0.0.1:" + server.port() + "/api/interview/recordings/3"))
                .header("X-MI-Token", server.token()).header("X-MI-Window", WINDOW)
                .header("Content-Type", "audio/webm");
        assertEquals(204, http.send(bad.PUT(HttpRequest.BodyPublishers.ofByteArray(RecordingControllerTest.webm(64, 9)))
                .build(), HttpResponse.BodyHandlers.discarding()).statusCode());
        assertEquals(201, post("/api/scorecards", j(ScorecardControllerTest.body("sc7", 1766300000000L))).status());

        Reply r = post("/api/speech/listen", j("{scorecard:'sc7', n:2}"));
        assertEquals(200, r.status());
        assertEquals("[{\"w\":\"a\",\"start\":0.1,\"end\":0.2,\"c\":0.9},{\"w\":\"hash\",\"start\":0.3,"
                + "\"end\":0.5},{\"w\":\"map\",\"start\":0.5,\"end\":0.8,\"c\":0.3}]",
                r.json().path("words").toString(), "a word without times is left out");
        assertFalse(r.json().has("text"));
        assertEquals(404, post("/api/speech/listen", j("{scorecard:'sc7', n:5}")).status(), "no such recording");
        assertEquals(404, post("/api/speech/listen", j("{scorecard:'nope1', n:2}")).status());
        Reply failed = post("/api/speech/listen", j("{scorecard:'sc7', n:3}"));
        assertEquals(502, failed.status());
        assertEquals("upstream_error", failed.json().path("code").asText());
    }
}
