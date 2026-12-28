package com.rehearse.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.rehearse.app.Ai;
import com.rehearse.app.Api;
import com.rehearse.app.ApiTestBase;
import com.rehearse.app.AppContext;
import com.rehearse.common.env.Env;
import com.rehearse.common.json.Json;
import com.rehearse.provider.voice.FakeDeepgram;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

import java.net.URI;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** The mic's speech-to-text service (VOICE-12) against a local fake Deepgram. No real request is made. */
class MicControllerTest extends ApiTestBase {

    static final String KEY = "fake-deepgram-key-0123456789";

    FakeDeepgram fake;

    @Override
    protected Api api(AppContext app) {
        try {
            fake = new FakeDeepgram();
        } catch (java.io.IOException e) {
            throw new IllegalStateException(e);
        }
        Env env = new Env(Map.of("REHEARSE_STT_BASE_DEEPGRAM", fake.base()), tmp.resolve("home"));
        return new Api(app, new Ai(env, app.dirs.configFile(), 8000));
    }

    @AfterEach
    void stopFake() {
        fake.close();
    }

    /** Deepgram's row under Your mic (the mic on local system is listed first). */
    JsonNode deepgram() throws Exception {
        for (JsonNode s : get("/api/stt/config").json().path("services")) {
            if (s.path("id").asText().equals("deepgram")) {
                return s;
            }
        }
        throw new AssertionError("no deepgram row");
    }

