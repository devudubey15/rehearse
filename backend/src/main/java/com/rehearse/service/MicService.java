package com.rehearse.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.env.Env;
import com.rehearse.common.error.ApiException;
import com.rehearse.common.json.Json;

import java.net.URI;
import java.net.http.WebSocket;
import java.net.http.WebSocketHandshakeException;
import java.security.SecureRandom;
import java.time.Duration;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.regex.Pattern;

/**
 * The mic's rules (VOICE-12, docs/api/08-voice.md, "Mic: speech-to-text service"): Chrome, or one speech-to-text
 * service. The key lives in config.json (mode 600) under "stt" and never goes back to the page (SEC-05).
 *
 * The page sends the recording in small parts; this class keeps one live stream per answer and hands the words back
 * as lines. It knows the service only through {@link SttProvider}, so it names none.
 */
public final class MicService implements AutoCloseable {

    public static final String CHROME = "chrome";

    public static final int MAX_AUDIO_PART = 64 * 1024;
    static final int MAX_TERMS = 50;
    static final int MAX_TERM_CHARS = 60;
    /** A service allows a few hundred tokens over all key terms; 150 words stays well under it. */
    static final int MAX_TERM_WORDS = 150;

    private static final Pattern KEY = Pattern.compile("^[\\x21-\\x7e]{8,1000}$");
    private static final Pattern CONTROL = Pattern.compile("[\\p{Cntrl}]");

    private final SttProvider provider;
    private final MicSettings settings;
    private final Upstream upstream;
    private final Env env;
    private final long idleMillis;
    private final ScheduledExecutorService timer;
    private final SecureRandom random = new SecureRandom();
    private final LocalMic local;
    private final Runnable beforeView;
    private MicStream live; // the one open stream, or null (guarded by this)
    private MicStream ended; // the last stream that ended, so its last words can still be read

    /**
     * @param local      the mic on local system (VOICE-16)
     * @param beforeView runs before the settings are read for the page (it may place the mic on local system first,
     *                   once)
     */
    public MicService(SttProvider provider, LocalMic local, Runnable beforeView, MicSettings settings,
            Upstream upstream, Env env) {
        this(provider, local, beforeView, settings, upstream, env, 30_000);
    }

