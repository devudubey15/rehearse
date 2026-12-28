package com.rehearse.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.error.ApiException;
import com.rehearse.common.http.Request;
import com.rehearse.common.http.Response;
import com.rehearse.common.http.Router;
import com.rehearse.common.json.Json;
import com.rehearse.common.validation.Fields;
import com.rehearse.service.EnglishPatterns;
import com.rehearse.service.ExplainService;

import java.io.IOException;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static com.rehearse.service.ExplainService.MAX_PROMPTS;
import static com.rehearse.service.ExplainService.MAX_TRIES;

/**
 * The explain practice endpoints (DAILY-18, docs/api/04-daily-practice.md): checks each request's form,
 * then calls {@link ExplainService}.
 */
public final class ExplainController {

    static final int MAX_TEXT = 20_000;
    static final int MAX_CORRECTIONS = 10;
    static final Set<String> FROM_KINDS = Set.of("answer", "my_answer", "story", "topic", "starter");
    static final Set<String> STATUSES = Set.of("in_progress", "stopped", "done");

    private final ExplainService explain;

    public ExplainController(ExplainService explain) {
        this.explain = explain;
    }

    public void register(Router r) {
        r.get("/api/explain", this::days);
        r.get("/api/explain/{date}", this::day);
        r.put("/api/explain/{date}", this::change);
        r.post("/api/explain/{date}/tries", this::addTry);
        r.post("/api/explain/{date}/tries/{prompt}/{n}/check", this::addCheck);
    }

    /** One day of explain practice, or an empty day. */
    private Response day(Request req) throws IOException {
        return Response.ok(explain.day(date(req)));
    }

    private static String date(Request req) {
        String s = req.param("date");
        try {
            if (s == null || !ExplainService.isDay(s)) {
                throw new DateTimeParseException("bad", String.valueOf(s), 0);
            }
            return LocalDate.parse(s).toString();
        } catch (DateTimeParseException e) {
            throw ApiException.badRequest("Days are written YYYY-MM-DD.");
        }
    }

    private Response days(Request req) {
        int days = 7;
        String q = req.query("days");
        if (q != null) {
            if (!q.matches("[0-9]{1,2}") || Integer.parseInt(q) < 1 || Integer.parseInt(q) > 60) {
                throw ApiException.badRequest("days must be from 1 to 60.");
            }
            days = Integer.parseInt(q);
        }
        return Response.ok(Map.of("days", explain.days(days)));
    }

    private Response change(Request req) throws IOException {
        String date = date(req);
        explain.notInTheFuture(date);
        ObjectNode body = req.json(Request.ONE_MB);
        Fields.only(body, "focus", "prompts", "status");
        ObjectNode focus = Fields.object(body, "focus", false);
        ArrayNode prompts = body.has("prompts") && !body.get("prompts").isNull() ? readPrompts(body) : null;
        String status = body.hasNonNull("status") ? Fields.oneOf(body, "status", STATUSES, null) : null;
        if (prompts == null && focus == null && status == null) {
            throw ApiException.badRequest("Send the prompts, or a status.");
        }
        return Response.ok(explain.change(date, focus, prompts, status));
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

    /**
     * A check as the page sends it. It is kept as sent, except that the server reads the score and the
     * corrections (pattern, label, rule, said, better and why), which count the English patterns (DAILY-17).
     */
    private static List<EnglishPatterns.Hit> readCheck(ObjectNode check) {
        Fields.number(check, "score", 0, 5, true);
        ArrayNode corrections = Fields.array(check, "corrections", MAX_CORRECTIONS, false);
        return EnglishPatterns.hitsOfCorrections(corrections);
    }

    private Response addTry(Request req) throws IOException {
        String date = date(req);
        ObjectNode body = req.json(Request.ONE_MB);
        Fields.only(body, "prompt", "n", "answer", "seconds", "voice", "check");
        int prompt = Fields.integer(body, "prompt", 0, MAX_PROMPTS - 1, true).intValue();
        int n = Fields.integer(body, "n", 0, MAX_TRIES - 1, true).intValue();
        String answer = Fields.str(body, "answer", MAX_TEXT, false);
        Long seconds = Fields.integer(body, "seconds", 0, 100_000, false);
        boolean voice = Fields.bool(body, "voice", false);
        ObjectNode check = Fields.object(body, "check", false);
        List<EnglishPatterns.Hit> hits = check == null ? null : readCheck(check);
        return Response.created(
                explain.addTry(date, new ExplainService.NewTry(prompt, n, answer, seconds, voice, check, hits)));
    }

    private Response addCheck(Request req) throws IOException {
        String date = date(req);
        int prompt = req.number("prompt", MAX_PROMPTS - 1);
        int n = req.number("n", MAX_TRIES - 1);
        ObjectNode body = req.json(Request.ONE_MB);
        Fields.only(body, "check");
        ObjectNode check = Fields.object(body, "check", true);
        List<EnglishPatterns.Hit> hits = readCheck(check);
        return Response.ok(explain.addCheck(date, prompt, n, check, hits));
    }
}
