package com.rehearse.daily;

import com.rehearse.api.Activity;
import com.rehearse.api.App;
import com.rehearse.api.Fields;
import com.rehearse.reports.ScorecardsApi;
import com.rehearse.study.StudyApi;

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
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.time.temporal.ChronoUnit;
import java.time.temporal.TemporalAdjusters;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Predicate;
import java.util.regex.Pattern;

/**
 * Daily practice: the revision list, My answers and the calendar (docs/api/04-daily-practice.md).
 *
 * The revision step rules are data rules, so they live here: a good answer moves an item to the next
 * step (due again after 3, then 7 days), the third good answer in a row makes it "learned", and a bad
 * answer sends it back to step 0, due the next day.
 */
public final class DailyApi {

    static final Set<String> ANSWER_KINDS = Set.of("intro", "project", "why_change", "strengths", "weaknesses",
            "career_gap", "salary", "why_company", "other", "story");
    /** The five parts of a story (SCORE-09, DAILY-16), in the order they are told. */
    static final List<String> STORY_PARTS = List.of("situation", "task", "action", "result", "learning");
    /** The fields that only a story has (DAILY-16). */
    static final List<String> STORY_FIELDS = List.of("storyKind", "competencies", "parts", "followUps");
    /**
     * The form of a story kind or a competency name. The lists themselves are drafts kept in the page,
     * so the server checks only the form, and the lists can change without a server change.
     */
    public static final Pattern NAME = Pattern.compile("[a-z][a-z_]{0,39}");
    static final int MAX_COMPETENCIES = 10;
    static final int MAX_FOLLOW_UPS = 10;
    /** A story try without its Action or Result scores at most this (DAILY-15). */
    static final double STORY_CAP = 3;
    static final int MAX_TEXT = 20_000;
    /** A question counts as answered well from this AI score (0-5). */
    static final double GOOD_SCORE = 4;

    private final App app;
    private final Store store;

    public DailyApi(App app) {
        this.app = app;
        this.store = app.store;
    }

    public void register(Router r) {
        r.get("/api/revision", this::revision);
        r.get("/api/revision/summary", this::summary);
        r.post("/api/revision", this::addPicked);
        r.post("/api/revision/results", this::results);
        r.get("/api/revision/{id}", req -> Res.ok(itemView(mustItem(req.id("id")))));
        r.post("/api/revision/{id}/attempts", this::attempt);
        r.delete("/api/revision/{id}", this::removeItem);
        r.get("/api/my-answers", this::answers);
        r.post("/api/my-answers", this::addAnswer);
        r.get("/api/my-answers/{id}", req -> Res.ok(answerView(mustAnswer(req.id("id")))));
        r.put("/api/my-answers/{id}", this::changeAnswer);
        r.delete("/api/my-answers/{id}", this::deleteAnswer);
        r.post("/api/my-answers/{id}/practice", this::practice);
        r.get("/api/calendar", this::calendar);
    }

    public static String revisionFile(String id) {
        return "revision/" + id + ".json";
    }

    static String answerFile(String id) {
        return "my-answers/" + id + ".json";
    }

    // ---------- the revision list ----------

    /** An item for a reply. Items saved before stories existed read as {@code "story": false}. */
    static ObjectNode itemView(ObjectNode item) {
        ObjectNode out = Fields.view(item);
        if (!out.has("story")) {
            out.put("story", false);
        }
        return out;
    }

    /**
     * DAILY-15: a story told without its Action or Result never counts as good, so a score above
     * {@link #STORY_CAP} is lowered to it. Only when the check names the parts that came up.
     */
    static void capStory(JsonNode item, ObjectNode result) {
        if (!item.path("story").asBoolean(false) || !(result.get("parts") instanceof ArrayNode parts)) {
            return;
        }
        Set<String> came = new HashSet<>();
        parts.forEach(p -> came.add(p.asText()));
        JsonNode score = result.get("score");
        if ((!came.contains("action") || !came.contains("result")) && score != null && score.isNumber()
                && score.asDouble() > STORY_CAP) {
            ScorecardsApi.putScore(result, "score", STORY_CAP);
        }
    }

