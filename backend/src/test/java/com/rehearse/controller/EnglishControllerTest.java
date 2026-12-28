package com.rehearse.controller;

import com.rehearse.app.ApiTestBase;
import com.rehearse.repository.EnglishRepository;
import com.rehearse.service.EnglishPatterns;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;

import java.nio.file.Files;
import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * English patterns since 2026-12-23 (DAILY-17, ENG-02): every sample stored with its question, a
 * pattern at 5 samples, the wrong count per session, and nothing learned.
 */
class EnglishControllerTest extends ApiTestBase {

    /** An Explain it again check of scorecard sc1 with n samples of one pattern. */
    static String again(String key, String pattern, int samples, Integer question) {
        StringBuilder s = new StringBuilder();
        for (int i = 0; i < samples; i++) {
            s.append(i == 0 ? "" : ",").append("{said:'I am building it ").append(key).append(i)
                    .append("', better:'I built it', why:'It is finished.'}");
        }
        return "{where:'explain_again', ref:'sc1', key:'" + key + "', answers:1,"
                + (question == null ? "" : " question:" + question + ",")
                + " patterns:[{id:'" + pattern
                + "', label:'Past tense', rule:'Finished work is told in the past.', samples:[" + s + "]}]}";
    }

    static String scorecard(String id, long at, String patterns) {
        return "{scorecard:{id:'" + id + "', at:" + at + ", evaluation:{questions:["
                + "{n:0, q:'Tell me about your last project.', score:4}, {n:1, q:'What is an index?', score:2}]}},"
                + " englishPatterns:" + patterns + "}";
    }

    JsonNode list(String query) throws Exception {
        Reply r = get("/api/english/patterns" + query);
        assertEquals(200, r.status(), r.text());
        return r.json();
    }

    @Test
    void aMistakeBecomesAPatternAtFiveSamples() throws Exception {
        assertEquals(200, post("/api/english/checks", j(again("q0-t0", "past_tense_projects", 2, 0))).status());
        JsonNode p = list("").path("patterns").get(0);
        assertEquals("new", p.path("level").asText(), "2 of 5 samples: not a pattern yet");
        assertEquals(2, p.path("sampleCount").asInt());
        JsonNode s = p.path("samples").get(0);
        assertEquals("It is finished.", s.path("why").asText());
        assertEquals("explain_again", s.path("where").asText());
        assertEquals("sc1", s.path("ref").asText());
        assertEquals("q0-t0", s.path("key").asText());
        assertEquals(0, s.path("question").asInt());
        assertTrue(s.path("q").isNull(), "no such scorecard, so the question's text is not known");
        assertTrue(s.path("prompt").isNull());
        assertEquals(app.now(), s.path("at").asLong());
        assertEquals(2, p.path("seen").get(0).path("hits").asInt(), "hits default to the samples");
        assertEquals(1, list("?level=new").path("patterns").size());
        assertEquals(0, list("?level=pattern").path("patterns").size());

        post("/api/english/checks", j(again("q1-t0", "past_tense_projects", 3, 1)));
        p = list("").path("patterns").get(0);
        assertEquals("pattern", p.path("level").asText());
        assertEquals(5, p.path("sampleCount").asInt());
        assertEquals(3, p.path("samples").size(), "the list sends only the latest 3");
        assertEquals(1, list("?level=pattern").path("patterns").size());
        assertEquals(400, get("/api/english/patterns?level=learned").status());
    }

    @Test
    void nothingIsLearned() throws Exception {
        post("/api/english/checks", j(again("q0-t0", "past_tense_projects", 1, null)));
        String before = file("english/past_tense_projects.json");
        // Many clean answers change no pattern; they only add sessions with a 0 on its chart.
        for (int i = 0; i < 6; i++) {
            assertTrue(post("/api/english/checks",
                    j("{where:'explain_again', ref:'sc" + (i + 2) + "', key:'q0-t0', answers:1, patterns:[]}"))
                    .json().path("applied").asBoolean());
        }
        assertEquals(before, file("english/past_tense_projects.json"));
        JsonNode all = list("?status=all");
        JsonNode p = all.path("patterns").get(0);
        assertEquals("active", p.path("status").asText());
        assertFalse(p.has("cleanRun"));
        assertEquals(7, all.path("sessions").size());
        assertEquals("[1,0,0,0,0,0,0]", p.path("chart").toString());
        assertEquals(0, p.path("lately").asInt(), "not in the last 5 sessions");
        assertEquals(400, get("/api/english/patterns?status=learned").status());
        assertEquals(400, put("/api/english/patterns/past_tense_projects", j("{status:'learned'}")).status());
    }

