package com.rehearse.controller;

import com.rehearse.app.ApiTestBase;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** English patterns (DAILY-17) and explain practice (DAILY-18). */
class ExplainControllerTest extends ApiTestBase {

    static final String PROMPTS = "{focus:{habit:'answer_first', patterns:['basically']}, prompts:["
            + "{from:{kind:'answer', ref:'sc1', question:4}, text:'What is an index?', seconds:[30, 90]},"
            + "{from:{kind:'my_answer', ref:'a1'}, text:'Tell me about yourself', seconds:[90, 120]},"
            + "{from:{kind:'topic', ref:'Java > HashMap'}, text:'Explain how a HashMap works.', seconds:[30, 90]}]}";

    static String check(int score, String pattern) {
        String c = pattern == null ? ""
                : "{pattern:'" + pattern + "', label:'L " + pattern
                + "', rule:'R', said:'s', better:'b', why:'Because.'}";
        return "{score:" + score + ", checks:{answerFirst:false}, fix:'Start with the answer.', corrections:[" + c
                + "],"
                + " hindi:[], focus:{}, better:'An index makes reads fast.', fact:null}";
    }

    static String againCheck(String key, String pattern, int hits) {
        return "{where:'explain_again', ref:'sc1', key:'" + key + "', answers:1, patterns:[{id:'" + pattern
                + "', label:'Saying basically', rule:'Start with the answer.', hits:" + hits + "}]}";
    }

    @Test
    void hidingAPatternKeepsItOutOfTheLists() throws Exception {
        post("/api/english/checks", j(againCheck("q1-t0", "basically", 1)));
        JsonNode hidden = put("/api/english/patterns/basically", j("{hidden:true}")).json();
        assertEquals("hidden", hidden.path("status").asText());
        assertEquals(0, get("/api/english/patterns").json().path("patterns").size());
        assertEquals(1, get("/api/english/patterns?status=all").json().path("patterns").size());
        // Still counted, but it stays hidden.
        post("/api/english/checks", j(againCheck("q2-t0", "basically", 1)));
        assertEquals(2, get("/api/english/patterns?status=hidden").json().path("patterns").get(0).path("seen").size());
        assertEquals("active",
                put("/api/english/patterns/basically", j("{hidden:false}")).json().path("status").asText());
        assertEquals(404, put("/api/english/patterns/missing_one", j("{hidden:true}")).status());
        assertEquals(400, put("/api/english/patterns/Bad-Name", j("{hidden:true}")).status());
        assertEquals(400, put("/api/english/patterns/basically", j("{status:'learned'}")).status());
    }

    @Test
    void checksAreValidated() throws Exception {
        assertEquals(400,
                post("/api/english/checks", j("{where:'interview', ref:'sc1', key:'k', answers:1, patterns:[]}"))
                .status());
        assertEquals(400,
                post("/api/english/checks", j("{where:'explain_again', ref:'sc1', key:'k', answers:0, patterns:[]}"))
                .status());
        assertEquals(400,
                post("/api/english/checks", j("{where:'explain_again', ref:'s/c', key:'k', answers:1, patterns:[]}"))
                .status());
        assertEquals(400, post("/api/english/checks", j("{where:'explain_again', ref:'sc1', key:'k', answers:1,"
                + " patterns:[{id:'NoCaps', label:'x', rule:'y', hits:1}]}")).status());
        assertEquals(400, post("/api/english/checks", j("{where:'explain_again', ref:'sc1', key:'k', answers:1,"
                + " patterns:[{id:'a', label:'x', rule:'y', hits:1}, {id:'a', label:'x', rule:'y', hits:1}]}"))
                .status());
        assertEquals(400, post("/api/english/checks", j("{where:'explain_again', ref:'sc1', key:'k', answers:1,"
                + " patterns:[{id:'a', label:'x', rule:'y', hits:1, examples:[{said:'s'}]}]}")).status());
    }