    /** A list of story part names (a try's partsHit, or a check's parts): known names, each once. */
    static ArrayNode partNames(JsonNode body, String field) {
        ArrayNode given = Fields.array(body, field, STORY_PARTS.size(), false);
        ArrayNode out = Json.MAPPER.createArrayNode();
        Set<String> seen = new HashSet<>();
        for (JsonNode p : given) {
            if (!p.isTextual() || !STORY_PARTS.contains(p.asText())) {
                throw Fields.bad(field);
            }
            if (seen.add(p.asText())) {
                out.add(p.asText());
            }
        }
        return out;
    }

    private ObjectNode mustItem(String id) {
        ObjectNode item = store.read(revisionFile(id));
        if (item == null || "removed".equals(item.path("status").asText())) {
            throw ApiException.notFound();
        }
        return item;
    }

    static boolean pending(JsonNode item) {
        return "pending".equals(item.path("status").asText());
    }

    static boolean due(JsonNode item, String today) {
        return pending(item) && item.path("due").asText("9999-12-31").compareTo(today) <= 0;
    }

    static boolean waiting(JsonNode item) {
        if ("removed".equals(item.path("status").asText())) {
            return false;
        }
        for (JsonNode a : item.path("attempts")) {
            if (a.path("result").isNull() || a.path("result").isMissingNode()) {
                return true;
            }
        }
        return false;
    }

    private Res revision(Req req) {
        String view = req.query("view") == null ? "all" : req.query("view");
        String today = app.today();
        Predicate<ObjectNode> keep = switch (view) {
            case "due" -> i -> due(i, today);
            case "pending" -> DailyApi::pending;
            case "learned" -> i -> "learned".equals(i.path("status").asText());
            case "waiting" -> DailyApi::waiting;
            case "all" -> i -> !"removed".equals(i.path("status").asText());
            default -> throw ApiException.badRequest("view must be due, pending, learned, waiting or all.");
        };
        List<ObjectNode> items = new java.util.ArrayList<>(store.readAll("revision").stream().filter(keep).toList());
        Comparator<ObjectNode> order = Comparator.comparingLong(i -> i.path("addedAt").asLong());
        if (view.equals("due")) {
            order = Comparator.comparing((ObjectNode i) -> i.path("due").asText()).thenComparing(order);
        }
        items.sort(order.thenComparing(i -> i.path("id").asText()));
        ArrayNode out = Json.MAPPER.createArrayNode();
        items.forEach(i -> out.add(itemView(i)));
        ObjectNode reply = Json.MAPPER.createObjectNode();
        reply.put("today", today);
        reply.set("items", out);
        return Res.ok(reply);
    }

    private Res summary(Req req) {
        String today = app.today();
        int dueToday = 0;
        int pendingCount = 0;
        int learned = 0;
        int waitingCount = 0;
        for (ObjectNode i : store.readAll("revision")) {
            dueToday += due(i, today) ? 1 : 0;
            pendingCount += pending(i) ? 1 : 0;
            learned += "learned".equals(i.path("status").asText()) ? 1 : 0;
            waitingCount += waiting(i) ? 1 : 0;
        }
        ObjectNode out = Json.MAPPER.createObjectNode();
        out.put("today", today);
        out.put("dueToday", dueToday);
        out.put("pending", pendingCount);
        out.put("learned", learned);
        out.put("waiting", waitingCount);
        return Res.ok(out);
    }

    /** The user's own picks from today's scorecard (SCORE-25). No limit of 3; each item is "user". */
    private Res addPicked(Req req) throws IOException {
        ObjectNode body = req.json(Req.ONE_MB);
        Fields.only(body, "scorecard", "items");
        String scorecard = Ids.check(Fields.str(body, "scorecard", 128, true));
        ArrayNode items = Fields.array(body, "items", 50, true);
        if (items.isEmpty()) {
            throw Fields.bad("items");
        }
        for (JsonNode n : items) {
            if (!(n instanceof ObjectNode o)) {
                throw Fields.bad("items");
            }
            Fields.oneOf(o, "kind", Set.of("question"), "question");
            Fields.integer(o, "question", 0, 100_000, true);
            Fields.bool(o, "story", false);
        }
        return store.write(() -> {
            ObjectNode sc = store.read(ScorecardsApi.scorecardFile(scorecard));
            if (sc == null) {
                throw ApiException.notFound();
            }
            if (!app.dayOf(sc.path("at").asLong()).equals(app.today())) {
                throw new ApiException(409, "not_today", "Questions can be added only on the day of the interview.");
            }
            int count = sc.path("evaluation").path("questions").size();
            for (JsonNode r : items) {
                if (r.path("question").asInt() >= count) {
                    throw Fields.bad("question"); // checked first, so nothing is half added
                }
            }
            List<String> added = new java.util.ArrayList<>();
            List<String> skipped = new java.util.ArrayList<>();
            for (JsonNode r : items) {
                int q = r.path("question").asInt();
                String id = scorecard + "-q" + q;
                ObjectNode old = store.read(revisionFile(id));
                if (old != null && !"removed".equals(old.path("status").asText())) {
                    skipped.add(id);
                    continue;
                }
                store.put(revisionFile(id), ScorecardsApi.newRevisionItem(app, scorecard, r, "user"));
                added.add(id);
            }
            return Res.ok(Map.of("added", added, "skipped", skipped));
        });
    }