    @Test
    void sessionsAndChartsFollowTheInterviewPracticeAndExplainItAgain() throws Exception {
        long at = 1766200000000L; // before the test clock's "now"
        Reply saved = post("/api/scorecards", j(scorecard("sc1", at, "{answers:2, patterns:["
                + "{id:'past_tense_projects', label:'Past tense', rule:'R', hits:3, samples:["
                + "  {said:'I am building a chat app', better:'I built a chat app', why:'Finished.', question:0},"
                + "  {said:'I am using Redis', better:'I used Redis', why:null, question:0}]},"
                + "{id:'article_missing', label:'Articles', rule:'R2', samples:[{said:'I used database', better:'I "
                + "used a database', question:1}]}]}")));
        assertEquals(201, saved.status(), saved.text());
        put("/api/explain/2026-12-21", j(ExplainControllerTest.PROMPTS));
        post("/api/explain/2026-12-21/tries",
                j("{prompt:2, n:0, answer:'x', check:" + ExplainControllerTest.check(3, "past_tense_projects") + "}"));
        post("/api/english/checks", j(again("q1-t0", "article_missing", 1, 1)));

        JsonNode all = list("");
        JsonNode sessions = all.path("sessions");
        assertEquals(3, sessions.size());
        assertEquals("interview", sessions.get(0).path("where").asText());
        assertEquals(at, sessions.get(0).path("at").asLong());
        assertEquals(2, sessions.get(0).path("answers").asInt());
        assertEquals("practice", sessions.get(1).path("where").asText());
        assertEquals("explain_again", sessions.get(2).path("where").asText());

        JsonNode past = get("/api/english/patterns/past_tense_projects").json();
        assertEquals("[3,1,0]", past.path("chart").toString(), "the given hits count, never fewer than the samples");
        assertEquals(4, past.path("lately").asInt());
        assertEquals(3, past.path("sampleCount").asInt());
        assertEquals(3, past.path("sessions").size());
        JsonNode latest = past.path("samples").get(0);
        assertEquals("practice", latest.path("where").asText(), "latest first");
        assertEquals("Explain how a HashMap works.", latest.path("q").asText());
        JsonNode interview = past.path("samples").get(1);
        assertEquals("Tell me about your last project.", interview.path("q").asText());
        assertEquals(at, interview.path("at").asLong(), "an interview's samples carry the interview's time");
        assertEquals(at, past.path("firstAt").asLong());
        assertEquals(app.now(), past.path("lastHitAt").asLong());
        assertTrue(interview.path("prompt").isNull());

        JsonNode article = get("/api/english/patterns/article_missing").json();
        assertEquals("[1,0,1]", article.path("chart").toString());
        assertEquals("What is an index?", article.path("samples").get(0).path("q").asText(),
                "Explain it again names the question");
        assertEquals(1, article.path("samples").get(1).path("question").asInt());

        // The order: the most seen lately first (both are "new").
        assertEquals("past_tense_projects", all.path("patterns").get(0).path("id").asText());
        assertEquals(404, get("/api/english/patterns/missing_one").status());
        assertEquals(400, get("/api/english/patterns/Bad-Name").status());
    }

