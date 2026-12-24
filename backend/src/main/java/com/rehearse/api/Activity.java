package com.rehearse.api;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.Json;
import com.rehearse.store.Store;

import java.io.IOException;

/**
 * The calendar's days (DAILY-14): activity/&lt;YYYY-MM-DD&gt;.json, one small file per day with practice.
 * Ids instead of counts make saving the same scorecard twice harmless.
 */
final class Activity {

    private Activity() {
    }

    static String file(String day) {
        return "activity/" + day + ".json";
    }

    static ObjectNode read(Store store, String day) {
        ObjectNode d = store.read(file(day));
        if (d == null) {
            d = Json.MAPPER.createObjectNode();
            d.put("day", day);
            d.putArray("interviews");
            d.putArray("fix");
            d.put("revision", 0);
        }
        return d;
    }

    /** Adds an interview (a scorecard id) to a day. Call inside Store.write. */
    static void interview(Store store, String day, String scorecard) throws IOException {
        addId(store, day, "interviews", scorecard);
    }

    /** Marks an interview ended without a scorecard (INT-37): the day counts, nothing else does. Call inside Store.write. */
    static void ended(Store store, String day, String interview) throws IOException {
        addId(store, day, "ended", interview);
    }

    /** Marks Fix my mistakes work on a scorecard. Call inside Store.write. */
    static void fix(Store store, String day, String scorecard) throws IOException {
        addId(store, day, "fix", scorecard);
    }

    /** Counts one revision try. Call inside Store.write. */
    static void revision(Store store, String day) throws IOException {
        ObjectNode d = read(store, day);
        d.put("revision", d.path("revision").asInt() + 1);
        store.put(file(day), d);
    }

    /** Marks explain practice on a day (DAILY-18). Call inside Store.write. */
    static void explain(Store store, String day) throws IOException {
        ObjectNode d = read(store, day);
        if (!d.path("explain").asBoolean(false)) {
            d.put("explain", true);
            store.put(file(day), d);
        }
    }

    private static void addId(Store store, String day, String field, String id) throws IOException {
        ObjectNode d = read(store, day);
        ArrayNode list = d.withArray(field);
        for (JsonNode x : list) {
            if (id.equals(x.asText())) {
                return;
            }
        }
        list.add(id);
        store.put(file(day), d);
    }

    static boolean practised(ObjectNode d) {
        return d != null && (d.path("interviews").size() > 0 || d.path("ended").size() > 0 || d.path("fix").size() > 0 || d.path("revision").asInt() > 0
                || d.path("explain").asBoolean(false));
    }
}