    private Res attempt(Req req) throws IOException {
        String id = req.id("id");
        ObjectNode body = req.json(Req.ONE_MB);
        Fields.only(body, "where", "answer", "result");
        String where = Fields.oneOf(body, "where", Set.of("session"), "session");
        String answer = Fields.str(body, "answer", MAX_TEXT, false);
        ObjectNode result = Fields.object(body, "result", false);
        if (result != null && result.has("parts") && !result.get("parts").isNull()) {
            result.set("parts", partNames(result, "parts"));
        }
        ObjectNode item = store.write(() -> {
            ObjectNode it = store.read(revisionFile(id));
            if (it == null) {
                throw ApiException.notFound();
            }
            if ("removed".equals(it.path("status").asText())) {
                throw ApiException.conflict("This item was removed from the revision list.");
            }
            String today = app.today();
            ArrayNode attempts = it.withArray("attempts");
            ObjectNode a = attempts.addObject();
            a.put("n", attempts.size() - 1);
            a.put("at", app.now());
            a.put("where", where);
            a.put("answer", answer == null ? "" : answer);
            boolean counts = due(it, today);
            a.put("counts", counts);
            if (result != null) {
                capStory(it, result);
            }
            a.set("result", result == null ? Json.MAPPER.nullNode() : result);
            if (result == null) {
                a.putNull("checkedAt");
            } else {
                a.put("checkedAt", app.now());
                if (counts) {
                    applyResult(it, result, today);
                }
            }
            store.put(revisionFile(id), it);
            Activity.revision(store, today);
            return it;
        });
        return Res.created(itemView(item));
    }

    private Res results(Req req) throws IOException {
        ObjectNode body = req.json(Req.ONE_MB);
        ArrayNode list = Fields.array(body, "results", 50, true);
        for (JsonNode r : list) {
            if (!(r instanceof ObjectNode o)) {
                throw Fields.bad("results");
            }
            Ids.check(Fields.str(o, "item", 128, true));
            Fields.integer(o, "attempt", 0, 100_000, true);
            Fields.number(o, "score", 0, 5, true);
            Fields.str(o, "missing", MAX_TEXT, false);
            partNames(o, "parts");
        }
        Map<String, ObjectNode> changed = store.write(() -> {
            Map<String, ObjectNode> done = new LinkedHashMap<>();
            for (JsonNode r : list) {
                String id = r.path("item").asText();
                ObjectNode it = done.containsKey(id) ? done.get(id) : store.read(revisionFile(id));
                if (it == null || "removed".equals(it.path("status").asText())) {
                    continue;
                }
                JsonNode a = it.path("attempts").get(r.path("attempt").asInt());
                if (!(a instanceof ObjectNode at) || !(at.path("result").isNull() || at.path("result").isMissingNode())) {
                    continue; // no such try, or checked already
                }
                ObjectNode result = Json.MAPPER.createObjectNode();
                ScorecardsApi.putScore(result, "score", r.path("score").asDouble());
                ScorecardsApi.copy(result, "missing", r.get("missing"));
                if (r.hasNonNull("parts")) {
                    result.set("parts", partNames(r, "parts"));
                }
                capStory(it, result);
                at.set("result", result);
                at.put("checkedAt", app.now());
                if (at.path("counts").asBoolean(false) && pending(it)) {
                    applyResult(it, result, app.dayOf(at.path("at").asLong(app.now())));
                }
                done.put(id, it);
            }
            for (Map.Entry<String, ObjectNode> e : done.entrySet()) {
                store.put(revisionFile(e.getKey()), e.getValue());
            }
            return done;
        });
        ArrayNode items = Json.MAPPER.createArrayNode();
        changed.values().forEach(i -> items.add(itemView(i)));
        return Res.ok(Map.of("items", items));
    }