    @Test
    void patternsComeBeforeNewOnesAndHiddenOnesLast() throws Exception {
        post("/api/english/checks", j(again("a-t0", "word_order", 5, null)));
        post("/api/english/checks", j(again("b-t0", "past_tense_projects", 4, null)));
        post("/api/english/checks", j(again("c-t0", "article_missing", 6, null)));
        put("/api/english/patterns/article_missing", j("{hidden:true}"));
        JsonNode active = list("").path("patterns");
        assertEquals(2, active.size());
        assertEquals("word_order", active.get(0).path("id").asText(),
                "a pattern before a mistake with more hits lately");
        JsonNode all = list("?status=all").path("patterns");
        assertEquals("article_missing", all.get(2).path("id").asText());
        JsonNode hidden = list("?status=hidden").path("patterns");
        assertEquals(1, hidden.size());
        assertEquals("pattern", hidden.get(0).path("level").asText());
        // A hidden pattern is still counted and keeps its samples.
        post("/api/english/checks", j(again("d-t0", "article_missing", 1, null)));
        assertEquals(7, get("/api/english/patterns/article_missing").json().path("sampleCount").asInt());
        JsonNode shown = put("/api/english/patterns/article_missing", j("{hidden:false}")).json();
        assertEquals("active", shown.path("status").asText());
        assertEquals(3, shown.path("samples").size());
        assertEquals(7, shown.path("sampleCount").asInt());
    }

    @Test
    void limitsAndErrors() throws Exception {
        StringBuilder many = new StringBuilder();
        for (int i = 0; i < 31; i++) {
            many.append(i == 0 ? "" : ",").append("{id:'p").append(i).append("', label:'x', rule:'y', hits:1}");
        }
        assertEquals(400,
                post("/api/english/checks",
                j("{where:'explain_again', ref:'sc1', key:'k', answers:1, patterns:[" + many + "]}")).status());
        assertEquals(400, post("/api/english/checks", j(again("k", "word_order", 51, null))).status(),
                "at most 50 samples");
        assertEquals(400,
                post("/api/english/checks", j("{where:'explain_again', ref:'sc1', key:'k', answers:1, patterns:["
                + "{id:'word_order', label:'x', rule:'y', samples:[{said:'" + "a".repeat(2_001) + "', better:'b'}]}]}"))
                .status());
        assertEquals(400,
                post("/api/english/checks", j("{where:'explain_again', ref:'sc1', key:'k', answers:1, patterns:["
                + "{id:'word_order', label:'x', rule:'y', samples:[{said:'a', better:'b', why:3}]}]}")).status());
        assertEquals(400,
                post("/api/english/checks", j("{where:'explain_again', ref:'sc1', key:'k', answers:1, patterns:["
                + "{id:'word_order', label:'x', rule:'y', hits:-1}]}")).status());
        assertEquals(400,
                post("/api/english/checks",
                j("{where:'explain_again', ref:'sc1', key:'k', answers:1, question:1000, patterns:[]}")).status());
        assertEquals(400,
                post("/api/english/checks", j("{where:'practice', ref:'2026-12-21', key:'k', answers:1, patterns:[]}"))
                .status());
        assertFalse(exists("english-checks.json"), "nothing was counted");

        // At most 500 samples per pattern: the oldest leave first, and seen still counts them.
        for (int i = 0; i < 11; i++) {
            assertEquals(200, post("/api/english/checks", j(again("k" + i, "word_order", 50, null))).status());
        }
        JsonNode p = get("/api/english/patterns/word_order").json();
        assertEquals(500, p.path("sampleCount").asInt());
        assertEquals(11, p.path("seen").size());
        assertEquals(1, p.path("sessions").size(), "all Explain it again tries of one scorecard are one session");
        assertTrue(p.path("samples").get(0).path("said").asText().startsWith("I am building it k10"),
                "the latest first");
        assertEquals("[550]", p.path("chart").toString());
    }

    @Test
    void theOldExamplesShapeIsStillRead() throws Exception {
        Reply r = post("/api/english/checks", j("{where:'explain_again', ref:'sc1', key:'q4-t0', answers:1, patterns:["
                + "{id:'filler_basically', label:'Saying basically', rule:'Pause instead.', hits:2,"
                + " examples:[{said:'So basically an index is', better:'An index is'}]}]}"));
        assertEquals(200, r.status(), r.text());
        JsonNode p = list("").path("patterns").get(0);
        assertEquals(1, p.path("sampleCount").asInt());
        assertTrue(p.path("samples").get(0).path("why").isNull());
        assertEquals("[2]", p.path("chart").toString());
        assertFalse(post("/api/english/checks",
                j("{where:'explain_again', ref:'sc1', key:'q4-t0', answers:1, patterns:[]}"))
                .json().path("applied").asBoolean(), "the same check twice is counted once");
    }

