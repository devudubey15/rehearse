package com.rehearse.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.env.Env;
import com.rehearse.common.error.ApiException;
import com.rehearse.common.json.Json;
import com.rehearse.model.Audio;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.regex.Pattern;

/**
 * The interviewer's voice services (VOICE-03, VOICE-08, docs/api/08-voice.md): their order, which one speaks, the
 * fallback to the next, the checks, the free amounts and the settings view. Each service's own ways are in its
 * {@link TtsProvider}; this class never asks which service it is talking to.
 *
 * The keys live in config.json (mode 600) under "tts", next to the AI keys, and never go back to the page (SEC-05).
 * The service addresses are fixed; tests (and only tests) can point one at a local fake service with the environment
 * variable REHEARSE_TTS_BASE_{ID}.
 */
public final class VoiceService {

    /** "browser" stands for the browser's own voice in the order; services below it never speak. */
    public static final String BROWSER = "browser";

    static final int MAX_TEXT = 1000;
    private static final Pattern REGION = Pattern.compile("^[a-z0-9]{2,30}$");
    private static final Pattern VOICE = Pattern.compile("^[A-Za-z0-9._:-]{1,100}$");
    private static final Pattern LANG = Pattern.compile("^(en-IN|hi-IN)$");

    /**
     * True while check() speaks its test line: check reads the balance itself, so no second read runs in the
     * background.
     */
    private static final ThreadLocal<Boolean> CHECKING = ThreadLocal.withInitial(() -> false);

    private final TtsProviderRegistry providers;
    private final VoiceSettings settings;
    private final Env env;
    private final Runnable beforeView;

    /**
     * @param beforeView runs before the settings are read for the page (it may place the voice on local system first,
     *                   once, VOICE-15)
     */
    public VoiceService(TtsProviderRegistry providers, VoiceSettings settings, Env env, Runnable beforeView) {
        this.beforeView = beforeView;
        this.providers = providers;
        this.settings = settings;
        this.env = env;
    }

    // ---------- the saved settings ----------

    /** A service's settings as it sees them; an empty object when none are saved. */
    private ObjectNode saved(ObjectNode conf, TtsProvider p) {
        ObjectNode sc = conf.path("tts").path("services").get(p.id()) instanceof ObjectNode o ? o
                : Json.MAPPER.createObjectNode();
        return p.adjustSaved(conf, sc);
    }

    /**
     * Saves a service's settings under "tts"; what belongs elsewhere (the mic's Deepgram key, the AI's Gemini key) is
     * left out.
     */
    private static void keep(ObjectNode conf, TtsProvider p, ObjectNode sc) {
        p.beforeKeep(sc);
        if (sc.path("fromAi").asBoolean(false)) {
            sc.remove(List.of("key", "fromAi")); // the AI's key stays with the AI
        }
        VoiceSettings.services(conf).set(p.id(), sc);
    }

    private static boolean ready(TtsProvider p, ObjectNode sc) {
        if (!p.needsKey()) {
            return p.available();
        }
        return !sc.path("key").asText("").isEmpty() && (!p.needsRegion() || !sc.path("region").asText("").isEmpty());
    }

    /** The address to use: the service's own, or the test override. */
    private String base(TtsProvider p, ObjectNode sc) {
        String over = env.get("REHEARSE_TTS_BASE_" + p.id().toUpperCase(Locale.ROOT));
        if (over != null && !over.isBlank()) {
            return over.replaceAll("/+$", "");
        }
        return p.base(sc);
    }

    // ---------- order and checks (VOICE-08, decided on 2026-12-24: set up like the AIs) ----------

    /** The saved order of the services and the browser voice; without one, the old "selected" first. */
    List<String> order(ObjectNode conf) {
        List<String> out = new ArrayList<>();
        for (JsonNode n : conf.path("tts").path("order")) {
            String id = n.asText("");
            if ((id.equals(BROWSER) || providers.find(id) != null) && !out.contains(id)) {
                out.add(id);
            }
        }
        if (out.isEmpty()) {
            String sel = conf.path("tts").path("selected").asText("");
            if (providers.find(sel) != null) {
                out.add(sel);
            }
        }
        if (!out.contains(BROWSER)) {
            out.add(out.size(), BROWSER);
        }
        for (TtsProvider p : providers.all()) {
            if (!out.contains(p.id())) {
                out.add(p.id());
            }
        }
        return out;
    }

