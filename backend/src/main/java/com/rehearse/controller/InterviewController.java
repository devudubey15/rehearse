package com.rehearse.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.error.ApiException;
import com.rehearse.common.http.Request;
import com.rehearse.common.http.Response;
import com.rehearse.common.http.Router;
import com.rehearse.common.validation.Fields;
import com.rehearse.common.validation.Ids;
import com.rehearse.service.InterviewService;

import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * The ongoing interview, saved in small pieces so it survives a crash (docs/api/02-interview.md): the controller.
 * It reads and checks the request; {@link InterviewService} does the work.
 */
public final class InterviewController {

    static final Set<String> STATUSES = Set.of("planning", "live", "paused", "reporting");
    static final int MAX_TEXT = 200_000;

    private final InterviewService interview;

    public InterviewController(InterviewService interview) {
        this.interview = interview;
    }

    public void register(Router r) {
        r.get("/api/interview", req -> {
            ObjectNode out = interview.get();
            return out == null ? Response.empty() : Response.ok(out);
        });
        r.put("/api/interview", this::save);
        r.put("/api/interview/turns/{n}", this::turn);
        r.put("/api/interview/editor", this::editor);
        r.put("/api/interview/parts/{key}", this::part);
        r.delete("/api/interview", req -> {
            String undo = interview.discard("1".equals(req.query("practised")));
            return undo == null ? Response.empty() : Response.ok(Map.of("undo", undo));
        });
    }

    private Response save(Request req) throws IOException {
        ObjectNode body = req.json(4 * Request.ONE_MB);
        String id = Ids.check(Fields.str(body, "id", 128, true));
        Fields.oneOf(body, "status", STATUSES, null);
        for (String f : List.of("turns", "editor", "parts")) {
            if (body.has(f)) {
                throw ApiException.badRequest("Save \"" + f + "\" with its own request.");
            }
        }
        interview.save(id, body);
        return Response.empty();
    }

    private Response turn(Request req) throws IOException {
        int n = req.number("n", 99_999);
        ObjectNode body = req.json(256 * 1024);
        Fields.oneOf(body, "who", Set.of("ai", "me"), null);
        if (body.has("via") && !body.get("via").isNull()) {
            Fields.oneOf(body, "via", Set.of("voice", "typed", "skip"), null);
        }
        interview.turn(n, body);
        return Response.empty();
    }

    private Response editor(Request req) throws IOException {
        ObjectNode body = req.json(3 * Request.ONE_MB);
        Fields.only(body, "interview", "code", "query", "designNotes");
        String id = Fields.str(body, "interview", 128, true);
        Map<String, String> texts = new LinkedHashMap<>();
        for (String f : List.of("code", "query", "designNotes")) {
            texts.put(f, Fields.str(body, f, MAX_TEXT, false));
        }
        interview.editor(id, texts);
        return Response.empty();
    }

    private Response part(Request req) throws IOException {
        String key = req.id("key");
        ObjectNode body = req.json(Request.ONE_MB);
        JsonNode piece = body.get("piece");
        if (piece == null) {
            throw Fields.bad("piece");
        }
        interview.part(Fields.str(body, "interview", 128, true), key, piece);
        return Response.empty();
    }
}
