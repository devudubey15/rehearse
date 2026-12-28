package com.rehearse.controller;

import com.rehearse.app.ApiTestBase;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class InterviewControllerTest extends ApiTestBase {

    static final String STATE = "{id:'iv1', startedAt:5, status:'live', settings:{round:'technical'}, "
            + "plan:{topics:[]}, state:{phase:'topics'}}";

    @Test
    void theInterviewIsSavedInPiecesAndReadBackWhole() throws Exception {
        assertEquals(204, get("/api/interview").status());
        assertEquals(204, put("/api/interview", j(STATE)).status());
        assertEquals(204,
                put("/api/interview/turns/1", j("{interview:'iv1', who:'me', text:'An answer', via:'typed'}"))
                .status());
        assertEquals(204, put("/api/interview/turns/0", j("{interview:'iv1', who:'ai', text:'Hi'}")).status());
        assertEquals(204,
                put("/api/interview/turns/1",
                j("{interview:'iv1', who:'me', text:'An answer', via:'typed', judgement:{score:3}}")).status());
        assertEquals(204,
                put("/api/interview/editor", j("{interview:'iv1', code:'class A {}', query:null, designNotes:null}"))
                .status());
        assertEquals(204, put("/api/interview/parts/topic-0", j("{interview:'iv1', piece:{score:7}}")).status());

        JsonNode iv = get("/api/interview").json();
        assertEquals("live", iv.path("status").asText());
        assertEquals("topics", iv.path("state").path("phase").asText());
        assertEquals(2, iv.path("turns").size());
        assertEquals("Hi", iv.path("turns").get(0).path("text").asText());
        assertEquals(3, iv.path("turns").get(1).path("judgement").path("score").asInt());
        assertEquals("class A {}", iv.path("editor").path("code").asText());
        assertEquals(7, iv.path("parts").path("topic-0").path("score").asInt());
        assertFalse(iv.has("v"));
        assertTrue(exists("interview/turns/00001.json"));
    }

    @Test
    void onlyOneInterviewAtATime() throws Exception {
        put("/api/interview", j(STATE));
        Reply other = put("/api/interview", j("{id:'iv2', status:'live'}"));
        assertEquals(409, other.status());
        assertEquals("conflict", other.code());
        assertEquals(409, put("/api/interview/turns/0", j("{interview:'old', who:'ai', text:'late'}")).status());
        assertEquals(400, put("/api/interview", j("{id:'iv1', status:'live', turns:[]}")).status());
        assertEquals(400, put("/api/interview", j("{id:'iv1', status:'done'}")).status());
        assertEquals(400, put("/api/interview/turns/abc", j("{interview:'iv1', who:'ai'}")).status());
        assertEquals(400, put("/api/interview/turns/0", j("{interview:'iv1', who:'robot'}")).status());
    }

    @Test
    void endingWithoutAScorecardOnlyMarksTheDay() throws Exception {
        String today = get("/api/calendar").json().path("today").asText();
        // Plain discard: the day does not count.
        put("/api/interview", j(STATE));
        assertEquals(200, delete("/api/interview").status());
        assertFalse(get("/api/calendar").json().path("days").has(today));
        // Nothing to end: 204 and nothing marked.
        assertEquals(204, delete("/api/interview?practised=1").status());
        assertFalse(get("/api/calendar").json().path("days").has(today));
        // Ended without a scorecard: the day counts, but no scorecard and no interview count.
        put("/api/interview", j(STATE));
        assertEquals(200, delete("/api/interview?practised=1").status());
        assertEquals(204, get("/api/interview").status());
        JsonNode cal = get("/api/calendar").json();
        assertTrue(cal.path("days").has(today));
        assertEquals(0, cal.path("days").path(today).path("interviews").asInt());
        assertEquals(1, cal.path("streak").path("current").asInt());
        assertEquals(0, get("/api/scorecards").json().path("scorecards").size());
    }

    @Test
    void piecesNeedAnOngoingInterview() throws Exception {
        assertEquals(404, put("/api/interview/turns/0", j("{interview:'iv1', who:'ai', text:'x'}")).status());
    }

    @Test
    void discardThenUndoUnlessANewOneStarted() throws Exception {
        assertEquals(204, delete("/api/interview").status());
        put("/api/interview", j(STATE));
        put("/api/interview/turns/0", j("{interview:'iv1', who:'ai', text:'Hi'}"));
        Reply d = delete("/api/interview");
        assertEquals(200, d.status());
        assertEquals(204, get("/api/interview").status());
        assertEquals(200, post("/api/undo/" + d.json().path("undo").asText(), "{}").status());
        assertEquals(1, get("/api/interview").json().path("turns").size());

        Reply d2 = delete("/api/interview");
        put("/api/interview", j("{id:'iv2', status:'planning'}"));
        assertEquals(409, post("/api/undo/" + d2.json().path("undo").asText(), "{}").status());
    }

    @Test
    void aFinishedInterviewIsCleanedUp() throws Exception {
        put("/api/interview", j(STATE));
        // A crash right after the scorecard was saved: the interview is still there.
        app.store.writeVoid(() -> app.store.put("scorecards/iv1/scorecard.json", j("{id:'iv1'}")));
        assertEquals(204, get("/api/interview").status());
        assertFalse(exists("interview"));
        assertEquals(409, put("/api/interview", j(STATE)).status(), "a late save cannot bring it back");
    }
}