    /** What the last check or line found: ok, bad_key, failed, or not_checked (a new key is not checked yet). */
    public static String checkState(ObjectNode sc) {
        String st = sc.path("checked").path("state").asText("");
        return st.isEmpty() ? "not_checked" : st;
    }

    /** As above, but a failed check made with an older model of the service (Sarvam's bulbul:v2) is not counted. */
    public static String checkState(String engine, ObjectNode sc) {
        String st = checkState(sc);
        if (st.equals("failed") && !sc.path("checked").path("engine").asText("").equals(engine)) {
            return "not_checked";
        }
        return st;
    }

    /** The service that speaks first: the first one above the browser voice that has a key and a key that works. */
    private TtsProvider first(ObjectNode conf) {
        for (String id : order(conf)) {
            if (id.equals(BROWSER)) {
                return null;
            }
            TtsProvider p = providers.find(id);
            ObjectNode sc = saved(conf, p);
            if (ready(p, sc) && !checkState(sc).equals("bad_key")
                    && !UsagePolicy.limited(sc, System.currentTimeMillis())) {
                return p;
            }
        }
        return null;
    }

    private void mark(TtsProvider p, String state, String code) {
        settings.change(conf -> {
            ObjectNode sc = saved(conf, p).deepCopy();
            if (sc.path("key").asText("").isEmpty() || state.equals(checkState(p.engine(), sc))) {
                return false;
            }
            ObjectNode c = sc.putObject("checked");
            c.put("state", state);
            c.put("engine", p.engine());
            if (code == null) {
                c.putNull("code");
            } else {
                c.put("code", code);
            }
            c.put("at", System.currentTimeMillis());
            keep(conf, p, sc);
            return true;
        });
    }

    /**
     * POST /api/tts/check/{service}: one short line with this service: {state, message?}. A few characters are counted.
     */
    public ObjectNode check(String serviceId) {
        TtsProvider p = providers.known(serviceId);
        ObjectNode out = Json.MAPPER.createObjectNode();
        ObjectNode body = Json.MAPPER.createObjectNode();
        body.put("text", "Hello.");
        body.put("service", p.id());
        p.onCheck();
        if (p.creditService()) {
            settings.setCreditGone(p.id(), false, p.onceCredit(), System.currentTimeMillis());
        }
        settings.setLimited(p.id(), 0);
        try {
            CHECKING.set(true);
            try {
                speak(body);
            } finally {
                CHECKING.set(false);
            }
            out.put("state", "ok");
            if (p.readsBalance()) {
                ObjectNode sc = saved(settings.read(), p);
                p.readBalance(base(p, sc), sc.path("key").asText(""));
            }
        } catch (AiError e) {
            out.put("state",
                    e.code().equals("bad_key") ? "bad_key" : e.code().equals("rate_limited") ? "ok" : "failed");
            out.put("message", e.getMessage());
        } catch (ApiException e) {
            out.put("state", "failed");
            out.put("message", e.getMessage());
        }
        return out;
    }

    // ---------- settings ----------

