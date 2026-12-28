package com.rehearse.model;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.error.ApiException;
import com.rehearse.common.json.Json;
import com.rehearse.common.validation.Fields;

import java.util.Set;

/**
 * The form of "Words that were not clear" (ENG-07, docs/api/03-scorecards.md): the page compares the words itself, so
 * the server checks only the form and keeps the known fields.
 */
public final class ClarityForms {

    private ClarityForms() {
    }

    public static final int MAX_WORDS = 10;
    /** Why a word counts as not clear: the user typed over it, the second listen heard another word, or it was unsure. */
    static final Set<String> WHY = Set.of("typed", "differs", "unsure");
    /** The longest recording is far below a day. */
    private static final double MAX_SECONDS = 86_400;

    /** {"words": [{"w", "heard"?, "q", "n", "start", "end", "why", "times"}], "count"}, as a clean copy. */
    public static ObjectNode clean(ObjectNode body) {
        Fields.only(body, "words", "count");
        ArrayNode words = Fields.array(body, "words", MAX_WORDS, true);
        ObjectNode out = Json.MAPPER.createObjectNode();
        ArrayNode list = out.putArray("words");
        for (JsonNode w : words) {
            if (!(w instanceof ObjectNode o)) {
                throw Fields.bad("words");
            }
            list.add(word(o));
        }
        long count = Fields.integer(body, "count", 0, 100_000, true);
        if (count < list.size()) {
            throw ApiException.badRequest("count is all the words before the cut, so it is at least their number.");
        }
        out.put("count", count);
        return out;
    }

    private static ObjectNode word(ObjectNode o) {
        Fields.only(o, "w", "heard", "q", "n", "start", "end", "why", "times");
        ObjectNode w = Json.MAPPER.createObjectNode();
        w.put("w", Fields.str(o, "w", 100, true));
        String heard = Fields.str(o, "heard", 200, false);
        if (heard != null) {
            w.put("heard", heard);
        }
        w.put("q", Fields.integer(o, "q", 0, 9_999, true));
        w.put("n", Fields.integer(o, "n", 0, 99_999, true));
        double start = Fields.number(o, "start", 0, MAX_SECONDS, true);
        double end = Fields.number(o, "end", 0, MAX_SECONDS, true);
        if (end < start) {
            throw Fields.bad("end");
        }
        w.put("start", start);
        w.put("end", end);
        w.put("why", Fields.oneOf(o, "why", WHY, null));
        w.put("times", Fields.integer(o, "times", 1, 100_000, true));
        return w;
    }
}
