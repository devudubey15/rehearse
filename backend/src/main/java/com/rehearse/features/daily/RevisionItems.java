package com.rehearse.features.daily;

import static com.rehearse.common.json.JsonFields.copy;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.json.Json;
import com.rehearse.common.time.TimeSource;

import java.time.LocalDate;

/** Makes revision items (DAILY-10): from a scorecard on its own, or when the user adds a question. */
public final class RevisionItems {

    private final TimeSource time;

    public RevisionItems(TimeSource time) {
        this.time = time;
    }

    /** One new revision item for question r.question of a scorecard (docs/api/04-daily-practice.md). */
    public ObjectNode create(String scorecard, JsonNode r, String addedBy) {
        String tomorrow = LocalDate.parse(time.today()).plusDays(1).toString();
        ObjectNode item = Json.MAPPER.createObjectNode();
        item.put("id", scorecard + "-q" + r.path("question").asInt());
        item.put("kind", "question");
        copy(item, "question", r.get("text"));
        item.set("keyPoints", r.get("keyPoints") instanceof ArrayNode a ? a.deepCopy() : Json.MAPPER.createArrayNode());
        copy(item, "subject", r.get("subject"));
        copy(item, "topic", r.get("topic"));
        item.put("story", r.path("story").asBoolean(false));
        item.put("from", scorecard);
        item.put("fromQuestion", r.path("question").asInt());
        item.put("addedAt", time.now());
        item.put("addedBy", addedBy);
        item.put("due", tomorrow);
        item.put("step", 0);
        item.put("status", "pending");
        item.putNull("removedBy");
        item.putArray("attempts");
        return item;
    }
}
