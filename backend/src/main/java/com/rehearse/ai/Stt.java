package com.rehearse.ai;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.ApiException;
import com.rehearse.Env;
import com.rehearse.Json;
import com.rehearse.Log;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.WebSocket;
import java.net.http.WebSocketHandshakeException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.time.Duration;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Executors;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.regex.Pattern;

/**
 * The mic's speech-to-text service (VOICE-12, docs/api/08-voice.md, "Mic: speech-to-text service"): Deepgram.
 * The key lives in config.json (mode 600) under "stt" and never goes back to the page (SEC-05).
 *
 * The page sends the recording in small parts; this class keeps one live WebSocket to Deepgram per answer and
 * hands the words back as lines. No audio and no words are ever written to disk or to server.log (PRIV-07).
 *
 * The address is fixed. Tests (and only tests) point it at a local fake with REHEARSE_STT_BASE_DEEPGRAM.
 */
public final class Stt implements AutoCloseable {

    public static final String DEEPGRAM = "deepgram";
    public static final String CHROME = "chrome";
    static final String NAME = "Deepgram";
    static final String KEY_URL = "https://console.deepgram.com/";

    /** Draft numbers (2026-12-26, deepgram.com/pricing): the one-time credit, Nova-3 streaming plus keyterm prompting. */
    static final double CREDIT_USD = 200;
    static final double USD_PER_MINUTE = 0.0048 + 0.0013;

    static final int MAX_AUDIO_PART = 64 * 1024;
    static final int MAX_TERMS = 50;
    static final int MAX_TERM_CHARS = 60;
    /** Deepgram allows 500 tokens over all key terms; 150 words stays well under it. */
    static final int MAX_TERM_WORDS = 150;

    private static final Pattern KEY = Pattern.compile("^[\\x21-\\x7e]{8,1000}$");
    private static final Pattern CONTROL = Pattern.compile("[\\p{Cntrl}]");
    private static final String END = "\u0000end";

    private final Config config;
    private final Upstream upstream;
    private final Env env;
    private final long idleMillis;
    private final ScheduledExecutorService timer;
    private final SecureRandom random = new SecureRandom();
    private Live live; // the one open stream, or null (guarded by this)
    private Live ended; // the last stream that ended, so its last words can still be read

    public Stt(Config config, Upstream upstream, Env env) {
        this(config, upstream, env, 30_000);
    }

    /** @param idleMillis a stream that gets no audio this long is ended (30 seconds; tests use less) */
    public Stt(Config config, Upstream upstream, Env env, long idleMillis) {
        this.config = config;
        this.upstream = upstream;
        this.env = env;
        this.idleMillis = idleMillis;
        this.timer = Executors.newSingleThreadScheduledExecutor(r -> {
            Thread t = new Thread(r, "stt-timer");
            t.setDaemon(true);
            return t;
        });
        timer.scheduleWithFixedDelay(this::tick, 1, 1, TimeUnit.SECONDS);
    }

    // ---------- settings ----------

    private static ObjectNode saved(ObjectNode conf) {
        return conf.path("stt").path("services").get(DEEPGRAM) instanceof ObjectNode o ? o : Json.MAPPER.createObjectNode();
    }

    /** Runs {@code change} on a copy of stt.services.deepgram and saves it. */
    private void change(java.util.function.Consumer<ObjectNode> change) {
        synchronized (config) {
            ObjectNode conf = config.read();
            ObjectNode stt = conf.get("stt") instanceof ObjectNode o ? o : conf.putObject("stt");
            ObjectNode services = stt.get("services") instanceof ObjectNode o ? o : stt.putObject("services");
            ObjectNode sc = saved(conf).deepCopy();
            change.accept(sc);
            services.set(DEEPGRAM, sc);
            config.write(conf);
        }
    }

    private static String checkState(ObjectNode sc) {
        if (sc.path("key").asText("").isEmpty()) {
            return "not_checked";
        }
        return sc.path("checked").path("state").asText("not_checked");
    }

