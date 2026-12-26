package com.rehearse.ai;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.ApiException;
import com.rehearse.Env;
import com.rehearse.Json;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * The optional voice service (VOICE-03, docs/api/08-voice.md): Google Cloud, Azure, Sarvam AI or Deepgram (VOICE-13).
 * Deepgram uses the mic's Deepgram key (stt.services.deepgram.key, VOICE-12): one key for both, never kept under "tts".
 * The key lives in config.json (mode 600) under "tts", next to the AI keys, and never goes back to
 * the page (SEC-05). The page only sees the services, the voice list and the audio.
 *
 * The service addresses are fixed. Tests (and only tests) can point one at a local fake service with
 * the environment variable REHEARSE_TTS_BASE_{GOOGLE|AZURE|SARVAM|DEEPGRAM}.
 */
public final class Tts {

    /** One service the user can choose. */
    public record Service(String id, String name, boolean needsRegion, String defaultVoice, String keyUrl) {
    }

    public static final List<Service> SERVICES = List.of(
            new Service("google", "Google Cloud Text-to-Speech", false, "en-IN-Neural2-A", "https://console.cloud.google.com/apis/credentials"),
            new Service("azure", "Microsoft Azure Speech", true, "en-IN-NeerjaNeural", "https://portal.azure.com/"),
            new Service("sarvam", "Sarvam AI", false, "shubh", "https://dashboard.sarvam.ai/"),
            new Service("deepgram", "Deepgram", false, "aura-2-pandora-en", "https://console.deepgram.com/"));

    /**
     * Deepgram's Aura-2 English voices (developers.deepgram.com/docs/tts-models, read on 2026-12-26): id, accent, gender.
     * None is Indian; British and Australian come first. Deepgram has no Hindi voice.
     */
    static final List<String[]> DEEPGRAM_VOICES = List.of(
            new String[]{"pandora", "en-GB", "female"}, new String[]{"draco", "en-GB", "male"},
            new String[]{"theia", "en-AU", "female"}, new String[]{"hyperion", "en-AU", "male"},
            new String[]{"amalthea", "en-PH", "female"},
            new String[]{"andromeda", "en-US", "female"}, new String[]{"apollo", "en-US", "male"}, new String[]{"arcas", "en-US", "male"},
            new String[]{"aries", "en-US", "male"}, new String[]{"asteria", "en-US", "female"}, new String[]{"athena", "en-US", "female"},
            new String[]{"atlas", "en-US", "male"}, new String[]{"aurora", "en-US", "female"}, new String[]{"callista", "en-US", "female"},
            new String[]{"cora", "en-US", "female"}, new String[]{"cordelia", "en-US", "female"}, new String[]{"delia", "en-US", "female"},
            new String[]{"electra", "en-US", "female"}, new String[]{"harmonia", "en-US", "female"}, new String[]{"helena", "en-US", "female"},
            new String[]{"hera", "en-US", "female"}, new String[]{"hermes", "en-US", "male"}, new String[]{"iris", "en-US", "female"},
            new String[]{"janus", "en-US", "female"}, new String[]{"juno", "en-US", "female"}, new String[]{"jupiter", "en-US", "male"},
            new String[]{"luna", "en-US", "female"}, new String[]{"mars", "en-US", "male"}, new String[]{"minerva", "en-US", "female"},
            new String[]{"neptune", "en-US", "male"}, new String[]{"odysseus", "en-US", "male"}, new String[]{"ophelia", "en-US", "female"},
            new String[]{"orion", "en-US", "male"}, new String[]{"orpheus", "en-US", "male"}, new String[]{"phoebe", "en-US", "female"},
            new String[]{"pluto", "en-US", "male"}, new String[]{"saturn", "en-US", "male"}, new String[]{"selene", "en-US", "female"},
            new String[]{"thalia", "en-US", "female"}, new String[]{"vesta", "en-US", "female"}, new String[]{"zeus", "en-US", "male"});

    /** Aura-2, pay as you go (deepgram.com/pricing, 2026-12-26). */
    static final double DEEPGRAM_USD_PER_1000 = 0.030;

    static boolean deepgramVoice(String id) {
        for (String[] v : DEEPGRAM_VOICES) {
            if (("aura-2-" + v[0] + "-en").equals(id)) {
                return true;
            }
        }
        return false;
    }

    static final int MAX_TEXT = 1000;
    static final int MAX_AUDIO = 8 * 1024 * 1024;
    private static final Pattern REGION = Pattern.compile("^[a-z0-9]{2,30}$");
    private static final Pattern VOICE = Pattern.compile("^[A-Za-z0-9._:-]{1,100}$");
    private static final Pattern LANG = Pattern.compile("^(en-IN|hi-IN)$");

