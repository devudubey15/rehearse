package com.rehearse.storage;

import com.rehearse.common.validation.Ids;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.json.Json;

import java.io.IOException;

/**
 * The calendar's days (DAILY-14): activity/&lt;YYYY-MM-DD&gt;.json, one small file per day with practice.
 * Ids instead of counts make saving the same scorecard twice harmless.
 */
public final class Activity {

    private Activity() {
    }

    public static String file(String day) {
        return "activity/" + day + ".json";
    }

    public static ObjectNode read(Store store, String day) {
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
    public static void interview(Store store, String day, String scorecard) throws IOException {
        addId(store, day, "interviews", scorecard);
    }

    /**
     * Marks an interview ended without a scorecard (INT-37): the day counts, nothing else does. Call inside
     * Store.write.
     */
    public static void ended(Store store, String day, String interview) throws IOException {
        addId(store, day, "ended", interview);
    }

    /** Marks Fix my mistakes work on a scorecard. Call inside Store.write. */
    public static void fix(Store store, String day, String scorecard) throws IOException {
        addId(store, day, "fix", scorecard);
    }

    /** Counts one revision try. Call inside Store.write. */
    public static void revision(Store store, String day) throws IOException {
        ObjectNode d = read(store, day);
        d.put("revision", d.path("revision").asInt() + 1);
        store.put(file(day), d);
    }

    /** Marks explain practice on a day (DAILY-18). Call inside Store.write. */
    public static void explain(Store store, String day) throws IOException {
        ObjectNode d = read(store, day);
        if (!d.path("explain").asBoolean(false)) {
            d.put("explain", true);
            store.put(file(day), d);
        }
    }

    /**
     * Records the study minutes of one study timer run on a day (STUDY-15), keeping the larger number
     * per run, so a late or repeated call never lowers it. Returns the day's total. Call inside Store.write.
     */
    public static int study(Store store, String day, String run, long minutes) throws IOException {
        ObjectNode d = read(store, day);
        ObjectNode study = d.withObjectProperty("study");
        if (minutes > study.path(run).asLong(0)) {
            study.put(run, minutes);
            store.put(file(day), d);
        }
        return studyMinutes(d);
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

    public static boolean practised(ObjectNode d) {
        return d != null
                && (d.path("interviews").size() > 0 || d.path("ended").size() > 0 || d.path("fix").size() > 0
                || d.path("revision").asInt() > 0
                || d.path("explain").asBoolean(false) || studyMinutes(d) >= STUDY_DAY_MIN);
    }

    /** A day with at least this many study minutes counts as practised (STUDY-15, draft). */
    public static final int STUDY_DAY_MIN = 30;

    /** The study minutes of an activity day, all runs together. */
    public static int studyMinutes(ObjectNode activity) {
        int sum = 0;
        if (activity != null) {
            for (JsonNode m : activity.path("study")) {
                sum += m.asInt();
            }
        }
        return sum;
    }
}
