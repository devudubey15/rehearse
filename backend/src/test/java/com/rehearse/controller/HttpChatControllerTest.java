package com.rehearse.controller;

import com.rehearse.app.Api;
import com.rehearse.app.ApiTestBase;
import com.rehearse.app.AppContext;

import com.fasterxml.jackson.databind.JsonNode;
import com.rehearse.common.env.Env;
import com.rehearse.common.json.Json;
import com.rehearse.app.Ai;
import com.rehearse.provider.ai.FakeProvider;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static com.rehearse.provider.ai.FakeProvider.sse;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** POST /api/chat through the whole server to HTTP providers on 127.0.0.1 ("Other" and Ollama). */
class HttpChatControllerTest extends ApiTestBase {

    FakeProvider fake;

    @Override
    protected Api api(AppContext app) {
        try {
            fake = new FakeProvider();
        } catch (java.io.IOException e) {
            throw new IllegalStateException(e);
        }
        return new Api(app, new Ai(new Env(Map.of(), tmp.resolve("home")), app.dirs.configFile(), 8000));
    }

    @AfterEach
    void stopFake() {
        fake.close();
    }

    static String chunk(String content) {
        return sse("{\"choices\":[{\"index\":0,\"delta\":{\"content\":\"" + content + "\"}}]}");
    }

