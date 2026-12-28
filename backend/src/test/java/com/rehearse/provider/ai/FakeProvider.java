package com.rehearse.provider.ai;

import com.fasterxml.jackson.databind.JsonNode;
import com.rehearse.common.json.Json;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * A pretend AI provider on 127.0.0.1 for tests, like Go's httptest.NewServer. Each path gets a list
 * of replies (the last one repeats); a reply is a status, headers and pieces: text is sent at once
 * (flushed), a number waits that many milliseconds. It remembers every request it got.
 */
public final class FakeProvider implements AutoCloseable {

    public record Seen(String method, String path, Map<String, String> headers, String body) {
        public String header(String name) {
            return headers.get(name.toLowerCase(Locale.ROOT));
        }

        public JsonNode json() {
            try {
                return Json.MAPPER.readTree(body);
            } catch (IOException e) {
                throw new IllegalStateException(e);
            }
        }
    }

    record Reply(int status, Map<String, String> headers, List<Object> pieces) {
    }

    private final HttpServer server;
    private final ExecutorService pool = Executors.newCachedThreadPool();
    private final Map<String, Deque<Reply>> replies = new ConcurrentHashMap<>();
    public final List<Seen> seen = new CopyOnWriteArrayList<>();
    /** True once writing to a client failed: the client closed the connection. */
    public volatile boolean clientLeft;

    public FakeProvider() throws IOException {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.setExecutor(pool);
        server.createContext("/", this::handle);
        server.start();
    }

    public String base() {
        return "http://127.0.0.1:" + server.getAddress().getPort();
    }

    /** Adds a reply for a path (with its query, as sent). */
    public FakeProvider reply(String path, int status, Map<String, String> headers, Object... pieces) {
        replies.computeIfAbsent(path, k -> new ArrayDeque<>()).addLast(new Reply(status, headers, List.of(pieces)));
        return this;
    }

    /** A 200 reply. */
    public FakeProvider ok(String path, Object... pieces) {
        return reply(path, 200, Map.of(), pieces);
    }

    public Seen last() {
        return seen.get(seen.size() - 1);
    }

    /** One server-sent event. */
    public static String sse(String json) {
        return "data: " + json + "\n\n";
    }

    private void handle(HttpExchange ex) throws IOException {
        String path = ex.getRequestURI().getRawPath()
                + (ex.getRequestURI().getRawQuery() == null ? "" : "?" + ex.getRequestURI().getRawQuery());
        Map<String, String> h = new LinkedHashMap<>();
        ex.getRequestHeaders().forEach((k, v) -> h.put(k.toLowerCase(Locale.ROOT), v.get(0)));
        String body = new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
        seen.add(new Seen(ex.getRequestMethod(), path, h, body));
        Deque<Reply> q = replies.get(path);
        Reply r;
        synchronized (this) {
            r = q == null ? new Reply(404, Map.of(), List.of("{\"error\":{\"message\":\"no such path\"}}"))
                    : q.size() > 1 ? q.pollFirst() : q.peekFirst();
        }
        r.headers().forEach((k, v) -> ex.getResponseHeaders().set(k, v));
        try {
            ex.sendResponseHeaders(r.status(), 0);
            try (OutputStream out = ex.getResponseBody()) {
                for (Object p : r.pieces()) {
                    if (p instanceof Integer ms) {
                        Thread.sleep(ms);
                    } else {
                        out.write(((String) p).getBytes(StandardCharsets.UTF_8));
                        out.flush();
                    }
                }
            }
        } catch (IOException e) {
            clientLeft = true;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } finally {
            ex.close();
        }
    }

    @Override
    public void close() {
        server.stop(0);
        pool.shutdownNow(); // also wakes handlers still waiting between pieces
    }
}