    /** GET /api/stt/config. No key in it, only "hasKey". */
    public ObjectNode view() {
        ObjectNode conf = config.read();
        ObjectNode sc = saved(conf);
        ObjectNode out = Json.MAPPER.createObjectNode();
        out.put("use", conf.path("stt").path("use").asText(CHROME).equals(DEEPGRAM) ? DEEPGRAM : CHROME);
        ObjectNode s = out.putArray("services").addObject();
        s.put("id", DEEPGRAM);
        s.put("name", NAME);
        s.put("hasKey", !sc.path("key").asText("").isEmpty());
        s.put("check", checkState(sc));
        s.put("keyUrl", KEY_URL);
        ObjectNode u = s.putObject("usage");
        u.put("period", "once");
        u.put("seconds", sc.path("seconds").asLong(0));
        u.put("creditUsd", CREDIT_USD);
        u.put("usdPerMinute", USD_PER_MINUTE);
        u.put("free", Math.round(CREDIT_USD / USD_PER_MINUTE * 60));
        u.put("creditGone", sc.path("creditGone").asBoolean(false));
        // the voice's share of the same credit (VOICE-13): characters spoken since the key was saved
        u.put("voiceChars", conf.path("tts").path("services").path(DEEPGRAM).path("spent").asLong(0));
        u.put("voiceUsdPer1000", Tts.DEEPGRAM_USD_PER_1000);
        if (sc.path("balance").has("usd")) {
            u.put("balanceUsd", sc.path("balance").path("usd").asDouble());
            u.put("balanceAt", sc.path("balance").path("at").asLong());
        }
        return out;
    }

    /** POST /api/stt/config: {"use": "chrome" | "deepgram", "key": "…"}. An empty key keeps the saved one. */
    public void save(ObjectNode body) {
        JsonNode use = body.get("use");
        if (use != null && !(use.isTextual() && (use.asText().equals(CHROME) || use.asText().equals(DEEPGRAM)))) {
            throw ApiException.badRequest("The mic can use chrome or deepgram.");
        }
        JsonNode key = body.get("key");
        String k = key != null && key.isTextual() ? key.asText().strip() : "";
        if (!k.isEmpty() && !KEY.matcher(k).matches()) {
            throw ApiException.badRequest("That key does not look right. Copy it again from Deepgram.");
        }
        synchronized (config) {
            ObjectNode conf = config.read();
            ObjectNode stt = conf.get("stt") instanceof ObjectNode o ? o : conf.putObject("stt");
            ObjectNode services = stt.get("services") instanceof ObjectNode o ? o : stt.putObject("services");
            ObjectNode sc = saved(conf).deepCopy();
            if (!k.isEmpty() && !k.equals(sc.path("key").asText(""))) {
                // a new key is not checked yet, and most likely a new account with its own credit
                sc.remove(List.of("checked", "creditGone", "balance"));
                sc.put("seconds", 0);
                sc.put("key", k);
                // the same key speaks Deepgram's voice (VOICE-13): its check starts again too
                if (conf.path("tts").path("services").get(DEEPGRAM) instanceof ObjectNode t) {
                    t.remove("checked");
                    t.put("spent", 0);
                }
            }
            if (use != null) {
                if (use.asText().equals(DEEPGRAM) && sc.path("key").asText("").isEmpty()) {
                    throw ApiException.badRequest("Add the Deepgram key first.");
                }
                stt.put("use", use.asText());
            }
            services.set(DEEPGRAM, sc);
            config.write(conf);
        }
    }

    /** DELETE /api/stt/config/deepgram/key: the key goes, and the mic goes back to Chrome. */
    public void removeKey() {
        synchronized (config) {
            ObjectNode conf = config.read();
            if (conf.get("stt") instanceof ObjectNode stt) {
                stt.put("use", CHROME);
                if (stt.path("services").get(DEEPGRAM) instanceof ObjectNode sc) {
                    sc.remove(List.of("key", "checked", "creditGone", "balance"));
                }
                config.write(conf);
            }
        }
        abortLive();
    }

    private void mark(String state, String code) {
        change(sc -> {
            if (sc.path("key").asText("").isEmpty()) {
                return;
            }
            ObjectNode c = sc.putObject("checked");
            c.put("state", state);
            if (code == null) {
                c.putNull("code");
            } else {
                c.put("code", code);
            }
            c.put("at", System.currentTimeMillis());
        });
    }

    private String key() {
        String k = saved(config.read()).path("key").asText("");
        if (k.isEmpty()) {
            throw new AiError("no_key", "Add the Deepgram key in Settings › Voice.", 400);
        }
        return k;
    }

    private String base() {
        String over = env.get("REHEARSE_STT_BASE_DEEPGRAM");
        if (over != null && !over.isBlank()) {
            return over.replaceAll("/+$", "");
        }
        return "https://api.deepgram.com";
    }

    private Map<String, String> auth(String key) {
        return Map.of("Authorization", "Token " + key);
    }

