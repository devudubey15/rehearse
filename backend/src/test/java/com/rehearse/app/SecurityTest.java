package com.rehearse.app;

import org.junit.jupiter.api.Test;

import java.io.InputStream;
import java.io.OutputStream;
import java.net.Socket;
import java.net.URI;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** The checks every request goes through (docs/api/README.md, "Security checks on every request"). */
class SecurityTest extends ApiTestBase {

    private HttpResponse<String> raw(String path, String token, String origin) throws Exception {
        HttpRequest.Builder b = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + server.port() + path));
        if (token != null) {
            b.header("X-MI-Token", token);
        }
        if (origin != null) {
            b.header("Origin", origin);
        }
        return http.send(b.build(), HttpResponse.BodyHandlers.ofString());
    }

    @Test
    void thePageCarriesTheTokenAndTheSecurityHeaders() throws Exception {
        HttpResponse<String> r = raw("/", null, null);
        assertEquals(200, r.statusCode());
        assertTrue(r.body().contains("<meta name=\"mi-token\" content=\"" + server.token() + "\">"));
        assertTrue(r.headers().firstValue("Content-Security-Policy").orElse("").contains("frame-ancestors 'none'"));
        assertEquals("{\"app\":\"rehearse\",\"ok\":true}", raw("/health", null, null).body());
    }

    @Test
    void thePageScriptsAndStylesAreServedFromSrcOnly() throws Exception {
        java.nio.file.Path front = tmp.resolve("frontend");
        Files.createDirectories(front.resolve("src/features/study"));
        Files.writeString(front.resolve("src/main.js"), "import './features/study/a.js';");
        Files.writeString(front.resolve("src/features/study/a.js"), "export const a = 1;");
        Files.writeString(front.resolve("src/features/study/a.css"), "a{color:red}");
        Files.writeString(front.resolve("src/notes.txt"), "not served");
        Files.writeString(front.resolve("package.json"), "{}");
        Files.writeString(tmp.resolve("secret.js"), "outside");
        Files.createSymbolicLink(front.resolve("src/link.js"), tmp.resolve("secret.js"));

        HttpResponse<String> js = raw("/src/features/study/a.js", null, null);
        assertEquals(200, js.statusCode());
        assertEquals("export const a = 1;", js.body());
        assertEquals("text/javascript; charset=utf-8", js.headers().firstValue("Content-Type").orElse(""));
        assertEquals("nosniff", js.headers().firstValue("X-Content-Type-Options").orElse(""));
        assertEquals("text/css; charset=utf-8",
                raw("/src/features/study/a.css", null, null).headers().firstValue("Content-Type").orElse(""));
        for (String bad : new String[] {"/src/notes.txt", "/src/../package.json", "/src/%2e%2e/package.json",
                "/package.json",
                "/src/link.js", "/src/missing.js", "/src/.hidden.js", "/src/features/../main.js"}) {
            assertEquals(404, raw(bad, null, null).statusCode(), bad);
        }
    }

    @Test
    void thePageMayRunOnlyItsOwnScriptFiles() throws Exception {
        String csp = raw("/", null, null).headers().firstValue("Content-Security-Policy").orElse("");
        assertTrue(csp.contains("script-src 'self';"), csp);
        assertTrue(!csp.contains("script-src 'self' 'unsafe-inline'"), csp);
    }

    @Test
    void noTokenWrongTokenOrAForeignOriginIs403() throws Exception {
        assertEquals(403, raw("/api/ping", null, null).statusCode());
        assertEquals(403, raw("/api/ping", "wrong", null).statusCode());
        assertEquals(403, raw("/api/ping", server.token(), "http://evil.example").statusCode());
        assertEquals(200, raw("/api/ping", server.token(), "http://127.0.0.1:" + server.port()).statusCode());
        assertTrue(raw("/api/ping", null, null).body().contains("bad_token"));
    }

    @Test
    void errorRepliesArriveEvenWhenTheBodyIsNotRead() throws Exception {
        // The server reads and drops an unread body before an error reply. Without that, the
        // connection is reset and the client sometimes loses the reply: the page would then miss
        // the 403 that makes it reload, or the 413 that says a file is too large.
        byte[] big = new byte[9 * 1024 * 1024];
        java.util.Arrays.fill(big, (byte) 'a');
        // A route that needs no writer role and reads its body (1 MB at most), so 9 MB is too large.
        URI uri = URI.create("http://127.0.0.1:" + server.port() + "/api/data-folder/open");
        for (int i = 0; i < 5; i++) {
            HttpRequest noToken = HttpRequest.newBuilder(uri)
                    .POST(HttpRequest.BodyPublishers.ofByteArray(big)).build();
            HttpResponse<String> r = http.send(noToken, HttpResponse.BodyHandlers.ofString());
            assertEquals(403, r.statusCode());
            assertTrue(r.body().contains("bad_token"));
            HttpRequest tooLarge = HttpRequest.newBuilder(uri).header("X-MI-Token", server.token())
                    .POST(HttpRequest.BodyPublishers.ofByteArray(big)).build();
            r = http.send(tooLarge, HttpResponse.BodyHandlers.ofString());
            assertEquals(413, r.statusCode());
            assertTrue(r.body().contains("too_large"));
        }
    }

    @Test
    void aWrongHostIs421() throws Exception {
        try (Socket s = new Socket("127.0.0.1", server.port())) {
            OutputStream out = s.getOutputStream();
            out.write(("GET /health HTTP/1.1\r\nHost: evil.example:" + server.port() + "\r\nConnection: close\r\n\r\n")
                    .getBytes(StandardCharsets.US_ASCII));
            out.flush();
            InputStream in = s.getInputStream();
            String reply = new String(in.readAllBytes(), StandardCharsets.US_ASCII);
            assertTrue(reply.startsWith("HTTP/1.1 421"), reply);
        }
    }

    @Test
    void unknownPathsAre404AndWrongMethods405() throws Exception {
        assertEquals(404, get("/api/nothing-here").status());
        assertEquals(404, raw("/nothing", null, null).statusCode());
        Reply r = call("DELETE", "/api/settings", null, WINDOW);
        assertEquals(405, r.status());
        assertEquals("method_not_allowed", r.code());
    }

    @Test
    void onlyTheWriterWindowWrites() throws Exception {
        assertTrue(get("/api/ping").json().path("writer").asBoolean());
        Reply other = call("PUT", "/api/settings", "{}", "window-bbbbbbbbbbbbbbb2");
        assertEquals(409, other.status());
        assertEquals("not_writer", other.code());
        assertEquals(409, call("PUT", "/api/settings", "{}", null).status());
        // Reads work for anyone with the token.
        assertEquals(204, call("GET", "/api/settings", null, "window-bbbbbbbbbbbbbbb2").status());
        // A second window cannot claim while the first is active, but can take over.
        assertEquals(409, call("POST", "/api/window", "{}", "window-bbbbbbbbbbbbbbb2").status());
        assertEquals(200, call("POST", "/api/window", "{\"takeOver\":true}", "window-bbbbbbbbbbbbbbb2").status());
        assertEquals(409, put("/api/settings", "{}").status());
        assertEquals(400, call("POST", "/api/window", "{}", "short").status());
    }

    @Test
    void fontsComeOnlyFromTheFontsFolder() throws Exception {
        Files.write(tmp.resolve("frontend/fonts/Hanken.woff2"), new byte[] {1, 2, 3});
        HttpResponse<String> ok = raw("/fonts/Hanken.woff2", null, null);
        assertEquals(200, ok.statusCode());
        assertEquals("font/woff2", ok.headers().firstValue("Content-Type").orElse(""));
        assertEquals(404, raw("/fonts/missing.woff2", null, null).statusCode());
        assertEquals(404, raw("/fonts/x.ttf", null, null).statusCode());
    }

    @Test
    void readOnlyDataRefusesWrites() throws Exception {
        app.store.setReadOnly("Update Rehearse.");
        Reply r = put("/api/settings", "{}");
        assertEquals(409, r.status());
        assertEquals("data_too_new", r.code());
        assertTrue(get("/api/status").json().path("readOnly").asBoolean());
    }
}