    /** Sarvam has no voice list to ask for, so these are the documented bulbul:v3 speakers (Sarvam does not say which is male or female). */
    static final String SARVAM_MODEL = "bulbul:v3";
    private static final List<String> SARVAM_VOICES = List.of(
            "shubh", "aditya", "ritu", "priya", "neha", "rahul", "pooja", "rohan",
            "simran", "kavya", "amit", "dev", "ishita", "shreya", "ratan", "varun",
            "manan", "sumit", "roopa", "kabir", "aayan", "ashutosh", "advait", "anand",
            "tanya", "tarun", "sunny", "mani", "gokul", "vijay", "shruti", "suhani",
            "mohit", "kavitha", "rehan", "soham", "rupali");

    /** Google's voice types by name part (VOICE-07), as in en-IN-Wavenet-A; anything else (Gemini-TTS…) is "other". */
    private static final Pattern GOOGLE_TYPE = Pattern.compile("^[a-z]{2}-[A-Z]{2}-(Standard|Wavenet|Neural2|Chirp3-HD|Chirp-HD|Studio|Polyglot)-");

    /** The voice type that sets the free amount: a Google type, "neural" for Azure, "all" for Sarvam. */
    static String type(String service, String voice) {
        if (service.equals("google")) {
            Matcher m = GOOGLE_TYPE.matcher(voice == null ? "" : voice);
            if (!m.find()) {
                return "other";
            }
            String t = m.group(1).toLowerCase(java.util.Locale.ROOT);
            return t.startsWith("chirp") ? "chirp" : t;
        }
        return service.equals("azure") ? "neural" : "all";
    }

    /**
     * Free characters a month (VOICE-07), from the services' pricing pages of 2026-12-23, or null when not known.
     * A Google type with no free amount (Gemini-TTS) is 0, so it never speaks.
     */
    static Long free(String service, String type) {
        return switch (service) {
            case "google" -> switch (type) {
                case "standard", "wavenet" -> 4_000_000L;
                case "neural2", "chirp", "studio", "polyglot" -> 1_000_000L;
                default -> 0L;
            };
            case "azure" -> 500_000L;
            default -> null;
        };
    }

    /**
     * Sarvam AI gives ₹100 of credit once, on sign-up (not each month; it never expires and all its APIs share it),
     * and bulbul:v3 costs ₹3 per 1,000 characters (sarvam.ai/api-pricing, read on 2026-12-24). So the app counts
     * every character spoken with the saved key and stops at 90% of about 33,333.
     */
    static final long SARVAM_CREDIT_INR = 100;
    static final long SARVAM_INR_PER_1000 = 3;
    static final long SARVAM_CREDIT_CHARS = SARVAM_CREDIT_INR * 1000 / SARVAM_INR_PER_1000;

    /** Characters spoken with Sarvam AI's saved key since it was saved (before 2026-12-24: the monthly counts). */
    static long sarvamSpent(ObjectNode conf) {
        JsonNode sc = conf.path("tts").path("services").path("sarvam");
        if (sc.has("spent")) {
            return sc.path("spent").asLong(0);
        }
        long sum = 0;
        for (JsonNode month : conf.path("tts").path("used").path("sarvam")) {
            for (JsonNode n : month) {
                sum += n.asLong(0);
            }
        }
        return sum;
    }

    /** The service stops at 90% of the free amount, so a late count never turns into a bill. */
    static long stopAt(long free) {
        return free * 9 / 10;
    }

    static String month(long now) {
        return java.time.YearMonth.from(java.time.Instant.ofEpochMilli(now).atZone(java.time.ZoneOffset.UTC)).toString();
    }

    static long nextMonth(long now) {
        return java.time.YearMonth.from(java.time.Instant.ofEpochMilli(now).atZone(java.time.ZoneOffset.UTC)).plusMonths(1)
                .atDay(1).atStartOfDay(java.time.ZoneOffset.UTC).toInstant().toEpochMilli();
    }

    private static long used(ObjectNode conf, String service, String month, String type) {
        return conf.path("tts").path("used").path(service).path(month).path(type).asLong(0);
    }