    /** GET /api/tts/config. No key in it, only "hasKey". */
    public ObjectNode view() {
        beforeView.run();
        ObjectNode conf = settings.read();
        long now = System.currentTimeMillis();
        ObjectNode out = Json.MAPPER.createObjectNode();
        ArrayNode list = out.putArray("services");
        for (TtsProvider p : providers.all()) {
            ObjectNode sc = saved(conf, p);
            ObjectNode v = list.addObject();
            v.put("id", p.id());
            v.put("name", p.name());
            v.put("hasKey", !p.needsKey() || !sc.path("key").asText("").isEmpty());
            v.put("needsKey", p.needsKey());
            v.put("region", sc.path("region").asText(""));
            v.put("needsRegion", p.needsRegion());
            String voice = voiceOf(p, sc);
            v.put("voice", voice);
            v.put("ready", ready(p, sc));
            v.put("check", p.needsKey() ? checkState(p.engine(), sc) : p.available() ? "ok" : "not_set_up");
            v.put("keyUrl", p.keyUrl());
            v.put("limitEvery", p.limitEvery());
            if (UsagePolicy.limited(sc, now)) {
                v.put("limitedUntil", sc.path("limitedUntil").asLong());
            }
            p.viewExtra(v, sc);
            if (!p.needsKey()) {
                continue; // nothing is counted for a voice on local system
            }
            String t = p.type(voice);
            String m = UsagePolicy.month(now);
            ObjectNode u = v.putObject("usage");
            u.put("month", m);
            u.put("type", t);
            u.put("chars", UsagePolicy.used(conf, p.id(), m, t));
            p.usage(u, conf, sc, p.free(t), now);
        }
        ArrayNode ord = out.putArray("order");
        order(conf).forEach(ord::add);
        TtsProvider chosen = first(conf);
        if (chosen == null) {
            out.putNull("selected");
        } else {
            out.put("selected", chosen.id());
        }
        return out;
    }

    /** POST /api/tts/config: key (empty keeps the saved one), region, voice, and select true/false. */
    public void save(ObjectNode body) {
        if (body.get("order") instanceof ArrayNode wanted && !body.has("service")) {
            saveOrder(wanted);
            return;
        }
        TtsProvider p = providers.known(body.path("service").asText(null));
        settings.change(conf -> {
            ObjectNode tts = VoiceSettings.tts(conf);
            ObjectNode sc = saved(conf, p).deepCopy();
            JsonNode key = body.get("key");
            if (key != null && key.isTextual() && !key.asText().isBlank()) {
                String k = clip(key.asText().strip(), 1000);
                if (!k.equals(sc.path("key").asText(""))) {
                    // a new key is not checked yet; Gemini's own key is kept for the voice
                    sc.remove(List.of("checked", "fromAi"));
                    // another account: its own count and credit
                    sc.remove(List.of("balance", "creditGone", "creditUntil"));
                    p.onNewKey(sc);
                }
                sc.put("key", k);
            }
            JsonNode region = body.get("region");
            if (region != null && region.isTextual() && !region.asText().isBlank()) {
                String r = region.asText().strip().toLowerCase(Locale.ROOT);
                if (!REGION.matcher(r).matches()) {
                    throw ApiException.badRequest("The region looks wrong. Use a name like centralindia.");
                }
                sc.put("region", r);
            }
            JsonNode voice = body.get("voice");
            if (voice != null && voice.isTextual() && !voice.asText().isBlank()) {
                if (!VOICE.matcher(voice.asText().strip()).matches()) {
                    throw ApiException.badRequest("That voice name is not valid.");
                }
                sc.put("voice", voice.asText().strip());
            }
            if (p.needsRegion() && sc.path("region").asText("").isEmpty() && body.path("select").asBoolean(false)) {
                throw ApiException.badRequest("Azure needs a region, such as centralindia.");
            }
            JsonNode select = body.get("select");
            if (select != null && select.isBoolean()) {
                List<String> ord = order(conf);
                if (select.asBoolean()) {
                    if (!ready(p, sc)) {
                        throw ApiException.badRequest("Add the key first.");
                    }
                    tts.put("selected", p.id());
                    ord.remove(p.id());
                    ord.add(0, p.id());
                } else {
                    tts.putNull("selected");
                    ord.remove(BROWSER);
                    ord.add(0, BROWSER);
                }
                ArrayNode a = tts.putArray("order");
                ord.forEach(a::add);
            }
            p.afterSave(conf, sc);
            keep(conf, p, sc);
            return true;
        });
    }

