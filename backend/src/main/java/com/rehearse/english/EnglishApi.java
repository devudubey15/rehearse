package com.rehearse.english;

import com.rehearse.api.App;
import com.rehearse.api.Fields;
import com.rehearse.reports.ScorecardsApi;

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
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * English patterns (DAILY-17, docs/api/04-daily-practice.md): the English mistakes that come up while
 * explaining, one small file per pattern in english/&lt;patternId&gt;.json.
 *
 * Since 2026-12-23 (data version 2): every sample (the user's own sentence, the better form and why,
 * with the question it came from) is stored, a mistake becomes a pattern only with
 * {@link #PATTERN_AT} samples, and nothing is ever "learned": each check only adds how often the wrong
 * form came up. A session is all checks with the same where and ref (one interview, one day of explain
 * practice, or the Explain it again tries of one scorecard); its wrong count is the chart over time.
 */
public final class EnglishApi {

    /** The form of a pattern name. The list itself is a draft kept in the page. */
    static final Pattern ID = Pattern.compile("[a-z][a-z0-9_]{0,39}");
    /** Samples that make a mistake a pattern (draft). */
    static final int PATTERN_AT = 5;
    /** Patterns in one check, and samples of one pattern in one check (drafts). */
    static final int MAX_PATTERNS = 30;
    static final int MAX_SAMPLES_IN = 50;
    /** Samples and counted checks kept per pattern (drafts); the oldest leave first. */
    static final int MAX_SAMPLES = 500;
    static final int MAX_SEEN = 500;
    static final int MAX_TEXT = 2_000;
    /** The checks remembered, so a check sent again is not counted twice; the sessions come from them. */
    static final int MAX_CHECKS = 2_000;
    /** Sessions in a chart, and the last sessions that count as "lately" (drafts). */
    static final int SESSIONS = 30;
    static final int LATELY = 5;
    /** Samples sent with each pattern in the list; the whole list is in GET /api/english/patterns/{id}. */
    static final int LIST_SAMPLES = 3;
    static final String CHECKS = "english-checks.json";
    static final Set<String> WHERE = Set.of("interview", "explain_again", "practice");

    private final App app;
    private final Store store;

    public EnglishApi(App app) {
        this.app = app;
        this.store = app.store;
    }

    public void register(Router r) {
        r.get("/api/english/patterns", this::patterns);
        r.get("/api/english/patterns/{id}", this::one);
        r.put("/api/english/patterns/{id}", this::hide);
        r.post("/api/english/checks", this::check);
    }

    static String file(String id) {
        return "english/" + id + ".json";
    }

    /** One sentence of the user's with the mistake. {@code question} is its scorecard question, if known. */
    record Sample(String said, String better, String why, Integer question) {
    }

    /** One pattern that came up in a check. {@code hits} null means "as many as the samples". */
    public record Hit(String id, String label, String rule, Integer hits, List<Sample> samples) {
        int count() {
            return hits == null ? samples.size() : Math.max(hits, samples.size());
        }
    }

    /**
     * One check: where it came from, the scorecard id or practice day, its key, how many explained
     * answers it covered, when (null: now), and the scorecard question (Explain it again) or explain
     * practice prompt the samples belong to, when a sample does not name its own question.
     */
    public record Check(String where, String ref, String key, int answers, Long at, Integer question, Integer prompt) {
    }

    // ---------- reading what the page sends ----------

    static String patternId(JsonNode v, String field) {
        if (v == null || !v.isTextual() || !ID.matcher(v.asText()).matches()) {
            throw Fields.bad(field);
        }
        return v.asText();
    }

    /** The "patterns" of POST /api/english/checks: every mistake is a 400. */
    static List<Hit> readHits(JsonNode body) {
        ArrayNode list = Fields.array(body, "patterns", MAX_PATTERNS, true);
        List<Hit> out = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        for (JsonNode p : list) {
            if (!(p instanceof ObjectNode o)) {
                throw Fields.bad("patterns");
            }
            String id = patternId(o.get("id"), "patterns");
            if (!seen.add(id)) {
                throw ApiException.badRequest("A pattern is named twice in one check: " + id);
            }
            String label = Fields.str(o, "label", MAX_TEXT, true);
            String rule = Fields.str(o, "rule", MAX_TEXT, true);
            Long hits = Fields.integer(o, "hits", 0, 1_000, false);
            List<Sample> samples = new ArrayList<>();
            // "examples" is the shape before 2026-12-23 (said and better only); an older page still works.
            for (String field : new String[] {"samples", "examples"}) {
                for (JsonNode s : Fields.array(o, field, MAX_SAMPLES_IN, false)) {
                    if (!(s instanceof ObjectNode so)) {
                        throw Fields.bad(field);
                    }
                    samples.add(new Sample(Fields.str(so, "said", MAX_TEXT, true), Fields.str(so, "better", MAX_TEXT, true),
                            Fields.str(so, "why", MAX_TEXT, false), null));
                }
            }
            if (samples.size() > MAX_SAMPLES_IN) {
                throw Fields.bad("samples");
            }
            out.add(new Hit(id, label, rule, hits == null ? null : hits.intValue(), samples));
        }
        return out;
    }

    /**
     * The "patterns" of a scorecard's englishPatterns (POST /api/scorecards). A detail of the feedback
     * never refuses the scorecard: a pattern or sample of the wrong form is skipped, and a question that
     * is not an index of the scorecard's questions becomes null.
     */
    public static List<Hit> readScorecardHits(ObjectNode english, int questions) {
        List<Hit> out = new ArrayList<>();
        if (english == null || !(english.get("patterns") instanceof ArrayNode list)) {
            return out;
        }
        Set<String> seen = new HashSet<>();
        for (JsonNode p : list) {
            if (out.size() >= MAX_PATTERNS) {
                break;
            }
            String id = p.path("id").asText("");
            String label = shortText(p.get("label"));
            String rule = shortText(p.get("rule"));
            if (!(p instanceof ObjectNode) || !ID.matcher(id).matches() || label == null || rule == null || !seen.add(id)) {
                continue;
            }
            JsonNode h = p.get("hits");
            Integer hits = h != null && h.isIntegralNumber() && h.asLong() >= 0 && h.asLong() <= 1_000 ? h.asInt() : null;
            List<Sample> samples = new ArrayList<>();
            for (String field : new String[] {"samples", "examples"}) {
                for (JsonNode s : p.path(field)) {
                    String said = shortText(s.get("said"));
                    String better = shortText(s.get("better"));
                    if (samples.size() >= MAX_SAMPLES_IN || said == null || better == null || said.isBlank()) {
                        continue;
                    }
                    JsonNode q = s.get("question");
                    Integer question = q != null && q.isIntegralNumber() && q.asLong() >= 0 && q.asLong() < questions ? q.asInt() : null;
                    samples.add(new Sample(said, better, shortText(s.get("why")), question));
                }
            }
            out.add(new Hit(id, label, rule, hits, samples));
        }
        return out;
    }

    private static String shortText(JsonNode v) {
        return v != null && v.isTextual() && v.asText().length() <= MAX_TEXT ? v.asText() : null;
    }

    /**
     * The hits of an explain practice check (DAILY-18): its corrections grouped by pattern, each
     * correction one sample. A correction without a pattern is kept in the check but counts for none.
     */
    static List<Hit> hitsOfCorrections(ArrayNode corrections) {
        Map<String, Hit> by = new LinkedHashMap<>();
        for (JsonNode c : corrections) {
            if (!(c instanceof ObjectNode o)) {
                throw Fields.bad("corrections");
            }
            String said = Fields.str(o, "said", MAX_TEXT, false);
            String better = Fields.str(o, "better", MAX_TEXT, false);
            String why = Fields.str(o, "why", MAX_TEXT, false);
            if (o.get("pattern") == null || o.get("pattern").isNull()) {
                continue;
            }
            String id = patternId(o.get("pattern"), "corrections");
            String label = Fields.str(o, "label", MAX_TEXT, true);
            String rule = Fields.str(o, "rule", MAX_TEXT, true);
            Hit old = by.get(id);
            List<Sample> samples = old == null ? new ArrayList<>() : old.samples();
            if (said != null && better != null && !said.isBlank() && samples.size() < MAX_SAMPLES_IN) {
                samples.add(new Sample(said, better, why, null));
            }
            by.put(id, new Hit(id, label, rule, (old == null ? 0 : old.hits()) + 1, samples));
        }
        return new ArrayList<>(by.values());
    }

    // ---------- the pattern rules ----------

    /** english-checks.json, always in the version 2 shape. */
    static ObjectNode readChecks(Store store) {
        ObjectNode checks = store.read(CHECKS);
        return EnglishV2.checks(checks == null ? Json.MAPPER.createObjectNode() : checks);
    }

    /**
     * Counts one check. Call inside Store.write. Returns false when this check (where, ref, key) was
     * counted before, so a request sent again after an error changes nothing.
     */
    public static boolean apply(App app, Check c, List<Hit> hits) throws IOException {
        Store store = app.store;
        ObjectNode checks = readChecks(store);
        ArrayNode list = checks.withArray("checks");
        for (JsonNode k : list) {
            if (c.where().equals(k.path("where").asText()) && c.ref().equals(k.path("ref").asText())
                    && c.key().equals(k.path("key").asText())) {
                return false;
            }
        }
        long at = c.at() == null ? app.now() : c.at();
        Texts texts = new Texts(store, c);
        for (Hit h : hits) {
            int count = h.count();
            if (count <= 0) {
                continue; // patterns that did not come up do not change
            }
            ObjectNode p = store.read(file(h.id()));
            if (p == null) {
                p = Json.MAPPER.createObjectNode();
                p.put("id", h.id());
                p.put("label", h.label());
                p.put("rule", h.rule());
                p.put("status", "active");
                p.putArray("samples");
                p.putArray("seen");
                p.put("lastHitAt", at);
                p.put("firstAt", at);
            } else {
                EnglishV2.pattern(p);
            }
            p.put("label", h.label());
            p.put("rule", h.rule());
            ArrayNode samples = (ArrayNode) p.get("samples");
            ArrayNode fresh = Json.MAPPER.createArrayNode();
            for (Sample s : h.samples()) {
                Integer question = s.question() != null ? s.question() : c.question();
                fresh.add(EnglishV2.sample(s.said(), s.better(), s.why(), c.where(), c.ref(), c.key(),
                        c.where().equals("practice") ? null : question, c.prompt(),
                        texts.of(question, c.prompt()), at));
            }
            fresh.addAll(samples);
            EnglishV2.sortSamples(fresh, MAX_SAMPLES);
            p.set("samples", fresh);
            JsonNode last = p.get("lastHitAt");
            JsonNode first = p.get("firstAt");
            p.put("lastHitAt", last != null && last.isNumber() ? Math.max(at, last.asLong()) : at);
            p.put("firstAt", first != null && first.isNumber() ? Math.min(at, first.asLong()) : at);
            ArrayNode seen = p.withArray("seen");
            ObjectNode s = seen.addObject();
            s.put("at", at);
            s.put("where", c.where());
            s.put("ref", c.ref());
            s.put("key", c.key());
            s.put("answers", c.answers());
            s.put("hits", count);
            while (seen.size() > MAX_SEEN) {
                seen.remove(0);
            }
            store.put(file(h.id()), p);
        }
        // The check is remembered also when no pattern came up, so the session shows on the charts.
        ObjectNode one = list.addObject();
        one.put("where", c.where());
        one.put("ref", c.ref());
        one.put("key", c.key());
        one.put("at", at);
        one.put("answers", c.answers());
        while (list.size() > MAX_CHECKS) {
            list.remove(0);
        }
        store.put(CHECKS, checks);
        return true;
    }

    /** The question or prompt texts of one check, read once: the samples' {@code q}. */
    private static final class Texts {
        private final Store store;
        private final Check c;
        private JsonNode list;

        Texts(Store store, Check c) {
            this.store = store;
            this.c = c;
        }

        String of(Integer question, Integer prompt) {
            boolean practice = c.where().equals("practice");
            Integer n = practice ? prompt : question;
            if (n == null) {
                return null;
            }
            if (list == null) {
                JsonNode doc = null;
                if (practice && ExplainApi.DATE.matcher(c.ref()).matches()) {
                    doc = store.read(ExplainApi.file(c.ref()));
                } else if (!practice && Ids.valid(c.ref())) {
                    doc = store.read(ScorecardsApi.scorecardFile(c.ref()));
                }
                list = doc == null ? Json.MAPPER.createArrayNode()
                        : practice ? doc.path("prompts") : doc.path("evaluation").path("questions");
            }
            JsonNode it = list.get(n);
            JsonNode text = it == null ? null : it.get(practice ? "text" : "q");
            return text != null && text.isTextual() ? text.asText() : null;
        }
    }

    // ---------- sessions, levels and charts ----------

    /** One session: all checks with the same where and ref. {@code at} is its first check's. */
    record Session(String where, String ref, Long at, Integer answers) {
        String key() {
            return where + "/" + ref;
        }

        ObjectNode json() {
            ObjectNode o = Json.MAPPER.createObjectNode();
            o.put("where", where);
            o.put("ref", ref);
            if (at == null) {
                o.putNull("at");
            } else {
                o.put("at", at);
            }
            if (answers == null) {
                o.putNull("answers");
            } else {
                o.put("answers", answers);
            }
            return o;
        }
    }

    /**
     * Every session, oldest first. Checks are kept oldest first; a session without a time (an old check
     * whose time was not known) stays after the session before it.
     */
    static List<Session> sessions(ObjectNode checks) {
        Map<String, Session> by = new LinkedHashMap<>();
        for (JsonNode k : checks.path("checks")) {
            String where = k.path("where").asText("");
            String ref = k.path("ref").asText("");
            Long at = k.path("at").isNumber() ? k.path("at").asLong() : null;
            Integer answers = k.path("answers").isNumber() ? k.path("answers").asInt() : null;
            Session old = by.get(where + "/" + ref);
            if (old == null) {
                by.put(where + "/" + ref, new Session(where, ref, at, answers));
            } else {
                Integer sum = old.answers() == null ? answers : answers == null ? old.answers() : old.answers() + answers;
                by.put(old.key(), new Session(where, ref, old.at() != null ? old.at() : at, sum));
            }
        }
        List<Session> list = new ArrayList<>(by.values());
        Map<Session, Long> order = new HashMap<>();
        long last = Long.MIN_VALUE;
        for (Session s : list) {
            if (s.at() != null) {
                last = s.at();
            }
            order.put(s, last);
        }
        list.sort(Comparator.comparingLong(order::get)); // stable, so equal times keep their order
        return list;
    }

    static String level(int sampleCount) {
        return sampleCount >= PATTERN_AT ? "pattern" : "new";
    }

    /**
     * A pattern for a reply: the stored fields (without "v") plus sampleCount, level, chart (its hits in
     * each of the last {@link #SESSIONS} sessions) and lately (its hits in the last {@link #LATELY}).
     */
    static ObjectNode view(ObjectNode stored, List<Session> sessions, boolean allSamples) {
        ObjectNode p = EnglishV2.pattern(Fields.view(stored));
        ArrayNode samples = (ArrayNode) p.get("samples");
        int count = samples.size();
        if (!allSamples) {
            while (samples.size() > LIST_SAMPLES) {
                samples.remove(samples.size() - 1);
            }
        }
        Map<String, Integer> hits = new HashMap<>();
        for (JsonNode s : p.path("seen")) {
            hits.merge(s.path("where").asText("") + "/" + s.path("ref").asText(""), s.path("hits").asInt(), Integer::sum);
        }
        p.put("sampleCount", count);
        p.put("level", level(count));
        ArrayNode chart = p.putArray("chart");
        for (Session s : lastSessions(sessions)) {
            chart.add(hits.getOrDefault(s.key(), 0));
        }
        int lately = 0;
        for (int i = Math.max(0, sessions.size() - LATELY); i < sessions.size(); i++) {
            lately += hits.getOrDefault(sessions.get(i).key(), 0);
        }
        p.put("lately", lately);
        return p;
    }

    static List<Session> lastSessions(List<Session> sessions) {
        return sessions.subList(Math.max(0, sessions.size() - SESSIONS), sessions.size());
    }

    static ArrayNode sessionsJson(List<Session> sessions) {
        ArrayNode out = Json.MAPPER.createArrayNode();
        lastSessions(sessions).forEach(s -> out.add(s.json()));
        return out;
    }

    // ---------- the endpoints ----------

    private Res patterns(Req req) {
        String status = req.query("status");
        Set<String> keep;
        if (status == null || status.equals("active")) {
            keep = Set.of("active");
        } else if (status.equals("hidden")) {
            keep = Set.of("hidden");
        } else if (status.equals("all")) {
            keep = Set.of("active", "hidden");
        } else {
            // "learned" too: since 2026-12-23 nothing is learned (DAILY-17).
            throw ApiException.badRequest("status must be active, hidden or all.");
        }
        String level = req.query("level");
        if (level != null && !level.equals("pattern") && !level.equals("new")) {
            throw ApiException.badRequest("level must be pattern or new.");
        }
        List<Session> sessions = sessions(readChecks(store));
        List<ObjectNode> list = new ArrayList<>();
        for (ObjectNode stored : store.readAll("english")) {
            if (!ID.matcher(stored.path("id").asText()).matches()) {
                continue;
            }
            ObjectNode p = view(stored, sessions, false);
            if (keep.contains(p.path("status").asText()) && (level == null || level.equals(p.path("level").asText()))) {
                list.add(p);
            }
        }
        list.sort(Comparator.comparing((ObjectNode p) -> "hidden".equals(p.path("status").asText()))
                .thenComparing(p -> !"pattern".equals(p.path("level").asText()))
                .thenComparing(p -> -p.path("lately").asInt())
                .thenComparing(p -> -p.path("sampleCount").asInt())
                .thenComparing(p -> p.path("id").asText()));
        ObjectNode out = Json.MAPPER.createObjectNode();
        out.set("sessions", sessionsJson(sessions));
        ArrayNode arr = out.putArray("patterns");
        list.forEach(arr::add);
        return Res.ok(out);
    }

    private static String idParam(Req req) {
        return patternId(Json.MAPPER.getNodeFactory().textNode(req.param("id")), "id");
    }

    private Res one(Req req) {
        String id = idParam(req);
        ObjectNode stored = store.read(file(id));
        if (stored == null) {
            throw ApiException.notFound();
        }
        List<Session> sessions = sessions(readChecks(store));
        ObjectNode p = view(stored, sessions, true);
        p.set("sessions", sessionsJson(sessions));
        return Res.ok(p);
    }

    private Res hide(Req req) throws IOException {
        String id = idParam(req);
        ObjectNode body = req.json(Req.ONE_MB);
        Fields.only(body, "hidden");
        boolean hidden = Fields.bool(body, "hidden", null);
        ObjectNode p = store.write(() -> {
            ObjectNode it = store.read(file(id));
            if (it == null) {
                throw ApiException.notFound();
            }
            EnglishV2.pattern(it);
            it.put("status", hidden ? "hidden" : "active");
            store.put(file(id), it);
            return it;
        });
        return Res.ok(view(p, sessions(readChecks(store)), false));
    }

    private Res check(Req req) throws IOException {
        ObjectNode body = req.json(Req.ONE_MB);
        Fields.only(body, "where", "ref", "key", "answers", "question", "patterns");
        String where = Fields.oneOf(body, "where", Set.of("explain_again"), null);
        String ref = Fields.str(body, "ref", 128, true);
        String key = Fields.str(body, "key", 64, true);
        if (ref.contains("/") || key.contains("/")) {
            throw ApiException.badRequest("ref and key cannot contain \"/\".");
        }
        int answers = Fields.integer(body, "answers", 1, 100, true).intValue();
        Long question = Fields.integer(body, "question", 0, 999, false);
        List<Hit> hits = readHits(body);
        Check c = new Check(where, ref, key, answers, null, question == null ? null : question.intValue(), null);
        boolean applied = store.write(() -> apply(app, c, hits));
        return Res.ok(Map.of("applied", applied));
    }
}
