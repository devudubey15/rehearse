package com.rehearse.common.json;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;

/** Small helpers for writing fields of JSON objects. */
public final class JsonFields {

    private JsonFields() {
    }

    /** Copies a value into a field; a missing value becomes null. */
    public static void copy(ObjectNode to, String field, JsonNode value) {
        to.set(field, value == null || value.isMissingNode() ? Json.MAPPER.nullNode() : value.deepCopy());
    }

    /** Writes a score as a whole number when it is one (4, not 4.0). */
    public static void putScore(ObjectNode o, String field, double score) {
        if (score == Math.rint(score)) {
            o.put(field, (int) score);
        } else {
            o.put(field, score);
        }
    }
}
