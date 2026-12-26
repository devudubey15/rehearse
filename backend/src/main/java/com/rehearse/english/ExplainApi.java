package com.rehearse.english;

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
import com.rehearse.store.Store;

import java.io.IOException;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Explain practice (DAILY-18, docs/api/04-daily-practice.md): one small file per day,
 * explain/&lt;YYYY-MM-DD&gt;.json. The page picks the prompts and makes each check with one AI call;
 * the server keeps them, counts the English patterns of each check (DAILY-17) and marks the day for
 * the calendar (DAILY-14).
 */
public final class ExplainApi {

    static final int MAX_PROMPTS = 5;
    /** "Try again with the fix" is the second and last try of a prompt. */
    static final int MAX_TRIES = 2;
    static final int MAX_TEXT = 20_000;
    static final int MAX_CORRECTIONS = 10;
    static final Set<String> FROM_KINDS = Set.of("answer", "my_answer", "story", "topic", "starter");
    static final Set<String> STATUSES = Set.of("in_progress", "stopped", "done");
    /** The form of a day, YYYY-MM-DD. */
    static final java.util.regex.Pattern DATE = java.util.regex.Pattern.compile("[0-9]{4}-[0-9]{2}-[0-9]{2}");

    private final App app;
    private final Store store;

    public ExplainApi(App app) {
        this.app = app;
        this.store = app.store;
    }

    public void register(Router r) {
        r.get("/api/explain", this::days);
        r.get("/api/explain/{date}", req -> Res.ok(Fields.view(mustDay(date(req)))));
        r.put("/api/explain/{date}", this::change);
        r.post("/api/explain/{date}/tries", this::addTry);
        r.post("/api/explain/{date}/tries/{prompt}/{n}/check", this::addCheck);
    }

    static String file(String date) {
        return "explain/" + date + ".json";
    }

    private static String date(Req req) {
        String s = req.param("date");
        try {
            if (s == null || !DATE.matcher(s).matches()) {
                throw new DateTimeParseException("bad", String.valueOf(s), 0);
            }
            return LocalDate.parse(s).toString();
        } catch (DateTimeParseException e) {
            throw ApiException.badRequest("Days are written YYYY-MM-DD.");
        }
    }

    private ObjectNode mustDay(String date) {
        ObjectNode d = store.read(file(date));
        if (d == null) {
            throw ApiException.notFound("No explain practice that day.");
        }
        return d;
    }

    // ---------- GET /api/explain ----------

    private Res days(Req req) {
        int days = 7;
        String q = req.query("days");
        if (q != null) {
            if (!q.matches("[0-9]{1,2}") || Integer.parseInt(q) < 1 || Integer.parseInt(q) > 60) {
                throw ApiException.badRequest("days must be from 1 to 60.");
            }
            days = Integer.parseInt(q);
        }
        LocalDate today = LocalDate.parse(app.today());
        ArrayNode out = Json.MAPPER.createArrayNode();
        for (int i = 0; i < days; i++) {
            String date = today.minusDays(i).toString();
            ObjectNode d;
            try {
                d = store.read(file(date));
            } catch (ApiException e) {
                continue; // a damaged day: leave it out
            }
            if (d == null) {
                continue;
            }
            ObjectNode s = out.addObject();
            s.put("date", date);
            s.put("status", d.path("status").asText());
            int prompts = d.path("prompts").size();
            s.put("prompts", prompts);
            ArrayNode scores = s.putArray("scores");
            for (int p = 0; p < prompts; p++) {
                ArrayNode pair = scores.addArray();
                for (int n = 0; n < MAX_TRIES; n++) {
                    JsonNode t = findTry(d, p, n);
                    JsonNode score = t == null ? null : t.path("check").get("score");
                    if (score != null && score.isNumber()) {
                        pair.add(score);
                    } else {
                        pair.addNull();
                    }
                }
            }
        }
        return Res.ok(Map.of("days", out));
    }