    /**
     * The step rules (DAILY-10, DAILY-15). {@code day} is the day of the try: the next due date counts
     * from it, even when the AI check arrives later.
     */
    static void applyResult(ObjectNode item, JsonNode result, String day) {
        JsonNode score = result.get("score");
        if (score == null || !score.isNumber()) {
            return; // nothing to judge by
        }
        boolean good = score.asDouble() >= GOOD_SCORE;
        LocalDate d = LocalDate.parse(day);
        if (good) {
            int step = item.path("step").asInt() + 1;
            if (step >= 3) {
                item.put("step", 3);
                item.put("status", "learned");
            } else {
                item.put("step", step);
                item.put("due", d.plusDays(step == 1 ? 3 : 7).toString());
            }
        } else {
            item.put("step", 0);
            item.put("due", d.plusDays(1).toString());
        }
    }

    private Res removeItem(Req req) {
        String id = req.id("id");
        String undo = store.write(() -> {
            ObjectNode it = mustItem(id);
            String u = store.trash("revision", id, List.of(), List.of(revisionFile(id)));
            it.put("status", "removed");
            it.put("removedBy", "user");
            store.put(revisionFile(id), it);
            return u;
        });
        return Res.ok(Map.of("undo", undo));
    }

    // ---------- My answers (DAILY-11, DAILY-12) ----------

    private ObjectNode mustAnswer(String id) {
        ObjectNode a = store.read(answerFile(id));
        if (a == null) {
            throw ApiException.notFound();
        }
        return a;
    }

    /**
     * An answer for a reply. Answers saved before stories existed read with empty story fields, and
     * their practice tries with {@code "partsHit": []}.
     */
    static ObjectNode answerView(ObjectNode a, String... drop) {
        ObjectNode out = Fields.view(a, drop);
        if (!out.has("storyKind")) {
            out.putNull("storyKind");
        }
        if (!out.has("competencies")) {
            out.putArray("competencies");
        }
        if (!out.has("parts")) {
            out.putNull("parts");
        }
        if (!out.has("followUps")) {
            out.putArray("followUps");
        }
        for (JsonNode p : out.path("practice")) {
            if (p instanceof ObjectNode po && !po.has("partsHit")) {
                po.putArray("partsHit");
            }
        }
        return out;
    }

    private Res answers(Req req) {
        String kind = req.query("kind");
        Predicate<ObjectNode> keep = switch (kind == null ? "all" : kind) {
            case "all" -> a -> true;
            case "story" -> DailyApi::isStory;
            case "answers" -> a -> !isStory(a);
            default -> throw ApiException.badRequest("kind must be story or answers.");
        };
        ArrayNode out = Json.MAPPER.createArrayNode();
        for (ObjectNode a : store.readAll("my-answers")) {
            if (keep.test(a)) {
                out.add(answerView(a, "practice"));
            }
        }
        return Res.ok(Map.of("answers", out));
    }

    static boolean isStory(JsonNode a) {
        return "story".equals(a.path("kind").asText());
    }

    /**
     * The story fields of a request, checked: only the fields the body has. On an answer that is not
     * a story, a story field is refused unless it is empty (null or []), so a page that always sends
     * them still works.
     */
    private static ObjectNode storyFields(ObjectNode body, boolean story) {
        ObjectNode out = Json.MAPPER.createObjectNode();
        for (String f : STORY_FIELDS) {
            JsonNode v = body.get(f);
            if (v == null) {
                continue;
            }
            if (!story) {
                if (v.isNull() || (v.isArray() && v.isEmpty())) {
                    continue;
                }
                throw ApiException.badRequest("The field \"" + f + "\" is only for stories (kind \"story\").");
            }
            switch (f) {
                case "storyKind" -> {
                    String k = Fields.str(body, f, 40, false);
                    if (k != null && !NAME.matcher(k).matches()) {
                        throw Fields.bad(f);
                    }
                    out.put(f, k == null ? "other" : k);
                }
                case "competencies" -> out.set(f, names(body, f, MAX_COMPETENCIES));
                case "parts" -> out.set(f, parts(body));
                default -> out.set(f, followUps(body));
            }
        }
        return out;
    }