    /** @param idleMillis a stream that gets no audio this long is ended (30 seconds; tests use less) */
    public MicService(SttProvider provider, LocalMic local, Runnable beforeView, MicSettings settings,
            Upstream upstream, Env env, long idleMillis) {
        this.provider = provider;
        this.local = local;
        this.beforeView = beforeView;
        this.settings = settings;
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

    /** The service's id, as the endpoints' paths use it. */
    public String serviceId() {
        return provider.id();
    }

    // ---------- settings ----------

    private ObjectNode saved(ObjectNode conf) {
        return MicSettings.saved(conf, provider.id());
    }

    private static String checkState(ObjectNode sc) {
        if (sc.path("key").asText("").isEmpty()) {
            return "not_checked";
        }
        return sc.path("checked").path("state").asText("not_checked");
    }

    /** GET /api/stt/config. No key in it, only "hasKey". */
    public ObjectNode view() {
        beforeView.run();
        ObjectNode conf = settings.read();
        ObjectNode sc = saved(conf);
        ObjectNode out = Json.MAPPER.createObjectNode();
        out.put("use", use(conf));
        ArrayNode list = out.putArray("services");
        ObjectNode m = list.addObject();
        m.put("id", local.id());
        m.put("name", local.name());
        m.put("hasKey", true);
        m.put("needsKey", false);
        m.put("check", local.ready() ? "ok" : "not_set_up");
        if (!local.ready()) {
            m.put("setupCommand", local.setupCommand());
        }
        ObjectNode s = list.addObject();
        s.put("id", provider.id());
        s.put("name", provider.name());
        s.put("hasKey", !sc.path("key").asText("").isEmpty());
        s.put("check", checkState(sc));
        s.put("keyUrl", provider.keyUrl());
        s.put("needsKey", true);
        provider.usage(s.putObject("usage"), conf, sc);
        return out;
    }

    /** The saved choice: chrome, the service, or the mic on local system. */
    private String use(ObjectNode conf) {
        String use = conf.path("stt").path("use").asText(CHROME);
        return use.equals(provider.id()) || use.equals(local.id()) ? use : CHROME;
    }

    /** POST /api/stt/config: {"use": "chrome" | the service, "key": "…"}. An empty key keeps the saved one. */
    public void save(ObjectNode body) {
        String id = provider.id();
        JsonNode use = body.get("use");
        if (use != null && !(use.isTextual() && (use.asText().equals(CHROME) || use.asText().equals(id)
                || use.asText().equals(local.id())))) {
            throw ApiException.badRequest("The mic can use chrome, " + id + " or " + local.id() + ".");
        }
        if (use != null && use.asText().equals(local.id()) && !local.ready()) {
            throw ApiException.badRequest(local.name() + " is not set up yet. Run: " + local.setupCommand());
        }
        JsonNode key = body.get("key");
        String k = key != null && key.isTextual() ? key.asText().strip() : "";
        if (!k.isEmpty() && !KEY.matcher(k).matches()) {
            throw ApiException.badRequest("That key does not look right. Copy it again from " + provider.name() + ".");
        }
        settings.change(conf -> {
            ObjectNode stt = MicSettings.stt(conf);
            ObjectNode services = MicSettings.services(conf);
            ObjectNode sc = saved(conf).deepCopy();
            if (!k.isEmpty() && !k.equals(sc.path("key").asText(""))) {
                // a new key is not checked yet, and most likely a new account with its own credit
                sc.remove(List.of("checked", "creditGone", "balance"));
                sc.put("seconds", 0);
                sc.put("key", k);
                provider.onNewKey(conf);
            }
            if (use != null) {
                if (use.asText().equals(id) && sc.path("key").asText("").isEmpty()) {
                    throw ApiException.badRequest("Add the " + provider.name() + " key first.");
                }
                stt.put("use", use.asText());
            }
            services.set(id, sc);
            return true;
        });
    }

    /** Chooses who writes the mic's words (VOICE-16: the mic on local system, once, when it is set up). */
    public void choose(String use) {
        settings.change(conf -> {
            MicSettings.stt(conf).put("use", use);
            return true;
        });
    }

    /** DELETE /api/stt/config/{service}/key: the key goes, and the mic goes back to Chrome. */
    public void removeKey() {
        settings.change(conf -> {
            if (!(conf.get("stt") instanceof ObjectNode stt)) {
                return false;
            }
            stt.put("use", CHROME);
            if (stt.path("services").get(provider.id()) instanceof ObjectNode sc) {
                sc.remove(List.of("key", "checked", "creditGone", "balance"));
            }
            return true;
        });
        abortLive();
    }

    private void mark(String state, String code) {
        settings.changeService(provider.id(), sc -> {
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
        String k = saved(settings.read()).path("key").asText("");
        if (k.isEmpty()) {
            throw new AiError("no_key", "Add the " + provider.name() + " key in Settings › Voice.", 400);
        }
        return k;
    }

    /** The service's address; tests (and only tests) point it at a local fake with REHEARSE_STT_BASE_{ID}. */
    private String base() {
        String over = env.get("REHEARSE_STT_BASE_" + provider.id().toUpperCase(Locale.ROOT));
        if (over != null && !over.isBlank()) {
            return over.replaceAll("/+$", "");
        }
        return provider.base();
    }

    /**
     * POST /api/stt/check/{service}: asks something small that uses no credit, then tries to read the credit left.
     * {state, message?}; the state is kept as the key's check.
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
        // the user may have added credit; a 402 sets it again
        settings.changeService(provider.id(), sc -> sc.remove("creditGone"));
        String base = base();
        JsonNode checked;
        try {
            checked = provider.check(base, key);
        } catch (AiError e) {
            String state = e.code().equals("bad_key") ? "bad_key" : "failed";
            mark(state, e.code());
            out.put("state", state);
            out.put("message", e.code().equals("bad_key")
                    ? provider.name() + " did not accept the key. Check it and save it again." : e.getMessage());
            return out;
        }
        mark("ok", null);
        out.put("state", "ok");
        Double usd = provider.balanceUsd(base, key, checked);
        if (usd != null) {
            settings.changeService(provider.id(), sc -> {
                ObjectNode bal = sc.putObject("balance");
                bal.put("usd", Math.round(usd * 100) / 100.0);
                bal.put("at", System.currentTimeMillis());
            });
        }
        return out;
    }

    // ---------- live streams ----------

    private AiError creditGone() {
        return new AiError("credit_gone", provider.name() + "'s credit is used up. Add credit, then press Check.", 402);
    }

    /** POST /api/stt/streams: {"lang": "en-IN", "keyterms": [...]} opens the connection to the service. */
    public String open(ObjectNode body) {
        if (use(settings.read()).equals(local.id())) {
            return openLocal(body);
        }
        String language = provider.language(body.path("lang").asText("en-IN"));
        if (language == null) {
            throw ApiException.badRequest("The mic listens in en-IN or hi-IN.");
        }
        List<String> terms = terms(body.get("keyterms"));
        ObjectNode sc = saved(settings.read());
        String key = key();
        if (sc.path("creditGone").asBoolean(false)) {
            throw creditGone();
        }
        String http = base();
        URI uri = provider.streamUri(http, language, terms);
        abortLive(); // one stream at a time: a new answer ends the old one
        LiveStream l = new LiveStream(newId(), provider, this::stopped);
        WebSocket ws;
        try {
            WebSocket.Builder b = upstream.clientFor(URI.create(http)).newWebSocketBuilder()
                    .connectTimeout(Duration.ofSeconds(15));
            provider.auth(key).forEach(b::header);
            ws = b.buildAsync(uri, l).get(20, TimeUnit.SECONDS);
        } catch (ExecutionException e) {
            throw handshake(e.getCause());
        } catch (TimeoutException e) {
            throw new AiError("upstream_error", provider.name() + " did not answer.", 502);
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

    /** VOICE-16: English only, no key terms (the model has none), no key and no credit. */
    private String openLocal(ObjectNode body) {
        if (!body.path("lang").asText("en-IN").equals("en-IN")) {
            throw new AiError("setup", local.name() + " listens in English only, so Chrome listens.", 400);
        }
        terms(body.get("keyterms")); // checked like any request, then not used
        if (!local.ready()) {
            throw new AiError("setup", local.name() + " is not set up on local system.", 400);
        }
        abortLive();
        MicStream l = local.open(newId(), this::stopped);
        synchronized (this) {
            live = l;
        }
        return l.id;
    }

    private AiError handshake(Throwable cause) {
        String name = provider.name();
        if (cause instanceof WebSocketHandshakeException h) {
            int status = h.getResponse().statusCode();
            if (status == 401 || status == 403) {
                mark("bad_key", "bad_key");
                return new AiError("bad_key", name + " did not accept the key. Check it in Settings › Voice.", 502,
                        status, null);
            }
            if (status == 402) {
                settings.changeService(provider.id(), sc -> sc.put("creditGone", true));
                return new AiError("credit_gone", name + "'s credit is used up. Add credit, then press Check.", 402,
                        status, null);
            }
            if (status == 429) {
                return new AiError("rate_limited", name + " says there are too many requests. Try again in a minute.",
                        429, status, null);
            }
            return new AiError("upstream_error", name + " returned " + status + ".", 502, status, null);
        }
        return new AiError("upstream_error", "Could not reach " + name + ". Check the internet connection.", 502);
    }

    /** The question's key terms: trimmed, no control characters, no repeats; at most 50 of at most 60 characters. */
    public static List<String> terms(JsonNode raw) {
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
                break; // the rest would pass the service's limit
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

    private synchronized MicStream find(String id) {
        if (live == null || !live.id.equals(id)) {
            throw ApiException.notFound("That mic stream is not open.");
        }
        return live;
    }

    /** POST /api/stt/streams/{id}/audio: the next part of the recording. */
    public void audio(String id, byte[] part) {
        MicStream l = find(id);
        if (l.closing()) {
            throw ApiException.notFound("That mic stream is ending.");
        }
        if (part.length == 0) {
            return;
        }
        l.sendAudio(part);
    }

    /**
     * GET /api/stt/streams/{id}/words: the open stream's lines, or the last ended one's (its last words and the end).
     */
    public synchronized Lines words(String id) {
        if (ended != null && ended.id.equals(id) && (live == null || !live.id.equals(id))) {
            return ended;
        }
        return find(id);
    }

    /** DELETE /api/stt/streams/{id}: the answer ended; the service sends its last words, then closes. */
    public void end(String id) {
        MicStream l;
        try {
            l = find(id);
        } catch (ApiException e) {
            return; // already gone: nothing to end
        }
        l.finish();
    }

    /** Every second: keep a quiet stream alive, end a stream with no audio for long, drop one that will not close. */
    private void tick() {
        MicStream l;
        synchronized (this) {
            l = live;
        }
        if (l == null || !l.connected()) {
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
            l.keepAlive();
        }
    }

    private void abortLive() {
        MicStream l;
        synchronized (this) {
            l = live;
            live = null;
        }
        if (l != null) {
            l.abort();
        }
    }

    /** A stream ended: its last words stay readable, and the audio the service heard is counted. */
    private void stopped(MicStream l) {
        synchronized (this) {
            if (live == l) {
                live = null;
            }
            ended = l;
        }
        long s = (long) Math.ceil(l.heard);
        if (s > 0 && l.counted()) {
            settings.changeService(provider.id(), sc -> sc.put("seconds", sc.path("seconds").asLong(0) + s));
        }
    }

    @Override
    public void close() {
        abortLive();
        timer.shutdownNow();
    }
}
