package com.rehearse.model;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.error.ApiException;
import com.rehearse.common.json.Json;
import com.rehearse.common.validation.Fields;

import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * The form of a story's fields (SCORE-09, DAILY-16) in requests to My answers and the revision list.
 * The story kind and competency lists are drafts kept in the page, so only their form is checked.
 */
public final class StoryForms {

    private StoryForms() {
    }

    public static final int MAX_TEXT = 20_000;

    /** The five parts of a story (SCORE-09, DAILY-16), in the order they are told. */
    static final List<String> STORY_PARTS = List.of("situation", "task", "action", "result", "learning");
    /** The fields that only a story has (DAILY-16). */
    static final List<String> STORY_FIELDS = List.of("storyKind", "competencies", "parts", "followUps");
    /**
     * The form of a story kind or a competency name. The lists themselves are drafts kept in the page,
     * so the server checks only the form, and the lists can change without a server change.
     */
    static final int MAX_COMPETENCIES = 10;
    static final int MAX_FOLLOW_UPS = 10;
    /** A list of story part names (a try's partsHit, or a check's parts): known names, each once. */
    public static ArrayNode partNames(JsonNode body, String field) {
        ArrayNode given = Fields.array(body, field, STORY_PARTS.size(), false);
        ArrayNode out = Json.MAPPER.createArrayNode();
        Set<String> seen = new HashSet<>();
        for (JsonNode p : given) {
            if (!p.isTextual() || !STORY_PARTS.contains(p.asText())) {
                throw Fields.bad(field);
            }
            if (seen.add(p.asText())) {
                out.add(p.asText());
            }
        }
        return out;
    }

    /**
     * The story fields of a request, checked: only the fields the body has. On an answer that is not
     * a story, a story field is refused unless it is empty (null or []), so a page that always sends
     * them still works.
     */
    public static ObjectNode storyFields(ObjectNode body, boolean story) {
        ObjectNode out = Json.MAPPER.createObjectNode();
        for (String f : STORY_FIELDS) {
            JsonNode v = body.get(f);
            if (v == null) {
                continue;
            }
            if (!story) {
                if (v.isNull() || (v.isArray() && v.isEmpty())) {
                    continue;
                }
                throw ApiException.badRequest("The field \"" + f + "\" is only for stories (kind \"story\").");
            }
            switch (f) {
                case "storyKind" -> {
                    String k = Fields.str(body, f, 40, false);
                    if (k != null && !Fields.NAME.matcher(k).matches()) {
                        throw Fields.bad(f);
                    }
                    out.put(f, k == null ? "other" : k);
                }
                case "competencies" -> out.set(f, names(body, f, MAX_COMPETENCIES));
                case "parts" -> out.set(f, parts(body));
                default -> out.set(f, followUps(body));
            }
        }
        return out;
    }

    /** Short names (competencies), each once. */
    private static ArrayNode names(JsonNode body, String field, int max) {
        ArrayNode out = Json.MAPPER.createArrayNode();
        Set<String> seen = new HashSet<>();
        for (JsonNode n : Fields.array(body, field, max, false)) {
            if (!n.isTextual() || !Fields.NAME.matcher(n.asText()).matches()) {
                throw Fields.bad(field);
            }
            if (seen.add(n.asText())) {
                out.add(n.asText());
            }
        }
        return out;
    }

    /** A story's five parts: each a text, or null while the user has not told it. */
    public static ObjectNode parts(JsonNode body) {
        ObjectNode given = Fields.object(body, "parts", false);
        ObjectNode out = Json.MAPPER.createObjectNode();
        if (given != null) {
            given.fieldNames().forEachRemaining(f -> {
                if (!STORY_PARTS.contains(f)) {
                    throw Fields.bad("parts");
                }
            });
        }
        for (String p : STORY_PARTS) {
            JsonNode v = given == null ? null : given.get(p);
            if (v == null || v.isNull()) {
                out.putNull(p);
            } else if (!v.isTextual() || v.asText().length() > MAX_TEXT) {
                throw Fields.bad("parts");
            } else {
                out.put(p, v.asText());
            }
        }
        return out;
    }

    /** The AI's short questions about missing parts, with the user's replies: [{q, a}]. */
    private static ArrayNode followUps(JsonNode body) {
        ArrayNode out = Json.MAPPER.createArrayNode();
        for (JsonNode f : Fields.array(body, "followUps", MAX_FOLLOW_UPS, false)) {
            JsonNode q = f.get("q");
            JsonNode a = f.get("a");
            if (!(f instanceof ObjectNode o) || o.size() > 2 || q == null || !q.isTextual()
                    || q.asText().length() > 2000
                    || (a != null && !a.isNull() && (!a.isTextual() || a.asText().length() > MAX_TEXT))
                    || (o.size() == 2 && a == null)) {
                throw Fields.bad("followUps");
            }
            ObjectNode item = out.addObject();
            item.put("q", q.asText());
            item.put("a", a == null || a.isNull() ? "" : a.asText());
        }
        return out;
    }

}
