package com.rehearse.reports;

import com.rehearse.api.Activity;
import com.rehearse.api.App;
import com.rehearse.daily.DailyApi;
import com.rehearse.english.EnglishApi;
import com.rehearse.api.Fields;
import com.rehearse.interview.InterviewApi;
import com.rehearse.notes.NotesApi;
import com.rehearse.progress.Topics;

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
import java.time.LocalDate;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Scorecards and the past interviews list (docs/api/03-scorecards.md).
 *
 * On disk: scorecards/&lt;id&gt;/scorecard.json, summary.json (made by the server, for the list),
 * fix.json (Fix my mistakes progress), and progress/&lt;id&gt;.json (this scorecard's Progress entry).
 */
public final class ScorecardsApi {

    /** At most this many revision items per interview (DAILY-10). */
    static final int MAX_QUESTION_ITEMS = 3;

    private final App app;
    private final Store store;

    public ScorecardsApi(App app) {
        this.app = app;
        this.store = app.store;
    }

    public void register(Router r) {
        r.get("/api/scorecards", this::list);
        r.post("/api/scorecards", this::save);
        r.get("/api/scorecards/{id}", this::one);
        r.delete("/api/scorecards/{id}", this::delete);
        r.put("/api/scorecards/{id}/fix", this::fix);
        r.post("/api/scorecards/{id}/questions/{n}/recheck", this::recheck);
    }

    public static String dir(String id) {
        return "scorecards/" + id;
    }

    public static String scorecardFile(String id) {
        return dir(id) + "/scorecard.json";
    }

    static String summaryFile(String id) {
        return dir(id) + "/summary.json";
    }

    static String fixFile(String id) {
        return dir(id) + "/fix.json";
    }

    public static String progressFile(String id) {
        return "progress/" + id + ".json";
    }

    // ---------- reading ----------

    private Res list(Req req) {
        String limitText = req.query("limit");
        int limit = Integer.MAX_VALUE;
        if (limitText != null) {
            if (!limitText.matches("[0-9]{1,6}")) {
                throw ApiException.badRequest("limit must be a number.");
            }
            limit = Integer.parseInt(limitText);
        }
        List<ObjectNode> all = new java.util.ArrayList<>();
        for (String id : store.list("scorecards", false)) {
            if (!Ids.valid(id)) {
                continue;
            }
            try {
                ObjectNode s = store.read(summaryFile(id));
                if (s != null) {
                    all.add(Fields.view(s));
                }
            } catch (ApiException e) {
                // a damaged summary: leave it out
            }
        }
        all.sort(Comparator.comparingLong((ObjectNode s) -> s.path("at").asLong())
                .thenComparing(s -> s.path("id").asText()).reversed());
        ArrayNode out = Json.MAPPER.createArrayNode();
        all.stream().limit(limit).forEach(out::add);
        return Res.ok(Map.of("scorecards", out));
    }

    private Res one(Req req) {
        String id = req.id("id");
        ObjectNode sc = store.read(scorecardFile(id));
        if (sc == null) {
            throw ApiException.notFound();
        }
        ObjectNode out = Fields.view(sc);
        ObjectNode fix = store.read(fixFile(id));
        out.set("fix", fix == null ? Json.MAPPER.nullNode() : Fields.view(fix));
        ObjectNode summary = store.read(summaryFile(id));
        out.set("summary", summary == null ? Json.MAPPER.nullNode() : Fields.view(summary));
        return Res.ok(out);
    }

    // ---------- saving a finished interview ----------

    private Res save(Req req) throws IOException {
        ObjectNode body = req.json(8 * Req.ONE_MB);
        ObjectNode sc = Fields.object(body, "scorecard", true);
        String id = Ids.check(Fields.str(sc, "id", 128, true));
        if (Fields.integer(sc, "at", 0, Long.MAX_VALUE, false) == null) {
            sc.put("at", app.now());
        }
        Fields.integer(sc, "minutes", 0, 100_000, false);
        Fields.object(sc, "settings", false);
        ObjectNode eval = Fields.object(sc, "evaluation", false);
        if (eval != null) {
            Fields.array(eval, "questions", 100_000, false);
        }
        ArrayNode coverage = Fields.array(body, "coverage", 100_000, false);
        ArrayNode noteIssues = Fields.array(body, "noteIssues", 10_000, false);
        ArrayNode revision = Fields.array(body, "revision", 10_000, false);
        for (JsonNode c : coverage) {
            if (!(c instanceof ObjectNode) || !c.path("section").isTextual()) {
                throw Fields.bad("coverage");
            }
        }
        for (JsonNode i : noteIssues) {
            if (!(i instanceof ObjectNode) || !hasText(i, "note") || !hasText(i, "section")) {
                throw Fields.bad("noteIssues");
            }
        }
        for (JsonNode r : revision) {
            if (!(r instanceof ObjectNode o)) {
                throw Fields.bad("revision");
            }
            // Only questions since 2026-12-21: English mistakes became patterns (DAILY-17).
            Fields.oneOf(o, "kind", Set.of("question"), "question");
            Fields.integer(o, "question", 0, 100_000, true);
            Fields.bool(o, "story", false);
        }
        // The English patterns: a detail of the feedback never refuses the scorecard (DAILY-17).
        ObjectNode english = Fields.object(body, "englishPatterns", false);
        int questionCount = eval == null ? 0 : eval.path("questions").size();
        JsonNode answersNode = english == null ? null : english.get("answers");
        int englishAnswers = answersNode != null && answersNode.isIntegralNumber()
                && answersNode.asLong() >= 1 && answersNode.asLong() <= 1_000 ? answersNode.asInt() : Math.max(1, questionCount);
        List<EnglishApi.Hit> englishHits = EnglishApi.readScorecardHits(english, questionCount);

        ObjectNode summary = store.write(() -> {
            long at = sc.path("at").asLong();
            // 1. The scorecard and its summary. A second save keeps the first (and its Rechecks).
            ObjectNode sum;
            if (!store.exists(scorecardFile(id))) {
                sum = summaryOf(sc, null);
                Map<String, ObjectNode> files = new LinkedHashMap<>();
                files.put("scorecard.json", sc);
                files.put("summary.json", sum);
                store.putFolder(dir(id), files);
            } else {
                sum = store.read(summaryFile(id));
                if (sum == null) {
                    sum = summaryOf(store.read(scorecardFile(id)), store.read(fixFile(id)));
                    store.put(summaryFile(id), sum);
                }
            }
            // 2. The Progress entry.
            if (!store.exists(progressFile(id))) {
                store.put(progressFile(id), progressEntry(store.read(scorecardFile(id)), new Topics(app), false));
            }
            // 3. Coverage and possible mistakes in the notes.
            addCoverage(id, at, coverage);
            addIssues(id, at, noteIssues);
            // 4. Revision items.
            addRevision(id, revision);
            // 5. The English patterns of the whole interview, counted once per scorecard.
            if (english != null) {
                // Samples are dated with the interview (its "at"), and their q is the question's text.
                EnglishApi.apply(app, new EnglishApi.Check("interview", id, "", englishAnswers, at, null, null), englishHits);
            }
            // 6. The calendar.
            Activity.interview(store, app.today(), id);
            // 7. The ongoing interview is finished.
            ObjectNode ongoing = store.read(InterviewApi.STATE);
            if (ongoing != null && id.equals(ongoing.path("id").asText())) {
                store.remove(InterviewApi.DIR);
            }
            return sum;
        });
        return Res.created(Fields.view(summary));
    }

    private static boolean hasText(JsonNode o, String field) {
        return o.path(field).isTextual();
    }

    /** The small summary for the list (HIST-01, PERF-03). */
    public static ObjectNode summaryOf(ObjectNode sc, ObjectNode fix) {
        JsonNode settings = sc.path("settings");
        JsonNode eval = sc.path("evaluation");
        String round = settings.path("round").asText("");
        ObjectNode s = Json.MAPPER.createObjectNode();
        s.put("id", sc.path("id").asText());
        s.set("at", sc.get("at"));
        copy(s, "minutes", sc.get("minutes"));
        if (round.equals("hr") || round.equals("managerial")) {
            s.putNull("type");
        } else {
            copy(s, "type", settings.get("type"));
        }
        copy(s, "role", settings.get("role"));
        copy(s, "round", settings.get("round"));
        copy(s, "exp", settings.get("exp"));
        copy(s, "verdict", eval.get("verdict"));
        copy(s, "overall", eval.get("overall"));
        copy(s, "english", eval.path("english").get("score"));
        if (fix == null) {
            s.putNull("fix");
        } else {
            ObjectNode f = s.putObject("fix");
            f.set("done", fix.get("stepsDone"));
            f.set("total", fix.get("steps"));
        }
        return s;
    }

    public static void copy(ObjectNode to, String field, JsonNode value) {
        to.set(field, value == null || value.isMissingNode() ? Json.MAPPER.nullNode() : value.deepCopy());
    }

    /**
     * This scorecard's Progress entry (docs/api/05-progress.md): the scores per question with their topic,
     * and the speaking figures. Topic names are matched to the topic list; new topics are made.
     */
    public static ObjectNode progressEntry(ObjectNode sc, Topics topics, boolean imported) throws IOException {
        JsonNode settings = sc.path("settings");
        JsonNode eval = sc.path("evaluation");
        JsonNode stats = sc.path("stats");
        ObjectNode summary = summaryOf(sc, null);
        ObjectNode e = Json.MAPPER.createObjectNode();
        e.put("scorecard", sc.path("id").asText());
        e.set("at", sc.get("at"));
        copy(e, "round", settings.get("round"));
        e.set("type", summary.get("type"));
        copy(e, "minutes", sc.get("minutes"));
        copy(e, "overall", eval.get("overall"));
        copy(e, "english", eval.path("english").get("score"));
        copy(e, "communication", eval.path("communication").get("score"));
        ObjectNode speaking = e.putObject("speaking");
        for (String f : List.of("fillersPerMin", "wpm", "pauseBeforeSecs", "pauseInsideSecs", "hedges")) {
            copy(speaking, f, stats.get(f));
        }
        copy(speaking, "hindiAnswers", eval.path("english").get("hindiCount"));
        copy(speaking, "voicePct", stats.get("voicePct"));
        JsonNode patterns = eval.path("english").get("patterns");
        e.set("englishPatterns", patterns instanceof ArrayNode ? patterns.deepCopy() : Json.MAPPER.createArrayNode());
        JsonNode habit = sc.path("focus").get("habit");
        copy(e, "habit", habit != null && !habit.isNull() ? habit : eval.path("communication").get("habit"));
        e.set("habits", habitsOf(eval.path("communication").get("habits")));
        e.set("competencies", competenciesOf(eval.get("competencies")));
        ArrayNode qs = e.putArray("questions");
        if (imported) {
            e.put("imported", true);
        }
        JsonNode list = eval.path("questions");
        for (int i = 0; i < list.size(); i++) {
            JsonNode q = list.get(i);
            String kind = q.path("kind").asText("question");
            String subject = q.path("subject").asText("").trim();
            if (subject.isEmpty()) {
                subject = switch (kind) {
                    case "coding" -> "DSA";
                    case "sql" -> "SQL";
                    case "design" -> "System design";
                    default -> "Other";
                };
            }
            String name = q.path("topic").asText("").trim();
            ObjectNode pq = qs.addObject();
            pq.put("n", q.path("n").asInt(i));
            if (name.isEmpty()) {
                pq.putNull("topic");
            } else {
                pq.put("topic", topics.resolve(subject, name, null).path("id").asText());
            }
            pq.put("topicName", name);
            pq.put("subject", subject);
            copy(pq, "score", q.get("score"));
            pq.put("kind", kind);
        }
        return e;
    }

    /**
     * The habits that repeated (SCORE-22), for Progress: only their name and counts. An item whose form
     * is wrong is skipped, so a scorecard is never refused over a detail of its feedback.
     */
    static ArrayNode habitsOf(JsonNode habits) {
        ArrayNode out = Json.MAPPER.createArrayNode();
        if (!(habits instanceof ArrayNode list)) {
            return out;
        }
        for (JsonNode h : list) {
            if (out.size() >= 10) {
                break;
            }
            JsonNode count = h.get("count");
            JsonNode of = h.get("of");
            if (!h.path("id").isTextual() || !DailyApi.NAME.matcher(h.path("id").asText()).matches()
                    || count == null || !count.canConvertToInt() || count.asInt() < 0
                    || of == null || !of.canConvertToInt() || of.asInt() < 0) {
                continue;
            }
            ObjectNode o = out.addObject();
            o.put("id", h.path("id").asText());
            o.put("count", count.asInt());
            o.put("of", of.asInt());
        }
        return out;
    }

    /** The competencies that came up (SCORE-24, PROG-11): shown or weak, with their question. */
    static ArrayNode competenciesOf(JsonNode competencies) {
        ArrayNode out = Json.MAPPER.createArrayNode();
        if (!(competencies instanceof ArrayNode list)) {
            return out;
        }
        for (JsonNode c : list) {
            if (out.size() >= 30) {
                break;
            }
            String state = c.path("state").asText("");
            if (!c.path("id").isTextual() || !DailyApi.NAME.matcher(c.path("id").asText()).matches()
                    || !(state.equals("shown") || state.equals("weak"))) {
                continue; // not_asked, or a wrong form
            }
            ObjectNode o = out.addObject();
            o.put("id", c.path("id").asText());
            o.put("state", state);
            JsonNode q = c.get("question");
            if (q != null && q.canConvertToInt() && q.asInt() >= 0) {
                o.put("question", q.asInt());
            } else {
                o.putNull("question");
            }
        }
        return out;
    }

    private void addCoverage(String scorecard, long at, ArrayNode coverage) throws IOException {
        Map<String, ObjectNode> changed = new LinkedHashMap<>();
        NotesApi notes = new NotesApi(app);
        for (JsonNode c : coverage) {
            String sectionId = c.path("section").asText();
            String file = Ids.valid(sectionId) ? NotesApi.sectionFile(sectionId) : null;
            ObjectNode section = file == null ? null : store.read(file);
            if (section == null) {
                continue; // the note was deleted or replaced meanwhile
            }
            String noteId = section.path("note").asText();
            if (notes.note(noteId) == null) {
                continue;
            }
            ObjectNode cov = changed.get(noteId);
            if (cov == null) {
                cov = store.read(NotesApi.coverageFile(noteId));
                if (cov == null) {
                    cov = Json.MAPPER.createObjectNode();
                    cov.put("note", noteId);
                    cov.putObject("byTitle");
                }
            }
            ObjectNode byTitle = cov.get("byTitle") instanceof ObjectNode bt ? bt : cov.putObject("byTitle");
            String title = section.path("title").asText();
            ObjectNode entry = byTitle.get(title) instanceof ObjectNode o ? o : byTitle.putObject(title);
            if (scorecard.equals(entry.path("lastScorecard").asText(null))) {
                continue; // counted already for this scorecard
            }
            entry.put("asked", entry.path("asked").asInt() + 1);
            entry.put("lastAt", at);
            copy(entry, "lastScore", c.get("score"));
            entry.put("lastScorecard", scorecard);
            changed.put(noteId, cov);
        }
        for (Map.Entry<String, ObjectNode> e : changed.entrySet()) {
            store.put(NotesApi.coverageFile(e.getKey()), e.getValue());
        }
    }

    private void addIssues(String scorecard, long at, ArrayNode issues) throws IOException {
        Map<String, ObjectNode> changed = new LinkedHashMap<>();
        NotesApi notes = new NotesApi(app);
        for (JsonNode i : issues) {
            String noteId = i.path("note").asText();
            if (!Ids.valid(noteId)) {
                continue;
            }
            ObjectNode note = changed.containsKey(noteId) ? changed.get(noteId) : notes.note(noteId);
            if (note == null) {
                continue;
            }
            ArrayNode list = note.withArray("issues");
            boolean known = false;
            for (JsonNode old : list) {
                known |= scorecard.equals(old.path("scorecard").asText()) && i.path("section").asText().equals(old.path("section").asText())
                        && i.path("notesSay").asText().equals(old.path("notesSay").asText());
            }
            if (known) {
                continue;
            }
            ObjectNode issue = list.addObject();
            issue.put("id", Ids.newId());
            issue.put("section", i.path("section").asText());
            copy(issue, "notesSay", i.get("notesSay"));
            copy(issue, "correct", i.get("correct"));
            copy(issue, "since", i.get("since"));
            issue.put("sure", i.path("sure").asBoolean(true));
            issue.put("scorecard", scorecard);
            issue.put("at", at);
            issue.put("status", "open");
            issue.putNull("statusAt");
            changed.put(noteId, note);
        }
        for (Map.Entry<String, ObjectNode> e : changed.entrySet()) {
            store.put(NotesApi.noteFile(e.getKey()), e.getValue());
        }
    }

    /** One new revision item for question r.question of a scorecard (docs/api/04-daily-practice.md). */
    public static ObjectNode newRevisionItem(App app, String scorecard, JsonNode r, String addedBy) {
        String tomorrow = LocalDate.parse(app.today()).plusDays(1).toString();
        ObjectNode item = Json.MAPPER.createObjectNode();
        item.put("id", scorecard + "-q" + r.path("question").asInt());
        item.put("kind", "question");
        copy(item, "question", r.get("text"));
        item.set("keyPoints", r.get("keyPoints") instanceof ArrayNode a ? a.deepCopy() : Json.MAPPER.createArrayNode());
        copy(item, "subject", r.get("subject"));
        copy(item, "topic", r.get("topic"));
        item.put("story", r.path("story").asBoolean(false));
        item.put("from", scorecard);
        item.put("fromQuestion", r.path("question").asInt());
        item.put("addedAt", app.now());
        item.put("addedBy", addedBy);
        item.put("due", tomorrow);
        item.put("step", 0);
        item.put("status", "pending");
        item.putNull("removedBy");
        item.putArray("attempts");
        return item;
    }

    private void addRevision(String scorecard, ArrayNode items) throws IOException {
        int questions = 0;
        for (JsonNode r : items) {
            if (questions++ >= MAX_QUESTION_ITEMS) {
                continue;
            }
            String id = scorecard + "-q" + r.path("question").asInt();
            String file = DailyApi.revisionFile(id);
            if (store.exists(file)) {
                continue; // saved before: keep its progress
            }
            ObjectNode item = newRevisionItem(app, scorecard, r, "auto");
            store.put(file, item);
        }
    }

    // ---------- changing a saved scorecard ----------

    private Res delete(Req req) {
        String id = req.id("id");
        String undo = store.write(() -> {
            if (!store.exists(scorecardFile(id))) {
                throw ApiException.notFound();
            }
            return store.trash("scorecard", id, List.of(dir(id), progressFile(id)), List.of());
        });
        return Res.ok(Map.of("undo", undo));
    }

    private Res fix(Req req) throws IOException {
        String id = req.id("id");
        ObjectNode body = req.json(Req.ONE_MB);
        Fields.integer(body, "stepsDone", 0, 100, true);
        Fields.integer(body, "steps", 0, 100, true);
        if (!body.has("at")) {
            body.put("at", app.now());
        }
        store.writeVoid(() -> {
            ObjectNode sc = store.read(scorecardFile(id));
            if (sc == null) {
                throw ApiException.notFound();
            }
            store.put(fixFile(id), body);
            store.put(summaryFile(id), summaryOf(sc, body));
            Activity.fix(store, app.today(), id);
        });
        return Res.empty();
    }

    private Res recheck(Req req) throws IOException {
        String id = req.id("id");
        int n = req.number("n", 100_000);
        ObjectNode body = req.json(Req.ONE_MB);
        double score = Fields.number(body, "score", 0, 5, true);
        String reason = Fields.str(body, "reason", 5000, false);
        Fields.str(body, "provider", 200, false);
        String model = Fields.str(body, "model", 200, false);
        ObjectNode question = store.write(() -> {
            ObjectNode sc = store.read(scorecardFile(id));
            JsonNode list = sc == null ? null : sc.path("evaluation").path("questions");
            if (list == null || !(list.get(n) instanceof ObjectNode q)) {
                throw ApiException.notFound();
            }
            if (q.hasNonNull("rechecked")) {
                throw ApiException.conflict("This question was already rechecked.");
            }
            ObjectNode r = Json.MAPPER.createObjectNode();
            copy(r, "from", q.get("score"));
            putScore(r, "score", score);
            r.put("reason", reason);
            r.put("model", model);
            r.put("at", app.now());
            putScore(q, "score", score);
            q.set("rechecked", r);
            store.put(scorecardFile(id), sc);

            ObjectNode entry = store.read(progressFile(id));
            if (entry != null) {
                int qn = q.path("n").asInt(n);
                for (JsonNode pq : entry.path("questions")) {
                    if (pq.path("n").asInt() == qn && pq instanceof ObjectNode o) {
                        putScore(o, "score", score);
                    }
                }
                store.put(progressFile(id), entry);
            }
            if (score >= 3) {
                String file = DailyApi.revisionFile(id + "-q" + n);
                ObjectNode item = store.read(file);
                if (item != null && "pending".equals(item.path("status").asText())) {
                    item.put("status", "removed");
                    item.put("removedBy", "recheck");
                    store.put(file, item);
                }
            }
            return q;
        });
        return Res.ok(question);
    }

    /** Writes a score as a whole number when it is one (4, not 4.0). */
    public static void putScore(ObjectNode o, String field, double score) {
        if (score == Math.rint(score)) {
            o.put(field, (int) score);
        } else {
            o.put(field, score);
        }
    }
}
