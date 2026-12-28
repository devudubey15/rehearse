package com.rehearse.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.env.Env;
import com.rehearse.common.json.Json;

import java.io.IOException;
import java.net.ConnectException;
import java.net.InetSocketAddress;
import java.net.ProxySelector;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpHeaders;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpTimeoutException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CancellationException;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Flow;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

/**
 * Talking to AI providers over HTTP, with the error rules and reasons from
 * docs/api/07-chat.md: a 401 is bad_key, a 429 is rate_limited (with retryAt), "context length" is
 * prompt_too_large, an address that cannot be reached is upstream_error with reason "network".
 *
 * Replies are read piece by piece as they arrive ({@link Stream}): a provider that sends nothing for
 * the idle time (120 seconds) is reason "timeout", and a {@link Call} can be stopped at any moment,
 * which closes the connection so the provider stops too (AI-11).
 *
 * Addresses on this computer (Ollama) are reached directly; others go through the proxy from the
 * https_proxy / http_proxy environment variables when one is set, like Python's urllib.
 */
public final class Upstream {

    private static final Pattern TOO_LARGE = Pattern.compile(
            "too long|too large|context length|context window|maximum context");

    private final HttpClient direct;
    private final HttpClient https;
    private final HttpClient http;
    private final Duration idle;

    public Upstream(Env env) {
        this(env, Duration.ofSeconds(120));
    }

    /** {@code idle}: how long a reply may stay silent before it counts as stopped. */
    public Upstream(Env env, Duration idle) {
        this.idle = idle;
        this.direct = build(null, HttpClient.Version.HTTP_1_1);
        this.https = build(proxy(env, "https_proxy"), HttpClient.Version.HTTP_2);
        this.http = build(proxy(env, "http_proxy"), HttpClient.Version.HTTP_1_1);
    }

