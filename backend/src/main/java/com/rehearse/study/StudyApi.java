package com.rehearse.study;

import com.rehearse.api.Activity;
import com.rehearse.api.App;
import com.rehearse.api.Fields;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.ApiException;
import com.rehearse.Json;
import com.rehearse.http.Req;
import com.rehearse.http.Res;
import com.rehearse.http.Router;
import com.rehearse.store.Ids;
import com.rehearse.store.Store;

import java.io.IOException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * The study timer (docs/api/15-study.md, STUDY-01 to STUDY-17). The timer runs in the page, like the
 * interview engine; this class only keeps its files and counts the study minutes into the calendar.
 * It checks the form of what it stores (types and ranges), not the timer's rules.
 */
public final class StudyApi {

    static final String SETUP = "study/setup.json";
    static final String RUN = "study/run.json";
    static final String PLANS = "study/plans";
    /** A day with at least this many study minutes counts as practised (STUDY-15, draft). */
    public static final int STUDY_DAY_MIN = 30;

    static final Set<String> MODES = Set.of("day", "single");
    static final Set<String> STATES = Set.of("waiting", "running", "paused", "interrupt", "done");
    static final Set<String> KINDS = Set.of("s", "b", "gap", "main");
    static final Set<String> EVENTS = Set.of("breakStart", "breakEnd", "done", "day", "warn", "begin", "wake", "paused");
    static final Set<String> TONES = Set.of("gong", "chime", "fanfare", "beeps", "twonote", "rising", "ding");
    static final Pattern HHMM = Pattern.compile("([01][0-9]|2[0-3]):[0-5][0-9]");
    static final Pattern DAY = Pattern.compile("[0-9]{4}-[0-9]{2}-[0-9]{2}");
    static final int MAX_SESSIONS = 12;
    static final int MAX_SUBS = 24;
    static final int MAX_BLOCKS = 400;
    static final int MAX_MISSED = 50;

    private final App app;
    private final Store store;

    public StudyApi(App app) {
        this.app = app;
        this.store = app.store;
    }

    public void register(Router r) {
        r.get("/api/study", this::all);
        r.put("/api/study/setup", this::putSetup);
        r.put("/api/study/run", this::putRun);
        r.delete("/api/study/run", req -> {
            store.writeVoid(() -> store.remove(RUN));
            return Res.empty();
        });
        r.post("/api/study/plans", this::savePlan);
        r.get("/api/study/plans/{id}", req -> Res.ok(Fields.view(mustPlan(req.id("id")))));
        r.delete("/api/study/plans/{id}", this::deletePlan);
        r.put("/api/study/days/{date}", this::putDay);
    }

    private static String planFile(String id) {
        return PLANS + "/" + id + ".json";
    }

    // ---------- GET /api/study ----------

    private Res all(Req req) {
        ObjectNode out = Json.MAPPER.createObjectNode();
        ObjectNode setup = store.read(SETUP);
        ObjectNode run = store.read(RUN);
        out.set("setup", setup == null ? null : Fields.view(setup));
        out.set("run", run == null ? null : Fields.view(run));
        List<ObjectNode> plans = new ArrayList<>(store.readAll(PLANS));
        plans.sort(Comparator.comparing(p -> p.path("name").asText().toLowerCase()));
        ArrayNode list = out.putArray("plans");
        for (ObjectNode p : plans) {
            ObjectNode o = list.addObject();
            o.put("id", p.path("id").asText());
            o.put("name", p.path("name").asText());
            o.put("kind", p.path("plan").path("mode").asText());
            o.put("savedAt", p.path("savedAt").asLong());
        }
        String today = app.today();
        out.put("today", today);
        out.put("studyToday", minutes(Activity.read(store, today)));
        return Res.ok(out);
    }

    // ---------- the setup ----------

    private Res putSetup(Req req) throws IOException {
        ObjectNode body = req.json(64 * 1024);
        checkPlan(Fields.object(body, "plan", true));
        checkSounds(Fields.object(body, "sounds", true));
        ObjectNode doc = Json.MAPPER.createObjectNode();
        doc.set("plan", body.get("plan"));
        doc.set("sounds", body.get("sounds"));
        store.writeVoid(() -> store.put(SETUP, doc));
        return Res.empty();
    }

    /** The plan's form: docs/api/15-study.md, "PUT /api/study/setup". */
    static void checkPlan(ObjectNode plan) {
        Fields.oneOf(plan, "mode", MODES, null);
        String start = Fields.str(plan, "startAt", 5, true);
        if (!start.isEmpty() && !HHMM.matcher(start).matches()) {
            throw Fields.bad("startAt");
        }
        if (!HHMM.matcher(Fields.str(plan, "deadline", 5, true)).matches()) {
            throw Fields.bad("deadline");
        }
        checkSession(Fields.object(plan, "single", true), "single");
        ObjectNode day = Fields.object(plan, "day", true);
        ArrayNode sessions = Fields.array(day, "sessions", MAX_SESSIONS, true);
        if (sessions.isEmpty()) {
            throw Fields.bad("sessions");
        }
        for (JsonNode s : sessions) {
            if (!(s instanceof ObjectNode o)) {
                throw Fields.bad("sessions");
            }
            checkSession(o, "sessions");
        }
        ArrayNode gaps = Fields.array(day, "gaps", MAX_SESSIONS, true);
        if (gaps.size() > sessions.size() - 1) {
            throw Fields.bad("gaps");
        }
        for (JsonNode g : gaps) {
            if (!(g instanceof ObjectNode o)) {
                throw Fields.bad("gaps");
            }
            Fields.integer(o, "m", 0, 300, true);
            Fields.bool(o, "wait", null);
        }
    }

