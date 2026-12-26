package com.rehearse.common.http;

import com.rehearse.common.json.Json;
import com.sun.net.httpserver.HttpExchange;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.Map;

/** Writes replies on the JDK server's exchange: an endpoint's Response, a file's bytes, or an error. */
public final class Replies {

    /** How much of an unread request body is read and dropped before an error reply. */
    private static final long DROP_MAX = 64L * 1024 * 1024;

    private Replies() {
    }

    /** Sends an endpoint's reply: JSON, or 204 with no body. */
    public static void send(HttpExchange ex, Response res) throws IOException {
        if (res == Response.SENT) {
            return;
        }
        if (res.status() == 204 || res.body() == null) {
            ex.getResponseHeaders().set("Cache-Control", "no-store");
            ex.sendResponseHeaders(204, -1);
            return;
        }
        Json.send(ex, res.status(), res.body());
    }

    /** Sends a file's bytes with its content type. */
    public static void bytes(HttpExchange ex, byte[] body, String contentType) throws IOException {
        ex.getResponseHeaders().set("Content-Type", contentType);
        ex.getResponseHeaders().set("X-Content-Type-Options", "nosniff");
        ex.sendResponseHeaders(200, body.length);
        try (OutputStream out = ex.getResponseBody()) {
            out.write(body);
        }
    }

    /** The 404 reply for a path that is not ours. */
    public static void notFound(HttpExchange ex) throws IOException {
        Json.send(ex, 404, Map.of("code", "not_found", "message", "Not found."));
    }

    /** Sends an error reply if nothing was sent yet (a stream that already started cannot change its status). */
    public static void errorIfNothingSent(HttpExchange ex, int status, Object body) {
        if (ex.getResponseCode() == -1) {
            try {
                error(ex, status, body);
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
    public static void error(HttpExchange ex, int status, Object body) throws IOException {
        InputStream in = ex.getRequestBody();
        byte[] buf = new byte[64 * 1024];
        long left = DROP_MAX;
        int n;
        while (left > 0 && (n = in.read(buf, 0, (int) Math.min(buf.length, left))) > 0) {
            left -= n;
        }
        Json.send(ex, status, body);
    }
}
