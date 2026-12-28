package com.rehearse.app;

import com.rehearse.common.http.Replies;
import com.rehearse.common.json.Json;
import com.sun.net.httpserver.HttpExchange;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * The page and its files, served without a token: index.html (with the token written in), /health,
 * the icon, the fonts and the page's own scripts and style sheets.
 */
final class StaticFiles {

    static final String CSP_RELEASE_1 = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
            + "font-src 'self'; img-src 'self' data: blob:; media-src 'self' data: blob:; connect-src 'self'; "
            + "worker-src 'self' blob:; "
            + "object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

    private static final Pattern FONT = Pattern.compile("/fonts/[A-Za-z0-9._-]+\\.woff2");
    /** The page's own scripts and style sheets: /src/<folders>/<name>.js or .css, nothing else from that folder. */
    private static final Pattern SOURCE = Pattern.compile(
            "/src/(?:[A-Za-z0-9_-]+/)*[A-Za-z0-9_-][A-Za-z0-9._-]*\\.(js|css)");

    /** GET /health, in a fixed field order (the launcher compares it, APP-02). */
    private static final Map<String, Object> HEALTH = new LinkedHashMap<>();

    static {
        HEALTH.put("app", "rehearse");
        HEALTH.put("ok", true);
    }

    private final Path frontendDir;
    private final String token;

    StaticFiles(Path frontendDir, String token) {
        this.frontendDir = frontendDir;
        this.token = token;
    }

    /** Serves the request when it is one of ours and returns true; false for every other request. */
    boolean serve(HttpExchange ex, String method, String path) throws IOException {
        if (!method.equals("GET")) {
            return false;
        }
        if (path.equals("/") || path.equals("/index.html")) {
            sendPage(ex);
        } else if (path.equals("/health")) {
            Json.send(ex, 200, HEALTH);
        } else if (path.equals("/icon.svg")) {
            Replies.bytes(ex, Files.readAllBytes(frontendDir.resolve("icon.svg")), "image/svg+xml");
        } else if (FONT.matcher(path).matches()) {
            sendFont(ex, path.substring("/fonts/".length()));
        } else if (SOURCE.matcher(path).matches()) {
            sendSource(ex, path.substring(1));
        } else {
            return false;
        }
        return true;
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
        Replies.bytes(ex, html.getBytes(StandardCharsets.UTF_8), "text/html; charset=utf-8");
    }

    /** A font file from frontend/fonts/ (PRIV-06: the page loads nothing from the internet). */
    private void sendFont(HttpExchange ex, String name) throws IOException {
        Path f = frontendDir.resolve("fonts").resolve(name).normalize();
        if (!f.startsWith(frontendDir.resolve("fonts").normalize()) || !Files.isRegularFile(f)) {
            Replies.notFound(ex);
            return;
        }
        Replies.bytes(ex, Files.readAllBytes(f), "font/woff2");
    }

    /**
     * A script or style sheet of the page from frontend/src/ (the page loads them as ES modules). The pattern
     * already refuses ".." and hidden names; the check below also keeps links from pointing outside src/.
     */
    private void sendSource(HttpExchange ex, String rel) throws IOException {
        Path src = frontendDir.resolve("src").normalize();
        Path f = frontendDir.resolve(rel).normalize();
        if (!f.startsWith(src) || !Files.isRegularFile(f) || !f.toRealPath().startsWith(src.toRealPath())) {
            Replies.notFound(ex);
            return;
        }
        String type = rel.endsWith(".js") ? "text/javascript; charset=utf-8" : "text/css; charset=utf-8";
        // Always fresh: an updated app must never run a mix of old and new modules.
        ex.getResponseHeaders().set("Cache-Control", "no-store");
        Replies.bytes(ex, Files.readAllBytes(f), type);
    }
}