    @Test
    void aBadPatternOrSampleNeverRefusesTheScorecard() throws Exception {
        Reply r = post("/api/scorecards", j(scorecard("sc9", 1766200000000L, "{answers:'many', patterns:["
                + "{id:'Bad-Id', label:'x', rule:'y', hits:2},"
                + "{id:'no_rule', label:'x', hits:2},"
                + "{id:'past_tense_projects', label:'Past tense', rule:'R', hits:'two', samples:["
                + "  {said:'I am building it', better:'I built it', question:7},"
                + "  {said:'no better'},"
                + "  {said:'I am using it', better:'I used it', question:1}, 'text'],"
                + " examples:[{said:'I am making it', better:'I made it'}]},"
                + "{id:'past_tense_projects', label:'Twice', rule:'R', hits:1}]}")));
        assertEquals(201, r.status(), r.text());
        JsonNode all = list("?status=all");
        assertEquals(1, all.path("patterns").size());
        JsonNode p = get("/api/english/patterns/past_tense_projects").json();
        assertEquals(3, p.path("sampleCount").asInt());
        assertEquals("Past tense", p.path("label").asText());
        JsonNode samples = p.path("samples");
        assertTrue(samples.get(0).path("question").isNull(), "7 is not a question of this scorecard");
        assertTrue(samples.get(0).path("q").isNull());
        assertEquals("What is an index?", samples.get(1).path("q").asText());
        assertTrue(samples.get(2).path("question").isNull(), "an old example has no question");
        assertEquals(2, all.path("sessions").get(0).path("answers").asInt(),
                "a bad answers count becomes the number of questions");
        assertEquals(400, post("/api/scorecards", j("{scorecard:{id:'sc8'}, englishPatterns:'x'}")).status(),
                "not an object is still a bad field type");
    }

    @Test
    void anOldPatternFileReadsTheNewWay() throws Exception {
        Path dir = app.dirs.data().resolve("english");
        Files.createDirectories(dir);
        Files.writeString(dir.resolve("have_continuous.json"),
                "{\"v\":1,\"id\":\"have_continuous\",\"label\":\"am having\","
                + "\"rule\":\"Use I have.\",\"status\":\"learned\",\"cleanRun\":6,"
                + "\"examples\":[{\"said\":\"I am having 2 years\",\"better\":\"I have 2 "
                + "years\",\"where\":\"interview\",\"at\":1766000000000}],"
                + "\"seen\":[{\"at\":1766000000000,\"where\":\"interview\",\"ref\":\"old1\",\"key\":\"\","
                + "\"answers\":8,\"hits\":2}],"
                + "\"lastHitAt\":1766000000000,\"firstAt\":1766000000000}");
        Files.writeString(app.dirs.data().resolve("english-checks.json"), "{\"v\":1,\"keys\":[\"interview/old1/\"]}");
        JsonNode all = list("");
        JsonNode p = all.path("patterns").get(0);
        assertEquals("active", p.path("status").asText(), "learned is read as active");
        assertFalse(p.has("cleanRun"));
        assertFalse(p.has("examples"));
        assertEquals("old1", p.path("samples").get(0).path("ref").asText());
        assertEquals("[2]", p.path("chart").toString());
        assertEquals("old1", all.path("sessions").get(0).path("ref").asText());
        // The old check is still known, so it is not counted twice.
        assertFalse(app.store.write(() -> new EnglishPatterns(new EnglishRepository(app.store), app.time)
                .apply(new EnglishPatterns.Check("interview", "old1", "", 8, null, null, null),
                java.util.List.of())));
        assertTrue(post("/api/english/checks", j(again("q0-t0", "have_continuous", 1, null))).json().path("applied")
                .asBoolean());
        String saved = file("english/have_continuous.json");
        assertTrue(saved.startsWith("{\"v\":2,"), saved);
        assertFalse(saved.contains("cleanRun"));
        assertFalse(saved.contains("examples"));
        assertTrue(file("english-checks.json").contains("\"checks\""));
        assertFalse(file("english-checks.json").contains("\"keys\""));
        assertEquals(2, get("/api/english/patterns/have_continuous").json().path("sampleCount").asInt());
    }
}
