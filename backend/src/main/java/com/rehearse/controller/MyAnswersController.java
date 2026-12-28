package com.rehearse.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.http.Request;
import com.rehearse.common.http.Response;
import com.rehearse.common.http.Router;
import com.rehearse.common.json.Json;
import com.rehearse.common.validation.Fields;
import com.rehearse.model.StoryForms;
import com.rehearse.service.MyAnswersService;

import java.io.IOException;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static com.rehearse.model.StoryForms.MAX_TEXT;
import static com.rehearse.model.StoryForms.partNames;
import static com.rehearse.model.StoryForms.storyFields;

/**
 * The My answers endpoints (docs/api/04-daily-practice.md): checks each request, then calls {@link MyAnswersService}.
 */
public final class MyAnswersController {

    static final Set<String> ANSWER_KINDS = Set.of("intro", "project", "why_change", "strengths", "weaknesses",
            "career_gap", "salary", "why_company", "other", "story");

    private final MyAnswersService answers;

    public MyAnswersController(MyAnswersService answers) {
        this.answers = answers;
    }

    public void register(Router r) {
        r.get("/api/my-answers", this::list);
        r.post("/api/my-answers", this::add);
        r.get("/api/my-answers/{id}", this::one);
        r.put("/api/my-answers/{id}", this::change);
        r.delete("/api/my-answers/{id}", this::delete);
        r.post("/api/my-answers/{id}/practice", this::practice);
    }

    /** My answers, or only one kind (answer or story). */
    private Response list(Request req) throws IOException {
        return Response.ok(Map.of("answers", answers.list(req.query("kind"))));
    }

    /** One answer with its practice. */
    private Response one(Request req) throws IOException {
        return Response.ok(answers.one(req.id("id")));
    }

    /** Deletes an answer, with Undo. */
    private Response delete(Request req) throws IOException {
        return Response.undo(answers.delete(req.id("id")));
    }

    private Response add(Request req) throws IOException {
        ObjectNode body = req.json(Request.ONE_MB);
        ObjectNode a = Json.MAPPER.createObjectNode();
        String kind = Fields.oneOf(body, "kind", ANSWER_KINDS, "other");
        boolean story = kind.equals("story");
        a.put("question", Fields.str(body, "question", MAX_TEXT, true));
        a.put("kind", kind);
        a.put("project", Fields.str(body, "project", 300, false));
        a.put("draft", orEmpty(Fields.str(body, "draft", MAX_TEXT, false)));
        a.put("answer", orEmpty(Fields.str(body, "answer", MAX_TEXT, false)));
        a.set("keyPoints", Fields.texts(body, "keyPoints", 50, 2000));
        ObjectNode given = storyFields(body, story);
        if (story) {
            a.put("storyKind", given.path("storyKind").asText("other"));
            a.set("competencies",
                    given.has("competencies") ? given.get("competencies") : Json.MAPPER.createArrayNode());
            a.set("parts", given.has("parts") ? given.get("parts") : StoryForms.parts(Json.MAPPER.createObjectNode()));
            a.set("followUps", given.has("followUps") ? given.get("followUps") : Json.MAPPER.createArrayNode());
        } else {
            a.putNull("storyKind");
            a.putArray("competencies");
            a.putNull("parts");
            a.putArray("followUps");
        }
        return Response.created(answers.add(a));
    }

    private Response change(Request req) throws IOException {
        String id = req.id("id");
        ObjectNode body = req.json(Request.ONE_MB);
        Fields.only(body, "question", "draft", "answer", "keyPoints", "storyKind", "competencies", "parts",
                "followUps");
        ObjectNode changes = Json.MAPPER.createObjectNode();
        if (body.has("question")) {
            changes.put("question", Fields.str(body, "question", MAX_TEXT, true));
        }
        for (String f : List.of("draft", "answer")) {
            if (body.has(f)) {
                changes.put(f, orEmpty(Fields.str(body, f, MAX_TEXT, false)));
            }
        }
        if (body.has("keyPoints")) {
            changes.set("keyPoints", Fields.texts(body, "keyPoints", 50, 2000));
        }
        // Checked twice: first the form (as for a story), then, with the saved answer, its kind.
        storyFields(body, true);
        return Response.ok(answers.change(id, changes, body));
    }

    private Response practice(Request req) throws IOException {
        String id = req.id("id");
        ObjectNode body = req.json(Request.ONE_MB);
        double seconds = Fields.number(body, "seconds", 0, 36_000, true);
        ArrayNode hit = Fields.array(body, "keyPointsHit", 50, false);
        for (JsonNode h : hit) {
            if (!h.canConvertToInt() || h.asInt() < 0) {
                throw Fields.bad("keyPointsHit");
            }
        }
        ArrayNode partsHit = partNames(body, "partsHit");
        Long fillers = Fields.integer(body, "fillers", 0, 100_000, false);
        return Response.created(answers.practice(id, new MyAnswersService.Practice(seconds, hit, partsHit, fillers)));
    }

    private static String orEmpty(String s) {
        return s == null ? "" : s;
    }
}
