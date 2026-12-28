package com.rehearse.controller;

import com.rehearse.app.ApiTestBase;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class ScorecardControllerTest extends ApiTestBase {

    static String body(String id, long at) {
        return "{scorecard:{id:'" + id + "', at:" + at + ", minutes:22,"
                + " settings:{type:'notes', role:'Java Developer', round:'technical', exp:'fresher'},"
                + " evaluation:{overall:6.4, verdict:'Lean hire', english:{score:5.5, hindiCount:2, "
                + "patterns:[{name:'past tense', count:3}]},"
                + "  communication:{score:7, habit:'answer_first'},"
                + "  questions:[{n:0, q:'What is polymorphism?', score:3, subject:'Java', topic:'Polymorphism'},"
                + "             {n:1, q:'Reverse a list', score:5, kind:'coding', topic:'Linked lists'},"
                + "             {n:2, q:'Index?', score:1, subject:'SQL', topic:'indexing'}]},"
                + " stats:{wpm:112, fillersPerMin:0.8, voicePct:80}, focus:{habit:'answer_first'}, turns:[{who:'ai', "
                + "text:'Hi'}]},"
                + " revision:["
                + "  {kind:'question', question:0, text:'What is polymorphism?', keyPoints:['dispatch'], "
                + "subject:'Java', topic:'Polymorphism'},"
                + "  {kind:'question', question:2, text:'Index?', subject:'SQL', topic:'Indexing'},"
                + "  {kind:'question', question:1, text:'q3'}, {kind:'question', question:3, text:'q4 is over the "
                + "cap'}],"
                + " englishPatterns:{answers:9, patterns:["
                + "  {id:'past_tense_projects', label:'Past tense for projects', rule:'A finished project is told in "
                + "the past.', hits:3,"
                + "   examples:[{said:'I am building a chat app', better:'I built a chat app'}]},"
                + "  {id:'basically', label:'Saying basically', rule:'Start with the answer.', hits:0}]}}";
    }

    @Test
    void savingAScorecardUpdatesEverythingOnce() throws Exception {
        put("/api/interview", j("{id:'sc1', status:'reporting'}"));
        Reply r = post("/api/scorecards", j(body("sc1", 1766300000000L)));
        assertEquals(201, r.status(), r.text());
        JsonNode sum = r.json();
        assertEquals("notes", sum.path("type").asText());
        assertEquals(6.4, sum.path("overall").asDouble());
        assertEquals(5.5, sum.path("english").asDouble());
        assertTrue(sum.path("fix").isNull());
        assertEquals(204, get("/api/interview").status(), "the finished interview is gone");

        JsonNode progress = get("/api/progress").json();
        JsonNode entry = progress.path("entries").get(0);
        assertEquals(3, entry.path("questions").size());
        assertEquals("DSA", entry.path("questions").get(1).path("subject").asText(), "coding counts under DSA");
        assertEquals(112, entry.path("speaking").path("wpm").asInt());
        assertEquals(2, entry.path("speaking").path("hindiAnswers").asInt());
        assertEquals("answer_first", entry.path("habit").asText());
        assertEquals(3, progress.path("topics").size());

        JsonNode items = get("/api/revision").json().path("items");
        assertEquals(3, items.size(), "3 questions at most");
        assertEquals("2026-12-22", items.get(0).path("due").asText());
        assertTrue(exists("revision/sc1-q0.json"));
        JsonNode patterns = get("/api/english/patterns").json().path("patterns");
        assertEquals(1, patterns.size(), "a pattern that did not come up is not made");
        assertEquals("past_tense_projects", patterns.get(0).path("id").asText());
        assertEquals("interview", patterns.get(0).path("seen").get(0).path("where").asText());
        assertEquals("sc1", patterns.get(0).path("seen").get(0).path("ref").asText());
        assertFalse(exists("revision/sc1-q3.json"));
        assertEquals(1, get("/api/calendar").json().path("days").path("2026-12-21").path("interviews").asInt());

        // Sending it again (after a 507, say) adds nothing twice.
        assertEquals(201, post("/api/scorecards", j(body("sc1", 1766300000000L))).status());
        assertEquals(3, get("/api/revision").json().path("items").size());
        assertEquals(1, get("/api/english/patterns").json().path("patterns").get(0).path("seen").size(),
                "counted once");
        assertEquals(1, get("/api/progress").json().path("entries").size());
        assertEquals(3, get("/api/topics").json().path("subjects").size());
        assertEquals(1, get("/api/calendar").json().path("days").path("2026-12-21").path("interviews").asInt());
    }

    @Test
    void theListIsNewestFirstAndDeleteKeepsRevision() throws Exception {
        post("/api/scorecards", j(body("old", 1000)));
        post("/api/scorecards", j(body("new", 2000)));
        JsonNode list = get("/api/scorecards").json().path("scorecards");
        assertEquals("new", list.get(0).path("id").asText());
        assertEquals(1, get("/api/scorecards?limit=1").json().path("scorecards").size());

        Reply d = delete("/api/scorecards/old");
        assertEquals(200, d.status());
        assertEquals(404, get("/api/scorecards/old").status());
        assertEquals(1, get("/api/progress").json().path("entries").size());
        assertTrue(exists("revision/old-q0.json"), "revision items stay");
        post("/api/undo/" + d.json().path("undo").asText(), "{}");
        assertEquals(2, get("/api/progress").json().path("entries").size());
    }

    @Test
    void fixMyMistakesProgressShowsInTheList() throws Exception {
        post("/api/scorecards", j(body("sc1", 1000)));
        assertEquals(204, put("/api/scorecards/sc1/fix", j("{stepsDone:1, steps:2, learn:{position:4}}")).status());
        JsonNode one = get("/api/scorecards/sc1").json();
        assertEquals(4, one.path("fix").path("learn").path("position").asInt());
        assertEquals(1, one.path("summary").path("fix").path("done").asInt());
        assertEquals(2, get("/api/scorecards").json().path("scorecards").get(0).path("fix").path("total").asInt());
        assertTrue(get("/api/calendar").json().path("days").path("2026-12-21").path("fix").asBoolean());
        assertEquals(404, put("/api/scorecards/none/fix", j("{stepsDone:1, steps:2}")).status());
        assertEquals(400, put("/api/scorecards/sc1/fix", j("{steps:2}")).status());
    }

    @Test
    void recheckChangesTheScoreProgressAndRevision() throws Exception {
        post("/api/scorecards", j(body("sc1", 1000)));
        Reply r = post("/api/scorecards/sc1/questions/2/recheck",
                j("{score:4, reason:'Named the B+ tree.', provider:'anthropic', model:'best'}"));
        assertEquals(200, r.status(), r.text());
        assertEquals(4, r.json().path("score").asInt());
        assertEquals(1, r.json().path("rechecked").path("from").asInt());
        assertEquals(4,
                get("/api/progress").json().path("entries").get(0).path("questions").get(2).path("score").asInt());
        assertEquals(404, get("/api/revision/sc1-q2").status(), "the item left the list");
        assertEquals("recheck", app.store.read("revision/sc1-q2.json").path("removedBy").asText());
        assertEquals(409, post("/api/scorecards/sc1/questions/2/recheck", j("{score:5}")).status());
        assertEquals(404, post("/api/scorecards/sc1/questions/9/recheck", j("{score:5}")).status());
        assertEquals(400, post("/api/scorecards/sc1/questions/0/recheck", j("{score:7}")).status());
    }

    @Test
    void hrRoundsHaveNoType() throws Exception {
        Reply r = post("/api/scorecards", j("{scorecard:{id:'hr1', settings:{round:'hr', type:'notes'}}}"));
        assertTrue(r.json().path("type").isNull());
        assertEquals(400, post("/api/scorecards", j("{scorecard:{at:1}}")).status());
    }
}