    /** Puts one service at the top of the order (VOICE-15: the voice on local system, once, when it is set up). */
    public void putFirst(String id) {
        settings.change(conf -> {
            List<String> ord = order(conf);
            if (!ord.remove(id)) {
                return false;
            }
            ord.add(0, id);
            ArrayNode a = VoiceSettings.tts(conf).putArray("order");
            ord.forEach(a::add);
            return true;
        });
    }

    /** The order alone: {"order": ["sarvam", "browser", "google", "azure"]}; unknown names are refused. */
    private void saveOrder(ArrayNode wanted) {
        List<String> ord = new ArrayList<>();
        for (JsonNode n : wanted) {
            String id = n.asText("");
            if (!id.equals(BROWSER) && providers.find(id) == null) {
                throw ApiException.badRequest("Unknown voice service in the order.");
            }
            if (!ord.contains(id)) {
                ord.add(id);
            }
        }
        settings.change(conf -> {
            ObjectNode tts = VoiceSettings.tts(conf);
            for (String id : order(conf)) {
                if (!ord.contains(id)) {
                    ord.add(id);
                }
            }
            ArrayNode a = tts.putArray("order");
            ord.forEach(a::add);
            TtsProvider f = null;
            for (String id : ord) {
                if (id.equals(BROWSER)) {
                    break;
                }
                TtsProvider p = providers.find(id);
                if (ready(p, saved(conf, p))) {
                    f = p;
                    break;
                }
            }
            if (f == null) {
                tts.putNull("selected");
            } else {
                tts.put("selected", f.id());
            }
            return true;
        });
    }

    // ---------- voices ----------

    /** GET /api/tts/voices: {"voices": [...]}. Throws when the service cannot be asked (the page shows {"error"}). */
    public ObjectNode voices(String serviceId) {
        TtsProvider p = providers.known(serviceId);
        ObjectNode sc = saved(settings.read(), p);
        if (!ready(p, sc)) {
            throw ApiException.badRequest("Add the key first.");
        }
        try {
            ObjectNode out = Json.MAPPER.createObjectNode();
            ArrayNode list = out.putArray("voices");
            for (Map<String, String> v : p.voices(base(p, sc), sc.path("key").asText())) {
                ObjectNode o = Json.MAPPER.valueToTree(v);
                String t = p.type(v.get("id"));
                o.put("type", t);
                Long f = p.free(t);
                if (f == null) {
                    o.putNull("free");
                } else {
                    o.put("free", f);
                }
                list.add(o);
            }
            return out;
        } catch (AiError e) {
            throw e.code().equals("bad_key") ? keyError(p.name(), e) : e;
        }
    }

    /**
     * The saved voice, or the service's default when none is saved or the saved one is gone (Sarvam's bulbul:v2
     * speakers).
     */
    static String voiceOf(TtsProvider p, ObjectNode sc) {
        String voice = sc.path("voice").asText("");
        return voice.isEmpty() || !p.knowsVoice(voice) ? p.defaultVoice() : voice;
    }

    /** The first voice of the service's list, saved as its voice. */
    private String firstVoice(TtsProvider p) {
        JsonNode list = voices(p.id()).path("voices");
        String id = list.path(0).path("id").asText("");
        if (id.isEmpty()) {
            throw new AiError("setup", p.name() + " sent no voice for this key, so the next voice speaks.", 400);
        }
        settings.change(conf -> {
            ObjectNode sc = VoiceSettings.service(conf, p.id());
            if (!sc.path("voice").asText("").isEmpty()) {
                return false;
            }
            sc.put("voice", id);
            return true;
        });
        return id;
    }

    // ---------- speaking ----------

