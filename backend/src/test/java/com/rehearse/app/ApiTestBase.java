package com.rehearse.app;

import com.fasterxml.jackson.core.json.JsonReadFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.json.JsonMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.app.AppServer;
import com.rehearse.common.json.Json;
import com.rehearse.storage.DataDir;
import com.rehearse.storage.Store;
import com.rehearse.storage.WriterGate;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.io.TempDir;

import java.io.IOException;
import java.net.ServerSocket;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;

import static org.junit.jupiter.api.Assertions.assertEquals;

/**
 * Starts a real server on a free port with a data folder in a temp folder, and gives short helpers
 * to call it. Like httptest.NewServer in Go.
 */
public abstract class ApiTestBase {

    /** Lets tests write JSON as {name:'x'} instead of "{\"name\":\"x\"}". */
    protected static final ObjectMapper LOOSE = JsonMapper.builder()
            .enable(JsonReadFeature.ALLOW_SINGLE_QUOTES, JsonReadFeature.ALLOW_UNQUOTED_FIELD_NAMES).build();

    protected static final String WINDOW = "window-aaaaaaaaaaaa1";

    @TempDir
    protected Path tmp;

    protected TestClock clock;
    protected AppContext app;
    protected AppServer server;
    protected HttpClient http;

    @BeforeEach
    protected void startServer() throws Exception {
        Path front = tmp.resolve("frontend");
        Files.createDirectories(front.resolve("fonts"));
        Files.writeString(front.resolve("index.html"), "<!doctype html><html><head><title>t</title></head><body></body></html>");
        Files.writeString(front.resolve("icon.svg"), "<svg xmlns=\"http://www.w3.org/2000/svg\"/>");
        DataDir dirs = new DataDir(tmp.resolve("share/rehearse"), tmp.resolve("config/rehearse"));
        Store store = new Store(dirs);
        store.startUp();
        clock = new TestClock(Instant.parse("2026-12-21T10:00:00Z"), ZoneId.of("Asia/Kolkata"));
        app = new AppContext(dirs, store, new WriterGate(), clock, null);
        server = AppServer.start(front, freePort(), api(app));
        http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
        assertEquals(200, call("POST", "/api/window", "{}", WINDOW).status());
    }

    /** The endpoints under test. A test class overrides this to give a fake PATH or home folder. */
    protected Api api(AppContext app) {
        return new Api(app);
    }

    @AfterEach
    protected void stopServer() {
        server.stop();
    }

    protected static int freePort() throws IOException {
        try (ServerSocket s = new ServerSocket(0)) {
            return s.getLocalPort();
        }
    }

    protected static ObjectNode j(String loose) {
        try {
            return (ObjectNode) LOOSE.readTree(loose);
        } catch (IOException e) {
            throw new IllegalArgumentException(e);
        }
    }

    public record Reply(int status, JsonNode json, String text) {
        public String code() {
            return json == null ? null : json.path("code").asText();
        }
    }

    protected Reply call(String method, String path, Object body, String window) throws Exception {
        HttpRequest.Builder b = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + server.port() + path))
                .header("X-MI-Token", server.token()).timeout(Duration.ofSeconds(20));
        if (window != null) {
            b.header("X-MI-Window", window);
        }
        String text = body == null ? null : body instanceof String s ? s : Json.MAPPER.writeValueAsString(body);
        b.method(method, text == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(text));
        HttpResponse<String> r = http.send(b.build(), HttpResponse.BodyHandlers.ofString());
        JsonNode json = null;
        if (!r.body().isEmpty() && r.headers().firstValue("Content-Type").orElse("").startsWith("application/json")) {
            json = Json.MAPPER.readTree(r.body());
        }
        return new Reply(r.statusCode(), json, r.body());
    }

    protected Reply get(String path) throws Exception {
        return call("GET", path, null, WINDOW);
    }

    protected Reply post(String path, Object body) throws Exception {
        return call("POST", path, body, WINDOW);
    }

    protected Reply put(String path, Object body) throws Exception {
        return call("PUT", path, body, WINDOW);
    }

    protected Reply patch(String path, Object body) throws Exception {
        return call("PATCH", path, body, WINDOW);
    }

    protected Reply delete(String path) throws Exception {
        return call("DELETE", path, null, WINDOW);
    }

    /** Reads a saved file in the data folder as text. */
    protected String file(String rel) throws IOException {
        return Files.readString(app.dirs.data().resolve(rel));
    }

    protected boolean exists(String rel) {
        return Files.exists(app.dirs.data().resolve(rel));
    }

    /** A clock the test can move forward, to see due dates and streaks change. */
    protected static final class TestClock extends Clock {
        private Instant now;
        private final ZoneId zone;

        public TestClock(Instant now, ZoneId zone) {
            this.now = now;
            this.zone = zone;
        }

        public void addDays(long days) {
            now = now.plus(Duration.ofDays(days));
        }

        @Override
        public ZoneId getZone() {
            return zone;
        }

        @Override
        public Clock withZone(ZoneId z) {
            return new TestClock(now, z);
        }

        @Override
        public Instant instant() {
            return now;
        }
    }
}
