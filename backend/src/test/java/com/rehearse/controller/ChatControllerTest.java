package com.rehearse.controller;

import com.rehearse.app.Api;
import com.rehearse.app.ApiTestBase;
import com.rehearse.app.AppContext;
import com.rehearse.repository.UsageRepository;

import com.fasterxml.jackson.databind.JsonNode;
import com.rehearse.common.env.Env;
import com.rehearse.common.json.Json;
import com.rehearse.app.Ai;
import com.rehearse.service.Usage;
import org.junit.jupiter.api.Test;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Socket;
import java.net.URI;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.PosixFilePermissions;
import java.time.Duration;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * POST /api/chat and DELETE /api/chat/{id} with the claude-code provider (docs/api/07-chat.md).
 * A fake "claude" shell script stands in for the real program: it records its arguments, environment
 * and stdin, then prints the stream-json events each test gives it. No real AI is used.
 */
class ChatControllerTest extends ApiTestBase {

    Path bin;
    Path fake;

    @Override
    protected Api api(AppContext app) {
        try {
            bin = Files.createDirectories(tmp.resolve("bin"));
            fake = Files.createDirectories(tmp.resolve("fake"));
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
        Env env = new Env(Map.of("PATH", bin + ":/usr/bin:/bin", "FAKE_DIR", fake.toString(),
                "ANTHROPIC_API_KEY", "must-not-pass", "CLAUDECODE", "1", "KEEP_ME", "yes"), tmp.resolve("home"));
        return new Api(app, new Ai(env, app.dirs.configFile(), 8000));
    }

    // ---------- the fake program ----------

    /** Writes the fake claude: it saves what it was given, then runs the test's lines. */
    void fakeClaude(String... lines) throws IOException {
        StringBuilder sb = new StringBuilder("#!/bin/sh\n")
                .append("printf '%s\\n' \"$@\" > \"$FAKE_DIR/args\"\n")
                .append("env > \"$FAKE_DIR/env\"\n")
                .append("pwd > \"$FAKE_DIR/pwd\"\n")
                .append("echo $$ > \"$FAKE_DIR/pid\"\n")
                .append("head -n 1 > \"$FAKE_DIR/stdin\"\n");
        for (String l : lines) {
            sb.append(l).append('\n');
        }
        Path p = bin.resolve("claude");
        Files.writeString(p, sb.toString());
        Files.setPosixFilePermissions(p, PosixFilePermissions.fromString("rwx------"));
    }

    static String ev(String json) {
        assertFalse(json.contains("'"));
        return "printf '%s\\n' '" + json + "'";
    }

    static String delta(String text) throws IOException {
        return ev("{\"type\":\"stream_event\",\"event\":{\"type\":\"content_block_delta\","
                + "\"delta\":{\"type\":\"text_delta\",\"text\":"
                + Json.MAPPER.writeValueAsString(text) + "}}}");
    }

    static String result(boolean error, String text) throws IOException {
        return ev("{\"type\":\"result\",\"subtype\":\"" + (error ? "error" : "success") + "\",\"is_error\":" + error
                + ",\"result\":" + Json.MAPPER.writeValueAsString(text)
                + ",\"usage\":{\"input_tokens\":100,\"cache_creation_input_tokens\":7,\"cache_read_input_tokens\":3,"
                + "\"output_tokens\":20}}");
    }

    String saved(String name) throws IOException {
        return Files.readString(fake.resolve(name));
    }

    // ---------- calling ----------

    record Chat(int status, String text, JsonNode error, HttpResponse<String> raw) {
        String header(String name) {
            return raw.headers().firstValue(name).orElse(null);
        }
    }

    HttpRequest.Builder request(String method, String path, String body) {
        return HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + server.port() + path))
                .header("X-MI-Token", server.token()).timeout(Duration.ofSeconds(30))
                .method(method,
                body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(body));
    }

    Chat chat(String loose) throws Exception {
        HttpResponse<String> r = http.send(request("POST", "/api/chat", j(loose).toString()).build(),
                HttpResponse.BodyHandlers.ofString());
        String body = r.body();
        JsonNode err = null;
        if (r.statusCode() != 200) {
            err = Json.MAPPER.readTree(body);
        } else if (body.indexOf('\u0000') >= 0) {
            err = Json.MAPPER.readTree(body.substring(body.indexOf('\u0000') + 1));
        }
        return new Chat(r.statusCode(), body, err, r);
    }

    // ---------- tests: a normal reply ----------

    @Test
    void streamsTheTextWithProviderAndModelHeaders() throws Exception {
        fakeClaude(ev("{\"type\":\"system\",\"subtype\":\"init\"}"), delta("Hello "), delta("world"),
                ev("{\"type\":\"assistant\",\"message\":{\"content\":[{\"type\":\"text\",\"text\":\"Hello world\"}]}}"),
                result(false, "Hello world"));
        Chat c = chat("{provider:'claude-code', tier:'default', prompt:'Ask me about Java.'}");
        assertEquals(200, c.status());
        assertEquals("Hello world", c.text());
        assertTrue(c.header("Content-Type").startsWith("text/plain"));
        assertEquals("claude-code", c.header("X-Rehearse-Provider"));
        assertEquals("sonnet", c.header("X-Rehearse-Model"));
    }

    @Test
    void runsTheCommandOnTheSubscription() throws Exception {
        fakeClaude(delta("ok"), result(false, "ok"));
        chat("{provider:'claude-code', tier:'quick', prompt:'Hi'}");
        List<String> args = List.of(saved("args").split("\n"));
        assertEquals(List.of("-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose",
                "--include-partial-messages", "--model", "sonnet", "--effort", "low", "--system-prompt"),
                args.subList(0, 12),
                "AI-06: one model for every tier; the tier sets only the effort");
        assertTrue(args.containsAll(
                List.of("--strict-mcp-config", "--no-session-persistence", "--disable-slash-commands")));
        assertFalse(args.contains("--bare"), "--bare turns off the subscription login");
        String env = saved("env");
        assertFalse(env.contains("ANTHROPIC_API_KEY="));
        assertFalse(env.contains("CLAUDECODE="));
        assertTrue(env.contains("KEEP_ME=yes"));
        assertEquals(app.dirs.claudeCode().toString(), saved("pwd").strip());
    }

    @Test
    void sendsThePromptAndImagesOnStdin() throws Exception {
        fakeClaude(delta("ok"), result(false, "ok"));
        chat("{provider:'claude-code', tier:'complex', parts:[{text:'Rules. ', stable:true},{text:'Turn 3.'}],"
                + " images:['data:image/png;base64,iVBORw0KGgo=', 'http://not-an-image', "
                + "'data:image/gif;base64,R0lG']}");
        JsonNode line = Json.MAPPER.readTree(saved("stdin"));
        assertEquals("user", line.path("type").asText());
        JsonNode content = line.path("message").path("content");
        assertEquals(2, content.size(), "only valid jpeg/png/webp data URLs are sent");
        assertEquals("image/png", content.get(0).path("source").path("media_type").asText());
        assertEquals("Rules. Turn 3.", content.get(1).path("text").asText());
        assertTrue(saved("args").contains("sonnet\n--effort\nhigh"));
    }

    @Test
    void usesTheFinalMessageWhenNothingStreamed() throws Exception {
        fakeClaude(ev(
                "{\"type\":\"assistant\",\"message\":{\"content\":[{\"type\":\"text\",\"text\":\"Whole answer\"}]}}"),
                result(false, "Whole answer"));
        assertEquals("Whole answer", chat("{provider:'claude-code', prompt:'Hi'}").text());
    }

    @Test
    void dropsALeadingThinkBlockAndNulCharacters() throws Exception {
        fakeClaude(delta("  <thi"), delta("nk>plan the reply</think>\n\nAns"), delta("wer\u0000 done"),
                result(false, ""));
        assertEquals("Answer done", chat("{provider:'claude-code', prompt:'Hi'}").text());
    }

    @Test
    void onlyAThinkBlockIsAnEmptyCompletion() throws Exception {
        fakeClaude(delta("<think>hmm</think>"), result(false, ""));
        Chat c = chat("{provider:'claude-code', prompt:'Hi'}");
        assertEquals(502, c.status());
        assertEquals("empty_completion", c.error().path("code").asText());
    }

    // ---------- tests: errors ----------

    @Test
    void usageLimitIsRateLimitedWithRetryAt() throws Exception {
        fakeClaude(ev(
                "{\"type\":\"rate_limit_event\","
                + "\"rate_limit_info\":{\"status\":\"rejected\",\"resetsAt\":1766341800}}"),
                result(true, "You have hit your limit · resets 3:30am (Asia/Calcutta)"));
        Chat c = chat("{provider:'claude-code', prompt:'Hi'}");
        assertEquals(429, c.status());
        assertEquals("rate_limited", c.error().path("code").asText());
        assertEquals("usage_limit", c.error().path("reason").asText());
        assertEquals(1766341800000L, c.error().path("retryAt").asLong());
        JsonNode usage = LOOSE.readTree(file("ai-usage/claude-code.json"));
        assertEquals(1766341800000L, usage.path("pausedUntil").asLong(), "AI-17: remembered after a restart");
    }

    @Test
    void retryAtComesFromTheMessageWhenNoEventSaysIt() throws Exception {
        // The test clock is 2026-12-21 10:00 UTC = 15:30 in India, so "resets 4pm" is 16:00 India time.
        fakeClaude(result(true, "Claude usage limit reached · resets 4pm (Asia/Kolkata)"));
        Chat c = chat("{provider:'claude-code', prompt:'Hi'}");
        assertEquals("rate_limited", c.error().path("code").asText());
        assertEquals(java.time.Instant.parse("2026-12-21T10:30:00Z").toEpochMilli(),
                c.error().path("retryAt").asLong());
    }

    @Test
    void signedOutIsItsOwnCode() throws Exception {
        fakeClaude(result(true, "Not logged in · Please run /login"));
        Chat c = chat("{provider:'claude-code', prompt:'Hi'}");
        assertEquals(502, c.status());
        assertEquals("signed_out", c.error().path("code").asText());
    }

    @Test
    void anErrorAfterTheFirstByteIsNulAndJson() throws Exception {
        fakeClaude(delta("partial "), result(true, "API Error: 500 overloaded"));
        Chat c = chat("{provider:'claude-code', prompt:'Hi'}");
        assertEquals(200, c.status());
        assertTrue(c.text().startsWith("partial \u0000{"), c.text());
        assertEquals("upstream_error", c.error().path("code").asText());
    }

    @Test
    void aCrashShowsTheErrorOutput() throws Exception {
        fakeClaude("echo 'boom: something failed' >&2", "exit 3");
        Chat c = chat("{provider:'claude-code', prompt:'Hi'}");
        assertEquals(502, c.status());
        assertEquals("upstream_error", c.error().path("code").asText());
        assertTrue(c.error().path("message").asText().contains("boom"), c.text());
    }

    @Test
    void badRequestsAreJsonErrorsBeforeAnyText() throws Exception {
        fakeClaude(delta("ok"), result(false, "ok"));
        assertEquals("setup", chat("{provider:'nope', prompt:'Hi'}").error().path("code").asText());
        Chat empty = chat("{provider:'claude-code', prompt:'   '}");
        assertEquals(400, empty.status());
        assertEquals("bad_request", empty.error().path("code").asText());
        Chat notSetUp = chat("{provider:'gemini', prompt:'Hi'}");
        assertEquals("no_key", notSetUp.error().path("code").asText());
        post("/api/config", j("{provider:'groq', models:{main:'m'}, key:'k'}"));
        Chat noImages = chat("{provider:'groq', prompt:'Hi', images:['data:image/png;base64,iVBORw0KGgo=']}");
        assertEquals("setup", noImages.error().path("code").asText());
        assertTrue(noImages.error().path("message").asText().contains("cannot read images"));
    }

    @Test
    void missingCliIsSetup() throws Exception {
        Chat c = chat("{provider:'claude-code', prompt:'Hi'}");
        assertEquals(400, c.status());
        assertEquals("setup", c.error().path("code").asText());
        assertTrue(c.error().path("message").asText().contains("not found"));
    }

    // ---------- tests: usage ----------

    @Test
    void everyCallIsCounted() throws Exception {
        fakeClaude(delta("ok"), result(false, "ok"));
        chat("{provider:'claude-code', prompt:'Hi'}");
        chat("{provider:'claude-code', prompt:'Hi'}");
        JsonNode today = new Usage(new UsageRepository(app.store), clock).today("claude-code");
        assertEquals(2, today.path("requests").asInt());
        assertEquals(260, today.path("tokens").asInt(), "100 + 7 + 3 + 20 per call, from the program's own count");
        assertEquals(0, today.path("estimatedTokens").asInt());
        JsonNode doc = LOOSE.readTree(file("ai-usage/claude-code.json"));
        assertEquals(2, doc.path("v").asInt());
        assertTrue(doc.path("pausedUntil").isNull());

        // Without a count from the program: characters ÷ 4 (prompt "Hi" + reply "ok" = 4 chars = 1 token).
        fakeClaude(delta("ok"));
        chat("{provider:'claude-code', prompt:'Hi'}");
        today = new Usage(new UsageRepository(app.store), clock).today("claude-code");
        assertEquals(3, today.path("requests").asInt());
        assertEquals(1, today.path("estimatedTokens").asInt());
    }

    @Test
    void aGoodReplyEndsAPause() throws Exception {
        fakeClaude(result(true, "You have hit your limit|1766341800"));
        chat("{provider:'claude-code', prompt:'Hi'}");
        assertEquals(1766341800000L, LOOSE.readTree(file("ai-usage/claude-code.json")).path("pausedUntil").asLong());
        fakeClaude(delta("back"), result(false, "back"));
        chat("{provider:'claude-code', prompt:'Hi'}");
        assertTrue(LOOSE.readTree(file("ai-usage/claude-code.json")).path("pausedUntil").isNull());
    }

    // ---------- tests: stopping ----------

    boolean alive(long pid) {
        return ProcessHandle.of(pid).map(ProcessHandle::isAlive).orElse(false);
    }

    void waitDead(long pid, long millis) throws InterruptedException {
        long end = System.currentTimeMillis() + millis;
        while (alive(pid) && System.currentTimeMillis() < end) {
            Thread.sleep(50);
        }
        assertFalse(alive(pid), "the program should have been stopped");
    }

    @Test
    void deleteStopsTheCallAndTheProgram() throws Exception {
        fakeClaude(delta("first "), "sleep 30", delta("never"));
        HttpResponse<InputStream> r = http.send(request("POST", "/api/chat",
                j("{provider:'claude-code', prompt:'Hi', id:'chat-abc-1'}").toString()).build(),
                HttpResponse.BodyHandlers.ofInputStream());
        assertEquals(200, r.statusCode());
        InputStream in = r.body();
        byte[] first = new byte[6];
        assertEquals(6, in.readNBytes(first, 0, 6));
        assertEquals("first ", new String(first, StandardCharsets.UTF_8));
        long pid = Long.parseLong(saved("pid").strip());
        assertTrue(alive(pid));

        HttpResponse<String> del = http.send(request("DELETE", "/api/chat/chat-abc-1", null).build(),
                HttpResponse.BodyHandlers.ofString());
        assertEquals(204, del.statusCode());
        String rest = new String(in.readAllBytes(), StandardCharsets.UTF_8);
        assertTrue(rest.startsWith("\u0000"), rest);
        assertEquals("cancelled", Json.MAPPER.readTree(rest.substring(1)).path("code").asText());
        waitDead(pid, 3000);

        // Stopping a call that has ended, or never existed, is still 204.
        assertEquals(204,
                http.send(request("DELETE", "/api/chat/chat-abc-1", null).build(), HttpResponse.BodyHandlers.ofString())
                .statusCode());
        assertEquals(400,
                http.send(request("DELETE", "/api/chat/bad%20id", null).build(), HttpResponse.BodyHandlers.ofString())
                .statusCode());
    }

    @Test
    void closingTheRequestStopsTheProgram() throws Exception {
        StringBuilder loop = new StringBuilder("i=0; while [ $i -lt 40 ]; do ")
                .append(delta("tick ")).append("; sleep 0.3; i=$((i+1)); done");
        fakeClaude(loop.toString());
        String body = j("{provider:'claude-code', prompt:'Hi'}").toString();
        long pid;
        try (Socket s = new Socket("127.0.0.1", server.port())) {
            OutputStream out = s.getOutputStream();
            out.write(("POST /api/chat HTTP/1.1\r\nHost: 127.0.0.1:" + server.port() + "\r\nX-MI-Token: "
                    + server.token()
                    + "\r\nContent-Type: application/json\r\nContent-Length: " + body.length() + "\r\n\r\n" + body)
                    .getBytes(StandardCharsets.UTF_8));
            out.flush();
            InputStream in = s.getInputStream();
            ByteArrayOutputStream got = new ByteArrayOutputStream();
            while (!got.toString(StandardCharsets.UTF_8).contains("tick")) {
                int b = in.read();
                assertTrue(b >= 0, "the reply ended early");
                got.write(b);
            }
            pid = Long.parseLong(saved("pid").strip());
        } // the page goes away here
        waitDead(pid, 3000);
    }

    @Test
    void theSameIdTwiceIs409WhileRunning() throws Exception {
        fakeClaude(delta("first "), "sleep 30");
        HttpResponse<InputStream> r = http.send(request("POST", "/api/chat",
                j("{provider:'claude-code', prompt:'Hi', id:'chat-twice'}").toString()).build(),
                HttpResponse.BodyHandlers.ofInputStream());
        r.body().readNBytes(6);
        Chat again = chat("{provider:'claude-code', prompt:'Hi', id:'chat-twice'}");
        assertEquals(409, again.status());
        http.send(request("DELETE", "/api/chat/chat-twice", null).build(), HttpResponse.BodyHandlers.ofString());
        r.body().readAllBytes();
    }
}