    /** POST /api/tts: one line to audio. Errors are setup 400, bad_key 502, rate_limited 429, upstream_error 502. */
    public Audio speak(ObjectNode body) {
        String text = body.path("text").asText("").strip();
        if (text.isEmpty() || text.length() > MAX_TEXT) {
            throw ApiException.badRequest("Send one line of text, up to " + MAX_TEXT + " characters.");
        }
        String lang = body.path("lang").asText("en-IN");
        if (!LANG.matcher(lang).matches()) {
            throw ApiException.badRequest("The language must be en-IN or hi-IN.");
        }
        double rate = Math.max(0.8, Math.min(1.3, body.path("rate").asDouble(1.0)));
        ObjectNode conf = settings.read();
        String only = body.path("service").asText("");
        if (!only.isEmpty()) {
            TtsProvider p = providers.find(only);
            if (p == null || !ready(p, saved(conf, p))) {
                throw new AiError("setup", p != null && !p.needsKey() ? p.name() + " is not set up on local system."
                        : "This voice service has no key yet.", 400);
            }
            return speakWith(p, conf, text, lang, rate);
        }
        // VOICE-08: the services above the browser voice, in order; when one fails, the next one speaks
        AiError last = null;
        for (String id : order(conf)) {
            if (id.equals(BROWSER)) {
                break;
            }
            TtsProvider p = providers.find(id);
            ObjectNode sc = saved(conf, p);
            if (!ready(p, sc) || checkState(sc).equals("bad_key")
                    || UsagePolicy.limited(sc, System.currentTimeMillis())) {
                continue;
            }
            try {
                return speakWith(p, conf, text, lang, rate);
            } catch (AiError e) {
                last = e;
            }
        }
        if (last != null) {
            throw last;
        }
        throw new AiError("setup", "No voice service is above the browser voice, or none has a key.", 400);
    }

    private Audio speakWith(TtsProvider p, ObjectNode conf, String text, String lang, double rate) {
        ObjectNode sc = saved(conf, p);
        if (!CHECKING.get() && UsagePolicy.limited(sc, System.currentTimeMillis())) {
            throw (AiError) new AiError("rate_limited",
                    p.name() + "'s limit is reached, so the next voice speaks until it opens again.", 429, 0,
                    "free_limit")
                    .with("retryAt", sc.path("limitedUntil").asLong());
        }
        String voice = voiceOf(p, sc);
        if (voice.isEmpty()) {
            try {
                // VOICE-14: no default voice is known, so the first of the list is used and saved
                voice = firstVoice(p);
            } catch (AiError e) {
                mark(p, e.code().equals("bad_key") ? "bad_key" : "failed", e.code());
                throw e;
            }
        }
        p.checkFirst(sc, lang, text);
        long now = System.currentTimeMillis();
        if (p.creditService() && UsagePolicy.creditGone(sc, now)) {
            throw new AiError("rate_limited", creditText(p), 429, 402, "free_limit");
        }
        // VOICE-07: never past 90% of the free amount
        String type = p.type(voice);
        p.checkLimit(conf, sc, lang, text, type, p.free(type), now);
        String key = sc.path("key").asText();
        try {
            Audio a = p.speak(new TtsProvider.SpeakCall(base(p, sc), sc, key, voice, lang, text, rate));
            count(p, type, text.length());
            mark(p, "ok", null);
            if (p.readsBalance() && !CHECKING.get()) {
                // the exact count or balance, after the line
                CompletableFuture.runAsync(() -> p.readBalance(base(p, saved(settings.read(), p)), key));
            }
            return a;
        } catch (IOException e) {
            mark(p, "failed", "upstream_error");
            throw new AiError("upstream_error", p.name() + " sent a reply that could not be read.");
        } catch (AiError e) {
            throw failed(p, e);
        }
    }