    // ---------- PUT /api/explain/{date} ----------

    private Res change(Req req) throws IOException {
        String date = date(req);
        if (date.compareTo(app.today()) > 0) {
            throw ApiException.badRequest("The day cannot be in the future.");
        }
        ObjectNode body = req.json(Req.ONE_MB);
        Fields.only(body, "focus", "prompts", "status");
        ObjectNode focus = Fields.object(body, "focus", false);
        ArrayNode prompts = body.has("prompts") && !body.get("prompts").isNull() ? readPrompts(body) : null;
        String status = body.hasNonNull("status") ? Fields.oneOf(body, "status", STATUSES, null) : null;
        if (prompts == null && focus == null && status == null) {
            throw ApiException.badRequest("Send the prompts, or a status.");
        }
        ObjectNode day = store.write(() -> {
            ObjectNode d = store.read(file(date));
            if (d == null) {
                if (prompts == null) {
                    throw ApiException.notFound("No explain practice that day: send its prompts first.");
                }
                d = Json.MAPPER.createObjectNode();
                d.put("date", date);
                d.put("status", "in_progress");
                d.putNull("focus");
                d.putArray("tries");
            }
            if (prompts != null) {
                if (d.path("tries").size() > 0) {
                    throw ApiException.conflict("The prompts cannot change after a try.");
                }
                d.set("prompts", prompts);
            }
            if (focus != null) {
                d.set("focus", focus);
            }
            if (status != null) {
                d.put("status", status);
            }
            store.put(file(date), d);
            return d;
        });
        return Res.ok(Fields.view(day));
    }

    private static ArrayNode readPrompts(ObjectNode body) {
        ArrayNode given = Fields.array(body, "prompts", MAX_PROMPTS, true);
        if (given.isEmpty()) {
            throw Fields.bad("prompts");
        }
        ArrayNode out = Json.MAPPER.createArrayNode();
        for (JsonNode p : given) {
            if (!(p instanceof ObjectNode o)) {
                throw Fields.bad("prompts");
            }
            ObjectNode from = Fields.object(o, "from", true);
            ObjectNode f = Json.MAPPER.createObjectNode();
            f.put("kind", Fields.oneOf(from, "kind", FROM_KINDS, null));
            String ref = Fields.str(from, "ref", 200, false);
            if (ref == null) {
                f.putNull("ref");
            } else {
                f.put("ref", ref);
            }
            Long question = Fields.integer(from, "question", 0, 100_000, false);
            if (question != null) {
                f.put("question", question);
            }
            ObjectNode prompt = Json.MAPPER.createObjectNode();
            prompt.set("from", f);
            prompt.put("text", Fields.str(o, "text", 2_000, true));
            ArrayNode seconds = Fields.array(o, "seconds", 2, true);
            if (seconds.size() != 2 || !seconds.get(0).canConvertToInt() || !seconds.get(1).canConvertToInt()
                    || !seconds.get(0).isIntegralNumber() || !seconds.get(1).isIntegralNumber()
                    || seconds.get(0).asInt() < 0 || seconds.get(0).asInt() > seconds.get(1).asInt()
                    || seconds.get(1).asInt() > 3_600) {
                throw Fields.bad("seconds");
            }
            prompt.set("seconds", seconds.deepCopy());
            out.add(prompt);
        }
        return out;
    }

    // ---------- tries and checks ----------

    private static ObjectNode findTry(JsonNode day, int prompt, int n) {
        for (JsonNode t : day.path("tries")) {
            if (t.path("prompt").asInt(-1) == prompt && t.path("n").asInt(-1) == n && t instanceof ObjectNode o) {
                return o;
            }
        }
        return null;
    }

