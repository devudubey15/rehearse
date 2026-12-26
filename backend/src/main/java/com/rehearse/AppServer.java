package com.rehearse;

import com.rehearse.api.Api;
import com.rehearse.http.Req;
import com.rehearse.http.Res;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.BindException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;

/**
 * The local web server behind the app window.
 *
 * It listens on 127.0.0.1 only, so nothing outside this computer can reach it, and it writes a fresh
 * secret token into the page it serves. Every /api request must send that token back in the X-MI-Token
 * header: only our own page knows it, so other web pages open in the browser cannot use the API.
 */
public final class AppServer {

    /** A fixed port keeps the window's address the same, so Chrome remembers the microphone permission. */
    public static final int BASE_PORT = 41917;

    static final String CSP_RELEASE_1 = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
            + "font-src 'self'; img-src 'self' data: blob:; media-src 'self' data: blob:; connect-src 'self'; worker-src 'self' blob:; "
            + "object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

    private static final Pattern FONT = Pattern.compile("/fonts/[A-Za-z0-9._-]+\\.woff2");
    /** The page's own scripts and style sheets: /src/<folders>/<name>.js or .css, nothing else from that folder. */
    private static final Pattern SOURCE = Pattern.compile("/src/(?:[A-Za-z0-9_-]+/)*[A-Za-z0-9_-][A-Za-z0-9._-]*\\.(js|css)");
    /** How much of an unread request body is read and dropped before an error reply. */
    private static final long DROP_MAX = 64L * 1024 * 1024;

    /** GET /health, in a fixed field order (the launcher compares it, APP-02). */
    private static final Map<String, Object> HEALTH = new java.util.LinkedHashMap<>(Map.of());

    static {
        HEALTH.put("app", "rehearse");
        HEALTH.put("ok", true);
    }

    private final HttpServer http;
    private final Api api;
    private final Path frontendDir;
    private final String token = newToken();
    private final Set<String> allowedHosts;
    private final Set<String> allowedOrigins;
    /** When the last request ended, for stopping after 15 minutes without requests (APP-03). */
    public final Idle idle = new Idle(System::nanoTime);

    private AppServer(HttpServer http, Path frontendDir, Api api) {
        this.http = http;
        this.frontendDir = frontendDir;
        this.api = api;
        int port = http.getAddress().getPort();
        this.allowedHosts = Set.of("127.0.0.1:" + port, "localhost:" + port);
        this.allowedOrigins = Set.of("http://127.0.0.1:" + port, "http://localhost:" + port);
    }

    /** Opens the server on {@code port}, or on the first free port from {@link #BASE_PORT} when port is 0. */
    public static AppServer start(Path frontendDir, int port, Api api) throws IOException {
        InetAddress loopback = InetAddress.getByName("127.0.0.1");
        int first = port > 0 ? port : BASE_PORT;
        int tries = port > 0 ? 1 : 10;
        IOException lastError = null;
        for (int p = first; p < first + tries; p++) {
            try {
                HttpServer http = HttpServer.create(new InetSocketAddress(loopback, p), 0);
                AppServer server = new AppServer(http, frontendDir, api);
                http.createContext("/", server::handle);
                // A thread per request, so one long AI answer does not hold up the others.
                http.setExecutor(Executors.newCachedThreadPool());
                http.start();
                return server;
            } catch (BindException e) {
                lastError = e; // port in use: try the next one
            }
        }
        throw new IOException("No free port from " + first, lastError);
    }

    public int port() {
        return http.getAddress().getPort();
    }

    /** The token written into the page (tests use it to call the API). */
    public String token() {
        return token;
    }

    /** Stops listening. Requests still running get a moment to finish. */
    public void stop() {
        http.stop(0);
        api.close();
    }

    /** Every request comes here first. */
    private void handle(HttpExchange ex) {
        idle.begin();
        try {
            // A different Host header means a web page elsewhere is trying to reach this server (DNS rebinding).
            String host = ex.getRequestHeaders().getFirst("Host");
            if (host == null || !allowedHosts.contains(host)) {
                sendError(ex, 421, Map.of("code", "bad_host", "message", "Wrong host."));
                return;
            }

            String method = ex.getRequestMethod();
            // The raw path keeps %-escapes as they came, like server.py; the store step decodes each part itself.
            String path = ex.getRequestURI().getRawPath();
            if (method.equals("GET") && (path.equals("/") || path.equals("/index.html"))) {
                sendPage(ex);
            } else if (method.equals("GET") && path.equals("/health")) {
                Json.send(ex, 200, HEALTH);
            } else if (method.equals("GET") && path.equals("/icon.svg")) {
                sendBytes(ex, Files.readAllBytes(frontendDir.resolve("icon.svg")), "image/svg+xml");
            } else if (method.equals("GET") && FONT.matcher(path).matches()) {
                sendFont(ex, path.substring("/fonts/".length()));
            } else if (method.equals("GET") && SOURCE.matcher(path).matches()) {
                sendSource(ex, path.substring(1));
            } else if (!path.startsWith("/api/")) {
                sendError(ex, 404, Map.of("code", "not_found", "message", "Not found."));
            } else if (!hasToken(ex) || !originAllowed(ex)) {
                // The page reloads itself on a 403 to fetch a fresh token, so 403 must mean only this.
                sendError(ex, 403, Map.of("code", "bad_token", "message", "Reload the app window."));
            } else {
                send(ex, api.handle(new Req(ex)));
            }
        } catch (ApiException e) {
            if (e.status() >= 500) {
                Log.code(ex.getRequestURI().getPath(), null, e.code());
            }
            replyError(ex, e.status(), e.body());
        } catch (Exception e) {
            // PRIV-07: only the path and the error's type go to the log, never its message.
            Log.error(ex.getRequestURI().getPath(), e);
            replyError(ex, 500, Map.of("code", "server_error", "message", "The local server hit an error."));
        } finally {
            ex.close();
            idle.end();
        }
    }