    /** Adds what the service spoke to this month's count; keeps only this and the last month. */
    private void count(String service, String type, long chars) {
        long now = System.currentTimeMillis();
        String m = month(now);
        String last = month(java.time.YearMonth.parse(m).atDay(1).minusDays(1).atStartOfDay(java.time.ZoneOffset.UTC).toInstant().toEpochMilli());
        synchronized (config) {
            ObjectNode conf = config.read();
            ObjectNode tts = conf.get("tts") instanceof ObjectNode o ? o : conf.putObject("tts");
            ObjectNode used = tts.get("used") instanceof ObjectNode o ? o : tts.putObject("used");
            ObjectNode sv = used.get(service) instanceof ObjectNode o ? o : used.putObject(service);
            long sarvamBefore = service.equals("sarvam") ? sarvamSpent(conf) : 0;
            sv.retain(m, last);
            ObjectNode mo = sv.get(m) instanceof ObjectNode o ? o : sv.putObject(m);
            mo.put(type, mo.path(type).asLong(0) + chars);
            if (service.equals("sarvam")) {
                ObjectNode services = tts.get("services") instanceof ObjectNode o ? o : tts.putObject("services");
                ObjectNode sc = services.get("sarvam") instanceof ObjectNode o ? o : services.putObject("sarvam");
                sc.put("spent", sarvamBefore + chars);
            }
            if (service.equals("deepgram")) {
                // every character since the key was saved: the voice's share of Deepgram's one credit (VOICE-13)
                ObjectNode services = tts.get("services") instanceof ObjectNode o ? o : tts.putObject("services");
                ObjectNode sc = services.get("deepgram") instanceof ObjectNode o ? o : services.putObject("deepgram");
                sc.put("spent", sc.path("spent").asLong(0) + chars);
            }
            config.write(conf);
        }
    }

    /** The audio: its bytes and content type. */
    public record Audio(byte[] bytes, String contentType) {
    }

    private final Config config;
    private final Upstream upstream;
    private final Env env;

    public Tts(Config config, Upstream upstream, Env env) {
        this.config = config;
        this.upstream = upstream;
        this.env = env;
    }

    static Service find(String id) {
        for (Service s : SERVICES) {
            if (s.id().equals(id)) {
                return s;
            }
        }
        return null;
    }

    private static Service known(String id) {
        Service s = find(id);
        if (s == null) {
            throw ApiException.badRequest("Unknown voice service.");
        }
        return s;
    }

    private static ObjectNode saved(ObjectNode conf, String id) {
        ObjectNode sc = conf.path("tts").path("services").get(id) instanceof ObjectNode o ? o : Json.MAPPER.createObjectNode();
        if (id.equals("deepgram")) {
            // the mic's key and credit state (VOICE-12, VOICE-13)
            sc = sc.deepCopy();
            JsonNode mic = conf.path("stt").path("services").path("deepgram");
            sc.put("key", mic.path("key").asText(""));
            sc.remove("creditGone");
            if (mic.path("creditGone").asBoolean(false)) {
                sc.put("creditGone", true);
            }
        }
        return sc;
    }

    /** Saves a service's settings under "tts"; Deepgram's key and credit state stay with the mic's settings. */
    private static void keep(ObjectNode services, String id, ObjectNode sc) {
        if (id.equals("deepgram")) {
            sc.remove(List.of("key", "creditGone"));
        }
        services.set(id, sc);
    }

    /** The mic's Deepgram settings, made when missing. */
    private static ObjectNode micDeepgram(ObjectNode conf) {
        ObjectNode stt = conf.get("stt") instanceof ObjectNode o ? o : conf.putObject("stt");
        ObjectNode services = stt.get("services") instanceof ObjectNode o ? o : stt.putObject("services");
        return services.get("deepgram") instanceof ObjectNode o ? o : services.putObject("deepgram");
    }

    private static boolean ready(Service s, ObjectNode sc) {
        return !sc.path("key").asText("").isEmpty() && (!s.needsRegion() || !sc.path("region").asText("").isEmpty());
    }

    // ---------- order and checks (VOICE-08, decided on 2026-12-24: set up like the AIs) ----------

    /** "browser" stands for the browser's own voice in the order; services below it never speak. */
    public static final String BROWSER = "browser";

    /** The saved order of the three services and the browser voice; without one, the old "selected" first. */
    static List<String> order(ObjectNode conf) {
        List<String> out = new ArrayList<>();
        for (JsonNode n : conf.path("tts").path("order")) {
            String id = n.asText("");
            if ((id.equals(BROWSER) || find(id) != null) && !out.contains(id)) {
                out.add(id);
            }
        }
        if (out.isEmpty()) {
            String sel = conf.path("tts").path("selected").asText("");
            if (find(sel) != null) {
                out.add(sel);
            }
        }
        if (!out.contains(BROWSER)) {
            out.add(out.isEmpty() ? 0 : out.size(), BROWSER);
        }
        for (Service s : SERVICES) {
            if (!out.contains(s.id())) {
                out.add(s.id());
            }
        }
        return out;
    }

    /** What the last check or line found: ok, bad_key, failed, or not_checked (a new key is not checked yet). */
    static String checkState(ObjectNode sc) {
        String st = sc.path("checked").path("state").asText("");
        return st.isEmpty() ? "not_checked" : st;
    }

