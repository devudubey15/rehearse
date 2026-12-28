package com.rehearse.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.http.Request;
import com.rehearse.common.http.Response;
import com.rehearse.common.http.Router;
import com.rehearse.common.validation.Fields;
import com.rehearse.common.validation.Ids;
import com.rehearse.service.ProgressService;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * The Progress and topic endpoints (docs/api/05-progress.md): checks each request, then calls {@link ProgressService}.
 */
public final class ProgressController {

    private final ProgressService progress;

    public ProgressController(ProgressService progress) {
        this.progress = progress;
    }

    public void register(Router r) {
        r.get("/api/progress", this::progress);
        r.get("/api/topics", this::subjects);
        r.post("/api/topics", this::addTopics);
        r.patch("/api/topics/{id}", this::change);
        r.post("/api/topics/{id}/merge", this::merge);
    }

    /** One entry per interview, for the charts on Home. */
    private Response progress(Request req) throws IOException {
        return Response.ok(progress.progress());
    }

    /** The subjects with their topics and ratings. */
    private Response subjects(Request req) throws IOException {
        return Response.ok(Map.of("subjects", progress.subjects()));
    }

    private Response addTopics(Request req) throws IOException {
        ObjectNode body = req.json(Request.ONE_MB);
        ArrayNode list = Fields.array(body, "topics", 2000, true);
        List<ProgressService.NewTopic> topics = new ArrayList<>();
        for (JsonNode t : list) {
            if (!(t instanceof ObjectNode o)) {
                throw Fields.bad("topics");
            }
            requireName(o, "name");
            requireName(o, "subject");
            Fields.texts(o, "sections", 1000, 200);
        }
        for (JsonNode t : list) {
            topics.add(new ProgressService.NewTopic(t.path("subject").asText(), t.path("name").asText(),
                    t.get("sections") instanceof ArrayNode a ? a : null));
        }
        return Response.ok(Map.of("topics", progress.addTopics(topics)));
    }

    private static String requireName(ObjectNode o, String field) {
        String s = Fields.str(o, field, 200, true);
        if (s.isBlank()) {
            throw Fields.bad(field);
        }
        return s.trim();
    }

    private Response change(Request req) throws IOException {
        String id = req.id("id");
        ObjectNode body = req.json(Request.ONE_MB);
        Fields.only(body, "name", "subject");
        String name = body.has("name") ? requireName(body, "name") : null;
        String subject = body.has("subject") ? requireName(body, "subject") : null;
        return Response.ok(progress.change(id, name, subject));
    }

    private Response merge(Request req) throws IOException {
        String id = req.id("id");
        ObjectNode body = req.json(Request.ONE_MB);
        String into = Ids.check(Fields.str(body, "into", 128, true));
        return Response.ok(progress.merge(id, into));
    }
}
