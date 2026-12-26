package com.rehearse.common.json;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpExchange;

import java.io.IOException;
import java.io.OutputStream;

/** JSON reading and writing, shared by the whole backend. */
public final class Json {

    /** One ObjectMapper for the whole app: it is thread-safe and costly to create. */
    public static final ObjectMapper MAPPER = new ObjectMapper();

    private Json() {
    }

    /** Sends {@code body} as a JSON reply with the given HTTP status. */
    public static void send(HttpExchange ex, int status, Object body) throws IOException {
        byte[] bytes = MAPPER.writeValueAsBytes(body);
        var headers = ex.getResponseHeaders();
        headers.set("Content-Type", "application/json; charset=utf-8");
        headers.set("Cache-Control", "no-store");
        headers.set("X-Content-Type-Options", "nosniff");
        ex.sendResponseHeaders(status, bytes.length);
        try (OutputStream out = ex.getResponseBody()) {
            out.write(bytes);
        }
    }
}