    /** As above, but a failed check made with an older model of the service (Sarvam's bulbul:v2) is not counted. */
    static String checkState(String serviceId, ObjectNode sc) {
        String st = checkState(sc);
        if (st.equals("failed") && !sc.path("checked").path("engine").asText("").equals(engine(serviceId))) {
            return "not_checked";
        }
        return st;
    }

    /** The model a service speaks with, kept with each check so a model change shows as not checked. */
    static String engine(String serviceId) {
        return serviceId.equals("sarvam") ? SARVAM_MODEL : serviceId;
    }

    /** The service that speaks first: the first one above the browser voice that has a key and a key that works. */
    static Service first(ObjectNode conf) {
        for (String id : order(conf)) {
            if (id.equals(BROWSER)) {
                return null;
            }
            Service s = find(id);
            ObjectNode sc = saved(conf, id);
            if (ready(s, sc) && !checkState(sc).equals("bad_key")) {
                return s;
            }
        }
        return null;
    }

    /** Sarvam AI answered 402: its credit is empty until the user adds some or saves another account's key. */
    private void clearCreditGone() {
        synchronized (config) {
            ObjectNode conf = config.read();
            JsonNode sc = conf.path("tts").path("services").path("sarvam");
            if (sc instanceof ObjectNode o && o.has("creditGone")) {
                o.remove("creditGone");
                config.write(conf);
            }
        }
    }

    private void creditGone() {
        synchronized (config) {
            ObjectNode conf = config.read();
            ObjectNode tts = conf.get("tts") instanceof ObjectNode o ? o : conf.putObject("tts");
            ObjectNode services = tts.get("services") instanceof ObjectNode o ? o : tts.putObject("services");
            ObjectNode sc = services.get("sarvam") instanceof ObjectNode o ? o : services.putObject("sarvam");
            sc.put("creditGone", true);
            config.write(conf);
        }
    }

    private void mark(String serviceId, String state, String code) {
        synchronized (config) {
            ObjectNode conf = config.read();
            ObjectNode tts = conf.get("tts") instanceof ObjectNode o ? o : conf.putObject("tts");
            ObjectNode services = tts.get("services") instanceof ObjectNode o ? o : tts.putObject("services");
            ObjectNode sc = saved(conf, serviceId).deepCopy();
            if (sc.path("key").asText("").isEmpty() || state.equals(checkState(serviceId, sc))) {
                return;
            }
            ObjectNode c = sc.putObject("checked");
            c.put("state", state);
            c.put("engine", engine(serviceId));
            if (code == null) {
                c.putNull("code");
            } else {
                c.put("code", code);
            }
            c.put("at", System.currentTimeMillis());
            keep(services, serviceId, sc);
            config.write(conf);
        }
    }

