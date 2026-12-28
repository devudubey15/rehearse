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
import com.rehearse.common.validation.Ids;
import com.rehearse.model.ClarityForms;
import com.rehearse.service.ScorecardService;

import java.io.IOException;
import java.util.Map;
import java.util.Set;

/**
 * The scorecard endpoints (docs/api/03-scorecards.md): this controller checks the form of each request
 * and hands it to {@link ScorecardService}.
 */
public final class ScorecardController {

    /** The largest finished interview with its scorecard and transcript. */
    private static final long SCORECARD_BODY = 8 * Request.ONE_MB;

    private final ScorecardService scorecards;

    public ScorecardController(ScorecardService scorecards) {
        this.scorecards = scorecards;
    }

    public void register(Router r) {
        r.get("/api/scorecards", this::list);
        r.post("/api/scorecards", this::save);
        r.get("/api/scorecards/{id}", this::one);
        r.delete("/api/scorecards/{id}", this::delete);
        r.put("/api/scorecards/{id}/fix", this::fix);
        r.put("/api/scorecards/{id}/clarity", this::clarity);
        r.post("/api/scorecards/{id}/questions/{n}/recheck", this::recheck);
    }

    private Response list(Request req) {
        String limitText = req.query("limit");
        int limit = Integer.MAX_VALUE;
        if (limitText != null) {
            if (!limitText.matches("[0-9]{1,6}")) {
                throw ApiException.badRequest("limit must be a number.");
            }
            limit = Integer.parseInt(limitText);
        }
        ArrayNode out = Json.MAPPER.createArrayNode();
        scorecards.list(limit).forEach(out::add);
        return Response.ok(Map.of("scorecards", out));
    }

    private Response one(Request req) {
        return Response.ok(scorecards.one(req.id("id")));
    }

    private Response save(Request req) throws IOException {
        ObjectNode body = req.json(SCORECARD_BODY);
        ObjectNode sc = Fields.object(body, "scorecard", true);
        String id = Ids.check(Fields.str(sc, "id", 128, true));
        Fields.integer(sc, "at", 0, Long.MAX_VALUE, false);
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
            if (!(i instanceof ObjectNode) || !i.path("note").isTextual() || !i.path("section").isTextual()) {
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
        ObjectNode english = Fields.object(body, "englishPatterns", false);
        ObjectNode summary = scorecards.save(
                new ScorecardService.NewScorecard(id, sc, coverage, noteIssues, revision, english));
        return Response.created(summary);
    }

    private Response delete(Request req) {
        return Response.undo(scorecards.delete(req.id("id")));
    }

    private Response fix(Request req) throws IOException {
        String id = req.id("id");
        ObjectNode body = req.json(Request.ONE_MB);
        Fields.integer(body, "stepsDone", 0, 100, true);
        Fields.integer(body, "steps", 0, 100, true);
        scorecards.fix(id, body);
        return Response.empty();
    }

    /** ENG-07: the words that were not clear, from the page's comparison after the second listen. */
    private Response clarity(Request req) throws IOException {
        String id = req.id("id");
        scorecards.clarity(id, ClarityForms.clean(req.json(Request.ONE_MB)));
        return Response.empty();
    }

    private Response recheck(Request req) throws IOException {
        String id = req.id("id");
        int n = req.number("n", 100_000);
        ObjectNode body = req.json(Request.ONE_MB);
        double score = Fields.number(body, "score", 0, 5, true);
        String reason = Fields.str(body, "reason", 5000, false);
        Fields.str(body, "provider", 200, false);
        String model = Fields.str(body, "model", 200, false);
        return Response.ok(scorecards.recheck(id, n, score, reason, model));
    }
}