    /**
     * POST /api/stt/check/deepgram: asks for the key's projects (no audio, no credit used), then tries to read
     * the credit left. {state, message?}; the state is kept as the key's check.
     */
    public ObjectNode check() {
        ObjectNode out = Json.MAPPER.createObjectNode();
        String key;
        try {
            key = key();
        } catch (AiError e) {
            out.put("state", "failed");
            out.put("message", e.getMessage());
            return out;
        }
        change(sc -> sc.remove("creditGone")); // the user may have added credit; a 402 sets it again
        JsonNode projects;
        try {
            projects = upstream.getJson(base() + "/v1/projects", auth(key), NAME, Duration.ofSeconds(20));
        } catch (AiError e) {
            String state = e.code().equals("bad_key") ? "bad_key" : "failed";
            mark(state, e.code());
            out.put("state", state);
            out.put("message", e.code().equals("bad_key") ? "Deepgram did not accept the key. Check it and save it again." : e.getMessage());
            return out;
        }
        mark("ok", null);
        out.put("state", "ok");
        readBalance(key, projects);
        return out;
    }

    /** The credit left, when this key may read it (the docs do not say which keys may); otherwise the estimate stays. */
    private void readBalance(String key, JsonNode projects) {
        String pid = projects.path("projects").path(0).path("project_id").asText("");
        if (!pid.matches("[A-Za-z0-9-]{1,100}")) {
            return;
        }
        try {
            JsonNode b = upstream.getJson(base() + "/v1/projects/" + pid + "/balances", auth(key), NAME, Duration.ofSeconds(20));
            double usd = 0;
            boolean any = false;
            for (JsonNode x : b.path("balances")) {
                if (x.path("units").asText("").equalsIgnoreCase("usd") && x.path("amount").isNumber()) {
                    usd += x.path("amount").asDouble();
                    any = true;
                }
            }
            if (any) {
                double left = usd;
                change(sc -> {
                    ObjectNode bal = sc.putObject("balance");
                    bal.put("usd", Math.round(left * 100) / 100.0);
                    bal.put("at", System.currentTimeMillis());
                });
            }
        } catch (AiError e) {
            // not allowed for this key, or not there: the app's estimate stays
        }
    }

    // ---------- live streams ----------

    /** POST /api/stt/streams: {"lang": "en-IN", "keyterms": [...]} opens the connection to Deepgram. */
    public String open(ObjectNode body) {
        String lang = body.path("lang").asText("en-IN");
        String language = switch (lang) {
            case "en-IN" -> "en-IN";
            case "hi-IN" -> "hi";
            default -> throw ApiException.badRequest("The mic listens in en-IN or hi-IN.");
        };
        List<String> terms = terms(body.get("keyterms"));
        ObjectNode sc = saved(config.read());
        String key = key();
        if (sc.path("creditGone").asBoolean(false)) {
            throw new AiError("credit_gone", "Deepgram's credit is used up. Add credit, then press Check.", 402);
        }
        StringBuilder q = new StringBuilder("model=nova-3&language=").append(language)
                .append("&interim_results=true&smart_format=true&punctuate=true&mip_opt_out=true");
        for (String t : terms) {
            q.append("&keyterm=").append(URLEncoder.encode(t, StandardCharsets.UTF_8).replace("+", "%20"));
        }
        String http = base();
        URI uri = URI.create(http.replaceFirst("^http", "ws") + "/v1/listen?" + q);
        abortLive(); // one stream at a time: a new answer ends the old one
        Live l = new Live(newId());
        WebSocket ws;
        try {
            ws = upstream.clientFor(URI.create(http)).newWebSocketBuilder().connectTimeout(Duration.ofSeconds(15))
                    .header("Authorization", "Token " + key).buildAsync(uri, l).get(20, TimeUnit.SECONDS);
        } catch (ExecutionException e) {
            throw handshake(e.getCause());
        } catch (TimeoutException e) {
            throw new AiError("upstream_error", "Deepgram did not answer.", 502);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new AiError("upstream_error", "Stopped.", 502);
        }
        l.ws = ws;
        synchronized (this) {
            live = l;
        }
        return l.id;
    }

    private AiError handshake(Throwable cause) {
        if (cause instanceof WebSocketHandshakeException h) {
            int status = h.getResponse().statusCode();
            if (status == 401 || status == 403) {
                mark("bad_key", "bad_key");
                return new AiError("bad_key", "Deepgram did not accept the key. Check it in Settings › Voice.", 502, status, null);
            }
            if (status == 402) {
                change(sc -> sc.put("creditGone", true));
                return new AiError("credit_gone", "Deepgram's credit is used up. Add credit, then press Check.", 402, status, null);
            }
            if (status == 429) {
                return new AiError("rate_limited", "Deepgram says there are too many requests. Try again in a minute.", 429, status, null);
            }
            return new AiError("upstream_error", "Deepgram returned " + status + ".", 502, status, null);
        }
        return new AiError("upstream_error", "Could not reach Deepgram. Check the internet connection.", 502);
    }

