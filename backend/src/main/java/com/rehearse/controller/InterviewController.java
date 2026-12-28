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

    /** The largest whole interview (plan, diary and settings). */
    private static final long INTERVIEW_BODY = 4 * Request.ONE_MB;

    /** The largest single turn. */
    private static final long TURN_BODY = 256 * 1024;

    /** The largest editor state (code and its runs). */
    private static final long EDITOR_BODY = 3 * Request.ONE_MB;

    static final Set<String> STATUSES = Set.of("planning", "live", "paused", "reporting");
    static final int MAX_TEXT = 200_000;

    private final InterviewService interview;

    public InterviewController(InterviewService interview) {
        this.interview = interview;
    }

    public void register(Router r) {
        r.get("/api/interview", this::current);
        r.put("/api/interview", this::save);
        r.put("/api/interview/turns/{n}", this::turn);
        r.put("/api/interview/editor", this::editor);
        r.put("/api/interview/parts/{key}", this::part);
        r.delete("/api/interview", this::discard);
    }

    /** The unfinished interview, or 204 when there is none. */
    private Response current(Request req) throws IOException {
        return Response.okOrEmpty(interview.get());
    }

    /** Ends the interview without a scorecard; with practised=1 the day still counts (INT-37). */
    private Response discard(Request req) throws IOException {
        String undo = interview.discard("1".equals(req.query("practised")));
        return undo == null ? Response.empty() : Response.undo(undo);
    }

    private Response save(Request req) throws IOException {
        ObjectNode body = req.json(INTERVIEW_BODY);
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
        ObjectNode body = req.json(TURN_BODY);
        Fields.oneOf(body, "who", Set.of("ai", "me"), null);
        if (body.has("via") && !body.get("via").isNull()) {
            Fields.oneOf(body, "via", Set.of("voice", "typed", "skip"), null);
        }
        interview.turn(n, body);
        return Response.empty();
    }

    private Response editor(Request req) throws IOException {
        ObjectNode body = req.json(EDITOR_BODY);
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
