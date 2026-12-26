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
            new Service("deepgram", "Deepgram", false, "aura-2-pandora-en", "https://console.deepgram.com/"),
            // VOICE-14 (2026-12-26): no default voice is known for these two, so the first of their list is used and saved
            new Service("cartesia", "Cartesia", false, "", "https://play.cartesia.ai/keys"),
            new Service("elevenlabs", "ElevenLabs", false, "", "https://elevenlabs.io/app/settings/api-keys"),
            new Service("smallest", "Smallest.ai", false, "meher", "https://smallest.ai/"),
            new Service("speechmatics", "Speechmatics", false, "sarah", "https://portal.speechmatics.com/settings/api-keys"),
            new Service("gemini", "Gemini", false, "Kore", "https://aistudio.google.com/apikey"),
            new Service("gnani", "Gnani", false, "Shivani", "https://app.gnani.ai/voice"),
            new Service("vartaloop", "Vartaloop", false, "saanvi", "https://tts.vartaloop.ai/"));

    /**
     * Gemini 3.8 Flash TTS (ai.google.dev/gemini-api/docs/speech-generation, read on 2026-12-26): free of charge on the
     * free tier, with no published daily limit, so the app only counts. Its 30 prebuilt voices: id, style, gender.
     */
    static final String GEMINI_MODEL = "gemini-3.8-flash-tts";
    /** Its free tier's requests a day (one per line), from Google's 429 reply of 2026-12-26; the day ends at midnight Pacific time. */
    static final int GEMINI_LINES_PER_DAY = 10;
    static final java.time.ZoneId PACIFIC = java.time.ZoneId.of("America/Los_Angeles");

    static String pacificDay(long now) {
        return java.time.Instant.ofEpochMilli(now).atZone(PACIFIC).toLocalDate().toString();
    }

    /** How long a service that reported a limit without saying until when is left alone. */
    static final long LIMIT_PAUSE_MS = 60 * 60 * 1000L;

    /** A limit the service reported (429) is still running: the app asks it again only after this time (VOICE-08). */
    static boolean limited(ObjectNode sc, long now) {
        return sc.path("limitedUntil").asLong(0) > now;
    }
    static final List<String[]> GEMINI_VOICES = List.of(
            new String[]{"Kore", "Firm", "female"}, new String[]{"Charon", "Informative", "male"}, new String[]{"Aoede", "Breezy", "female"},
            new String[]{"Puck", "Upbeat", "male"}, new String[]{"Zephyr", "Bright", "female"}, new String[]{"Fenrir", "Excitable", "male"},
            new String[]{"Leda", "Youthful", "female"}, new String[]{"Orus", "Firm", "male"}, new String[]{"Callirrhoe", "Easy-going", "female"},
            new String[]{"Autonoe", "Bright", "female"}, new String[]{"Enceladus", "Breathy", "male"}, new String[]{"Iapetus", "Clear", "male"},
            new String[]{"Umbriel", "Easy-going", "male"}, new String[]{"Algieba", "Smooth", "male"}, new String[]{"Despina", "Smooth", "female"},
            new String[]{"Erinome", "Clear", "female"}, new String[]{"Algenib", "Gravelly", "male"}, new String[]{"Rasalgethi", "Informative", "male"},
            new String[]{"Laomedeia", "Upbeat", "female"}, new String[]{"Achernar", "Soft", "female"}, new String[]{"Alnilam", "Firm", "male"},
            new String[]{"Schedar", "Even", "male"}, new String[]{"Gacrux", "Mature", "female"}, new String[]{"Pulcherrima", "Forward", "female"},
            new String[]{"Achird", "Friendly", "male"}, new String[]{"Zubenelgenubi", "Casual", "male"}, new String[]{"Vindemiatrix", "Gentle", "female"},
            new String[]{"Sadachbia", "Lively", "male"}, new String[]{"Sadaltager", "Knowledgeable", "male"}, new String[]{"Sulafat", "Warm", "female"});

    /**
     * Gnani's Timbre v3.0 voices (docs.gnani.ai, read on 2026-12-26; it has no voice list to ask for): each speaks Indian
     * English and Hindi. ₹5,000 of credit once at sign-up, ₹18 per 10,000 characters.
     */
    static final String GNANI_MODEL = "timbre-v3.0";
    static final List<String[]> GNANI_VOICES = List.of(
            new String[]{"Shivani", "female"}, new String[]{"Anitasingh", "female"}, new String[]{"Chetana", "female"}, new String[]{"Kalpana", "female"},
            new String[]{"Lakshmi", "female"}, new String[]{"Lakshmidevi", "female"}, new String[]{"Neelam", "female"}, new String[]{"Priyasharm", "female"},
            new String[]{"Rajni", "female"}, new String[]{"Rekha", "female"}, new String[]{"Riyaa", "female"}, new String[]{"Shruthi", "female"},
            new String[]{"Sneha", "female"}, new String[]{"Sohini", "female"}, new String[]{"Sunaina", "female"}, new String[]{"Swathi", "female"},
            new String[]{"Tarika", "female"}, new String[]{"Vasudha", "female"},
            new String[]{"Arko", "male"}, new String[]{"Avinash", "male"}, new String[]{"Devansh", "male"}, new String[]{"Harshad", "male"},
            new String[]{"Mahendra", "male"}, new String[]{"Manjunath", "male"}, new String[]{"Nitin", "male"}, new String[]{"Prakash", "male"},
            new String[]{"Rahulmehta", "male"}, new String[]{"Rajeev", "male"}, new String[]{"Rakesh", "male"}, new String[]{"Santosh", "male"},
            new String[]{"Shubham", "male"}, new String[]{"Vikramdasu", "male"}, new String[]{"Vinod", "male"}, new String[]{"Yashraj", "male"});
    static final long GNANI_CREDIT_INR = 5000;
    static final double GNANI_INR_PER_1000 = 1.8;
    static final long GNANI_CREDIT_CHARS = Math.round(GNANI_CREDIT_INR / GNANI_INR_PER_1000 * 1000);

    /** Vartaloop (vartaloop.ai, read on 2026-12-26): prepaid, 10 paise per 1,000 characters plus GST; the exact balance from GET /v1/balance. */
    static final double VARTALOOP_INR_PER_1000 = 0.1;

    /**
     * Speechmatics' preview voices (docs.speechmatics.com/text-to-speech/quickstart, read on 2026-12-26): id, accent, gender.
     * English only, no speed setting. Its $100 sign-up credit (shared with its speech-to-text) at $0.011 per 1,000 characters.
     */
    static final List<String[]> SPEECHMATICS_VOICES = List.of(
            new String[]{"sarah", "en-GB", "female"}, new String[]{"theo", "en-GB", "male"},
            new String[]{"megan", "en-US", "female"}, new String[]{"jack", "en-US", "male"});
    static final long SPEECHMATICS_CREDIT_USD = 100;
    static final double SPEECHMATICS_USD_PER_1000 = 0.011;
    static final long SPEECHMATICS_CREDIT_CHARS = Math.round(SPEECHMATICS_CREDIT_USD / SPEECHMATICS_USD_PER_1000 * 1000);

    /** Cartesia's API version (docs.cartesia.ai, read on 2026-12-26) and the models of VOICE-14. */
    static final String CARTESIA_VERSION = "2026-08-14";
    static final String CARTESIA_MODEL = "sonic-3.6";
    static final String ELEVENLABS_MODEL = "eleven_flash_v2_5";
    static final String SMALLEST_MODEL = "lightning_v3.1_pro";
    /** Smallest.ai has no free plan: Lightning v3.1 Pro costs about $0.0195 per 1,000 characters (smallest.ai/pricing, 2026-12-26). */
    static final double SMALLEST_USD_PER_1000 = 0.0195;

    /** When each voice's free amount comes back (AI-42, VOICE-08): day, month, once or paid. */
    static String limitEvery(String id) {
        return switch (id) {
            case "gemini" -> "day";
            case "google", "azure", "cartesia", "elevenlabs" -> "month";
            case "smallest", "vartaloop" -> "paid";
            default -> "once";   // sarvam, deepgram, speechmatics, gnani
        };
    }

    /** The services whose credit can run out until a check, a new key or their next month (VOICE-07, VOICE-14). */
    static boolean creditService(String id) {
        return List.of("cartesia", "elevenlabs", "smallest", "speechmatics", "gnani", "vartaloop").contains(id);
    }

    /** The credit services whose credit never comes back by itself (paid, prepaid or once): only a check or a new key clears it. */
    static boolean onceCredit(String id) {
        return List.of("smallest", "speechmatics", "gnani", "vartaloop").contains(id);
    }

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
            case "cartesia" -> 20_000L;     // its Free plan: 20,000 credits a month, one per character, no overage
            case "elevenlabs" -> 10_000L;   // its Free plan, until the app has read the exact limit from ElevenLabs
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
            if (service.equals("gemini")) {
                // VOICE-14: lines today, against its 10 requests a day
                ObjectNode services = tts.get("services") instanceof ObjectNode o ? o : tts.putObject("services");
                ObjectNode sc = services.get(service) instanceof ObjectNode o ? o : services.putObject(service);
                String day = pacificDay(now);
                ObjectNode d = sc.get("day") instanceof ObjectNode o && day.equals(o.path("date").asText()) ? o : sc.putObject("day").put("date", day).put("lines", 0);
                d.put("lines", d.path("lines").asInt(0) + 1);
            }
            if (service.equals("deepgram") || service.equals("speechmatics") || service.equals("gnani")) {
                // every character since the key was saved: Deepgram's share of its one credit (VOICE-13), Speechmatics' credit (VOICE-14)
                ObjectNode services = tts.get("services") instanceof ObjectNode o ? o : tts.putObject("services");
                ObjectNode sc = services.get(service) instanceof ObjectNode o ? o : services.putObject(service);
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
        if (id.equals("gemini") && sc.path("key").asText("").isEmpty()) {
            // VOICE-14: the Gemini key of Settings › AI, unless a key is saved for the voice
            String ai = conf.path("providers").path("gemini").path("key").asText("");
            if (!ai.isEmpty()) {
                sc = sc.deepCopy();
                sc.put("key", ai);
                sc.put("fromAi", true);
            }
        }
        return sc;
    }

    /** Saves a service's settings under "tts"; Deepgram's key and credit state stay with the mic's settings. */
    private static void keep(ObjectNode services, String id, ObjectNode sc) {
        if (id.equals("deepgram")) {
            sc.remove(List.of("key", "creditGone"));
        }
        if (sc.path("fromAi").asBoolean(false)) {
            sc.remove(List.of("key", "fromAi")); // the AI's key stays with the AI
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
            if (ready(s, sc) && !checkState(sc).equals("bad_key") && !limited(sc, System.currentTimeMillis())) {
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

    /** True while check() speaks its test line: check reads the balance itself, so no second read runs in the background. */
    private static final ThreadLocal<Boolean> CHECKING = ThreadLocal.withInitial(() -> false);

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
        if (creditService(s.id())) {
            setCreditGone(s.id(), false);
        }
        setLimited(s.id(), 0);
        try {
            CHECKING.set(true);
            try {
                speak(body);
            } finally {
                CHECKING.set(false);
            }
            out.put("state", "ok");
            if (s.id().equals("elevenlabs")) {
                readElevenBalance(s, saved(config.read(), s.id()).path("key").asText(""));
            }
            if (s.id().equals("vartaloop")) {
                readVartaloopBalance(s, saved(config.read(), s.id()).path("key").asText(""));
            }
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
            v.put("limitEvery", limitEvery(s.id()));
            if (limited(sc, System.currentTimeMillis())) {
                v.put("limitedUntil", sc.path("limitedUntil").asLong());
            }
            if (s.id().equals("gemini")) {
                v.put("fromAi", sc.path("fromAi").asBoolean(false));
            }
            String t = type(s.id(), voice);
            String m = month(System.currentTimeMillis());
            ObjectNode u = v.putObject("usage");
            u.put("month", m);
            u.put("type", t);
            u.put("chars", used(conf, s.id(), m, t));
            Long f = free(s.id(), t);
            if (s.id().equals("speechmatics")) {
                // VOICE-14: $100 of credit once, shared with its speech-to-text; the app counts every character since the key was saved
                u.put("period", "once");
                u.put("chars", sc.path("spent").asLong(0));
                u.put("free", SPEECHMATICS_CREDIT_CHARS);
                u.put("stopAt", stopAt(SPEECHMATICS_CREDIT_CHARS));
                u.put("creditUsd", SPEECHMATICS_CREDIT_USD);
                u.put("usdPer1000", SPEECHMATICS_USD_PER_1000);
                u.put("creditGone", creditGone(sc, System.currentTimeMillis()));
            } else if (s.id().equals("gemini")) {
                // VOICE-14: 10 lines a day on the free tier
                u.put("period", "day");
                u.putNull("free");
                u.putNull("stopAt");
                u.put("perDay", GEMINI_LINES_PER_DAY);
                JsonNode d = sc.path("day");
                u.put("linesToday", d.path("date").asText("").equals(pacificDay(System.currentTimeMillis())) ? d.path("lines").asInt(0) : 0);
            } else if (s.id().equals("gnani")) {
                // VOICE-14: ₹5,000 of credit once; the app counts every character since the key was saved
                u.put("period", "once");
                u.put("chars", sc.path("spent").asLong(0));
                u.put("free", GNANI_CREDIT_CHARS);
                u.put("stopAt", stopAt(GNANI_CREDIT_CHARS));
                u.put("creditInr", GNANI_CREDIT_INR);
                u.put("inrPer1000", GNANI_INR_PER_1000);
                u.put("creditGone", creditGone(sc, System.currentTimeMillis()));
            } else if (s.id().equals("vartaloop")) {
                // VOICE-14: prepaid; the exact balance from Vartaloop when it could be read
                u.put("period", "prepaid");
                u.put("free", 0);
                u.putNull("stopAt");
                u.put("inrPer1000", VARTALOOP_INR_PER_1000);
                if (sc.path("balance").has("chars")) {
                    u.put("balanceChars", sc.path("balance").path("chars").asLong(0));
                    u.put("balanceAt", sc.path("balance").path("at").asLong(0));
                }
                u.put("creditGone", creditGone(sc, System.currentTimeMillis()));
            } else if (s.id().equals("smallest")) {
                // VOICE-14: no free plan; it costs money from the first line, and the app does not stop it
                u.put("period", "paid");
                u.put("free", 0);
                u.putNull("stopAt");
                u.put("usdPer1000", SMALLEST_USD_PER_1000);
                u.put("creditGone", creditGone(sc, System.currentTimeMillis()));
            } else if (s.id().equals("elevenlabs") && sc.path("balance").has("limit")) {
                // the exact count, limit and reset day from ElevenLabs
                JsonNode b = sc.path("balance");
                u.put("period", "month");
                u.put("chars", b.path("used").asLong(0));
                u.put("free", b.path("limit").asLong(0));
                u.put("stopAt", stopAt(b.path("limit").asLong(0)));
                u.put("resetAt", b.path("resetAt").asLong(0));
                u.put("exact", true);
                u.put("creditGone", creditGone(sc, System.currentTimeMillis()));
            } else if (s.id().equals("sarvam")) {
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
                if (creditService(s.id())) {
                    u.put("creditGone", creditGone(sc, System.currentTimeMillis()));
                }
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
                    sc.remove(List.of("checked", "fromAi")); // a new key is not checked yet; Gemini's own key is kept for the voice
                    sc.remove(List.of("balance", "creditGone", "creditUntil")); // another account: its own count and credit
                    if (s.id().equals("speechmatics") || s.id().equals("gnani")) {
                        sc.put("spent", 0);
                    }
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
        try {
            return voiceList(s, sc, sc.path("key").asText());
        } catch (AiError e) {
            throw e.code().equals("bad_key") ? keyError(s, e) : e;
        }
    }

    private ObjectNode voiceList(Service s, ObjectNode sc, String key) {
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
            case "cartesia" -> voices.addAll(cartesiaVoices(s, sc, key));
            case "speechmatics" -> {
                for (String[] v : SPEECHMATICS_VOICES) {
                    voices.add(voice(v[0], Character.toUpperCase(v[0].charAt(0)) + v[0].substring(1), v[1], v[2]));
                }
            }
            case "elevenlabs" -> voices.addAll(elevenVoices(s, sc, key));
            case "gemini" -> {
                for (String[] v : GEMINI_VOICES) {
                    voices.add(voice(v[0], v[0] + " (" + v[1] + ")", "en-IN", v[2]));
                }
            }
            case "gnani" -> {
                for (String[] v : GNANI_VOICES) {
                    voices.add(voice(v[0], v[0], "en-IN", v[1]));
                }
            }
            case "vartaloop" -> {
                JsonNode j = upstream.getJson(base(s, sc) + "/v1/voices", Map.of("x-api-key", key), s.name());
                List<Map<String, String>> mixed = new ArrayList<>(), english = new ArrayList<>();
                for (JsonNode v : j.path("voices")) {
                    String id = v.path("name").asText("");
                    String lang = v.path("language").asText("");
                    if (id.isEmpty() || !VOICE.matcher(id).matches() || !lang.contains("en-IN")) {
                        continue;   // only the voices that speak Indian English
                    }
                    String name = Character.toUpperCase(id.charAt(0)) + id.substring(1);
                    boolean hinglish = lang.contains("hi-IN");
                    (hinglish ? mixed : english).add(voice(id, name + (hinglish ? " (Hinglish)" : ""), "en-IN", v.path("gender").asText("")));
                }
                voices.addAll(mixed);
                voices.addAll(english);
            }
            case "smallest" -> {
                JsonNode j = upstream.getJson(base(s, sc) + "/waves/v1/lightning-v3.1-pro/get_voices", bearer(key), s.name());
                for (JsonNode v : j.path("voices")) {
                    String id = v.path("voiceId").asText("");
                    // only the Indian voices: they speak English with an Indian accent and Hindi
                    if (!id.isEmpty() && v.path("tags").path("accent").asText("").equalsIgnoreCase("indian")) {
                        voices.add(voice(id, v.path("displayName").asText(id), "en-IN", v.path("tags").path("gender").asText("")));
                    }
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

    /** Cartesia's voices with an Indian English or Hindi accent (pages of 100, at most 5 a language). */
    private List<Map<String, String>> cartesiaVoices(Service s, ObjectNode sc, String key) {
        Map<String, Map<String, String>> out = new LinkedHashMap<>();
        Map<String, String> h = cartesiaHeaders(key);
        for (String lang : List.of("en_IN", "hi")) {
            String after = "";
            for (int page = 0; page < 5; page++) {
                JsonNode j = upstream.getJson(base(s, sc) + "/voices?limit=100&language=" + lang
                        + (after.isEmpty() ? "" : "&starting_after=" + java.net.URLEncoder.encode(after, StandardCharsets.UTF_8)), h, s.name());
                for (JsonNode v : j.path("data")) {
                    String id = v.path("id").asText("");
                    String where = "";
                    for (JsonNode a : v.path("accents")) {
                        String loc = a.path("locale").asText("").replace('_', '-');
                        if (loc.equalsIgnoreCase("en-IN") || (where.isEmpty() && loc.equalsIgnoreCase("hi-IN"))) {
                            where = loc.equalsIgnoreCase("en-IN") ? "en-IN" : "hi-IN";
                        }
                    }
                    if (where.isEmpty() && v.path("language").asText("").equals("hi")) {
                        where = "hi-IN";
                    }
                    if (!id.isEmpty() && !where.isEmpty() && !out.containsKey(id) && !v.path("status").asText("active").equals("archived")) {
                        String g = v.path("gender").asText("");
                        out.put(id, voice(id, v.path("name").asText(id), where, g.equals("feminine") ? "female" : g.equals("masculine") ? "male" : ""));
                    }
                }
                after = j.path("has_more").asBoolean(false) ? j.path("next_page").asText("") : "";
                if (after.isEmpty()) {
                    break;
                }
            }
        }
        List<Map<String, String>> list = new ArrayList<>(out.values());
        list.sort(java.util.Comparator.comparing(v -> v.get("lang").equals("en-IN") ? 0 : 1));
        return list;
    }

    /** ElevenLabs' voices this key may use (its default voices on Free), Indian accent first, then British. */
    private List<Map<String, String>> elevenVoices(Service s, ObjectNode sc, String key) {
        List<Map<String, String>> out = new ArrayList<>();
        String token = "";
        for (int page = 0; page < 3; page++) {
            JsonNode j = upstream.getJson(base(s, sc) + "/v2/voices?page_size=100"
                    + (token.isEmpty() ? "" : "&next_page_token=" + java.net.URLEncoder.encode(token, StandardCharsets.UTF_8)), Map.of("xi-api-key", key), s.name());
            for (JsonNode v : j.path("voices")) {
                String id = v.path("voice_id").asText("");
                if (id.isEmpty()) {
                    continue;
                }
                String accent = v.path("labels").path("accent").asText("").toLowerCase(java.util.Locale.ROOT);
                String lang = accent.contains("indian") ? "en-IN" : accent.contains("british") ? "en-GB" : accent.contains("australian") ? "en-AU"
                        : accent.contains("american") ? "en-US" : "";
                out.add(voice(id, v.path("name").asText(id), lang, v.path("labels").path("gender").asText("")));
            }
            token = j.path("has_more").asBoolean(false) ? j.path("next_page_token").asText("") : "";
            if (token.isEmpty()) {
                break;
            }
        }
        List<String> rank = List.of("en-IN", "en-GB", "en-AU", "en-US");
        out.sort(java.util.Comparator.comparing(v -> rank.indexOf(v.get("lang")) < 0 ? 9 : rank.indexOf(v.get("lang"))));
        return out;
    }

    private static Map<String, String> bearer(String key) {
        Map<String, String> h = new LinkedHashMap<>();
        h.put("Authorization", "Bearer " + key);
        return h;
    }

    private static Map<String, String> cartesiaHeaders(String key) {
        Map<String, String> h = bearer(key);
        h.put("Cartesia-Version", CARTESIA_VERSION);
        return h;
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
            if (!ready(s, sc) || checkState(sc).equals("bad_key") || limited(sc, System.currentTimeMillis())) {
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
        if (voice.isEmpty() || (s.id().equals("sarvam") && !SARVAM_VOICES.contains(voice)) || (s.id().equals("deepgram") && !deepgramVoice(voice))
                || (s.id().equals("speechmatics") && SPEECHMATICS_VOICES.stream().noneMatch(v -> v[0].equals(voice)))
                || (s.id().equals("gemini") && GEMINI_VOICES.stream().noneMatch(v -> v[0].equals(voice)))
                || (s.id().equals("gnani") && GNANI_VOICES.stream().noneMatch(v -> v[0].equals(voice)))) {
            return s.defaultVoice();
        }
        return voice;
    }

    private Audio speakWith(Service s, ObjectNode conf, String text, String lang, double rate) {
        ObjectNode sc = saved(conf, s.id());
        if (!CHECKING.get() && limited(sc, System.currentTimeMillis())) {
            throw (AiError) new AiError("rate_limited", s.name() + "'s limit is reached, so the next voice speaks until it opens again.", 429, 0, "free_limit")
                    .with("retryAt", sc.path("limitedUntil").asLong());
        }
        String voice = voiceOf(s, sc);
        if (voice.isEmpty()) {
            try {
                voice = firstVoice(s);   // VOICE-14: no default voice is known, so the first of the list is used and saved
            } catch (AiError e) {
                mark(s.id(), e.code().equals("bad_key") ? "bad_key" : "failed", e.code());
                throw e;
            }
        }
        if (s.id().equals("speechmatics")) {
            if (!lang.startsWith("en")) {
                throw new AiError("setup", "Speechmatics has no Hindi voice, so the next voice speaks this line.", 400);
            }
            if (sc.path("spent").asLong(0) + text.length() > stopAt(SPEECHMATICS_CREDIT_CHARS)) {
                throw new AiError("rate_limited", "90% of Speechmatics' free credit is used (the app's count), so the next voice speaks."
                        + " Save another account's key to use it again.", 429, 0, "free_limit");
            }
        }
        if (s.id().equals("gnani") && sc.path("spent").asLong(0) + text.length() > stopAt(GNANI_CREDIT_CHARS)) {
            throw new AiError("rate_limited", "90% of Gnani's free credit is used (the app's count), so the next voice speaks."
                    + " Save another account's key to use it again.", 429, 0, "free_limit");
        }
        if (s.id().equals("vartaloop") && sc.path("balance").has("chars") && sc.path("balance").path("chars").asLong(0) < text.length()) {
            throw new AiError("rate_limited", "Vartaloop's balance is used up, so the next voice speaks. Add credit on Vartaloop and press Check.",
                    429, 0, "free_limit");
        }
        if (creditService(s.id()) && creditGone(sc, System.currentTimeMillis())) {
            throw new AiError("rate_limited", creditText(s), 429, 402, "free_limit");
        }
        if (s.id().equals("elevenlabs") && sc.path("balance").has("limit") && sc.path("balance").path("resetAt").asLong(0) > System.currentTimeMillis()) {
            // the exact count and limit from ElevenLabs: never past 90% of it
            JsonNode b = sc.path("balance");
            if (b.path("used").asLong(0) + text.length() > stopAt(b.path("limit").asLong(0))) {
                throw (AiError) new AiError("rate_limited", "90% of ElevenLabs' characters for this month are used, so the next voice speaks until "
                        + "it resets.", 429, 0, "free_limit").with("retryAt", b.path("resetAt").asLong());
            }
        }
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
        } else if (free != null && !(s.id().equals("elevenlabs") && sc.path("balance").has("limit"))
                && used(conf, s.id(), month(now), type) + text.length() > stopAt(free)) {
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
                case "cartesia" -> cartesia(s, sc, key, voice, lang, text, rate);
                case "elevenlabs" -> eleven(s, sc, key, voice, lang, text, rate);
                case "smallest" -> smallest(s, sc, key, voice, text, rate);
                case "speechmatics" -> speechmatics(s, sc, key, voice, text);
                case "gemini" -> gemini(s, sc, key, voice, lang, text, rate);
                case "gnani" -> gnani(s, sc, key, voice, lang, text, rate);
                case "vartaloop" -> vartaloop(s, sc, key, voice, text, rate);
                default -> sarvam(s, sc, key, voice, lang, text, rate);
            };
            count(s.id(), type, text.length());
            mark(s.id(), "ok", null);
            if (s.id().equals("elevenlabs") && !CHECKING.get()) {
                String k = key;
                java.util.concurrent.CompletableFuture.runAsync(() -> readElevenBalance(s, k)); // the exact count, after the line
            }
            if (s.id().equals("vartaloop") && !CHECKING.get()) {
                String k = key;
                java.util.concurrent.CompletableFuture.runAsync(() -> readVartaloopBalance(s, k));
            }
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
            if (creditService(s.id())) {
                String said = String.valueOf(e.said()) + " " + e.getMessage();
                if (e.http() == 402 || said.matches("(?is).*(quota_exceeded|insufficient quota|out of credits|credits exhausted|recharge).*")) {
                    setCreditGone(s.id(), true);
                    throw new AiError("rate_limited", creditText(s), 429, 402, "free_limit");
                }
                if (said.matches("(?is).*(unusual activity|free tier usage disabled|not available for your plan|usage limit reached).*")) {
                    mark(s.id(), "failed", "plan");
                    throw new AiError("upstream_error", s.name() + " says: " + Upstream.clip(String.valueOf(e.said()), 200), 502);
                }
            }
            if (s.id().equals("sarvam") && e.http() == 402) {
                // 402 Payment Required: the account's credit is empty, and no retry clears it
                creditGone();
                throw new AiError("rate_limited", "Sarvam AI's credit is used up, so the browser voice speaks."
                        + " Add credit on Sarvam AI and press Check, or save another account's key.", 429, 402, "free_limit");
            }
            if (e.code().equals("rate_limited") && e.http() == 429) {
                // VOICE-08: left alone until the time it gave, so every line does not ask again
                Object at = e.body().get("retryAt");
                long until = at instanceof Number n && n.longValue() > System.currentTimeMillis() ? n.longValue() : System.currentTimeMillis() + LIMIT_PAUSE_MS;
                setLimited(s.id(), until);
                throw (AiError) new AiError("rate_limited", s.name() + " says its limit is reached, so the next voice speaks until it opens again.", 429, 429,
                        "free_limit").with("retryAt", until);
            }
            if (e.code().equals("bad_key")) {
                mark(s.id(), "bad_key", "bad_key");
                throw keyError(s, e);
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

    /** Cartesia Sonic (POST /tts/bytes): MP3; English or Hindi; speed 0.6–1.5 (VOICE-14). */
    private Audio cartesia(Service s, ObjectNode sc, String key, String voice, String lang, String text, double rate) throws IOException {
        ObjectNode req = Json.MAPPER.createObjectNode();
        req.put("model_id", CARTESIA_MODEL);
        req.put("transcript", text);
        req.putObject("voice").put("id", voice);
        req.putObject("output_format").put("container", "mp3").put("sample_rate", 44100).put("bit_rate", 128000);
        req.put("language", lang.startsWith("hi") ? "hi" : "en");
        req.putObject("generation_config").put("speed", Math.max(0.6, Math.min(1.5, rate)));
        Map<String, String> h = cartesiaHeaders(key);
        h.put("Content-Type", "application/json");
        try (Upstream.Stream r = upstream.send(base(s, sc) + "/tts/bytes", Json.MAPPER.writeValueAsBytes(req), h, s.name(), null, Duration.ofSeconds(30))) {
            return new Audio(nonEmpty(s, r.readBytes(MAX_AUDIO)), "audio/mpeg");
        }
    }

    /** ElevenLabs Flash v2.5 (POST /v1/text-to-speech/{voice}): MP3; English or Hindi; speed 0.7–1.2 (VOICE-14). */
    private Audio eleven(Service s, ObjectNode sc, String key, String voice, String lang, String text, double rate) throws IOException {
        ObjectNode req = Json.MAPPER.createObjectNode();
        req.put("text", text);
        req.put("model_id", ELEVENLABS_MODEL);
        req.put("language_code", lang.startsWith("hi") ? "hi" : "en");
        req.putObject("voice_settings").put("speed", Math.max(0.7, Math.min(1.2, rate)));
        Map<String, String> h = new LinkedHashMap<>();
        h.put("xi-api-key", key);
        h.put("Content-Type", "application/json");
        String url = base(s, sc) + "/v1/text-to-speech/" + java.net.URLEncoder.encode(voice, StandardCharsets.UTF_8) + "?output_format=mp3_44100_128";
        try (Upstream.Stream r = upstream.send(url, Json.MAPPER.writeValueAsBytes(req), h, s.name(), null, Duration.ofSeconds(30))) {
            return new Audio(nonEmpty(s, r.readBytes(MAX_AUDIO)), "audio/mpeg");
        }
    }

    /** Smallest.ai Lightning v3.1 Pro (POST /waves/v1/tts): MP3; "hi" is Indian English and Hindi; speed 0.5–2 (VOICE-14). */
    private Audio smallest(Service s, ObjectNode sc, String key, String voice, String text, double rate) throws IOException {
        ObjectNode req = Json.MAPPER.createObjectNode();
        req.put("text", text);
        req.put("voice_id", voice);
        req.put("model", SMALLEST_MODEL);
        req.put("sample_rate", 24000);
        req.put("speed", Math.max(0.5, Math.min(2.0, rate)));
        req.put("language", "hi");
        req.put("output_format", "mp3");
        Map<String, String> h = bearer(key);
        h.put("Content-Type", "application/json");
        h.put("Accept", "audio/mpeg");
        try (Upstream.Stream r = upstream.send(base(s, sc) + "/waves/v1/tts", Json.MAPPER.writeValueAsBytes(req), h, s.name(), null, Duration.ofSeconds(30))) {
            return new Audio(nonEmpty(s, r.readBytes(MAX_AUDIO)), "audio/mpeg");
        }
    }

    /** Speechmatics' preview (POST /generate/{voice}): WAV 16 kHz; no speed setting (VOICE-14). */
    private Audio speechmatics(Service s, ObjectNode sc, String key, String voice, String text) throws IOException {
        ObjectNode req = Json.MAPPER.createObjectNode();
        req.put("text", text);
        Map<String, String> h = bearer(key);
        h.put("Content-Type", "application/json");
        String url = base(s, sc) + "/generate/" + voice + "?output_format=wav_16000";
        try (Upstream.Stream r = upstream.send(url, Json.MAPPER.writeValueAsBytes(req), h, s.name(), null, Duration.ofSeconds(30))) {
            return new Audio(nonEmpty(s, r.readBytes(MAX_AUDIO)), "audio/wav");
        }
    }

    /**
     * Gemini 3.8 Flash TTS (POST /v1beta/interactions): base64 audio in the model's output, WAV 24 kHz by default
     * (raw 16-bit PCM is wrapped as WAV). It finds English or Hindi by itself; the pace goes in the style (VOICE-14).
     */
    private Audio gemini(Service s, ObjectNode sc, String key, String voice, String lang, String text, double rate) throws IOException {
        ObjectNode req = Json.MAPPER.createObjectNode();
        req.put("model", GEMINI_MODEL);
        ObjectNode part = req.putArray("input").addObject().put("type", "user_input").putArray("content").addObject();
        part.put("type", "text").put("text", text);
        String pace = rate < 0.95 ? " a little slowly" : rate > 1.05 ? " a little quickly" : "";
        part.putArray("annotations").addObject().put("type", "speech_metadata")
                .put("style", "a calm, clear job interviewer" + (lang.startsWith("hi") ? ", in Hindi" : ", with an Indian English accent") + ", speaking" + pace);
        req.putObject("response_format").put("type", "audio");
        req.putObject("generation_config").putArray("speech_config").addObject().put("voice", voice);
        Map<String, String> h = new LinkedHashMap<>();
        h.put("x-goog-api-key", key);
        h.put("Content-Type", "application/json");
        JsonNode j;
        try (Upstream.Stream r = upstream.send(base(s, sc) + "/v1beta/interactions", Json.MAPPER.writeValueAsBytes(req), h, s.name(), null,
                Duration.ofSeconds(60))) {
            j = Json.MAPPER.readTree(r.readBytes(MAX_AUDIO * 2));
        }
        String b64 = "", mime = "";
        for (JsonNode step : j.path("steps")) {
            for (JsonNode c : step.path("content")) {
                if (c.path("type").asText("").equals("audio") && !c.path("data").asText("").isEmpty()) {
                    b64 = c.path("data").asText();
                    mime = c.path("mime_type").asText(c.path("mimeType").asText(""));
                }
            }
        }
        byte[] audio = decode(s, b64);
        if (startsWith(audio, "RIFF")) {
            return new Audio(audio, "audio/wav");
        }
        if (mime.contains("mpeg") || mime.contains("mp3") || startsWith(audio, "ID3")) {
            return new Audio(audio, "audio/mpeg");
        }
        return new Audio(wav(audio, 24000), "audio/wav");   // raw PCM, 16-bit mono
    }

    /** Gnani Timbre v3.0 (POST /api/v1/tts/inference): MP3; speed only 0.8, 1.0 or 1.2, sent only when not 1.0 (VOICE-14). */
    private Audio gnani(Service s, ObjectNode sc, String key, String voice, String lang, String text, double rate) throws IOException {
        ObjectNode req = Json.MAPPER.createObjectNode();
        req.put("text", text);
        req.put("voice", voice);
        req.put("model", GNANI_MODEL);
        req.put("language", lang);
        double speed = rate < 0.9 ? 0.8 : rate > 1.1 ? 1.2 : 1.0;
        if (speed != 1.0) {
            req.put("speed", speed);
        }
        req.putObject("audio_config").put("sample_rate", 24000).put("container", "mp3").put("bitrate", "128k");
        Map<String, String> h = new LinkedHashMap<>();
        h.put("X-API-Key-ID", key);
        h.put("Content-Type", "application/json");
        try (Upstream.Stream r = upstream.send(base(s, sc) + "/api/v1/tts/inference", Json.MAPPER.writeValueAsBytes(req), h, s.name(), null,
                Duration.ofSeconds(30))) {
            return new Audio(nonEmpty(s, r.readBytes(MAX_AUDIO)), "audio/mpeg");
        }
    }

    /** Vartaloop (POST /v1/tts): WAV 24 kHz; the voice sets the language; speed 0.5–2 (VOICE-14). */
    private Audio vartaloop(Service s, ObjectNode sc, String key, String voice, String text, double rate) throws IOException {
        ObjectNode req = Json.MAPPER.createObjectNode();
        req.put("text", text);
        req.put("voice", voice);
        req.put("format", "wav");
        req.put("sample_rate", 24000);
        req.put("speed", Math.max(0.5, Math.min(2.0, rate)));
        req.put("stream", false);
        Map<String, String> h = new LinkedHashMap<>();
        h.put("x-api-key", key);
        h.put("Content-Type", "application/json");
        try (Upstream.Stream r = upstream.send(base(s, sc) + "/v1/tts", Json.MAPPER.writeValueAsBytes(req), h, s.name(), null, Duration.ofSeconds(30))) {
            return new Audio(nonEmpty(s, r.readBytes(MAX_AUDIO)), "audio/wav");
        }
    }

    /** Vartaloop's exact balance (GET /v1/balance), kept as "balance"; nothing changes when it fails. */
    private void readVartaloopBalance(Service s, String key) {
        try {
            JsonNode j = upstream.getJson(base(s, saved(config.read(), s.id())) + "/v1/balance", Map.of("x-api-key", key), s.name(),
                    Duration.ofSeconds(20));
            if (!j.path("balance_chars").isNumber()) {
                return;
            }
            synchronized (config) {
                ObjectNode conf = config.read();
                ObjectNode tts = conf.get("tts") instanceof ObjectNode o ? o : conf.putObject("tts");
                ObjectNode services = tts.get("services") instanceof ObjectNode o ? o : tts.putObject("services");
                ObjectNode sc = services.get(s.id()) instanceof ObjectNode o ? o : services.putObject(s.id());
                if (!sc.path("key").asText("").equals(key)) {
                    return; // the key changed meanwhile
                }
                ObjectNode b = sc.putObject("balance");
                b.put("chars", j.path("balance_chars").asLong(0));
                b.put("at", System.currentTimeMillis());
                config.write(conf);
            }
        } catch (RuntimeException e) {
            // not this time
        }
    }

    private static boolean startsWith(byte[] a, String magic) {
        if (a.length < magic.length()) {
            return false;
        }
        for (int i = 0; i < magic.length(); i++) {
            if (a[i] != (byte) magic.charAt(i)) {
                return false;
            }
        }
        return true;
    }

    /** Raw 16-bit mono PCM with a WAV header in front. */
    static byte[] wav(byte[] pcm, int rate) {
        java.nio.ByteBuffer b = java.nio.ByteBuffer.allocate(44 + pcm.length).order(java.nio.ByteOrder.LITTLE_ENDIAN);
        b.put("RIFF".getBytes(StandardCharsets.US_ASCII)).putInt(36 + pcm.length).put("WAVE".getBytes(StandardCharsets.US_ASCII));
        b.put("fmt ".getBytes(StandardCharsets.US_ASCII)).putInt(16).putShort((short) 1).putShort((short) 1).putInt(rate).putInt(rate * 2)
                .putShort((short) 2).putShort((short) 16);
        b.put("data".getBytes(StandardCharsets.US_ASCII)).putInt(pcm.length).put(pcm);
        return b.array();
    }

    /** ElevenLabs' exact count, limit and reset day (GET /v1/user/subscription), kept as "balance"; nothing changes when it fails. */
    private void readElevenBalance(Service s, String key) {
        try {
            JsonNode j = upstream.getJson(base(s, saved(config.read(), s.id())) + "/v1/user/subscription", Map.of("xi-api-key", key), s.name(),
                    Duration.ofSeconds(20));
            if (!j.path("character_limit").isNumber()) {
                return;
            }
            synchronized (config) {
                ObjectNode conf = config.read();
                ObjectNode tts = conf.get("tts") instanceof ObjectNode o ? o : conf.putObject("tts");
                ObjectNode services = tts.get("services") instanceof ObjectNode o ? o : tts.putObject("services");
                ObjectNode sc = services.get(s.id()) instanceof ObjectNode o ? o : services.putObject(s.id());
                if (!sc.path("key").asText("").equals(key)) {
                    return; // the key changed meanwhile
                }
                ObjectNode b = sc.putObject("balance");
                b.put("used", j.path("character_count").asLong(0));
                b.put("limit", j.path("character_limit").asLong(0));
                long reset = j.path("next_character_count_reset_unix").asLong(0) * 1000;
                b.put("resetAt", reset > 0 ? reset : nextMonth(System.currentTimeMillis()));
                b.put("at", System.currentTimeMillis());
                config.write(conf);
            }
        } catch (RuntimeException e) {
            // not this time: the app's own count stays
        }
    }

    /**
     * A voice service did not accept the key (401/403): the service's own words, and where to fix it. ElevenLabs answers 401
     * both for a key without a permission and for a free plan turned off ("unusual activity"), so those get their own words.
     */
    static AiError keyError(Service s, AiError e) {
        String said = String.valueOf(e.said() == null ? "" : e.said());
        String low = said.toLowerCase(java.util.Locale.ROOT);
        String msg;
        if (low.contains("missing_permissions") || low.contains("missing the permission")) {
            msg = s.name() + " says the key is missing a permission: " + Upstream.clip(said, 200) + " Make a new key in " + s.name()
                    + " with the restrictions off (or with Text to Speech, Voices and User allowed), then Replace it here.";
        } else if (low.contains("unusual activity") || low.contains("free tier usage disabled")) {
            msg = s.name() + " has turned off its free plan for this account: " + Upstream.clip(said, 200)
                    + " Only a paid plan unlocks it, so use another voice.";
        } else {
            msg = s.name() + " did not accept the key (" + e.http() + ")" + (said.isBlank() ? "" : ": " + Upstream.clip(said, 200))
                    + ". Check it in Settings › Voice.";
        }
        return new AiError("bad_key", msg, 502, e.http(), null);
    }

    /** The first voice of the service's list, saved as its voice. */
    private String firstVoice(Service s) {
        JsonNode list = voices(s.id()).path("voices");
        String id = list.path(0).path("id").asText("");
        if (id.isEmpty()) {
            throw new AiError("setup", s.name() + " sent no voice for this key, so the next voice speaks.", 400);
        }
        synchronized (config) {
            ObjectNode conf = config.read();
            ObjectNode tts = conf.get("tts") instanceof ObjectNode o ? o : conf.putObject("tts");
            ObjectNode services = tts.get("services") instanceof ObjectNode o ? o : tts.putObject("services");
            ObjectNode sc = services.get(s.id()) instanceof ObjectNode o ? o : services.putObject(s.id());
            if (sc.path("voice").asText("").isEmpty()) {
                sc.put("voice", id);
                config.write(conf);
            }
        }
        return id;
    }

    /** A used-up credit stops the service until a check, a new key, or (Cartesia, ElevenLabs) its next month. */
    static boolean creditGone(ObjectNode sc, long now) {
        if (!sc.path("creditGone").asBoolean(false)) {
            return false;
        }
        long until = sc.path("creditUntil").asLong(0);
        return until == 0 || now < until;
    }

    private static String creditText(Service s) {
        return onceCredit(s.id()) ? s.name() + "'s credit is used up, so the next voice speaks. Add credit on " + s.name() + " and press Check."
                : s.name() + "'s free characters are used up for now, so the next voice speaks until they come back, or press Check.";
    }

    /** Sets or clears (0) the time until which a service that reported a limit is left alone (VOICE-08). */
    private void setLimited(String id, long until) {
        synchronized (config) {
            ObjectNode conf = config.read();
            ObjectNode tts = conf.get("tts") instanceof ObjectNode o ? o : conf.putObject("tts");
            ObjectNode services = tts.get("services") instanceof ObjectNode o ? o : tts.putObject("services");
            ObjectNode sc = services.get(id) instanceof ObjectNode o ? o : services.putObject(id);
            if (until <= 0) {
                if (sc.remove("limitedUntil") == null) {
                    return;
                }
            } else {
                sc.put("limitedUntil", until);
            }
            config.write(conf);
        }
    }

    private void setCreditGone(String id, boolean gone) {
        synchronized (config) {
            ObjectNode conf = config.read();
            ObjectNode tts = conf.get("tts") instanceof ObjectNode o ? o : conf.putObject("tts");
            ObjectNode services = tts.get("services") instanceof ObjectNode o ? o : tts.putObject("services");
            ObjectNode sc = services.get(id) instanceof ObjectNode o ? o : services.putObject(id);
            if (!gone) {
                if (!sc.has("creditGone")) {
                    return;
                }
                sc.remove(List.of("creditGone", "creditUntil"));
            } else {
                sc.put("creditGone", true);
                long reset = sc.path("balance").path("resetAt").asLong(0);
                sc.put("creditUntil", onceCredit(id) ? 0 : reset > System.currentTimeMillis() ? reset : nextMonth(System.currentTimeMillis()));
            }
            config.write(conf);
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
            case "cartesia" -> "https://api.cartesia.ai";
            case "elevenlabs" -> "https://api.elevenlabs.io";
            case "smallest" -> "https://api.smallest.ai";
            case "speechmatics" -> "https://preview.tts.speechmatics.com";
            case "gemini" -> "https://generativelanguage.googleapis.com";
            case "gnani" -> "https://api.vachana.ai";
            case "vartaloop" -> "https://api.vartaloop.ai";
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