    /** POST /api/tts/check/{service}: one short line with this service: {state, message?}. A few characters are counted. */
    public ObjectNode check(String serviceId) {
        Service s = known(serviceId);
        ObjectNode out = Json.MAPPER.createObjectNode();
        ObjectNode body = Json.MAPPER.createObjectNode();
        body.put("text", "Hello.");
        body.put("service", s.id());
        if (s.id().equals("sarvam")) {
            clearCreditGone(); // the user may have added credit on Sarvam AI; a 402 sets it again
        }
        try {
            speak(body);
            out.put("state", "ok");
        } catch (AiError e) {
            out.put("state", e.code().equals("bad_key") ? "bad_key" : e.code().equals("rate_limited") ? "ok" : "failed");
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
        ObjectNode conf = config.read();
        ObjectNode out = Json.MAPPER.createObjectNode();
        ArrayNode list = out.putArray("services");
        for (Service s : SERVICES) {
            ObjectNode sc = saved(conf, s.id());
            ObjectNode v = list.addObject();
            v.put("id", s.id());
            v.put("name", s.name());
            v.put("hasKey", !sc.path("key").asText("").isEmpty());
            v.put("region", sc.path("region").asText(""));
            v.put("needsRegion", s.needsRegion());
            String voice = voiceOf(s, sc);
            v.put("voice", voice);
            v.put("ready", ready(s, sc));
            v.put("check", checkState(s.id(), sc));
            v.put("keyUrl", s.keyUrl());
            String t = type(s.id(), voice);
            String m = month(System.currentTimeMillis());
            ObjectNode u = v.putObject("usage");
            u.put("month", m);
            u.put("type", t);
            u.put("chars", used(conf, s.id(), m, t));
            Long f = free(s.id(), t);
            if (s.id().equals("sarvam")) {
                // a one-time credit, not a monthly free amount
                u.put("period", "once");
                u.put("chars", sarvamSpent(conf));
                u.put("free", SARVAM_CREDIT_CHARS);
                u.put("stopAt", stopAt(SARVAM_CREDIT_CHARS));
                u.put("creditInr", SARVAM_CREDIT_INR);
                u.put("inrPer1000", SARVAM_INR_PER_1000);
                u.put("creditGone", sc.path("creditGone").asBoolean(false));
            } else if (f == null) {
                u.putNull("free");
                u.putNull("stopAt");
                if (s.id().equals("deepgram")) {
                    u.put("creditGone", sc.path("creditGone").asBoolean(false));
                    u.put("spent", sc.path("spent").asLong(0));
                    u.put("usdPer1000", DEEPGRAM_USD_PER_1000);
                }
            } else {
                u.put("period", "month");
                u.put("free", f);
                u.put("stopAt", stopAt(f));
            }
        }
        ArrayNode ord = out.putArray("order");
        order(conf).forEach(ord::add);
        Service chosen = first(conf);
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
        Service s = known(body.path("service").asText(null));
        synchronized (config) {
            ObjectNode conf = config.read();
            ObjectNode tts = conf.get("tts") instanceof ObjectNode o ? o : conf.putObject("tts");
            ObjectNode services = tts.get("services") instanceof ObjectNode o ? o : tts.putObject("services");
            ObjectNode sc = saved(conf, s.id()).deepCopy();
            JsonNode key = body.get("key");
            if (key != null && key.isTextual() && !key.asText().isBlank()) {
                String k = clip(key.asText().strip(), 1000);
                if (!k.equals(sc.path("key").asText(""))) {
                    sc.remove("checked"); // a new key is not checked yet
                    if (s.id().equals("sarvam")) {
                        // a new key is most likely a new account with its own ₹100 of credit
                        sc.put("spent", 0);
                        sc.remove("creditGone");
                    }
                }
                sc.put("key", k);
            }
            JsonNode region = body.get("region");
            if (region != null && region.isTextual() && !region.asText().isBlank()) {
                String r = region.asText().strip().toLowerCase(java.util.Locale.ROOT);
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
            if (s.needsRegion() && sc.path("region").asText("").isEmpty() && body.path("select").asBoolean(false)) {
                throw ApiException.badRequest("Azure needs a region, such as centralindia.");
            }
            JsonNode select = body.get("select");
            if (select != null && select.isBoolean()) {
                List<String> ord = order(conf);
                if (select.asBoolean()) {
                    if (!ready(s, sc)) {
                        throw ApiException.badRequest("Add the key first.");
                    }
                    tts.put("selected", s.id());
                    ord.remove(s.id());
                    ord.add(0, s.id());
                } else {
                    tts.putNull("selected");
                    ord.remove(BROWSER);
                    ord.add(0, BROWSER);
                }
                ArrayNode a = tts.putArray("order");
                ord.forEach(a::add);
            }
            if (s.id().equals("deepgram")) {
                String k = sc.path("key").asText("");
                ObjectNode mic = micDeepgram(conf);
                if (!k.isEmpty() && !k.equals(mic.path("key").asText(""))) {
                    // a new key: as POST /api/stt/config does, the mic's check and count start again
                    mic.remove(List.of("checked", "creditGone", "balance"));
                    mic.put("seconds", 0);
                    mic.put("key", k);
                    sc.put("spent", 0);
                }
            }
            keep(services, s.id(), sc);
            config.write(conf);
        }
    }

    /** The order alone: {"order": ["sarvam", "browser", "google", "azure"]}; unknown names are refused. */
    private void saveOrder(ArrayNode wanted) {
        List<String> ord = new ArrayList<>();
        for (JsonNode n : wanted) {
            String id = n.asText("");
            if (!id.equals(BROWSER) && find(id) == null) {
                throw ApiException.badRequest("Unknown voice service in the order.");
            }
            if (!ord.contains(id)) {
                ord.add(id);
            }
        }
        synchronized (config) {
            ObjectNode conf = config.read();
            ObjectNode tts = conf.get("tts") instanceof ObjectNode o ? o : conf.putObject("tts");
            for (String id : order(conf)) {
                if (!ord.contains(id)) {
                    ord.add(id);
                }
            }
            ArrayNode a = tts.putArray("order");
            ord.forEach(a::add);
            Service f = null;
            for (String id : ord) {
                if (id.equals(BROWSER)) {
                    break;
                }
                if (ready(find(id), saved(conf, id))) {
                    f = find(id);
                    break;
                }
            }
            if (f == null) {
                tts.putNull("selected");
            } else {
                tts.put("selected", f.id());
            }
            config.write(conf);
        }
    }

    // ---------- voices ----------

    /** GET /api/tts/voices: {"voices": [...]}. Throws when the service cannot be asked (the page shows {"error"}). */
    public ObjectNode voices(String serviceId) {
        Service s = known(serviceId);
        ObjectNode sc = saved(config.read(), s.id());
        if (!ready(s, sc)) {
            throw ApiException.badRequest("Add the key first.");
        }
        String key = sc.path("key").asText();
        List<Map<String, String>> voices = new ArrayList<>();
        switch (s.id()) {
            case "google" -> {
                for (String lang : List.of("en-IN", "hi-IN")) {
                    JsonNode j = upstream.getJson(base(s, sc) + "/v1/voices?languageCode=" + lang, Map.of("X-Goog-Api-Key", key), s.name());
                    for (JsonNode v : j.path("voices")) {
                        String id = v.path("name").asText("");
                        // only the types with a free amount; never Gemini-TTS (VOICE-07)
                        if (!id.isEmpty() && free("google", type("google", id)) > 0) {
                            voices.add(voice(id, id.replaceFirst("^[a-z]{2}-[A-Z]{2}-", ""), lang, v.path("ssmlGender").asText("")));
                        }
                    }
                }
            }
            case "azure" -> {
                JsonNode j = upstream.getJson(base(s, sc) + "/cognitiveservices/voices/list",
                        Map.of("Ocp-Apim-Subscription-Key", key), s.name());
                for (JsonNode v : j) {
                    String lang = v.path("Locale").asText("");
                    String id = v.path("ShortName").asText("");
                    if ((lang.equals("en-IN") || lang.equals("hi-IN")) && !id.isEmpty()) {
                        String name = v.path("LocalName").asText(v.path("DisplayName").asText(id));
                        voices.add(voice(id, name, lang, v.path("Gender").asText("")));
                    }
                }
            }
            case "deepgram" -> {
                for (String[] v : DEEPGRAM_VOICES) {
                    String name = Character.toUpperCase(v[0].charAt(0)) + v[0].substring(1);
                    voices.add(voice("aura-2-" + v[0] + "-en", name, v[1], v[2]));
                }
            }
            default -> {
                for (String v : SARVAM_VOICES) {
                    voices.add(voice(v, Character.toUpperCase(v.charAt(0)) + v.substring(1), "en-IN", ""));
                }
            }
        }
        ObjectNode out = Json.MAPPER.createObjectNode();
        ArrayNode list = out.putArray("voices");
        for (Map<String, String> v : voices) {
            ObjectNode o = Json.MAPPER.valueToTree(v);
            String t = type(s.id(), v.get("id"));
            o.put("type", t);
            Long f = free(s.id(), t);
            if (f == null) {
                o.putNull("free");
            } else {
                o.put("free", f);
            }
            list.add(o);
        }
        return out;
    }

    private static Map<String, String> voice(String id, String name, String lang, String gender) {
        Map<String, String> v = new LinkedHashMap<>();
        v.put("id", id);
        v.put("name", name);
        v.put("lang", lang);
        v.put("gender", gender.toLowerCase(java.util.Locale.ROOT));
        return v;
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
        ObjectNode conf = config.read();
        String only = body.path("service").asText("");
        if (!only.isEmpty()) {
            Service s = find(only);
            if (s == null || !ready(s, saved(conf, only))) {
                throw new AiError("setup", "This voice service has no key yet.", 400);
            }
            return speakWith(s, conf, text, lang, rate);
        }
        // VOICE-08: the services above the browser voice, in order; when one fails, the next one speaks
        AiError last = null;
        for (String id : order(conf)) {
            if (id.equals(BROWSER)) {
                break;
            }
            Service s = find(id);
            ObjectNode sc = saved(conf, id);
            if (!ready(s, sc) || checkState(sc).equals("bad_key")) {
                continue;
            }
            try {
                return speakWith(s, conf, text, lang, rate);
            } catch (AiError e) {
                last = e;
            }
        }
        if (last != null) {
            throw last;
        }
        throw new AiError("setup", "No voice service is above the browser voice, or none has a key.", 400);
    }

    /** The saved voice, or the service's default when none is saved or the saved one is gone (Sarvam's bulbul:v2 speakers). */
    static String voiceOf(Service s, ObjectNode sc) {
        String voice = sc.path("voice").asText("");
        if (voice.isEmpty() || (s.id().equals("sarvam") && !SARVAM_VOICES.contains(voice)) || (s.id().equals("deepgram") && !deepgramVoice(voice))) {
            return s.defaultVoice();
        }
        return voice;
    }

    private Audio speakWith(Service s, ObjectNode conf, String text, String lang, double rate) {
        ObjectNode sc = saved(conf, s.id());
        String voice = voiceOf(s, sc);
        String key = sc.path("key").asText();
        // VOICE-07: never past 90% of the month's free amount
        String type = type(s.id(), voice);
        Long free = free(s.id(), type);
        long now = System.currentTimeMillis();
        if (s.id().equals("sarvam")) {
            if (sc.path("creditGone").asBoolean(false)) {
                throw new AiError("rate_limited", "Sarvam AI's credit is used up, so the browser voice speaks."
                        + " Add credit on Sarvam AI and press Check, or save another account's key.", 429, 402, "free_limit");
            }
            if (sarvamSpent(conf) + text.length() > stopAt(SARVAM_CREDIT_CHARS)) {
                throw new AiError("rate_limited", "90% of Sarvam AI's free credit is used (the app's count), so the browser voice speaks,"
                        + " and it never costs money. Save another account's key to use Sarvam AI again.", 429, 0, "free_limit");
            }
        } else if (s.id().equals("deepgram")) {
            if (sc.path("creditGone").asBoolean(false)) {
                throw new AiError("rate_limited", "Deepgram's credit is used up, so the next voice speaks. Add credit on Deepgram and press Check.",
                        429, 402, "free_limit");
            }
            if (!lang.startsWith("en")) {
                throw new AiError("setup", "Deepgram has no Hindi voice, so the next voice speaks this line.", 400);
            }
        } else if (free != null && used(conf, s.id(), month(now), type) + text.length() > stopAt(free)) {
            throw (AiError) new AiError("rate_limited", free == 0
                    ? "This voice has no free amount, so the browser voice speaks. Pick another voice."
                    : "This month's free characters of " + s.name() + " are nearly used, so the browser voice speaks until next month.",
                    429, 0, "free_limit").with("retryAt", nextMonth(now));
        }
        try {
            Audio a = switch (s.id()) {
                case "google" -> google(s, sc, key, voice, lang, text, rate);
                case "azure" -> azure(s, sc, key, voice, lang, text, rate);
                case "deepgram" -> deepgram(s, sc, key, voice, text, rate);
                default -> sarvam(s, sc, key, voice, lang, text, rate);
            };
            count(s.id(), type, text.length());
            mark(s.id(), "ok", null);
            return a;
        } catch (IOException e) {
            mark(s.id(), "failed", "upstream_error");
            throw new AiError("upstream_error", s.name() + " sent a reply that could not be read.");
        } catch (AiError e) {
            // Google answers a wrong key with 400 "API key not valid"
            if (!e.code().equals("bad_key") && String.valueOf(e.getMessage()).matches("(?is).*api.?key.*(not valid|invalid).*")) {
                mark(s.id(), "bad_key", "bad_key");
                throw new AiError("bad_key", s.name() + " did not accept the key. Check it in Settings › Voice.", 502);
            }
            if (s.id().equals("deepgram") && e.http() == 402) {
                // the project's credit is empty: the mic stops asking too, until a check or a new key (VOICE-12)
                synchronized (config) {
                    ObjectNode c2 = config.read();
                    micDeepgram(c2).put("creditGone", true);
                    config.write(c2);
                }
                throw new AiError("rate_limited", "Deepgram's credit is used up, so the next voice speaks. Add credit on Deepgram and press Check.",
                        429, 402, "free_limit");
            }
            if (s.id().equals("sarvam") && e.http() == 402) {
                // 402 Payment Required: the account's credit is empty, and no retry clears it
                creditGone();
                throw new AiError("rate_limited", "Sarvam AI's credit is used up, so the browser voice speaks."
                        + " Add credit on Sarvam AI and press Check, or save another account's key.", 429, 402, "free_limit");
            }
            if (e.code().equals("bad_key")) {
                mark(s.id(), "bad_key", "bad_key");
                throw new AiError("bad_key", s.name() + " did not accept the key. Check it in Settings › Voice.", 502);
            } else if (!e.code().equals("rate_limited")) {
                mark(s.id(), "failed", e.code());
            }
            throw e;
        }
    }

    private Audio google(Service s, ObjectNode sc, String key, String voice, String lang, String text, double rate) throws IOException {
        // The voice name starts with its language, such as en-IN-Neural2-A; the language must match it.
        String voiceLang = voice.matches("^[a-z]{2}-[A-Z]{2}-.*") ? voice.substring(0, 5) : lang;
        ObjectNode req = Json.MAPPER.createObjectNode();
        req.putObject("input").put("text", text);
        req.putObject("voice").put("languageCode", voiceLang).put("name", voice);
        req.putObject("audioConfig").put("audioEncoding", "MP3").put("speakingRate", rate);
        JsonNode j = postJson(s, base(s, sc) + "/v1/text:synthesize", req, Map.of("X-Goog-Api-Key", key));
        return new Audio(decode(s, j.path("audioContent").asText("")), "audio/mpeg");
    }

    private Audio azure(Service s, ObjectNode sc, String key, String voice, String lang, String text, double rate) {
        String voiceLang = voice.matches("^[a-z]{2}-[A-Z]{2}-.*") ? voice.substring(0, 5) : lang;
        int percent = (int) Math.round((rate - 1.0) * 100);
        String ssml = "<speak version='1.0' xml:lang='" + voiceLang + "' xmlns='http://www.w3.org/2001/10/synthesis'>"
                + "<voice name='" + voice + "'><prosody rate='" + (percent >= 0 ? "+" : "") + percent + "%'>" + xml(text)
                + "</prosody></voice></speak>";
        Map<String, String> h = new LinkedHashMap<>();
        h.put("Ocp-Apim-Subscription-Key", key);
        h.put("Content-Type", "application/ssml+xml");
        h.put("X-Microsoft-OutputFormat", "audio-24khz-48kbitrate-mono-mp3");
        h.put("User-Agent", "rehearse");
        try (Upstream.Stream r = upstream.send(base(s, sc) + "/cognitiveservices/v1", ssml.getBytes(StandardCharsets.UTF_8), h, s.name(),
                null, Duration.ofSeconds(30))) {
            return new Audio(nonEmpty(s, r.readBytes(MAX_AUDIO)), "audio/mpeg");
        }
    }

    private Audio sarvam(Service s, ObjectNode sc, String key, String voice, String lang, String text, double rate) throws IOException {
        ObjectNode req = Json.MAPPER.createObjectNode();
        req.put("text", text);
        req.put("language_code", lang);
        req.put("speaker", voice);
        req.put("pace", rate);
        req.put("model", SARVAM_MODEL);
        JsonNode j = postJson(s, base(s, sc) + "/text-to-speech", req, Map.of("api-subscription-key", key));
        return new Audio(decode(s, j.path("audios").path(0).asText("")), "audio/wav");
    }

    /** Deepgram Aura-2 (POST /v1/speak): MP3; speed only when the pace is not 1.0 (VOICE-13). */
    private Audio deepgram(Service s, ObjectNode sc, String key, String voice, String text, double rate) throws IOException {
        ObjectNode req = Json.MAPPER.createObjectNode();
        req.put("text", text);
        String url = base(s, sc) + "/v1/speak?model=" + voice + "&encoding=mp3" + (Math.abs(rate - 1.0) > 0.01 ? "&speed=" + rate : "");
        Map<String, String> h = new LinkedHashMap<>();
        h.put("Authorization", "Token " + key);
        h.put("Content-Type", "application/json");
        try (Upstream.Stream r = upstream.send(url, Json.MAPPER.writeValueAsBytes(req), h, s.name(), null, Duration.ofSeconds(30))) {
            return new Audio(nonEmpty(s, r.readBytes(MAX_AUDIO)), "audio/mpeg");
        }
    }

    private JsonNode postJson(Service s, String url, ObjectNode body, Map<String, String> auth) throws IOException {
        Map<String, String> h = new LinkedHashMap<>(auth);
        h.put("Content-Type", "application/json");
        try (Upstream.Stream r = upstream.send(url, Json.MAPPER.writeValueAsBytes(body), h, s.name(), null, Duration.ofSeconds(30))) {
            return Json.MAPPER.readTree(r.readBytes(MAX_AUDIO * 2));
        }
    }

    private static byte[] decode(Service s, String b64) {
        try {
            return nonEmpty(s, Base64.getDecoder().decode(b64));
        } catch (IllegalArgumentException e) {
            throw new AiError("upstream_error", s.name() + " sent audio that could not be read.");
        }
    }

    private static byte[] nonEmpty(Service s, byte[] audio) {
        if (audio.length == 0) {
            throw new AiError("upstream_error", s.name() + " sent no audio.");
        }
        return audio;
    }

    private String base(Service s, ObjectNode sc) {
        String over = env.get("REHEARSE_TTS_BASE_" + s.id().toUpperCase(java.util.Locale.ROOT));
        if (over != null && !over.isBlank()) {
            return over.replaceAll("/+$", "");
        }
        return switch (s.id()) {
            case "google" -> "https://texttospeech.googleapis.com";
            case "azure" -> "https://" + sc.path("region").asText() + ".tts.speech.microsoft.com";
            case "deepgram" -> "https://api.deepgram.com";
            default -> "https://api.sarvam.ai";
        };
    }

    private static String xml(String t) {
        return t.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;").replace("'", "&apos;");
    }

    private static String clip(String s, int n) {
        return s.length() > n ? s.substring(0, n) : s;
    }
}
