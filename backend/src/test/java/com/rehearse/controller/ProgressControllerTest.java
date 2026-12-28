package com.rehearse.controller;

import com.rehearse.app.ApiTestBase;
import com.rehearse.storage.DataLayout;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class ProgressControllerTest extends ApiTestBase {

    @Test
    void topicsAreMatchedWithoutCaseAndCanBeRenamedAndMerged() throws Exception {
        JsonNode added = post("/api/topics",
                j("{topics:[{name:'HashMap internals', subject:'Java'}, {name:'hashmap internals', subject:'java'},"
                + "{name:'Maps', subject:'Java', sections:['n-0001']}]}")).json().path("topics");
        String hashMap = added.get(0).path("id").asText();
        assertEquals(hashMap, added.get(1).path("id").asText(), "same topic, any case");
        String maps = added.get(2).path("id").asText();

        post("/api/scorecards",
                j("{scorecard:{id:'sc1', at:1, "
                        + "evaluation:{questions:[{n:0, subject:'Java', topic:'Maps', score:2}]}}}"));

        assertEquals(409, patch("/api/topics/" + maps, j("{name:'HashMap Internals'}")).status());
        assertEquals("Collections",
                patch("/api/topics/" + maps, j("{subject:'Collections'}")).json().path("subject").asText());
        assertEquals(2, get("/api/topics").json().path("subjects").size());

        JsonNode into = post("/api/topics/" + maps + "/merge", j("{into:'" + hashMap + "'}")).json();
        assertEquals("n-0001", into.path("sections").get(0).asText());
        JsonNode progress = get("/api/progress").json();
        assertEquals(1, progress.path("topics").size(), "merged topics are left out");
        JsonNode q = progress.path("entries").get(0).path("questions").get(0);
        assertEquals(hashMap, q.path("topic").asText(), "old scores follow the merge");
        assertEquals("Java", q.path("subject").asText());
        assertTrue(!q.has("topicName"));
        assertEquals(400, post("/api/topics/" + hashMap + "/merge", j("{into:'" + hashMap + "'}")).status());
        assertEquals(400, post("/api/topics/" + hashMap + "/merge", j("{into:'" + maps + "'}")).status());
        assertEquals(404, patch("/api/topics/none", j("{name:'x'}")).status());

        // A later interview naming the merged topic still lands on the topic it was merged into.
        post("/api/scorecards",
                j("{scorecard:{id:'sc2', at:2, evaluation:{questions:[{n:0, subject:'Collections', topic:'maps', "
                        + "score:4}]}}}"));
        assertEquals(hashMap,
                get("/api/progress").json().path("entries").get(1).path("questions").get(0).path("topic").asText());
    }

    @Test
    void entriesKeepTheHabitsAndCompetenciesOfHowTheUserExplained() throws Exception {
        Reply r = post("/api/scorecards", j("{scorecard:{id:'hr1', at:1, evaluation:{"
                + "communication:{score:6, habit:'answer_first', habits:["
                + "  {id:'answer_first', count:4, of:6, examples:['…'], tip:'…', phrase:'The short answer is…'},"
                + "  {id:'Bad Name', count:1, of:6}, {id:'result_number', count:'two', of:6}, {id:'own_part', "
                + "count:2, of:6}]},"
                + "competencies:[{id:'pressure', state:'weak', question:6}, {id:'teamwork', state:'not_asked', "
                + "question:null},"
                + "  {id:'ownership', state:'shown', question:2}, {id:'conflict', state:'great', question:1}],"
                + "questions:[{n:0, subject:'HR', topic:'Handling pressure', score:2}]}}}"));
        assertEquals(201, r.status(), "a wrong detail in the feedback never refuses the interview");
        JsonNode e = get("/api/progress").json().path("entries").get(0);
        assertEquals(6, e.path("communication").asInt());
        assertEquals("[{\"id\":\"answer_first\",\"count\":4,\"of\":6},{\"id\":\"own_part\",\"count\":2,\"of\":6}]",
                e.path("habits").toString());
        assertEquals(
                "[{\"id\":\"pressure\",\"state\":\"weak\",\"question\":6},{\"id\":\"ownership\",\"state\":\"shown\","
                + "\"question\":2}]",
                e.path("competencies").toString(), "only shown and weak, in a known form");

        // An entry saved before these fields existed reads with empty lists.
        String old = file(DataLayout.progressFile("hr1")).replaceAll(",\"habits\":\\[[^\\]]*\\]", "")
                .replaceAll(",\"competencies\":\\[[^\\]]*\\]", "");
        assertTrue(!old.contains("habits"), old);
        app.store.writeVoid(
                () -> app.store.put(DataLayout.progressFile("hr1"),
                (com.fasterxml.jackson.databind.node.ObjectNode) LOOSE.readTree(old)));
        JsonNode e2 = get("/api/progress").json().path("entries").get(0);
        assertEquals("[]", e2.path("habits").toString());
        assertEquals("[]", e2.path("competencies").toString());
    }
}