    /** The question's key terms: trimmed, no control characters, no repeats; at most 50 of at most 60 characters. */
    static List<String> terms(JsonNode raw) {
        if (raw == null || raw.isNull()) {
            return List.of();
        }
        if (!(raw instanceof ArrayNode a)) {
            throw ApiException.badRequest("keyterms must be a list of words.");
        }
        if (a.size() > MAX_TERMS) {
            throw ApiException.badRequest("At most " + MAX_TERMS + " key terms.");
        }
        Set<String> out = new LinkedHashSet<>();
        int words = 0;
        for (JsonNode n : a) {
            if (!n.isTextual()) {
                throw ApiException.badRequest("keyterms must be a list of words.");
            }
            String t = CONTROL.matcher(n.asText()).replaceAll(" ").strip().replaceAll("\\s+", " ");
            if (t.isEmpty()) {
                continue;
            }
            if (t.length() > MAX_TERM_CHARS) {
                throw ApiException.badRequest("A key term is at most " + MAX_TERM_CHARS + " characters.");
            }
            int w = t.split(" ").length;
            if (words + w > MAX_TERM_WORDS) {
                break; // the rest would pass Deepgram's limit
            }
            if (out.add(t)) {
                words += w;
            }
        }
        return new ArrayList<>(out);
    }

    private String newId() {
        byte[] b = new byte[8];
        random.nextBytes(b);
        return "s_" + HexFormat.of().formatHex(b);
    }

    private synchronized Live find(String id) {
        if (live == null || !live.id.equals(id)) {
            throw ApiException.notFound("That mic stream is not open.");
        }
        return live;
    }

    /** POST /api/stt/streams/{id}/audio: the next part of the recording. */
    public void audio(String id, byte[] part) {
        Live l = find(id);
        if (l.closing) {
            throw ApiException.notFound("That mic stream is ending.");
        }
        if (part.length == 0) {
            return;
        }
        l.lastAudio = System.currentTimeMillis();
        l.send(() -> l.ws.sendBinary(ByteBuffer.wrap(part), true));
    }

    /** GET /api/stt/streams/{id}/words: the open stream's lines, or the last ended one's (its last words and the end). */
    public synchronized Lines words(String id) {
        if (ended != null && ended.id.equals(id) && (live == null || !live.id.equals(id))) {
            return ended;
        }
        return find(id);
    }

    /** DELETE /api/stt/streams/{id}: the answer ended; Deepgram sends its last words, then closes. */
    public void end(String id) {
        Live l;
        try {
            l = find(id);
        } catch (ApiException e) {
            return; // already gone: nothing to end
        }
        l.finish();
    }

    /** Every second: keep a quiet stream alive, end a stream with no audio for long, drop one that will not close. */
    private void tick() {
        Live l;
        synchronized (this) {
            l = live;
        }
        if (l == null || l.ws == null) {
            return;
        }
        long now = System.currentTimeMillis();
        if (l.closing) {
            if (now - l.closingAt > 10_000) {
                l.abort();
            }
            return;
        }
        if (now - l.lastAudio >= idleMillis) {
            l.finish();
        } else if (now - l.lastSent >= 4_000) {
            l.send(() -> l.ws.sendText("{\"type\":\"KeepAlive\"}", true)); // Deepgram closes after ~10 s of nothing
        }
    }

    private void abortLive() {
        Live l;
        synchronized (this) {
            l = live;
            live = null;
        }
        if (l != null) {
            l.abort();
        }
    }

    private synchronized void gone(Live l) {
        if (live == l) {
            live = null;
        }
        ended = l;
    }

    /** Adds the audio Deepgram heard to the count of the saved key. */
    private void count(double seconds) {
        long s = (long) Math.ceil(seconds);
        if (s > 0) {
            change(sc -> sc.put("seconds", sc.path("seconds").asLong(0) + s));
        }
    }

    @Override
    public void close() {
        abortLive();
        timer.shutdownNow();
    }

    /** What the words endpoint reads. */
    public interface Lines {
        /** The next line, {@code null} when the stream has ended, or "" when nothing came within a second. */
        String next() throws InterruptedException;
    }

