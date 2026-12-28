package com.rehearse.model;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.error.ApiException;
import com.rehearse.common.validation.Fields;
import com.rehearse.common.validation.Ids;

import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * The form of what the study timer stores (docs/api/15-study.md): types and ranges, not the timer's
 * rules, which live in the page.
 */
public final class StudyForms {

    private StudyForms() {
    }

    static final Set<String> MODES = Set.of("day", "single");
    static final Set<String> STATES = Set.of("waiting", "running", "paused", "interrupt", "done");
    static final Set<String> KINDS = Set.of("s", "b", "gap", "main");
    static final Set<String> EVENTS = Set.of("breakStart", "breakEnd", "done", "day", "warn", "begin", "wake",
            "paused");
    static final Set<String> TONES = Set.of("gong", "chime", "fanfare", "beeps", "twonote", "rising", "ding");
    static final Pattern HHMM = Pattern.compile("([01][0-9]|2[0-3]):[0-5][0-9]");
    public static final Pattern DAY = Pattern.compile("[0-9]{4}-[0-9]{2}-[0-9]{2}");
    static final int MAX_SESSIONS = 12;
    static final int MAX_SUBS = 24;
    static final int MAX_BLOCKS = 400;
    static final int MAX_MISSED = 50;

    /** The plan's form: docs/api/15-study.md, "PUT /api/study/setup". */
    public static void checkPlan(ObjectNode plan) {
        Fields.oneOf(plan, "mode", MODES, null);
        String start = Fields.str(plan, "startAt", 5, true);
        if (!start.isEmpty() && !HHMM.matcher(start).matches()) {
            throw Fields.bad("startAt");
        }
        if (!HHMM.matcher(Fields.str(plan, "deadline", 5, true)).matches()) {
            throw Fields.bad("deadline");
        }
        checkSession(Fields.object(plan, "single", true), "single");
        ObjectNode day = Fields.object(plan, "day", true);
        ArrayNode sessions = Fields.array(day, "sessions", MAX_SESSIONS, true);
        if (sessions.isEmpty()) {
            throw Fields.bad("sessions");
        }
        for (JsonNode s : sessions) {
            if (!(s instanceof ObjectNode o)) {
                throw Fields.bad("sessions");
            }
            checkSession(o, "sessions");
        }
        ArrayNode gaps = Fields.array(day, "gaps", MAX_SESSIONS, true);
        if (gaps.size() > sessions.size() - 1) {
            throw Fields.bad("gaps");
        }
        for (JsonNode g : gaps) {
            if (!(g instanceof ObjectNode o)) {
                throw Fields.bad("gaps");
            }
            Fields.integer(o, "m", 0, 300, true);
            Fields.bool(o, "wait", null);
        }
    }

    private static void checkSession(ObjectNode s, String name) {
        try {
            Fields.integer(s, "total", 5, 720, true);
            ArrayNode subs = Fields.array(s, "subs", MAX_SUBS, true);
            if (subs.isEmpty()) {
                throw Fields.bad("subs");
            }
            for (JsonNode sub : subs) {
                if (!sub.isArray() || sub.size() != 2 || !whole(sub.get(0), 1, 240) || !whole(sub.get(1), 0, 60)) {
                    throw Fields.bad("subs");
                }
            }
        } catch (ApiException e) {
            throw Fields.bad(name);
        }
    }

    private static boolean whole(JsonNode v, long min, long max) {
        return v != null && v.isIntegralNumber() && v.asLong() >= min && v.asLong() <= max;
    }

    public static void checkSounds(ObjectNode sounds) {
        Fields.number(sounds, "vol", 0, 1, true);
        ObjectNode events = Fields.object(sounds, "events", true);
        for (Map.Entry<String, JsonNode> e : events.properties()) {
            if (!EVENTS.contains(e.getKey()) || !(e.getValue() instanceof ObjectNode o)) {
                throw Fields.bad("events");
            }
            Fields.bool(o, "on", null);
            Fields.oneOf(o, "tone", TONES, null);
        }
    }

    /** The running timer's form: docs/api/15-study.md, "PUT /api/study/run". */
    public static void checkRun(ObjectNode run) {
        Ids.check(Fields.str(run, "id", 128, true));
        if (!DAY.matcher(Fields.str(run, "day", 10, true)).matches()) {
            throw Fields.bad("day");
        }
        Fields.oneOf(run, "state", STATES, null);
        Fields.oneOf(run, "mode", MODES, null);
        ArrayNode blocks = Fields.array(run, "blocks", MAX_BLOCKS, true);
        for (JsonNode b : blocks) {
            if (!(b instanceof ObjectNode o)) {
                throw Fields.bad("blocks");
            }
            try {
                Fields.oneOf(o, "k", KINDS, null);
                Fields.integer(o, "m", 0, 720, true);
                Fields.integer(o, "sess", 0, MAX_SESSIONS, true);
                Fields.integer(o, "sub", 0, MAX_SUBS, false);
            } catch (ApiException e) {
                throw Fields.bad("blocks");
            }
        }
        Fields.integer(run, "i", 0, MAX_BLOCKS, true);
        Fields.number(run, "acc", 0, 1e10, true);
        Fields.number(run, "runStart", 0, 1e14, true);
        ArrayNode spent = Fields.array(run, "spent", MAX_BLOCKS, false);
        for (JsonNode x : spent) {
            if (!x.isNumber() || x.asDouble() < 0) {
                throw Fields.bad("spent");
            }
        }
        for (String f : List.of("planStart", "startAt", "deadline", "pausedAt")) {
            Fields.number(run, f, 0, 1e14, false);
        }
        Fields.array(run, "missed", MAX_MISSED, false);
    }
}