    /** Short names (competencies), each once. */
    private static ArrayNode names(JsonNode body, String field, int max) {
        ArrayNode out = Json.MAPPER.createArrayNode();
        Set<String> seen = new HashSet<>();
        for (JsonNode n : Fields.array(body, field, max, false)) {
            if (!n.isTextual() || !NAME.matcher(n.asText()).matches()) {
                throw Fields.bad(field);
            }
            if (seen.add(n.asText())) {
                out.add(n.asText());
            }
        }
        return out;
    }

    /** A story's five parts: each a text, or null while the user has not told it. */
    private static ObjectNode parts(JsonNode body) {
        ObjectNode given = Fields.object(body, "parts", false);
        ObjectNode out = Json.MAPPER.createObjectNode();
        if (given != null) {
            given.fieldNames().forEachRemaining(f -> {
                if (!STORY_PARTS.contains(f)) {
                    throw Fields.bad("parts");
                }
            });
        }
        for (String p : STORY_PARTS) {
            JsonNode v = given == null ? null : given.get(p);
            if (v == null || v.isNull()) {
                out.putNull(p);
            } else if (!v.isTextual() || v.asText().length() > MAX_TEXT) {
                throw Fields.bad("parts");
            } else {
                out.put(p, v.asText());
            }
        }
        return out;
    }

    /** The AI's short questions about missing parts, with the user's replies: [{q, a}]. */
    private static ArrayNode followUps(JsonNode body) {
        ArrayNode out = Json.MAPPER.createArrayNode();
        for (JsonNode f : Fields.array(body, "followUps", MAX_FOLLOW_UPS, false)) {
            JsonNode q = f.get("q");
            JsonNode a = f.get("a");
            if (!(f instanceof ObjectNode o) || o.size() > 2 || q == null || !q.isTextual() || q.asText().length() > 2000
                    || (a != null && !a.isNull() && (!a.isTextual() || a.asText().length() > MAX_TEXT))
                    || (o.size() == 2 && a == null)) {
                throw Fields.bad("followUps");
            }
            ObjectNode item = out.addObject();
            item.put("q", q.asText());
            item.put("a", a == null || a.isNull() ? "" : a.asText());
        }
        return out;
    }

    private Res addAnswer(Req req) throws IOException {
        ObjectNode body = req.json(Req.ONE_MB);
        ObjectNode a = Json.MAPPER.createObjectNode();
        String id = Ids.newId();
        String kind = Fields.oneOf(body, "kind", ANSWER_KINDS, "other");
        boolean story = kind.equals("story");
        a.put("id", id);
        a.put("question", Fields.str(body, "question", MAX_TEXT, true));
        a.put("kind", kind);
        a.put("project", Fields.str(body, "project", 300, false));
        a.put("draft", orEmpty(Fields.str(body, "draft", MAX_TEXT, false)));
        a.put("answer", orEmpty(Fields.str(body, "answer", MAX_TEXT, false)));
        a.set("keyPoints", Fields.texts(body, "keyPoints", 50, 2000));
        ObjectNode given = storyFields(body, story);
        if (story) {
            a.put("storyKind", given.path("storyKind").asText("other"));
            a.set("competencies", given.has("competencies") ? given.get("competencies") : Json.MAPPER.createArrayNode());
            a.set("parts", given.has("parts") ? given.get("parts") : parts(Json.MAPPER.createObjectNode()));
            a.set("followUps", given.has("followUps") ? given.get("followUps") : Json.MAPPER.createArrayNode());
        } else {
            a.putNull("storyKind");
            a.putArray("competencies");
            a.putNull("parts");
            a.putArray("followUps");
        }
        a.putArray("practice");
        a.put("updatedAt", app.now());
        store.writeVoid(() -> store.put(answerFile(id), a));
        return Res.created(answerView(a));
    }

    private Res changeAnswer(Req req) throws IOException {
        String id = req.id("id");
        ObjectNode body = req.json(Req.ONE_MB);
        Fields.only(body, "question", "draft", "answer", "keyPoints", "storyKind", "competencies", "parts", "followUps");
        ObjectNode changes = Json.MAPPER.createObjectNode();
        if (body.has("question")) {
            changes.put("question", Fields.str(body, "question", MAX_TEXT, true));
        }
        for (String f : List.of("draft", "answer")) {
            if (body.has(f)) {
                changes.put(f, orEmpty(Fields.str(body, f, MAX_TEXT, false)));
            }
        }
        if (body.has("keyPoints")) {
            changes.set("keyPoints", Fields.texts(body, "keyPoints", 50, 2000));
        }
        // Checked twice: first the form (as for a story), then, with the saved answer, its kind.
        storyFields(body, true);
        ObjectNode a = store.write(() -> {
            ObjectNode old = mustAnswer(id);
            old.setAll(changes);
            old.setAll(storyFields(body, isStory(old)));
            old.put("updatedAt", app.now());
            store.put(answerFile(id), old);
            return old;
        });
        return Res.ok(answerView(a));
    }

