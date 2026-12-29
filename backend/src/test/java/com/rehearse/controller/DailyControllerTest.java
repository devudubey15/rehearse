package com.rehearse.controller;

import com.rehearse.app.ApiTestBase;
import com.rehearse.repository.DailyRepository;
import com.rehearse.storage.DataLayout;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class DailyControllerTest extends ApiTestBase {

    void scorecard() throws Exception {
        post("/api/scorecards", j("{scorecard:{id:'sc1', at:1}, revision:["
                + "{kind:'question', question:0, text:'What is an index?', keyPoints:['B+ tree']},"
                + "{kind:'question', question:2, text:'What is a deadlock?'}]}"));
    }

    @Test
    void theSameQuestionFromTwoInterviewsIsOneItem() throws Exception {
        long now = clock.millis();
        String qs = "[{q:'a'},{q:'b'}]";
        post("/api/scorecards", j("{scorecard:{id:'one', at:" + now + ", evaluation:{questions:" + qs + "}}, revision:["
                + "{kind:'question', question:0, text:'Tell me about yourself.'}]}"));
        // Another interview asks it again (other case and spaces): not added twice, by the scorecard or by a pick.
        post("/api/scorecards", j("{scorecard:{id:'two', at:" + now + ", evaluation:{questions:" + qs + "}}, revision:["
                + "{kind:'question', question:0, text:'tell me about  yourself'},"
                + "{kind:'question', question:1, text:'What is a deadlock?'}]}"));
        assertEquals(404, get("/api/revision/two-q0").status());
        assertEquals(200, get("/api/revision/two-q1").status());
        JsonNode r = post("/api/revision", j("{scorecard:'two', items:[{kind:'question', question:0,"
                + " text:'Tell me about yourself?'}]}")).json();
        assertEquals("two-q0", r.path("skipped").get(0).asText());
        // Once the first one is removed, the question can come back.
        delete("/api/revision/one-q0");
        JsonNode back = post("/api/revision", j("{scorecard:'two', items:[{kind:'question', question:0,"
                + " text:'Tell me about yourself.'}]}")).json();
        assertEquals("two-q0", back.path("added").get(0).asText());
    }

    @Test
    void scorecardItemsAreAutoAndPickedItemsAreUser() throws Exception {
        String qs = "[{q:'a'},{q:'b'},{q:'c'}]";
        long now = clock.millis();
        assertEquals(201,
                post("/api/scorecards",
                j("{scorecard:{id:'today', at:" + now + ", evaluation:{questions:" + qs + "}}, revision:["
                + "{kind:'question', question:0, text:'Q0'}]}")).status());
        assertEquals("auto", get("/api/revision/today-q0").json().path("addedBy").asText());
        // A pick: new item "user", due tomorrow; the auto one is skipped.
        JsonNode r = post("/api/revision", j("{scorecard:'today', items:[{kind:'question', question:0, text:'Q0'},"
                + "{kind:'question', question:2, text:'Q2', keyPoints:['k'], subject:'Java', topic:'HashMap'}]}"))
                .json();
        assertEquals("today-q2", r.path("added").get(0).asText());
        assertEquals("today-q0", r.path("skipped").get(0).asText());
        JsonNode item = get("/api/revision/today-q2").json();
        assertEquals("user", item.path("addedBy").asText());
        assertEquals(0, item.path("step").asInt());
        assertEquals("pending", item.path("status").asText());
        // A removed item comes back as a new one.
        delete("/api/revision/today-q2");
        JsonNode again = post("/api/revision",
                j("{scorecard:'today', items:[{kind:'question', question:2, text:'Q2'}]}")).json();
        assertEquals(1, again.path("added").size());
        assertEquals("pending", get("/api/revision/today-q2").json().path("status").asText());
        // Errors.
        assertEquals(400,
                post("/api/revision", j("{scorecard:'today', items:[{kind:'question', question:5, text:'x'}]}"))
                .status());
        assertEquals(400, post("/api/revision", j("{scorecard:'today', items:[]}")).status());
        assertEquals(404,
                post("/api/revision", j("{scorecard:'nope', items:[{kind:'question', question:0, text:'x'}]}"))
                .status());
        // Another day: 409 not_today.
        clock.addDays(1);
        Reply late = post("/api/revision", j("{scorecard:'today', items:[{kind:'question', question:1, text:'Q1'}]}"));
        assertEquals(409, late.status());
        assertEquals("not_today", late.code());
    }

    @Test
    void theStepRulesMoveItemsTo1_3_7DaysThenLearned() throws Exception {
        scorecard();
        // A try on the same day is recorded but moves nothing: the item is not due yet.
        JsonNode early = post("/api/revision/sc1-q2/attempts",
                j("{where:'session', answer:'Two threads wait', result:{score:5}}")).json();
        assertEquals(0, early.path("step").asInt());
        assertTrue(!early.path("attempts").get(0).path("counts").asBoolean());

        clock.addDays(1); // 2026-12-22: both are due
        assertEquals(2, get("/api/revision/summary").json().path("dueToday").asInt());
        JsonNode good = post("/api/revision/sc1-q2/attempts",
                j("{answer:'Two threads wait for each other', result:{score:4}}")).json();
        assertEquals(1, good.path("step").asInt());
        assertEquals("2026-12-25", good.path("due").asText());

        // A question waits for the AI check: nothing moves until the result arrives.
        JsonNode waiting = post("/api/revision/sc1-q0/attempts",
                j("{where:'session', answer:'A B+ tree', result:null}")).json();
        assertEquals(0, waiting.path("step").asInt());
        assertEquals(1, get("/api/revision?view=waiting").json().path("items").size());
        JsonNode checked = post("/api/revision/results",
                j("{results:[{item:'sc1-q0', attempt:0, score:2, missing:'storage'}]}")).json();
        assertEquals("2026-12-23", checked.path("items").get(0).path("due").asText(), "a bad answer: back to 1 day");
        assertEquals(0, get("/api/revision?view=waiting").json().path("items").size());
        // A result for a try already checked is ignored.
        assertEquals(0,
                post("/api/revision/results", j("{results:[{item:'sc1-q0', attempt:0, score:5}]}")).json().path("items")
                .size());

        clock.addDays(3); // 2026-12-25
        assertEquals(2,
                post("/api/revision/sc1-q2/attempts", j("{answer:'x', result:{score:5}}")).json().path("step").asInt());
        clock.addDays(7); // 2027-01-01
        JsonNode learned = post("/api/revision/sc1-q2/attempts", j("{answer:'x', result:{score:4.5}}")).json();
        assertEquals("learned", learned.path("status").asText());
        assertEquals(3, learned.path("step").asInt());
        assertEquals(1, get("/api/revision?view=learned").json().path("items").size());
        assertEquals(400, get("/api/revision?view=odd").status());
    }

    @Test
    void theRevisionHoldsOnlyQuestions() throws Exception {
        scorecard();
        // Since 2026-12-21 English mistakes are patterns, not revision items (DAILY-10, DAILY-17).
        assertEquals(400,
                post("/api/scorecards",
                j("{scorecard:{id:'sc2', at:2}, revision:[{kind:'english', said:'a', better:'b'}]}")).status());
        assertEquals(404, get("/api/scorecards/sc2").status(), "a bad request saves nothing");
        for (JsonNode i : get("/api/revision").json().path("items")) {
            assertEquals("question", i.path("kind").asText());
        }
        // Questions are tried only in the revision session.
        assertEquals(400,
                post("/api/revision/sc1-q0/attempts", j("{where:'practice', answer:'x', result:null}")).status());
        assertEquals(400,
                post("/api/revision/sc1-q0/attempts", j("{where:'say_again', answer:'x', result:null}")).status());
    }

    @Test
    void removingAnItemCanBeUndone() throws Exception {
        scorecard();
        Reply d = delete("/api/revision/sc1-q0");
        assertEquals(200, d.status());
        assertEquals(1, get("/api/revision").json().path("items").size());
        assertEquals(409, post("/api/revision/sc1-q0/attempts", j("{where:'session', answer:'x'}")).status());
        post("/api/undo/" + d.json().path("undo").asText(), "{}");
        assertEquals("pending", get("/api/revision/sc1-q0").json().path("status").asText());
    }

    @Test
    void myAnswers() throws Exception {
        Reply r = post("/api/my-answers",
                j("{question:'Tell me about yourself', kind:'intro', draft:'Main student hoon', answer:'I am a "
                        + "student', keyPoints:['student','backend']}"));
        assertEquals(201, r.status(), r.text());
        String id = r.json().path("id").asText();
        assertEquals("I am a final-year student",
                put("/api/my-answers/" + id, j("{answer:'I am a final-year student'}")).json().path("answer").asText());
        assertEquals(400, put("/api/my-answers/" + id, j("{kind:'salary'}")).status());
        JsonNode p = post("/api/my-answers/" + id + "/practice", j("{seconds:74, keyPointsHit:[0], fillers:3}")).json();
        assertEquals(1, p.path("practice").size());
        assertTrue(!get("/api/my-answers").json().path("answers").get(0).has("practice"));
        assertEquals(400, post("/api/my-answers", j("{question:'q', kind:'nope'}")).status());
        Reply d = delete("/api/my-answers/" + id);
        assertEquals(404, get("/api/my-answers/" + id).status());
        post("/api/undo/" + d.json().path("undo").asText(), "{}");
        assertEquals(200, get("/api/my-answers/" + id).status());
    }

    @Test
    void myStoriesKeepTheirPartsCompetenciesAndFollowUps() throws Exception {
        Reply r = post("/api/my-answers",
                j("{question:'Tell me about a tight deadline', kind:'story', storyKind:'deadline',"
                + " draft:'Demo se 2 din pehle…', answer:'Two days before the demo…', keyPoints:['login broke','I "
                + "fixed it','on time'],"
                + " competencies:['pressure','ownership','pressure'], parts:{situation:'Two days before the demo', "
                + "action:'I fixed it'},"
                + " followUps:[{q:'What was the result?', a:'Demo time pe hua'}]}"));
        assertEquals(201, r.status(), r.text());
        String story = r.json().path("id").asText();
        assertEquals("deadline", r.json().path("storyKind").asText());
        assertEquals("[\"pressure\",\"ownership\"]", r.json().path("competencies").toString(), "each competency once");
        assertTrue(r.json().path("parts").path("task").isNull(), "a part not told yet is null");
        assertEquals(5, r.json().path("parts").size());
        assertEquals("Demo time pe hua", r.json().path("followUps").get(0).path("a").asText());

        // A story without its fields yet, and an answer that is not a story.
        JsonNode empty = post("/api/my-answers", j("{question:'A conflict in the team', kind:'story'}")).json();
        assertEquals("other", empty.path("storyKind").asText());
        assertEquals(5, empty.path("parts").size());
        Reply intro = post("/api/my-answers",
                j("{question:'Tell me about yourself', kind:'intro', competencies:[], parts:null}"));
        assertEquals(201, intro.status(), "empty story fields are fine on any answer");
        String introId = intro.json().path("id").asText();
        assertTrue(intro.json().path("storyKind").isNull());
        assertTrue(intro.json().path("parts").isNull());

        // Story fields only on a story, in the right form.
        assertEquals(400, post("/api/my-answers", j("{question:'q', kind:'intro', storyKind:'deadline'}")).status());
        assertEquals(400,
                post("/api/my-answers", j("{question:'q', kind:'story', competencies:['Pressure']}")).status());
        assertEquals(400, post("/api/my-answers", j("{question:'q', kind:'story', parts:{plot:'x'}}")).status());
        assertEquals(400, post("/api/my-answers", j("{question:'q', kind:'story', followUps:[{q:1}]}")).status());
        assertEquals(400, post("/api/my-answers", j("{question:'q', kind:'story', competencies:"
                + "['a','b','c','d','e','f','g','h','i','j','k']}")).status());

        // The two lists on Prepare.
        assertEquals(2, get("/api/my-answers?kind=story").json().path("answers").size());
        assertEquals(1, get("/api/my-answers?kind=answers").json().path("answers").size());
        assertEquals(3, get("/api/my-answers").json().path("answers").size());
        assertEquals(400, get("/api/my-answers?kind=odd").status());

        // PUT replaces the parts as a whole; kind cannot change.
        JsonNode changed = put("/api/my-answers/" + story,
                j("{parts:{result:'On time, errors 30 to 0'}, competencies:['teamwork']}")).json();
        assertTrue(changed.path("parts").path("situation").isNull());
        assertEquals("On time, errors 30 to 0", changed.path("parts").path("result").asText());
        assertEquals("[\"teamwork\"]", changed.path("competencies").toString());
        assertEquals("deadline", changed.path("storyKind").asText(), "fields not sent stay");
        assertEquals(400, put("/api/my-answers/" + introId, j("{parts:{situation:'x'}}")).status());
        assertEquals(200, put("/api/my-answers/" + introId, j("{competencies:[], keyPoints:null}")).status());
        assertEquals("[]", get("/api/my-answers/" + introId).json().path("keyPoints").toString(),
                "keyPoints null means none");

        // Practising a story also records which parts came up.
        JsonNode p = post("/api/my-answers/" + story + "/practice",
                j("{seconds:96, keyPointsHit:[0,1], partsHit:['situation','result','situation'], fillers:4}")).json();
        assertEquals("[\"situation\",\"result\"]", p.path("practice").get(0).path("partsHit").toString());
        assertEquals(400, post("/api/my-answers/" + story + "/practice", j("{seconds:5, partsHit:['plot']}")).status());
        assertEquals(400,
                post("/api/my-answers/" + introId + "/practice", j("{seconds:5, partsHit:['situation']}")).status());
        JsonNode ip = post("/api/my-answers/" + introId + "/practice", j("{seconds:60, keyPointsHit:[]}")).json();
        assertEquals("[]", ip.path("practice").get(0).path("partsHit").toString());
    }

    @Test
    void answersSavedBeforeStoriesReadWithEmptyStoryFields() throws Exception {
        app.store.writeVoid(
                () -> app.store.put(DailyRepository.answerFile("old1"),
                j("{id:'old1', question:'Why this company?', kind:'why_company',"
                + " project:null, draft:'', answer:'…', keyPoints:[], practice:[{n:0, at:1, seconds:40, "
                + "keyPointsHit:[], fillers:1}], updatedAt:1}")));
        JsonNode a = get("/api/my-answers/old1").json();
        assertTrue(a.path("storyKind").isNull());
        assertEquals("[]", a.path("competencies").toString());
        assertTrue(a.path("parts").isNull());
        assertEquals("[]", a.path("followUps").toString());
        assertEquals("[]", a.path("practice").get(0).path("partsHit").toString());
        assertTrue(!file(DailyRepository.answerFile("old1")).contains("storyKind"),
                "reading does not rewrite the file");
    }

    @Test
    void aStoryWithoutItsActionOrResultNeverCountsAsGood() throws Exception {
        assertEquals(400,
                post("/api/scorecards",
                j("{scorecard:{id:'bad', at:1}, revision:[{kind:'question', question:0, text:'q', story:'yes'}]}"))
                .status());
        assertEquals(201, post("/api/scorecards", j("{scorecard:{id:'sc3', at:1}, revision:["
                + "{kind:'question', question:6, text:'Tell me about a time you missed a deadline.', keyPoints:['x'], "
                + "story:true},"
                + "{kind:'question', question:2, text:'What is an index?', keyPoints:['B+ tree']}]}")).status());
        assertTrue(get("/api/revision/sc3-q6").json().path("story").asBoolean());
        assertTrue(!get("/api/revision/sc3-q2").json().path("story").asBoolean());

        clock.addDays(1);
        // No Result: a 5 is lowered to 3, so the step does not move.
        JsonNode noResult = post("/api/revision/sc3-q6/attempts",
                j("{where:'session', answer:'…', result:{score:5, missing:'No result', "
                        + "parts:['situation','task','action']}}")).json();
        assertEquals(3, noResult.path("attempts").get(0).path("result").path("score").asInt());
        assertEquals(0, noResult.path("step").asInt());
        // The same rule for a check that arrives later; a story with all its parts counts.
        post("/api/revision/sc3-q2/attempts", j("{where:'session', answer:'A B+ tree'}"));
        clock.addDays(1);
        post("/api/revision/sc3-q6/attempts", j("{where:'session', answer:'…'}"));
        assertEquals(400,
                post("/api/revision/results", j("{results:[{item:'sc3-q6', attempt:1, score:5, parts:['plot']}]}"))
                .status());
        JsonNode items = post("/api/revision/results", j("{results:["
                + "{item:'sc3-q6', attempt:1, score:5, parts:['situation','action','result','action']},"
                + "{item:'sc3-q2', attempt:0, score:5, parts:['situation']}]}")).json().path("items");
        assertEquals(2, items.size());
        assertEquals(1, items.get(0).path("step").asInt(), "a story with its Action and Result is good");
        assertEquals("[\"situation\",\"action\",\"result\"]",
                items.get(0).path("attempts").get(1).path("result").path("parts").toString());
        assertEquals(5, items.get(1).path("attempts").get(0).path("result").path("score").asInt(),
                "the cap is only for stories");

        // An item saved before the story flag existed reads as not a story.
        app.store.writeVoid(
                () -> app.store.put(DataLayout.revisionFile("old-q0"),
                j("{id:'old-q0', kind:'question', question:'q', keyPoints:[],"
                + " from:'old', fromQuestion:0, addedAt:1, due:'2026-12-22', step:0, status:'pending', "
                + "removedBy:null, attempts:[]}")));
        assertTrue(get("/api/revision/old-q0").json().path("story").isBoolean());
        assertTrue(!get("/api/revision/old-q0").json().path("story").asBoolean());
    }

    @Test
    void theCalendarCountsAStreakThatSurvivesTheMorning() throws Exception {
        scorecard(); // 2026-12-21 (a Monday)
        clock.addDays(1);
        post("/api/scorecards", j("{scorecard:{id:'sc2', at:2}}"));
        clock.addDays(1); // 2026-12-23: nothing yet today
        JsonNode cal = get("/api/calendar").json();
        assertEquals("2026-12-23", cal.path("today").asText());
        assertEquals(2, cal.path("streak").path("current").asInt());
        assertEquals(2, cal.path("streak").path("thisWeek").size());
        assertEquals(2, cal.path("days").size());
        clock.addDays(1); // a missed day starts again from 0
        assertEquals(0, get("/api/calendar").json().path("streak").path("current").asInt());
        assertEquals(1, get("/api/calendar?from=2026-12-22&to=2026-12-22").json().path("days").size());
        assertEquals(400, get("/api/calendar?from=2026-01-01&to=2027-12-31").status());
        assertEquals(400, get("/api/calendar?from=yesterday").status());
    }
}