    private static void checkSession(ObjectNode s, String name) {
        try {
            Fields.integer(s, "total", 5, 720, true);
            ArrayNode subs = Fields.array(s, "subs", MAX_SUBS, true);
            if (subs.isEmpty()) {
                throw Fields.bad("subs");
            }
            for (JsonNode sub : subs) {
                if (!sub.isArray() || sub.size() != 2 || !whole(sub.get(0), 1, 240) || !whole(sub.get(1), 0, 60)) {
                    throw Fields.bad("subs");
                }
            }
        } catch (ApiException e) {
            throw Fields.bad(name);
        }
    }

    private static boolean whole(JsonNode v, long min, long max) {
        return v != null && v.isIntegralNumber() && v.asLong() >= min && v.asLong() <= max;
    }

    static void checkSounds(ObjectNode sounds) {
        Fields.number(sounds, "vol", 0, 1, true);
        ObjectNode events = Fields.object(sounds, "events", true);
        for (Map.Entry<String, JsonNode> e : events.properties()) {
            if (!EVENTS.contains(e.getKey()) || !(e.getValue() instanceof ObjectNode o)) {
                throw Fields.bad("events");
            }
            Fields.bool(o, "on", null);
            Fields.oneOf(o, "tone", TONES, null);
        }
    }

    // ---------- the running timer ----------

    private Res putRun(Req req) throws IOException {
        ObjectNode body = req.json(256 * 1024);
        checkRun(body);
        store.writeVoid(() -> store.put(RUN, body));
        return Res.empty();
    }

    /** The running timer's form: docs/api/15-study.md, "PUT /api/study/run". */
    static void checkRun(ObjectNode run) {
        Ids.check(Fields.str(run, "id", 128, true));
        if (!DAY.matcher(Fields.str(run, "day", 10, true)).matches()) {
            throw Fields.bad("day");
        }
        Fields.oneOf(run, "state", STATES, null);
        Fields.oneOf(run, "mode", MODES, null);
        ArrayNode blocks = Fields.array(run, "blocks", MAX_BLOCKS, true);
        for (JsonNode b : blocks) {
            if (!(b instanceof ObjectNode o)) {
                throw Fields.bad("blocks");
            }
            try {
                Fields.oneOf(o, "k", KINDS, null);
                Fields.integer(o, "m", 0, 720, true);
                Fields.integer(o, "sess", 0, MAX_SESSIONS, true);
                Fields.integer(o, "sub", 0, MAX_SUBS, false);
            } catch (ApiException e) {
                throw Fields.bad("blocks");
            }
        }
        Fields.integer(run, "i", 0, MAX_BLOCKS, true);
        Fields.number(run, "acc", 0, 1e10, true);
        Fields.number(run, "runStart", 0, 1e14, true);
        ArrayNode spent = Fields.array(run, "spent", MAX_BLOCKS, false);
        for (JsonNode x : spent) {
            if (!x.isNumber() || x.asDouble() < 0) {
                throw Fields.bad("spent");
            }
        }
        for (String f : List.of("planStart", "startAt", "deadline", "pausedAt")) {
            Fields.number(run, f, 0, 1e14, false);
        }
        Fields.array(run, "missed", MAX_MISSED, false);
    }

    // ---------- saved plans ----------

    private Res savePlan(Req req) throws IOException {
        ObjectNode body = req.json(64 * 1024);
        String name = Fields.str(body, "name", 60, true).strip();
        if (name.isEmpty()) {
            throw Fields.bad("name");
        }
        ObjectNode plan = Fields.object(body, "plan", true);
        checkPlan(plan);
        String id = store.write(() -> {
            String found = null;
            for (ObjectNode p : store.readAll(PLANS)) {
                if (p.path("name").asText().equalsIgnoreCase(name)) {
                    found = p.path("id").asText();
                }
            }
            String pid = found != null ? found : Ids.newId();
            ObjectNode doc = Json.MAPPER.createObjectNode();
            doc.put("id", pid);
            doc.put("name", name);
            doc.set("plan", plan);
            doc.put("savedAt", app.now());
            store.put(planFile(pid), doc);
            return pid;
        });
        return Res.created(Map.of("id", id));
    }

    private ObjectNode mustPlan(String id) {
        ObjectNode p = store.read(planFile(id));
        if (p == null) {
            throw new ApiException(404, "not_found", "There is no saved plan with this id.");
        }
        return p;
    }

    private Res deletePlan(Req req) {
        String id = req.id("id");
        String undo = store.write(() -> {
            mustPlan(id);
            return store.trash("study-plan", id, List.of(planFile(id)), List.of());
        });
        return Res.ok(Map.of("undo", undo));
    }

    // ---------- study minutes (STUDY-15) ----------

    private Res putDay(Req req) throws IOException {
        String day = req.param("date");
        if (day == null || !DAY.matcher(day).matches()) {
            throw ApiException.badRequest("Days are written YYYY-MM-DD.");
        }
        ObjectNode body = req.json(Req.ONE_MB);
        String run = Ids.check(Fields.str(body, "run", 128, true));
        long minutes = Fields.integer(body, "minutes", 0, 1440, true);
        int total = store.write(() -> Activity.study(store, day, run, minutes));
        return Res.ok(Map.of("day", day, "minutes", total));
    }

    /** The study minutes of an activity day, all runs together. */
    public static int minutes(ObjectNode activity) {
        int sum = 0;
        if (activity != null) {
            for (JsonNode m : activity.path("study")) {
                sum += m.asInt();
            }
        }
        return sum;
    }
}