    /**
     * A check as the page sends it. It is kept as sent, except that the server reads the score and the
     * corrections (pattern, label, rule, said, better and why), which count the English patterns (DAILY-17).
     */
    private static List<EnglishApi.Hit> readCheck(ObjectNode check) {
        Fields.number(check, "score", 0, 5, true);
        ArrayNode corrections = Fields.array(check, "corrections", MAX_CORRECTIONS, false);
        return EnglishApi.hitsOfCorrections(corrections);
    }

    private Res addTry(Req req) throws IOException {
        String date = date(req);
        ObjectNode body = req.json(Req.ONE_MB);
        Fields.only(body, "prompt", "n", "answer", "seconds", "voice", "check");
        int prompt = Fields.integer(body, "prompt", 0, MAX_PROMPTS - 1, true).intValue();
        int n = Fields.integer(body, "n", 0, MAX_TRIES - 1, true).intValue();
        String answer = Fields.str(body, "answer", MAX_TEXT, false);
        Long seconds = Fields.integer(body, "seconds", 0, 100_000, false);
        boolean voice = Fields.bool(body, "voice", false);
        ObjectNode check = Fields.object(body, "check", false);
        List<EnglishApi.Hit> hits = check == null ? null : readCheck(check);
        ObjectNode day = store.write(() -> {
            ObjectNode d = mustDay(date);
            if (prompt >= d.path("prompts").size()) {
                throw ApiException.badRequest("There is no such prompt that day.");
            }
            if (n > 0 && findTry(d, prompt, n - 1) == null) {
                throw ApiException.badRequest("The first try of this prompt comes before the second.");
            }
            ObjectNode old = findTry(d, prompt, n);
            if (old != null && !old.path("check").isNull() && !old.path("check").isMissingNode()) {
                throw ApiException.conflict("This try is already checked.");
            }
            ObjectNode t = old != null ? old : d.withArray("tries").addObject();
            t.removeAll();
            t.put("prompt", prompt);
            t.put("n", n);
            t.put("at", app.now());
            t.put("answer", answer == null ? "" : answer);
            if (seconds == null) {
                t.putNull("seconds");
            } else {
                t.put("seconds", seconds);
            }
            t.put("voice", voice);
            fill(d, t, check, hits, date);
            store.put(file(date), d);
            return d;
        });
        return Res.created(Fields.view(day));
    }

    private Res addCheck(Req req) throws IOException {
        String date = date(req);
        int prompt = req.number("prompt", MAX_PROMPTS - 1);
        int n = req.number("n", MAX_TRIES - 1);
        ObjectNode body = req.json(Req.ONE_MB);
        Fields.only(body, "check");
        ObjectNode check = Fields.object(body, "check", true);
        List<EnglishApi.Hit> hits = readCheck(check);
        ObjectNode day = store.write(() -> {
            ObjectNode d = mustDay(date);
            ObjectNode t = findTry(d, prompt, n);
            if (t == null) {
                throw ApiException.notFound("There is no such try.");
            }
            if (!t.path("check").isNull() && !t.path("check").isMissingNode()) {
                throw ApiException.conflict("This try is already checked.");
            }
            fill(d, t, check, hits, date);
            store.put(file(date), d);
            return d;
        });
        return Res.ok(Fields.view(day));
    }

    /** Puts the check on a try (or marks it waiting), and counts its English patterns. In Store.write. */
    private void fill(ObjectNode day, ObjectNode t, ObjectNode check, List<EnglishApi.Hit> hits, String date)
            throws IOException {
        if (check == null) {
            t.putNull("check");
            t.putNull("checkedAt");
            return;
        }
        t.set("check", check);
        t.put("checkedAt", app.now());
        int prompt = t.path("prompt").asInt();
        String key = "p" + prompt + "-t" + t.path("n").asInt();
        // One explained answer; each correction with a pattern is one sample of this prompt (DAILY-17).
        EnglishApi.apply(app, new EnglishApi.Check("practice", date, key, 1, null, null, prompt), hits);
        Activity.explain(store, app.today());
    }
}
