package com.rehearse.controller;

import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.error.ApiException;
import com.rehearse.common.http.Request;
import com.rehearse.common.http.Response;
import com.rehearse.common.http.Router;
import com.rehearse.common.json.Json;
import com.rehearse.common.validation.Fields;
import com.rehearse.service.EnglishPatterns;
import com.rehearse.service.EnglishService;

import java.io.IOException;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static com.rehearse.service.EnglishPatterns.patternId;
import static com.rehearse.service.EnglishPatterns.readHits;

/**
 * The English pattern endpoints (docs/api/04-daily-practice.md): checks each
 * request, then calls
 * {@link EnglishService}.
 */
public final class EnglishController {

    private final EnglishService english;

    public EnglishController(EnglishService english) {
        this.english = english;
    }

    public void register(Router r) {
        r.get("/api/english/patterns", this::patterns);
        r.get("/api/english/patterns/{id}", this::one);
        r.put("/api/english/patterns/{id}", this::hide);
        r.post("/api/english/checks", this::check);
    }

    /** One pattern with all its samples. */
    private Response one(Request req) throws IOException {
        return Response.ok(english.one(idParam(req)));
    }

    private Response patterns(Request req) {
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
        return Response.ok(english.list(keep, level));
    }

    private static String idParam(Request req) {
        return patternId(Json.MAPPER.getNodeFactory().textNode(req.param("id")), "id");
    }

    private Response hide(Request req) throws IOException {
        String id = idParam(req);
        ObjectNode body = req.json(Request.ONE_MB);
        Fields.only(body, "hidden");
        boolean hidden = Fields.bool(body, "hidden", null);
        return Response.ok(english.hide(id, hidden));
    }

    private Response check(Request req) throws IOException {
        ObjectNode body = req.json(Request.ONE_MB);
        Fields.only(body, "where", "ref", "key", "answers", "question", "patterns");
        String where = Fields.oneOf(body, "where", Set.of("explain_again"), null);
        String ref = Fields.str(body, "ref", 128, true);
        String key = Fields.str(body, "key", 64, true);
        if (ref.contains("/") || key.contains("/")) {
            throw ApiException.badRequest("ref and key cannot contain \"/\".");
        }
        int answers = Fields.integer(body, "answers", 1, 100, true).intValue();
        Long question = Fields.integer(body, "question", 0, 999, false);
        List<EnglishPatterns.Hit> hits = readHits(body);
        EnglishPatterns.Check c = new EnglishPatterns.Check(where, ref, key, answers, null,
                question == null ? null : question.intValue(), null);
        return Response.ok(Map.of("applied", english.check(c, hits)));
    }
}
