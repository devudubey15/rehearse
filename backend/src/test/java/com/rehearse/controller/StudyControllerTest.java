package com.rehearse.controller;

import com.rehearse.app.ApiTestBase;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** The study timer's endpoints (docs/api/15-study.md). */
class StudyControllerTest extends ApiTestBase {

    static final String PLAN = "{mode:'day',startAt:'',deadline:'23:00',"
            + "single:{total:180,subs:[[50,5],[50,5],[50,5]]},"
            + "day:{sessions:[{total:120,subs:[[55,5],[60,0]]},{total:60,subs:[[60,0]]}],gaps:[{m:120,wait:true}]}}";
    static final String SOUNDS = "{vol:0.7,events:{breakStart:{on:true,tone:'gong'},day:{on:false,tone:'fanfare'}}}";
    static final String RUN = "{id:'run1',day:'2026-12-21',state:'running',mode:'day',"
            + "blocks:[{k:'s',m:55,sess:0,sub:0},{k:'b',m:5,sess:0,sub:0},{k:'main',m:120,sess:0}],"
            + "i:0,acc:0,runStart:1766300000000,spent:[0,0,0],planStart:1766300000000,startAt:null,"
            + "deadline:null,pausedAt:null,prev:null,intr:null,lastSkip:null,reason:null,missed:[]}";

    @Test
    void emptyAtFirst() throws Exception {
        JsonNode s = get("/api/study").json();
        assertTrue(s.path("setup").isNull());
        assertTrue(s.path("run").isNull());
        assertEquals(0, s.path("plans").size());
        assertEquals("2026-12-21", s.path("today").asText());
        assertEquals(0, s.path("studyToday").asInt());
    }

    @Test
    void setupIsKeptAndChecked() throws Exception {
        assertEquals(204, put("/api/study/setup", j("{plan:" + PLAN + ",sounds:" + SOUNDS + "}")).status());
        JsonNode s = get("/api/study").json();
        assertEquals("day", s.path("setup").path("plan").path("mode").asText());
        assertEquals(120, s.path("setup").path("plan").path("day").path("gaps").get(0).path("m").asInt());
        assertFalse(s.path("setup").path("sounds").path("events").path("day").path("on").asBoolean());
        assertTrue(file("study/setup.json").contains("\"v\""));

        for (String bad : new String[] {
                PLAN.replace("mode:'day'", "mode:'week'"),
                PLAN.replace("deadline:'23:00'", "deadline:'25:00'"),
                PLAN.replace("[[60,0]]}],gaps", "[[300,0]]}],gaps"),
                PLAN.replace("gaps:[{m:120,wait:true}]", "gaps:[{m:120,wait:true},{m:5,wait:false}]"),
                PLAN.replace("sessions:[{", "sessions:[],x:[{"),
        }) {
            assertEquals(400, put("/api/study/setup", j("{plan:" + bad + ",sounds:" + SOUNDS + "}")).status(), bad);
        }
        assertEquals(400,
                put("/api/study/setup", j("{plan:" + PLAN + ",sounds:" + SOUNDS.replace("gong", "drum") + "}"))
                .status());
        assertEquals(400,
                put("/api/study/setup", j("{plan:" + PLAN + ",sounds:" + SOUNDS.replace("breakStart", "lunch") + "}"))
                .status());
    }

    @Test
    void theRunningTimerIsKeptAndReset() throws Exception {
        assertEquals(204, put("/api/study/run", j(RUN)).status());
        JsonNode r = get("/api/study").json().path("run");
        assertEquals("running", r.path("state").asText());
        assertEquals(3, r.path("blocks").size());
        assertEquals(400, put("/api/study/run", j(RUN.replace("state:'running'", "state:'flying'"))).status());
        assertEquals(400, put("/api/study/run", j(RUN.replace("k:'b'", "k:'x'"))).status());
        assertEquals(400, put("/api/study/run", j(RUN.replace("day:'2026-12-21'", "day:'today'"))).status());
        assertEquals(204, delete("/api/study/run").status());
        assertTrue(get("/api/study").json().path("run").isNull());
        assertEquals(204, delete("/api/study/run").status());
    }

    @Test
    void writesNeedTheWritingWindow() throws Exception {
        assertEquals(409,
                call("PUT", "/api/study/run", RUN.replace('\'', '"').replaceAll("(\\w+):", "\"$1\":"), null).status());
    }

    @Test
    void savedPlansReplaceBySameNameAndComeBackWithUndo() throws Exception {
        Reply a = post("/api/study/plans", j("{name:'Normal day',plan:" + PLAN + "}"));
        assertEquals(201, a.status());
        String id = a.json().path("id").asText();
        Reply b = post("/api/study/plans", j("{name:' normal DAY ',plan:" + PLAN.replace("23:00", "22:00") + "}"));
        assertEquals(id, b.json().path("id").asText());
        post("/api/study/plans", j("{name:'Exam day',plan:" + PLAN + "}"));
        JsonNode list = get("/api/study").json().path("plans");
        assertEquals(2, list.size());
        assertEquals("Exam day", list.get(0).path("name").asText());
        assertEquals("day", list.get(1).path("kind").asText());
        assertEquals("22:00", get("/api/study/plans/" + id).json().path("plan").path("deadline").asText());
        assertEquals(400, post("/api/study/plans", j("{name:'  ',plan:" + PLAN + "}")).status());

        String undo = delete("/api/study/plans/" + id).json().path("undo").asText();
        assertEquals(404, get("/api/study/plans/" + id).status());
        assertEquals(1, get("/api/study").json().path("plans").size());
        assertEquals(200, post("/api/undo/" + undo, null).status());
        assertEquals(200, get("/api/study/plans/" + id).status());
        assertEquals(404, delete("/api/study/plans/nothing").status());
    }

    @Test
    void studyMinutesCountPerRunAndMakeAPractisedDay() throws Exception {
        assertEquals(20, put("/api/study/days/2026-12-21", j("{run:'r1',minutes:20}")).json().path("minutes").asInt());
        // A late call with fewer minutes never lowers the run's count.
        assertEquals(20, put("/api/study/days/2026-12-21", j("{run:'r1',minutes:10}")).json().path("minutes").asInt());
        JsonNode cal = get("/api/calendar").json();
        assertEquals(0, cal.path("days").size()); // 20 minutes are not a study day yet
        assertEquals(0, cal.path("streak").path("current").asInt());

        // After a Reset a new run adds to the day.
        assertEquals(35, put("/api/study/days/2026-12-21", j("{run:'r2',minutes:15}")).json().path("minutes").asInt());
        cal = get("/api/calendar").json();
        assertEquals(35, cal.path("days").path("2026-12-21").path("study").asInt());
        assertEquals(0, cal.path("days").path("2026-12-21").path("interviews").asInt());
        assertEquals(1, cal.path("streak").path("current").asInt());
        assertEquals(35, get("/api/study").json().path("studyToday").asInt());

        assertEquals(400, put("/api/study/days/yesterday", j("{run:'r1',minutes:5}")).status());
        assertEquals(400, put("/api/study/days/2026-12-21", j("{run:'r1',minutes:2000}")).status());
        assertEquals(400, put("/api/study/days/2026-12-21", j("{run:'../x',minutes:5}")).status());
    }
}
