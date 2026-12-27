package com.rehearse.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.error.ApiException;
import com.rehearse.common.json.Json;
import com.rehearse.common.time.TimeSource;
import com.rehearse.common.validation.Fields;
import com.rehearse.common.validation.Ids;
import com.rehearse.model.StoryForms;
import com.rehearse.repository.DailyRepository;

import java.util.function.Predicate;

import static com.rehearse.common.json.JsonFields.putScore;

/**
 * My answers (DAILY-11, DAILY-12) and My stories (DAILY-16): the answers to the questions every
 * interview has, built only from the user's own facts, with their practice tries.
 */
public final class MyAnswersService {

    /** One practice try as the page sends it. */
    public record Practice(double seconds, ArrayNode keyPointsHit, ArrayNode partsHit, Long fillers) {
    }

    private final DailyRepository repo;
    private final TimeSource time;

    public MyAnswersService(DailyRepository repo, TimeSource time) {
        this.repo = repo;
        this.time = time;
    }

    static boolean isStory(JsonNode a) {
        return "story".equals(a.path("kind").asText());
    }

    /**
     * An answer for a reply. Answers saved before stories existed read with empty story fields, and
     * their practice tries with {@code "partsHit": []}.
     */
    static ObjectNode answerView(ObjectNode a, String... drop) {
        ObjectNode out = Fields.view(a, drop);
        if (!out.has("storyKind")) {
            out.putNull("storyKind");
        }
        if (!out.has("competencies")) {
            out.putArray("competencies");
        }
        if (!out.has("parts")) {
            out.putNull("parts");
        }
        if (!out.has("followUps")) {
            out.putArray("followUps");
        }
        for (JsonNode p : out.path("practice")) {
            if (p instanceof ObjectNode po && !po.has("partsHit")) {
                po.putArray("partsHit");
            }
        }
        return out;
    }

    private ObjectNode mustAnswer(String id) {
        ObjectNode a = repo.answer(id);
        if (a == null) {
            throw ApiException.notFound();
        }
        return a;
    }

    public ObjectNode one(String id) {
        return answerView(mustAnswer(id));
    }

    /** All answers, only stories, or only the others; without their practice tries. */
    public ArrayNode list(String kind) {
        Predicate<ObjectNode> keep = switch (kind == null ? "all" : kind) {
            case "all" -> a -> true;
            case "story" -> MyAnswersService::isStory;
            case "answers" -> a -> !isStory(a);
            default -> throw ApiException.badRequest("kind must be story or answers.");
        };
        ArrayNode out = Json.MAPPER.createArrayNode();
        for (ObjectNode a : repo.answers()) {
            if (keep.test(a)) {
                out.add(answerView(a, "practice"));
            }
        }
        return out;
    }

    /** A new answer from its checked fields (question to followUps). */
    public ObjectNode add(ObjectNode fields) {
        ObjectNode a = Json.MAPPER.createObjectNode();
        a.put("id", Ids.newId());
        a.setAll(fields);
        a.putArray("practice");
        a.put("updatedAt", time.now());
        repo.writeVoid(() -> repo.putAnswer(a));
        return answerView(a);
    }

    /**
     * Changes an answer. The story fields of {@code body} are checked again with the saved answer's kind:
     * on an answer that is not a story they must be empty.
     */
    public ObjectNode change(String id, ObjectNode changes, ObjectNode body) {
        ObjectNode a = repo.write(() -> {
            ObjectNode old = mustAnswer(id);
            old.setAll(changes);
            old.setAll(StoryForms.storyFields(body, isStory(old)));
            old.put("updatedAt", time.now());
            repo.putAnswer(old);
            return old;
        });
        return answerView(a);
    }

    /** Moves the answer to the trash; returns the id for Undo. */
    public String delete(String id) {
        return repo.write(() -> {
            mustAnswer(id);
            return repo.trashAnswer(id);
        });
    }

    /** One practice try; the parts told are only for stories. */
    public ObjectNode practice(String id, Practice p) {
        ObjectNode a = repo.write(() -> {
            ObjectNode ans = mustAnswer(id);
            if (!p.partsHit().isEmpty() && !isStory(ans)) {
                throw ApiException.badRequest("The field \"partsHit\" is only for stories (kind \"story\").");
            }
            ArrayNode list = ans.withArray("practice");
            ObjectNode t = list.addObject();
            t.put("n", list.size() - 1);
            t.put("at", time.now());
            putScore(t, "seconds", p.seconds());
            t.set("keyPointsHit", p.keyPointsHit().deepCopy());
            t.set("partsHit", p.partsHit());
            t.put("fillers", p.fillers() == null ? 0 : p.fillers());
            repo.putAnswer(ans);
            return ans;
        });
        return answerView(a);
    }
}