    void saveKey() throws Exception {
        assertEquals(200, post("/api/stt/config", Map.of("use", "deepgram", "key", KEY)).status());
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

    static List<JsonNode> lines(String body) throws Exception {
        List<JsonNode> out = new ArrayList<>();
        for (String l : body.split("\n")) {
            if (!l.isBlank()) {
                out.add(Json.MAPPER.readTree(l));
            }
        }
        return out;
    }

    @Test
    void theMicUsesChromeUntilAKeyIsSavedAndTheKeyNeverComesBack() throws Exception {
        Reply r = get("/api/stt/config");
        assertEquals("chrome", r.json().path("use").asText());
        assertFalse(deepgram().path("hasKey").asBoolean());
        assertEquals("not_checked", deepgram().path("check").asText());

        assertEquals(400, post("/api/stt/config", Map.of("use", "deepgram")).status(), "Deepgram needs a key first");
        assertEquals(400, post("/api/stt/config", Map.of("use", "google")).status());
        assertEquals(400, post("/api/stt/config", Map.of("key", "bad key\r\nX: y")).status(),
                "no line breaks in a key");

        saveKey();
        r = get("/api/stt/config");
        assertEquals("deepgram", r.json().path("use").asText());
        assertTrue(deepgram().path("hasKey").asBoolean());
        assertFalse(r.text().contains(KEY), "the key never goes back to the page");
        assertEquals(0, deepgram().path("usage").path("seconds").asLong());
        assertTrue(deepgram().path("usage").path("free").asLong() > 1_900_000, "about 550 hours of credit");
        assertTrue(java.nio.file.Files.readString(app.dirs.configFile()).contains(KEY), "kept in config.json");
    }

    @Test
    void theCheckAsksForTheProjectsAndReadsTheCreditLeft() throws Exception {
        saveKey();
        Reply r = post("/api/stt/check/deepgram", "{}");
        assertEquals("ok", r.json().path("state").asText());
        assertEquals("Token " + KEY, fake.last("/v1/projects").headers().get("authorization"));
        assertEquals("ok", deepgram().path("check").asText());
        assertEquals(187.46, deepgram().path("usage").path("balanceUsd").asDouble(), 0.001);
        assertTrue(fake.audio.isEmpty(), "a check sends no audio");

        fake.projectsStatus = 401;
        r = post("/api/stt/check/deepgram", "{}");
        assertEquals("bad_key", r.json().path("state").asText());
        assertFalse(r.text().contains(KEY));
        assertEquals("bad_key", deepgram().path("check").asText());
    }

    @Test
    void aBalanceTheKeyMayNotReadLeavesTheEstimate() throws Exception {
        saveKey();
        fake.balancesStatus = 403;
        assertEquals("ok", post("/api/stt/check/deepgram", "{}").json().path("state").asText());
        assertFalse(deepgram().path("usage").has("balanceUsd"));
    }

    @Test
    void anAnswerStreamsTheAudioAndTheWordsComeBackAsLines() throws Exception {
        saveKey();
        Reply open = post("/api/stt/streams",
                Map.of("lang", "en-IN", "keyterms", List.of("HashMap", "load  factor", "HashMap", " ")));
        assertEquals(201, open.status());
        String id = open.json().path("id").asText();
        assertTrue(id.startsWith("s_"));

        FakeDeepgram.Seen listen = fake.last("/v1/listen");
        assertEquals("Token " + KEY, listen.headers().get("authorization"));
        String q = listen.path();
        for (String p : List.of("model=nova-3", "language=en-IN", "interim_results=true", "mip_opt_out=true",
                "keyterm=HashMap", "keyterm=load%20factor")) {
            assertTrue(q.contains(p), q + " has " + p);
        }
        assertEquals(1, q.split("keyterm=HashMap", -1).length - 1, "no repeated terms");

        CompletableFuture<HttpResponse<String>> words = words(id);
        assertEquals(204, audio(id, new byte[]{1, 2, 3}));
        assertEquals(204, audio(id, new byte[]{4, 5}));
        assertEquals(204, delete("/api/stt/streams/" + id).status());

        HttpResponse<String> w = words.get(20, TimeUnit.SECONDS);
        assertEquals(200, w.statusCode());
        assertTrue(w.headers().firstValue("Content-Type").orElse("").startsWith("application/x-ndjson"));
        List<JsonNode> got = lines(w.body());
        assertEquals(3, got.size(), w.body());
        assertFalse(got.get(0).path("final").asBoolean());
        JsonNode last = got.get(2);
        assertTrue(last.path("final").asBoolean());
        assertEquals("Hello, HashMap.", last.path("text").asText());
        assertEquals("Hello,", last.path("words").path(0).path("w").asText());
        assertEquals(0.99, last.path("words").path(0).path("c").asDouble(), 0.001);
        assertEquals(0.62, last.path("words").path(1).path("c").asDouble(), 0.001);

        assertEquals(2, fake.audio.size());
        assertEquals(3, fake.audio.get(0).length);
        assertTrue(fake.texts.stream().anyMatch(t -> t.contains("CloseStream")));
        assertEquals(3, deepgram().path("usage").path("seconds").asLong(), "2.5 seconds heard, counted up");
        assertEquals(404, audio(id, new byte[]{1}), "an ended stream takes no more audio");
    }

    @Test
    void aWrongKeyOrNoCreditStopsTheStreamBeforeItStarts() throws Exception {
        assertEquals("no_key", post("/api/stt/streams", Map.of("lang", "en-IN")).code());

        saveKey();
        fake.listenStatus = 401;
        Reply r = post("/api/stt/streams", Map.of("lang", "en-IN"));
        assertEquals(502, r.status());
        assertEquals("bad_key", r.code());
        assertEquals("bad_key", deepgram().path("check").asText());

        fake.listenStatus = 402;
        r = post("/api/stt/streams", Map.of("lang", "en-IN"));
        assertEquals(402, r.status());
        assertEquals("credit_gone", r.code());
        assertTrue(deepgram().path("usage").path("creditGone").asBoolean());
        int asked = fake.listens.get();
        assertEquals("credit_gone", post("/api/stt/streams", Map.of("lang", "en-IN")).code());
        assertEquals(asked, fake.listens.get(), "Deepgram is not asked again until a check");

        fake.listenStatus = 101;
        post("/api/stt/check/deepgram", "{}");
        assertFalse(deepgram().path("usage").path("creditGone").asBoolean());
        assertEquals(201, post("/api/stt/streams", Map.of("lang", "en-IN")).status());
    }

    @Test
    void anErrorDuringTheAnswerIsOneLastLine() throws Exception {
        saveKey();
        fake.failAfterAudio = true;
        String id = post("/api/stt/streams", Map.of("lang", "en-IN")).json().path("id").asText();
        CompletableFuture<HttpResponse<String>> words = words(id);
        audio(id, new byte[]{1, 2, 3});
        List<JsonNode> got = lines(words.get(20, TimeUnit.SECONDS).body());
        JsonNode err = got.get(got.size() - 1).path("error");
        assertEquals("upstream_error", err.path("code").asText());
        assertTrue(err.path("message").asText().contains("Something broke"));
    }

    @Test
    void aNewAnswerEndsTheOldStream() throws Exception {
        saveKey();
        String first = post("/api/stt/streams", Map.of("lang", "en-IN")).json().path("id").asText();
        CompletableFuture<HttpResponse<String>> words = words(first);
        String second = post("/api/stt/streams", Map.of("lang", "en-IN")).json().path("id").asText();
        assertNotNull(second);
        assertEquals(200, words.get(20, TimeUnit.SECONDS).statusCode(), "the old words stream ends");
        assertEquals(404, audio(first, new byte[]{1}));
        assertEquals(204, audio(second, new byte[]{1}));
    }

    @Test
    void badRequestsAreRefusedWithout403() throws Exception {
        saveKey();
        List<String> many = new ArrayList<>();
        for (int i = 0; i < 51; i++) {
            many.add("term" + i);
        }
        assertEquals(400, post("/api/stt/streams", Map.of("keyterms", many)).status());
        assertEquals(400, post("/api/stt/streams", Map.of("keyterms", List.of("x".repeat(61)))).status());
        assertEquals(400, post("/api/stt/streams", Map.of("lang", "fr-FR")).status());
        assertEquals(404, audio("s_0000000000000000", new byte[]{1}));
        assertEquals(404, get("/api/stt/streams/s_0000000000000000/words").status());
        assertEquals(0, fake.listens.get());
    }

    @Test
    void removingTheKeyTakesTheMicBackToChrome() throws Exception {
        saveKey();
        assertEquals(200, delete("/api/stt/config/deepgram/key").status());
        assertEquals("chrome", get("/api/stt/config").json().path("use").asText());
        assertFalse(deepgram().path("hasKey").asBoolean());
        assertFalse(java.nio.file.Files.readString(app.dirs.configFile()).contains(KEY));
    }

    @Test
    void keyTermsAreCleanedAndKeptUnderDeepgramsLimit() {
        List<String> t = com.rehearse.service.MicService.terms(
                Json.MAPPER.valueToTree(List.of(" Spring\tBoot ", "Spring Boot", "a\u0000b")));
        assertEquals(List.of("Spring Boot", "a b"), t);
        List<String> long3 = new ArrayList<>();
        for (int i = 0; i < 50; i++) {
            long3.add("one two three w" + i + " x");
        }
        assertEquals(30, com.rehearse.service.MicService.terms(Json.MAPPER.valueToTree(long3)).size(),
                "150 words at most");
    }
}