    private Res deleteAnswer(Req req) {
        String id = req.id("id");
        String undo = store.write(() -> {
            mustAnswer(id);
            return store.trash("my-answer", id, List.of(answerFile(id)), List.of());
        });
        return Res.ok(Map.of("undo", undo));
    }

    private Res practice(Req req) throws IOException {
        String id = req.id("id");
        ObjectNode body = req.json(Req.ONE_MB);
        double seconds = Fields.number(body, "seconds", 0, 36_000, true);
        ArrayNode hit = Fields.array(body, "keyPointsHit", 50, false);
        for (JsonNode h : hit) {
            if (!h.canConvertToInt() || h.asInt() < 0) {
                throw Fields.bad("keyPointsHit");
            }
        }
        ArrayNode partsHit = partNames(body, "partsHit");
        Long fillers = Fields.integer(body, "fillers", 0, 100_000, false);
        ObjectNode a = store.write(() -> {
            ObjectNode ans = mustAnswer(id);
            if (!partsHit.isEmpty() && !isStory(ans)) {
                throw ApiException.badRequest("The field \"partsHit\" is only for stories (kind \"story\").");
            }
            ArrayNode list = ans.withArray("practice");
            ObjectNode p = list.addObject();
            p.put("n", list.size() - 1);
            p.put("at", app.now());
            ScorecardsApi.putScore(p, "seconds", seconds);
            p.set("keyPointsHit", hit.deepCopy());
            p.set("partsHit", partsHit);
            p.put("fillers", fillers == null ? 0 : fillers);
            store.put(answerFile(id), ans);
            return ans;
        });
        return Res.created(answerView(a));
    }

    private static String orEmpty(String s) {
        return s == null ? "" : s;
    }

    // ---------- the calendar (DAILY-14) ----------

    private Res calendar(Req req) {
        LocalDate today = LocalDate.parse(app.today());
        LocalDate from = parseDay(req.query("from"), today.withDayOfMonth(1));
        LocalDate to = parseDay(req.query("to"), today.with(TemporalAdjusters.lastDayOfMonth()));
        long span = ChronoUnit.DAYS.between(from, to);
        if (span < 0 || span > 400) {
            throw ApiException.badRequest("Ask for at most 400 days, with from before to.");
        }
        ObjectNode out = Json.MAPPER.createObjectNode();
        out.put("today", today.toString());
        ObjectNode days = out.putObject("days");
        for (LocalDate d = from; !d.isAfter(to); d = d.plusDays(1)) {
            ObjectNode a = store.read(Activity.file(d.toString()));
            if (Activity.practised(a)) {
                ObjectNode v = days.putObject(d.toString());
                v.put("interviews", a.path("interviews").size());
                v.put("fix", a.path("fix").size() > 0);
                v.put("revision", a.path("revision").asInt());
                v.put("explain", a.path("explain").asBoolean(false));
                v.put("study", StudyApi.minutes(a));
            }
        }
        ObjectNode streak = out.putObject("streak");
        LocalDate start = practised(today) ? today : today.minusDays(1);
        int current = 0;
        for (LocalDate d = start; current < 3660 && practised(d); d = d.minusDays(1)) {
            current++;
        }
        streak.put("current", current);
        ArrayNode week = streak.putArray("thisWeek");
        for (LocalDate d = today.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY)); !d.isAfter(today); d = d.plusDays(1)) {
            if (practised(d)) {
                week.add(d.toString());
            }
        }
        return Res.ok(out);
    }

    private boolean practised(LocalDate d) {
        return Activity.practised(store.read(Activity.file(d.toString())));
    }

    private static LocalDate parseDay(String s, LocalDate fallback) {
        if (s == null) {
            return fallback;
        }
        try {
            if (!s.matches("[0-9]{4}-[0-9]{2}-[0-9]{2}")) {
                throw new DateTimeParseException("bad", s, 0);
            }
            return LocalDate.parse(s);
        } catch (DateTimeParseException e) {
            throw ApiException.badRequest("Days are written YYYY-MM-DD.");
        }
    }
}