    /** One answer's connection to Deepgram. */
    private final class Live implements WebSocket.Listener, Lines {
        final String id;
        final BlockingQueue<String> lines = new LinkedBlockingQueue<>(2000);
        final StringBuilder text = new StringBuilder();
        volatile WebSocket ws;
        volatile long lastAudio = System.currentTimeMillis();
        volatile long lastSent = System.currentTimeMillis();
        volatile boolean closing;
        volatile long closingAt;
        volatile boolean done;
        volatile boolean failed; // only the first error goes to the page
        double heard; // the end of the last audio Deepgram answered for, in seconds

        Live(String id) {
            this.id = id;
        }

        /** One send at a time, as the WebSocket asks; a send that fails ends the stream with an error line. */
        synchronized void send(java.util.function.Supplier<java.util.concurrent.CompletableFuture<WebSocket>> s) {
            if (done) {
                return;
            }
            try {
                s.get().get(10, TimeUnit.SECONDS);
                lastSent = System.currentTimeMillis();
            } catch (Exception e) {
                if (e instanceof InterruptedException) {
                    Thread.currentThread().interrupt();
                }
                fail("upstream_error", "The connection to Deepgram broke.");
                ws.abort();
            }
        }

        void finish() {
            if (closing || done) {
                return;
            }
            closing = true;
            closingAt = System.currentTimeMillis();
            send(() -> ws.sendText("{\"type\":\"CloseStream\"}", true));
        }

        void abort() {
            if (ws != null) {
                ws.abort();
            }
            stop();
        }

        void fail(String code, String message) {
            if (done || failed) {
                return;
            }
            failed = true;
            Log.code("/api/stt/streams", DEEPGRAM, code); // PRIV-07: the code only, never words
            ObjectNode e = Json.MAPPER.createObjectNode();
            ObjectNode err = e.putObject("error");
            err.put("code", code);
            err.put("message", message);
            lines.offer(e.toString());
        }

        void stop() {
            synchronized (this) {
                if (done) {
                    return;
                }
                done = true;
            }
            lines.offer(END);
            gone(this);
            count(heard);
        }

        @Override
        public String next() throws InterruptedException {
            String s = lines.poll(1, TimeUnit.SECONDS);
            if (s == null) {
                return "";
            }
            if (s.equals(END)) {
                lines.offer(END); // a second reader also sees the end
                return null;
            }
            return s;
        }

        @Override
        public void onOpen(WebSocket webSocket) {
            webSocket.request(1);
        }

        @Override
        public CompletionStage<?> onText(WebSocket webSocket, CharSequence data, boolean last) {
            text.append(data);
            if (last) {
                String msg = text.toString();
                text.setLength(0);
                read(msg);
            }
            webSocket.request(1);
            return null;
        }

        private void read(String msg) {
            JsonNode m;
            try {
                m = Json.MAPPER.readTree(msg);
            } catch (Exception e) {
                return;
            }
            String type = m.path("type").asText("");
            if (type.equals("Error")) {
                fail("upstream_error", "Deepgram stopped: " + Upstream.clip(m.path("description").asText("an error"), 200));
                return;
            }
            if (!type.equals("Results")) {
                return; // Metadata, SpeechStarted, UtteranceEnd: nothing for the page
            }
            double end = m.path("start").asDouble(0) + m.path("duration").asDouble(0);
            if (end > heard) {
                heard = end;
            }
            JsonNode alt = m.path("channel").path("alternatives").path(0);
            String transcript = alt.path("transcript").asText("");
            if (transcript.isBlank()) {
                return;
            }
            ObjectNode out = Json.MAPPER.createObjectNode();
            out.put("text", transcript);
            out.put("final", m.path("is_final").asBoolean(false));
            ArrayNode words = out.putArray("words");
            for (JsonNode w : alt.path("words")) {
                ObjectNode o = words.addObject();
                o.put("w", w.path("punctuated_word").asText(w.path("word").asText("")));
                o.put("c", Math.round(w.path("confidence").asDouble(0) * 100) / 100.0);
            }
            lines.offer(out.toString());
        }

        @Override
        public CompletionStage<?> onBinary(WebSocket webSocket, ByteBuffer data, boolean last) {
            webSocket.request(1);
            return null;
        }

        @Override
        public CompletionStage<?> onClose(WebSocket webSocket, int statusCode, String reason) {
            if (statusCode != WebSocket.NORMAL_CLOSURE && !closing) {
                fail(statusCode == 1008 ? "bad_key" : "upstream_error", "Deepgram closed the connection (" + statusCode + ").");
            }
            stop();
            return null;
        }

        @Override
        public void onError(WebSocket webSocket, Throwable error) {
            fail("upstream_error", "The connection to Deepgram broke.");
            stop();
        }
    }
}