    HttpRequest.Builder request(String method, String path, String body) {
        return HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + server.port() + path))
                .header("X-MI-Token", server.token()).timeout(Duration.ofSeconds(30))
                .method(method,
                body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(body));
    }

    HttpResponse<String> chat(String loose) throws Exception {
        return http.send(request("POST", "/api/chat", j(loose).toString()).build(),
                HttpResponse.BodyHandlers.ofString());
    }

    JsonNode usage(String account) throws Exception {
        return LOOSE.readTree(file("ai-usage/" + account + ".json"));
    }

    @Test
    void otherProviderStreamsThroughTheServer() throws Exception {
        fake.reply("/v1/chat/completions", 200,
                Map.of("x-ratelimit-limit-requests", "100", "x-ratelimit-remaining-requests", "99"),
                chunk("<think>plan</think>Tell me "), 30, chunk("about Java."),
                sse("{\"choices\":[],\"usage\":{\"total_tokens\":321}}"), sse("[DONE]"));
        post("/api/config",
                j("{provider:'custom', base:'" + fake.base()
                + "/v1', models:{fast:'small', main:'big'}, key:'sk-LOCAL'}"));
        HttpResponse<String> r = chat("{provider:'custom', tier:'quick', prompt:'Hi'}");
        assertEquals(200, r.statusCode());
        assertEquals("Tell me about Java.", r.body());
        assertEquals("custom", r.headers().firstValue("X-Rehearse-Provider").orElse(null));
        assertEquals("big", r.headers().firstValue("X-Rehearse-Model").orElse(null), "AI-06: main for every tier");
        assertEquals("big", fake.last().json().path("model").asText());
        assertEquals("Bearer sk-LOCAL", fake.last().header("authorization"));

        JsonNode u = usage("custom");
        JsonNode today = u.path("days").path("2026-12-21");
        assertEquals(1, today.path("requests").asInt());
        assertEquals(321, today.path("tokens").asInt());
        assertEquals(99, u.path("reported").path("requestsRemaining").asInt());

        // What Settings and the top bar read (GET /api/ai/usage).
        JsonNode entry = UsageControllerTest.entry(get("/api/ai/usage").json(), "custom");
        assertEquals(1, entry.path("requests").asInt());
        assertEquals(321, entry.path("tokens").asInt());
        UsageControllerTest.same("{requests:100, tokens:null, source:'provider'}", entry.path("limit"));
    }

    @Test
    void ollamaThroughTheServer() throws Exception {
        fake.ok("/api/chat", "{\"message\":{\"content\":\"Namaste\"},\"done\":false}\n",
                "{\"message\":{\"content\":\"\"},\"done\":true,\"prompt_eval_count\":5,\"eval_count\":1}\n");
        post("/api/config", j("{provider:'ollama', base:'" + fake.base() + "/v1', models:{main:'llama3.2'}}"));
        HttpResponse<String> r = chat("{provider:'ollama', prompt:'Hi'}");
        assertEquals("Namaste", r.body());
        assertEquals(8192, fake.last().json().path("options").path("num_ctx").asInt());
        assertEquals(6, usage("ollama").path("days").path("2026-12-21").path("tokens").asInt());
    }

    @Test
    void aLimitPausesTheAccountWithoutCountingARequest() throws Exception {
        fake.reply("/v1/chat/completions", 429, Map.of("retry-after", "120"),
                "{\"error\":{\"message\":\"Too many requests\"}}");
        post("/api/config", j("{provider:'custom', base:'" + fake.base() + "/v1', models:{main:'m'}}"));
        long before = System.currentTimeMillis();
        HttpResponse<String> r = chat("{provider:'custom', prompt:'Hi'}");
        assertEquals(429, r.statusCode());
        JsonNode err = Json.MAPPER.readTree(r.body());
        assertEquals("rate_limited", err.path("code").asText());
        long retryAt = err.path("retryAt").asLong();
        assertTrue(Math.abs(retryAt - (before + 120_000)) < 5000);
        JsonNode u = usage("custom");
        assertEquals(retryAt, u.path("pausedUntil").asLong(), "AI-17: the pause is remembered");
        assertFalse(u.path("days").has("2026-12-21"), "the provider did not take the request");
    }

    @Test
    void theLogGetsOnlyThePathProviderAndCode() throws Exception {
        // PRIV-07: the provider's error quotes the prompt; the page may see that message, the log never.
        String secret = "In my last project I used Kafka with sk-PRIVATE-KEY";
        fake.reply("/v1/chat/completions", 400, Map.of(),
                "{\"error\":{\"message\":\"Bad request: " + secret + "\"}}");
        post("/api/config",
                j("{provider:'custom', base:'" + fake.base() + "/v1', models:{main:'m'}, key:'sk-PRIVATE-KEY'}"));
        java.nio.file.Path log = tmp.resolve("server.log");
        java.io.PrintStream err = System.err;
        System.setErr(new java.io.PrintStream(java.io.OutputStream.nullOutputStream()));
        com.rehearse.common.log.Log.toFile(log);
        try {
            HttpResponse<String> r = chat("{provider:'custom', prompt:'" + secret + "'}");
            assertTrue(r.statusCode() >= 400);
            assertTrue(r.body().contains("Kafka"), "the page may see the provider's message: " + r.body());
        } finally {
            com.rehearse.common.log.Log.toFile(null);
            System.setErr(err);
        }
        String text = java.nio.file.Files.readString(log);
        assertTrue(text.contains(" /api/chat custom "), text);
        for (String word : new String[] {"Kafka", "PRIVATE", "project", "Bad request"}) {
            assertFalse(text.contains(word), word + " in: " + text);
        }
    }

    @Test
    void deleteStopsAnHttpCall() throws Exception {
        List<Object> pieces = new ArrayList<>();
        for (int i = 0; i < 40; i++) {
            pieces.add(chunk("tick "));
            pieces.add(200);
        }
        fake.ok("/v1/chat/completions", pieces.toArray());
        post("/api/config", j("{provider:'custom', base:'" + fake.base() + "/v1', models:{main:'m'}}"));
        HttpResponse<InputStream> r = http.send(
                request("POST", "/api/chat", j("{provider:'custom', prompt:'Hi', id:'chat-http-1'}").toString())
                .build(),
                HttpResponse.BodyHandlers.ofInputStream());
        InputStream in = r.body();
        assertEquals("tick ", new String(in.readNBytes(5), StandardCharsets.UTF_8));
        assertEquals(204,
                http.send(request("DELETE", "/api/chat/chat-http-1", null).build(),
                HttpResponse.BodyHandlers.ofString()).statusCode());
        String rest = new String(in.readAllBytes(), StandardCharsets.UTF_8);
        int nul = rest.indexOf('\u0000');
        assertTrue(nul >= 0, rest);
        assertEquals("cancelled", Json.MAPPER.readTree(rest.substring(nul + 1)).path("code").asText());
        long end = System.currentTimeMillis() + 3000;
        while (!fake.clientLeft && System.currentTimeMillis() < end) {
            Thread.sleep(50);
        }
        assertTrue(fake.clientLeft, "the provider should see the connection close (AI-11)");
    }
}
