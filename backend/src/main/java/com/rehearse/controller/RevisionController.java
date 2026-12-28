package com.rehearse.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.http.Request;
import com.rehearse.common.http.Response;
import com.rehearse.common.http.Router;
import com.rehearse.common.validation.Fields;
import com.rehearse.common.validation.Ids;
import com.rehearse.service.RevisionService;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static com.rehearse.model.StoryForms.MAX_TEXT;
import static com.rehearse.model.StoryForms.partNames;

/**
 * The revision list endpoints (docs/api/04-daily-practice.md): checks each request, then calls {@link RevisionService}.
 */
public final class RevisionController {

    private final RevisionService revision;

    public RevisionController(RevisionService revision) {
        this.revision = revision;
    }

    public void register(Router r) {
        r.get("/api/revision", this::list);
        r.get("/api/revision/summary", this::summary);
        r.post("/api/revision", this::addPicked);
        r.post("/api/revision/results", this::results);
        r.get("/api/revision/{id}", this::one);
        r.post("/api/revision/{id}/attempts", this::attempt);
        r.delete("/api/revision/{id}", this::remove);
    }

    /** The revision list: all, or only one view such as due. */
    private Response list(Request req) throws IOException {
        String view = req.query("view");
        return Response.ok(revision.list(view == null ? "all" : view));
    }

    /** The counts for Home's revision card. */
    private Response summary(Request req) throws IOException {
        return Response.ok(revision.summary());
    }

    /** One revision item with its steps. */
    private Response one(Request req) throws IOException {
        return Response.ok(revision.one(req.id("id")));
    }

    /** Takes an item off the list, with Undo. */
    private Response remove(Request req) throws IOException {
        return Response.undo(revision.remove(req.id("id")));
    }

    private Response addPicked(Request req) throws IOException {
        ObjectNode body = req.json(Request.ONE_MB);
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
        return Response.ok(revision.addPicked(scorecard, items));
    }

    private Response attempt(Request req) throws IOException {
        String id = req.id("id");
        ObjectNode body = req.json(Request.ONE_MB);
        Fields.only(body, "where", "answer", "result");
        String where = Fields.oneOf(body, "where", Set.of("session"), "session");
        String answer = Fields.str(body, "answer", MAX_TEXT, false);
        ObjectNode result = Fields.object(body, "result", false);
        if (result != null && result.has("parts") && !result.get("parts").isNull()) {
            result.set("parts", partNames(result, "parts"));
        }
        return Response.created(revision.attempt(id, where, answer, result));
    }

    private Response results(Request req) throws IOException {
        ObjectNode body = req.json(Request.ONE_MB);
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
        List<RevisionService.Result> results = new ArrayList<>();
        for (JsonNode r : list) {
            results.add(new RevisionService.Result(r.path("item").asText(), r.path("attempt").asInt(),
                    r.path("score").asDouble(), r.get("missing"),
                    r.hasNonNull("parts") ? partNames(r, "parts") : null));
        }
        return Response.ok(Map.of("items", revision.results(results)));
    }
}