    /** What a failed line means: marks the service and gives the error to show (or to try the next voice). */
    private AiError failed(TtsProvider p, AiError e) {
        // Google answers a wrong key with 400 "API key not valid"
        if (!e.code().equals("bad_key")
                && String.valueOf(e.getMessage()).matches("(?is).*api.?key.*(not valid|invalid).*")) {
            mark(p, "bad_key", "bad_key");
            return new AiError("bad_key", p.name() + " did not accept the key. Check it in Settings › Voice.", 502);
        }
        AiError own = p.ownError(e);
        if (own != null) {
            return own;
        }
        if (p.creditService()) {
            String said = String.valueOf(e.said()) + " " + e.getMessage();
            if (e.http() == 402
                    || said.matches(
                    "(?is).*(quota_exceeded|insufficient quota|out of credits|credits exhausted|recharge).*")) {
                settings.setCreditGone(p.id(), true, p.onceCredit(), System.currentTimeMillis());
                return new AiError("rate_limited", creditText(p), 429, 402, "free_limit");
            }
            if (said.matches(
                    "(?is).*(unusual activity|free tier usage disabled|not available for your plan|"
                    + "usage limit reached).*")) {
                mark(p, "failed", "plan");
                return new AiError("upstream_error",
                        p.name() + " says: " + Upstream.clip(String.valueOf(e.said()), 200), 502);
            }
        }
        if (e.code().equals("rate_limited") && e.http() == 429) {
            // VOICE-08: left alone until the time it gave, so every line does not ask again
            Object at = e.body().get("retryAt");
            long now = System.currentTimeMillis();
            long until = at instanceof Number n
                    && n.longValue() > now ? n.longValue() : now + UsagePolicy.LIMIT_PAUSE_MS;
            settings.setLimited(p.id(), until);
            return (AiError) new AiError("rate_limited",
                    p.name() + " says its limit is reached, so the next voice speaks until it opens again.", 429, 429,
                    "free_limit").with("retryAt", until);
        }
        if (e.code().equals("bad_key")) {
            mark(p, "bad_key", "bad_key");
            return keyError(p.name(), e);
        }
        if (!e.code().equals("rate_limited")) {
            mark(p, "failed", e.code());
        }
        return e;
    }

    /**
     * Adds what the service spoke to this month's count (keeping only this and the last month), and to its own counts.
     */
    private void count(TtsProvider p, String type, long chars) {
        if (!p.needsKey()) {
            return;
        }
        long now = System.currentTimeMillis();
        String m = UsagePolicy.month(now);
        String last = UsagePolicy.monthBefore(m);
        settings.change(conf -> {
            p.count(conf, chars, now);
            ObjectNode tts = VoiceSettings.tts(conf);
            ObjectNode used = tts.get("used") instanceof ObjectNode o ? o : tts.putObject("used");
            ObjectNode sv = used.get(p.id()) instanceof ObjectNode o ? o : used.putObject(p.id());
            sv.retain(m, last);
            ObjectNode mo = sv.get(m) instanceof ObjectNode o ? o : sv.putObject(m);
            mo.put(type, mo.path(type).asLong(0) + chars);
            return true;
        });
    }

    private static String creditText(TtsProvider p) {
        return p.onceCredit()
                ? p.name() + "'s credit is used up, so the next voice speaks. Add credit on " + p.name()
                + " and press Check."
                : p.name() + "'s free characters are used up for now, so the next voice speaks until they come back, "
                        + "or press Check.";
    }

    /**
     * A voice service did not accept the key (401/403): the service's own words, and where to fix it. ElevenLabs
     * answers 401
     * both for a key without a permission and for a free plan turned off ("unusual activity"), so those get their own
     * words.
     */
    public static AiError keyError(String name, AiError e) {
        String said = String.valueOf(e.said() == null ? "" : e.said());
        String low = said.toLowerCase(Locale.ROOT);
        String msg;
        if (low.contains("missing_permissions") || low.contains("missing the permission")) {
            msg = name + " says the key is missing a permission: " + Upstream.clip(said, 200) + " Make a new key in "
                    + name
                    + " with the restrictions off (or with Text to Speech, Voices and User allowed), then Replace it "
                    + "here.";
        } else if (low.contains("unusual activity") || low.contains("free tier usage disabled")) {
            msg = name + " has turned off its free plan for this account: " + Upstream.clip(said, 200)
                    + " Only a paid plan unlocks it, so use another voice.";
        } else {
            msg = name + " did not accept the key (" + e.http() + ")"
                    + (said.isBlank() ? "" : ": " + Upstream.clip(said, 200))
                    + ". Check it in Settings › Voice.";
        }
        return new AiError("bad_key", msg, 502, e.http(), null);
    }

    private static String clip(String s, int n) {
        return s.length() > n ? s.substring(0, n) : s;
    }
}