    private static void replyError(HttpExchange ex, int status, Object body) {
        if (ex.getResponseCode() == -1) { // nothing sent yet, so we can still reply with an error
            try {
                sendError(ex, status, body);
            } catch (IOException ignored) {
                // the window went away
            }
        }
    }

    /**
     * Sends an error reply after reading and dropping what is left of the request body (at most
     * 64 MB). A connection closed with unread bytes in it is reset, and the client can then lose
     * the reply it was already sent: a 413 for a body that is too large, or the 403 that makes the
     * page reload.
     */
    private static void sendError(HttpExchange ex, int status, Object body) throws IOException {
        InputStream in = ex.getRequestBody();
        byte[] buf = new byte[64 * 1024];
        long left = DROP_MAX;
        int n;
        while (left > 0 && (n = in.read(buf, 0, (int) Math.min(buf.length, left))) > 0) {
            left -= n;
        }
        Json.send(ex, status, body);
    }

    /** Sends an endpoint's reply: JSON, or 204 with no body. */
    private static void send(HttpExchange ex, Res res) throws IOException {
        if (res == Res.SENT) {
            return;
        }
        if (res.status() == 204 || res.body() == null) {
            ex.getResponseHeaders().set("Cache-Control", "no-store");
            ex.sendResponseHeaders(204, -1);
            return;
        }
        Json.send(ex, res.status(), res.body());
    }

    /** A font file from frontend/fonts/ (PRIV-06: the page loads nothing from the internet). */
    private void sendFont(HttpExchange ex, String name) throws IOException {
        Path f = frontendDir.resolve("fonts").resolve(name).normalize();
        if (!f.startsWith(frontendDir.resolve("fonts").normalize()) || !Files.isRegularFile(f)) {
            Json.send(ex, 404, Map.of("code", "not_found", "message", "Not found."));
            return;
        }
        sendBytes(ex, Files.readAllBytes(f), "font/woff2");
    }

    /**
     * A script or style sheet of the page from frontend/src/ (the page loads them as ES modules). The pattern
     * already refuses ".." and hidden names; the check below also keeps links from pointing outside src/.
     */
    private void sendSource(HttpExchange ex, String rel) throws IOException {
        Path src = frontendDir.resolve("src").normalize();
        Path f = frontendDir.resolve(rel).normalize();
        if (!f.startsWith(src) || !Files.isRegularFile(f) || !f.toRealPath().startsWith(src.toRealPath())) {
            Json.send(ex, 404, Map.of("code", "not_found", "message", "Not found."));
            return;
        }
        String type = rel.endsWith(".js") ? "text/javascript; charset=utf-8" : "text/css; charset=utf-8";
        // Always fresh: an updated app must never run a mix of old and new modules.
        ex.getResponseHeaders().set("Cache-Control", "no-store");
        sendBytes(ex, Files.readAllBytes(f), type);
    }

    /** True when the X-MI-Token header equals our token. */
    private boolean hasToken(HttpExchange ex) {
        String sent = ex.getRequestHeaders().getFirst("X-MI-Token");
        if (sent == null) {
            return false;
        }
        // MessageDigest.isEqual takes the same time however many characters match, so the time a
        // wrong guess takes tells an attacker nothing about the token. (String.equals stops at the first
        // difference.)
        return MessageDigest.isEqual(sent.getBytes(StandardCharsets.UTF_8), token.getBytes(StandardCharsets.UTF_8));
    }

    /**
     * True when there is no Origin header, or it is our own address. Browsers add Origin to requests
     * that pages make; a page from any other site would show its own origin here.
     */
    private boolean originAllowed(HttpExchange ex) {
        String origin = ex.getRequestHeaders().getFirst("Origin");
        return origin == null || allowedOrigins.contains(origin);
    }

    /** Sends index.html with the token (and the app icon) written into its head. */
    private void sendPage(HttpExchange ex) throws IOException {
        String html = Files.readString(frontendDir.resolve("index.html"));
        int at = html.indexOf("<head>");
        if (at < 0) {
            throw new IOException("index.html has no <head>");
        }
        at += "<head>".length();
        String tags = "\n<meta name=\"mi-token\" content=\"" + token + "\">"
                + "\n<link rel=\"icon\" href=\"/icon.svg\" type=\"image/svg+xml\">";
        html = html.substring(0, at) + tags + html.substring(at);

        ex.getResponseHeaders().set("Content-Security-Policy", CSP_RELEASE_1);
        ex.getResponseHeaders().set("Referrer-Policy", "no-referrer");
        ex.getResponseHeaders().set("Cache-Control", "no-store");
        sendBytes(ex, html.getBytes(StandardCharsets.UTF_8), "text/html; charset=utf-8");
    }

    private static void sendBytes(HttpExchange ex, byte[] body, String contentType) throws IOException {
        ex.getResponseHeaders().set("Content-Type", contentType);
        ex.getResponseHeaders().set("X-Content-Type-Options", "nosniff");
        ex.sendResponseHeaders(200, body.length);
        try (OutputStream out = ex.getResponseBody()) {
            out.write(body);
        }
    }

    /** 24 random bytes as URL-safe text: a new secret every time the server starts. */
    private static String newToken() {
        byte[] bytes = new byte[24];
        new SecureRandom().nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }
}
