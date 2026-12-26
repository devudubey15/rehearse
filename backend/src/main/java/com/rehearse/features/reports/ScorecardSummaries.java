package com.rehearse.features.reports;

import static com.rehearse.common.json.JsonFields.copy;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.json.Json;
import com.rehearse.features.progress.Topics;

import com.rehearse.common.validation.Fields;

import java.io.IOException;
import java.util.List;

/** What a scorecard gives the other lists: its summary for the history list and its Progress entry. */
public final class ScorecardSummaries {

    private ScorecardSummaries() {
    }

    /** The small summary for the list (HIST-01, PERF-03). */
    public static ObjectNode summaryOf(ObjectNode sc, ObjectNode fix) {
        JsonNode settings = sc.path("settings");
        JsonNode eval = sc.path("evaluation");
        String round = settings.path("round").asText("");
        ObjectNode s = Json.MAPPER.createObjectNode();
        s.put("id", sc.path("id").asText());
        s.set("at", sc.get("at"));
        copy(s, "minutes", sc.get("minutes"));
        if (round.equals("hr") || round.equals("managerial")) {
            s.putNull("type");
        } else {
            copy(s, "type", settings.get("type"));
        }
        copy(s, "role", settings.get("role"));
        copy(s, "round", settings.get("round"));
        copy(s, "exp", settings.get("exp"));
        copy(s, "verdict", eval.get("verdict"));
        copy(s, "overall", eval.get("overall"));
        copy(s, "english", eval.path("english").get("score"));
        if (fix == null) {
            s.putNull("fix");
        } else {
            ObjectNode f = s.putObject("fix");
            f.set("done", fix.get("stepsDone"));
            f.set("total", fix.get("steps"));
        }
        return s;
    }

    /**
     * This scorecard's Progress entry (docs/api/05-progress.md): the scores per question with their topic,
     * and the speaking figures. Topic names are matched to the topic list; new topics are made.
     */
    public static ObjectNode progressEntry(ObjectNode sc, Topics topics, boolean imported) throws IOException {
        JsonNode settings = sc.path("settings");
        JsonNode eval = sc.path("evaluation");
        JsonNode stats = sc.path("stats");
        ObjectNode summary = summaryOf(sc, null);
        ObjectNode e = Json.MAPPER.createObjectNode();
        e.put("scorecard", sc.path("id").asText());
        e.set("at", sc.get("at"));
        copy(e, "round", settings.get("round"));
        e.set("type", summary.get("type"));
        copy(e, "minutes", sc.get("minutes"));
        copy(e, "overall", eval.get("overall"));
        copy(e, "english", eval.path("english").get("score"));
        copy(e, "communication", eval.path("communication").get("score"));
        ObjectNode speaking = e.putObject("speaking");
        for (String f : List.of("fillersPerMin", "wpm", "pauseBeforeSecs", "pauseInsideSecs", "hedges")) {
            copy(speaking, f, stats.get(f));
        }
        copy(speaking, "hindiAnswers", eval.path("english").get("hindiCount"));
        copy(speaking, "voicePct", stats.get("voicePct"));
        JsonNode patterns = eval.path("english").get("patterns");
        e.set("englishPatterns", patterns instanceof ArrayNode ? patterns.deepCopy() : Json.MAPPER.createArrayNode());
        JsonNode habit = sc.path("focus").get("habit");
        copy(e, "habit", habit != null && !habit.isNull() ? habit : eval.path("communication").get("habit"));
        e.set("habits", habitsOf(eval.path("communication").get("habits")));
        e.set("competencies", competenciesOf(eval.get("competencies")));
        ArrayNode qs = e.putArray("questions");
        if (imported) {
            e.put("imported", true);
        }
        JsonNode list = eval.path("questions");
        for (int i = 0; i < list.size(); i++) {
            JsonNode q = list.get(i);
            String kind = q.path("kind").asText("question");
            String subject = q.path("subject").asText("").trim();
            if (subject.isEmpty()) {
                subject = switch (kind) {
                    case "coding" -> "DSA";
                    case "sql" -> "SQL";
                    case "design" -> "System design";
                    default -> "Other";
                };
            }
            String name = q.path("topic").asText("").trim();
            ObjectNode pq = qs.addObject();
            pq.put("n", q.path("n").asInt(i));
            if (name.isEmpty()) {
                pq.putNull("topic");
            } else {
                pq.put("topic", topics.resolve(subject, name, null).path("id").asText());
            }
            pq.put("topicName", name);
            pq.put("subject", subject);
            copy(pq, "score", q.get("score"));
            pq.put("kind", kind);
        }
        return e;
    }

    /**
     * The habits that repeated (SCORE-22), for Progress: only their name and counts. An item whose form
     * is wrong is skipped, so a scorecard is never refused over a detail of its feedback.
     */
    static ArrayNode habitsOf(JsonNode habits) {
        ArrayNode out = Json.MAPPER.createArrayNode();
        if (!(habits instanceof ArrayNode list)) {
            return out;
        }
        for (JsonNode h : list) {
            if (out.size() >= 10) {
                break;
            }
            JsonNode count = h.get("count");
            JsonNode of = h.get("of");
            if (!h.path("id").isTextual() || !Fields.NAME.matcher(h.path("id").asText()).matches()
                    || count == null || !count.canConvertToInt() || count.asInt() < 0
                    || of == null || !of.canConvertToInt() || of.asInt() < 0) {
                continue;
            }
            ObjectNode o = out.addObject();
            o.put("id", h.path("id").asText());
            o.put("count", count.asInt());
            o.put("of", of.asInt());
        }
        return out;
    }

    /** The competencies that came up (SCORE-24, PROG-11): shown or weak, with their question. */
    static ArrayNode competenciesOf(JsonNode competencies) {
        ArrayNode out = Json.MAPPER.createArrayNode();
        if (!(competencies instanceof ArrayNode list)) {
            return out;
        }
        for (JsonNode c : list) {
            if (out.size() >= 30) {
                break;
            }
            String state = c.path("state").asText("");
            if (!c.path("id").isTextual() || !Fields.NAME.matcher(c.path("id").asText()).matches()
                    || !(state.equals("shown") || state.equals("weak"))) {
                continue; // not_asked, or a wrong form
            }
            ObjectNode o = out.addObject();
            o.put("id", c.path("id").asText());
            o.put("state", state);
            JsonNode q = c.get("question");
            if (q != null && q.canConvertToInt() && q.asInt() >= 0) {
                o.put("question", q.asInt());
            } else {
                o.putNull("question");
            }
        }
        return out;
    }
}