    private static HttpClient build(ProxySelector proxy, HttpClient.Version version) {
        return HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(30)).version(version)
                .followRedirects(HttpClient.Redirect.NORMAL).proxy(proxy != null ? proxy : HttpClient.Builder.NO_PROXY)
                .build();
    }

    private static ProxySelector proxy(Env env, String name) {
        String v = env.get(name);
        if (v == null || v.isBlank()) {
            v = env.get(name.toUpperCase(Locale.ROOT));
        }
        if (v == null || v.isBlank()) {
            return null;
        }
        try {
            URI u = URI.create(v.contains("://") ? v : "http://" + v);
            if (u.getHost() == null) {
                return null;
            }
            return ProxySelector.of(new InetSocketAddress(u.getHost(), u.getPort() > 0 ? u.getPort() : 80));
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    static boolean local(URI uri) {
        String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase(Locale.ROOT);
        return host.equals("localhost") || host.equals("[::1]") || host.equals("::1") || host.startsWith("127.");
    }

    public HttpClient clientFor(URI uri) {
        if (local(uri)) {
            return direct;
        }
        return "https".equalsIgnoreCase(uri.getScheme()) ? https : http;
    }

    // ---------- requests ----------

    /** POST a JSON body and return the reply to read as it comes. Any status other than 2xx is an AiError. */
    public Stream post(String url, byte[] body, Map<String, String> headers, String who, Call call) {
        return send(url, body, headers, who, call, Duration.ofSeconds(120));
    }

    /** GET a JSON reply (30-second limit). */
    public JsonNode getJson(String url, Map<String, String> headers, String who) {
        return getJson(url, headers, who, Duration.ofSeconds(30));
    }

    /** GET a JSON reply within {@code limit}, such as a quick look at whether Ollama is running. */
    public JsonNode getJson(String url, Map<String, String> headers, String who, Duration limit) {
        try (Stream s = send(url, null, headers, who, null, limit)) {
            String raw = s.readAll(32 * 1024 * 1024);
            try {
                return Json.MAPPER.readTree(raw);
            } catch (IOException e) {
                throw new AiError("upstream_error", who + " sent a reply that could not be read.");
            }
        }
    }

    /**
     * A request with no running chat call to cancel (voices, the mic): the reply's headers must come within
     * {@code headerTimeout}.
     */
    public Stream send(String url, byte[] body, Map<String, String> headers, String who, Duration headerTimeout) {
        return send(url, body, headers, who, null, headerTimeout);
    }

    /**
     * Sends a request and waits for the reply's status and headers (at most {@code headerTimeout}).
     * {@code body} null means GET. {@code call} may be null when nobody can stop it.
     */
    Stream send(String url, byte[] body, Map<String, String> headers, String who, Call call, Duration headerTimeout) {
        URI uri;
        try {
            uri = URI.create(url);
        } catch (IllegalArgumentException e) {
            throw new AiError("setup", "The address " + url + " is not valid.", 400);
        }
        if (uri.getHost() == null || !("http".equals(uri.getScheme()) || "https".equals(uri.getScheme()))) {
            throw new AiError("setup", "The address must start with http:// or https://.", 400);
        }
        HttpRequest.Builder b = HttpRequest.newBuilder(uri).timeout(headerTimeout);
        headers.forEach(b::header);
        b.method(body == null ? "GET" : "POST",
                body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofByteArray(body));

        Pipe pipe = new Pipe();
        // ofPublisher completes as soon as the status and headers arrive; the body then flows into the pipe.
        CompletableFuture<HttpResponse<Flow.Publisher<List<ByteBuffer>>>> future = clientFor(uri).sendAsync(b.build(),
                HttpResponse.BodyHandlers.ofPublisher());
        if (call != null) {
            call.onCancel(() -> {
                pipe.cancel();
                future.cancel(true);
            });
        }
        HttpResponse<Flow.Publisher<List<ByteBuffer>>> r;
        try {
            r = future.get();
        } catch (CancellationException e) {
            throw Call.cancelledError();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            pipe.cancel();
            throw Call.cancelledError();
        } catch (ExecutionException e) {
            if (call != null && call.cancelled()) {
                throw Call.cancelledError();
            }
            throw connectError(e.getCause(), uri, who);
        }
        r.body().subscribe(pipe);
        Stream s = new Stream(r.headers(), pipe, idle, who);
        if (call != null && call.cancelled()) {
            s.close();
            throw Call.cancelledError();
        }
        int status = r.statusCode();
        if (call != null) {
            ObjectNode reported = Limits.reported(r.headers(), System.currentTimeMillis());
            if (reported != null) {
                call.reported = reported;
            }
            if (status / 100 == 2) {
                call.sent = true; // counted as a request only when the provider took it
            }
        }
        if (status / 100 != 2) {
            String raw;
            try {
                raw = s.readAll(65536);
            } catch (AiError e) {
                raw = "";
            } finally {
                s.close();
            }
            if (status == 429 && call != null && call.reported == null) {
                // Gemini says its daily limit only here
                call.reported = Limits.fromQuotaBody(raw, System.currentTimeMillis());
            }
            String msg = upstreamMessage(raw);
            throw httpError(status, msg.isEmpty() ? "HTTP " + status : msg, who, r.headers(), raw);
        }
        return s;
    }

    private static AiError connectError(Throwable cause, URI uri, String who) {
        if (cause instanceof HttpTimeoutException) {
            return new AiError("upstream_error", who + " took too long to answer.", 502, 0, "timeout");
        }
        if (cause instanceof ConnectException) {
            return new AiError("upstream_error", "Could not reach " + uri.getAuthority() + " (connection refused).",
                    502, 0, "network");
        }
        String type = cause == null ? "error" : cause.getClass().getSimpleName();
        return new AiError("upstream_error", who + " could not be reached (" + type + ").", 502, 0, "network");
    }

    // ---------- reading a reply ----------

    /**
     * A reply being received. Read it as lines (Ollama), as server-sent events (the others), or whole.
     * Close it when done: that also closes the connection if the reply was not read to the end.
     */
    public static final class Stream implements AutoCloseable {
        private final HttpHeaders headers;
        private final Pipe pipe;
        private final Duration idle;
        private final String who;
        private byte[] data = new byte[8192];
        private int start;
        private int end;
        private int scanned;
        private boolean ended;

        Stream(HttpHeaders headers, Pipe pipe, Duration idle, String who) {
            this.headers = headers;
            this.pipe = pipe;
            this.idle = idle;
            this.who = who;
        }

        public HttpHeaders headers() {
            return headers;
        }

        /** The next line, without its line break; null at the end. */
        public String line() {
            while (true) {
                for (int i = Math.max(start, scanned); i < end; i++) {
                    if (data[i] == '\n') {
                        String s = text(start, i);
                        start = i + 1;
                        scanned = start;
                        return s;
                    }
                }
                scanned = end;
                byte[] chunk = ended ? null : pipe.next(idle, who);
                if (chunk == null) {
                    ended = true;
                    if (start < end) {
                        String s = text(start, end);
                        start = end;
                        return s;
                    }
                    return null;
                }
                append(chunk);
            }
        }

        /** The data of the next server-sent event (its "data:" lines joined); null at the end. */
        public String event() {
            List<String> buf = new ArrayList<>();
            for (String l; (l = line()) != null;) {
                if (l.isEmpty()) {
                    if (!buf.isEmpty()) {
                        return String.join("\n", buf);
                    }
                } else if (l.startsWith("data:")) {
                    buf.add(l.startsWith("data: ") ? l.substring(6) : l.substring(5));
                }
            }
            return buf.isEmpty() ? null : String.join("\n", buf);
        }

        /** The rest of the reply as text, at most {@code max} bytes. */
        String readAll(int max) {
            while (!ended && end - start <= max) {
                byte[] chunk = pipe.next(idle, who);
                if (chunk == null) {
                    ended = true;
                } else {
                    append(chunk);
                }
            }
            String s = new String(data, start, Math.min(end - start, max), StandardCharsets.UTF_8);
            start = end;
            return s;
        }

        /** The rest of the reply as raw bytes (audio), at most {@code max} bytes; too big is an error. */
        public byte[] readBytes(int max) {
            while (!ended && end - start <= max) {
                byte[] chunk = pipe.next(idle, who);
                if (chunk == null) {
                    ended = true;
                } else {
                    append(chunk);
                }
            }
            if (end - start > max) {
                throw new AiError("upstream_error", who + " sent more audio than expected.");
            }
            byte[] out = java.util.Arrays.copyOfRange(data, start, end);
            start = end;
            return out;
        }

        private String text(int from, int to) {
            int t = to > from && data[to - 1] == '\r' ? to - 1 : to;
            return new String(data, from, t - from, StandardCharsets.UTF_8);
        }

        private void append(byte[] chunk) {
            if (start > 0) {
                System.arraycopy(data, start, data, 0, end - start);
                end -= start;
                scanned -= start;
                start = 0;
            }
            if (end + chunk.length > data.length) {
                byte[] bigger = new byte[Math.max(data.length * 2, end + chunk.length)];
                System.arraycopy(data, 0, bigger, 0, end);
                data = bigger;
            }
            System.arraycopy(chunk, 0, data, end, chunk.length);
            end += chunk.length;
        }

        @Override
        public void close() {
            pipe.cancel();
        }
    }

    /**
     * Receives the reply's bytes from the HTTP client into a queue, one piece at a time, so the reader
     * can wait with a time limit and can be woken up by a stop. Like a Go channel of []byte.
     */
    static final class Pipe implements Flow.Subscriber<List<ByteBuffer>> {
        private static final Object END = new Object();
        private static final Object STOP = new Object();

        private final BlockingQueue<Object> queue = new LinkedBlockingQueue<>();
        private volatile Flow.Subscription subscription;
        private volatile boolean cancelled;

        @Override
        public void onSubscribe(Flow.Subscription s) {
            subscription = s;
            if (cancelled) {
                s.cancel();
            } else {
                s.request(1);
            }
        }

        @Override
        public void onNext(List<ByteBuffer> item) {
            queue.add(item);
        }

        @Override
        public void onError(Throwable t) {
            queue.add(t);
        }

        @Override
        public void onComplete() {
            queue.add(END);
        }

        void cancel() {
            cancelled = true;
            Flow.Subscription s = subscription;
            if (s != null) {
                s.cancel();
            }
            queue.add(STOP);
        }

        /** The next bytes; null at the end of the reply. */
        byte[] next(Duration idle, String who) {
            while (true) {
                Object o;
                try {
                    o = queue.poll(idle.toMillis(), TimeUnit.MILLISECONDS);
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                    throw Call.cancelledError();
                }
                if (o == null) {
                    cancel();
                    throw new AiError("upstream_error", who + " stopped sending its answer.", 502, 0, "timeout");
                }
                if (o == STOP) {
                    queue.add(STOP);
                    throw Call.cancelledError();
                }
                if (o == END) {
                    queue.add(END);
                    return null;
                }
                if (o instanceof Throwable t) {
                    if (cancelled) {
                        throw Call.cancelledError();
                    }
                    queue.add(t);
                    throw new AiError("upstream_error",
                            who + " stopped sending its answer (" + t.getClass().getSimpleName() + ").", 502, 0,
                            "network");
                }
                @SuppressWarnings("unchecked")
                List<ByteBuffer> buffers = (List<ByteBuffer>) o;
                int n = 0;
                for (ByteBuffer b : buffers) {
                    n += b.remaining();
                }
                byte[] out = new byte[n];
                int at = 0;
                for (ByteBuffer b : buffers) {
                    int len = b.remaining();
                    b.get(out, at, len);
                    at += len;
                }
                Flow.Subscription s = subscription;
                if (s != null && !cancelled) {
                    s.request(1);
                }
                if (n > 0) {
                    return out;
                }
            }
        }
    }

    // ---------- errors ----------

    /** The provider's error message from its JSON error body, or the start of the raw text. */
    public static String upstreamMessage(String raw) {
        JsonNode j;
        try {
            j = Json.MAPPER.readTree(raw);
        } catch (IOException e) {
            j = null;
        }
        if (j == null || j.isMissingNode()) {
            return clip(raw.strip(), 300);
        }
        if (j.isArray() && j.size() > 0) {
            j = j.get(0);
        }
        if (j.isObject() && j.path("detail").isObject() && !j.path("detail").path("message").asText("").isEmpty()) {
            // FastAPI style (ElevenLabs): {"detail": {"status": "missing_permissions", "message": "..."}}
            JsonNode d = j.path("detail");
            String st = d.path("status").asText("");
            return clip((st.isEmpty() ? "" : st + ": ") + d.path("message").asText(), 300);
        }
        if (j.isObject()) {
            JsonNode e = j.has("error") ? j.get("error") : j;
            if (e.isObject()) {
                String m = e.path("message").asText("");
                if (m.isEmpty()) {
                    m = e.path("type").asText("");
                }
                return clip(m.isEmpty() ? raw : m, 300);
            }
            if (e.isTextual()) {
                return clip(e.asText(), 300);
            }
            return clip(j.path("message").asText(raw), 300);
        }
        return clip(raw.strip(), 300);
    }

    /** The error for a provider's HTTP status, with its reason and retryAt (docs/api/07-chat.md, "Errors"). */
    public static AiError httpError(int status, String msg, String who, HttpHeaders headers, String raw) {
        String low = msg.toLowerCase(Locale.ROOT);
        if (status == 401 || status == 403) {
            // the provider's own words are kept: some say "quota exceeded" with a 401 (ElevenLabs), which is not a
            // wrong key
            return new AiError("bad_key",
                    who + " did not accept the API key (" + status + "). Check it in AI settings.", 502, status, null)
                    .said(msg);
        }
        if (status == 429) {
            AiError e = new AiError("rate_limited",
                    who + " says there are too many requests or the quota is used up: " + msg, 429, status,
                    Limits.reason(headers, msg));
            e.said(raw == null || raw.isBlank() ? msg : msg + " " + raw);
            long at = Limits.retryAt(headers, raw, System.currentTimeMillis());
            if (at > 0) {
                e.with("retryAt", at);
            }
            return e;
        }
        if (status == 413 || (status == 400 && TOO_LARGE.matcher(low).find())) {
            return new AiError("prompt_too_large", msg, 502, status, null);
        }
        if (status == 404) {
            return new AiError("upstream_error", who + " could not find that model or address (404): " + msg, 502,
                    status, "not_found");
        }
        if (status >= 500) {
            return new AiError("upstream_error", who + " is busy or down (" + status + "). Try again in a minute.",
                    502, status, "server");
        }
        return new AiError("upstream_error", who + " returned " + status + ": " + msg, 502, status, null);
    }

    public static String clip(String s, int n) {
        return s.length() > n ? s.substring(0, n) : s;
    }
}