    @Test
    void anExplainPracticeDayWithTwoTriesPerPrompt() throws Exception {
        assertEquals(404, get("/api/explain/2026-12-21").status());
        assertEquals(404, put("/api/explain/2026-12-21", j("{status:'done'}")).status());
        assertEquals(400, put("/api/explain/2026-12-22", j(PROMPTS)).status(), "not in the future");
        assertEquals(400, get("/api/explain/2026-13-01").status());

        JsonNode day = put("/api/explain/2026-12-21", j(PROMPTS)).json();
        assertEquals("in_progress", day.path("status").asText());
        assertEquals(3, day.path("prompts").size());
        assertEquals("answer_first", day.path("focus").path("habit").asText());

        // The second try comes after the first.
        assertEquals(400, post("/api/explain/2026-12-21/tries", j("{prompt:0, n:1, answer:'x', check:null}")).status());
        assertEquals(400, post("/api/explain/2026-12-21/tries", j("{prompt:3, n:0, answer:'x', check:null}")).status());
        assertEquals(400, post("/api/explain/2026-12-21/tries", j("{prompt:0, n:2, answer:'x', check:null}")).status());

        Reply t0 = post("/api/explain/2026-12-21/tries",
                j("{prompt:0, n:0, answer:'So basically index is', seconds:84, voice:true,"
                + " check:" + check(2, "basically") + "}"));
        assertEquals(201, t0.status(), t0.text());
        assertEquals("basically", get("/api/english/patterns").json().path("patterns").get(0).path("id").asText());
        assertTrue(get("/api/calendar").json().path("days").path("2026-12-21").path("explain").asBoolean());
        assertEquals(1, get("/api/calendar").json().path("streak").path("current").asInt());
        // A checked try cannot be replaced.
        assertEquals(409,
                post("/api/explain/2026-12-21/tries", j("{prompt:0, n:0, answer:'again', check:null}")).status());
        // The prompts cannot change after a try.
        assertEquals(409, put("/api/explain/2026-12-21", j(PROMPTS)).status());

        // "Try again with the fix", with no AI available: the check comes later (AI-31).
        JsonNode waiting = post("/api/explain/2026-12-21/tries",
                j("{prompt:0, n:1, answer:'An index makes reads fast.', seconds:40,"
                + " check:null}")).json();
        assertTrue(waiting.path("tries").get(1).path("check").isNull());
        // Sent again while waiting: replaced, not added.
        assertEquals(2,
                post("/api/explain/2026-12-21/tries",
                j("{prompt:0, n:1, answer:'An index makes reads fast!', check:null}"))
                .json().path("tries").size());
        Reply late = post("/api/explain/2026-12-21/tries/0/1/check", j("{check:" + check(4, null) + "}"));
        assertEquals(200, late.status(), late.text());
        assertEquals(409,
                post("/api/explain/2026-12-21/tries/0/1/check", j("{check:" + check(4, null) + "}")).status());
        assertEquals(404,
                post("/api/explain/2026-12-21/tries/1/0/check", j("{check:" + check(4, null) + "}")).status());
        assertEquals(400, post("/api/explain/2026-12-21/tries/0/1/check", j("{check:{score:9}}")).status());

        assertEquals("done", put("/api/explain/2026-12-21", j("{status:'done'}")).json().path("status").asText());
        JsonNode days = get("/api/explain?days=3").json().path("days");
        assertEquals(1, days.size());
        assertEquals("[[2,4],[null,null],[null,null]]", days.get(0).path("scores").toString());
        assertEquals(400, get("/api/explain?days=0").status());
    }

    @Test
    void anExplainCheckCountsItsPatternsOnce() throws Exception {
        put("/api/explain/2026-12-21", j(PROMPTS));
        post("/api/explain/2026-12-21/tries", j("{prompt:0, n:0, answer:'x', check:" + check(2, "basically") + "}"));
        // A clean answer changes no pattern (nothing is learned since 2026-12-23), but it is a session part.
        post("/api/explain/2026-12-21/tries", j("{prompt:1, n:0, answer:'y', check:" + check(4, null) + "}"));
        JsonNode list = get("/api/english/patterns").json();
        JsonNode p = list.path("patterns").get(0);
        assertFalse(p.has("cleanRun"));
        assertEquals("practice", p.path("seen").get(0).path("where").asText());
        assertEquals("p0-t0", p.path("seen").get(0).path("key").asText());
        assertEquals(1, p.path("seen").size());
        // The correction is one sample, named by its prompt and the prompt's text.
        JsonNode sample = p.path("samples").get(0);
        assertEquals("s", sample.path("said").asText());
        assertEquals("b", sample.path("better").asText());
        assertEquals("Because.", sample.path("why").asText());
        assertEquals(0, sample.path("prompt").asInt());
        assertTrue(sample.path("question").isNull());
        assertEquals("What is an index?", sample.path("q").asText());
        assertEquals("2026-12-21", sample.path("ref").asText());
        // Both tries are one session (one day of practice) with 2 answers.
        assertEquals(1, list.path("sessions").size());
        assertEquals(2, list.path("sessions").get(0).path("answers").asInt());
        assertEquals("[1]", p.path("chart").toString());
    }
}
