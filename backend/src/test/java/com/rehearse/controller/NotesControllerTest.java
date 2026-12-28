package com.rehearse.controller;

import com.rehearse.app.ApiTestBase;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class NotesControllerTest extends ApiTestBase {

    static final String NOTE = "{name:'Java notes.md', type:'md', source:'prep/Java notes.md', folder:'prep', "
            + "size:120, sections:["
            + "{title:'Collections', level:1, parent:null, text:''},"
            + "{title:'Collections › HashMap', level:2, parent:0, text:'A HashMap stores pairs.'},"
            + "{title:'Threads', level:1, text:'Runnable'}]}";

    String addNote() throws Exception {
        Reply r = post("/api/notes", j(NOTE));
        assertEquals(201, r.status(), r.text());
        return r.json().path("id").asText();
    }

    @Test
    void aNoteIsSavedWithAllItsSectionsInOneFolder() throws Exception {
        String id = addNote();
        JsonNode s = get("/api/notes/" + id).json();
        assertEquals("md", s.path("type").asText());
        assertEquals(31, s.path("characters").asInt());
        assertEquals(3, s.path("sections").asInt());
        assertTrue(s.path("use").asBoolean());
        assertEquals(0, s.path("openIssues").asInt());
        assertTrue(file("library/" + id + "/note.json").startsWith("{\"v\":2,"));
        assertTrue(exists("library/" + id + "/sections/0002.json"));

        JsonNode tree = get("/api/notes/" + id + "/sections").json().path("sections");
        assertEquals(3, tree.size());
        assertEquals(id + "-0000", tree.get(1).path("parent").asText());
        assertFalse(tree.get(1).has("text"), "titles only without text=1");
        assertEquals(23, tree.get(1).path("characters").asInt());
        assertEquals("A HashMap stores pairs.",
                get("/api/notes/" + id + "/sections?text=1").json().path("sections").get(1).path("text").asText());

        JsonNode list = get("/api/notes").json().path("notes");
        assertEquals(1, list.size());
        assertFalse(list.get(0).has("issues"));
        assertEquals(1, get("/api/notes?folder=prep").json().path("notes").size());
        assertEquals(0, get("/api/notes?folder=other").json().path("notes").size());
    }

    @Test
    void badNotesAreRefused() throws Exception {
        assertEquals(400, post("/api/notes", j("{name:'x', type:'docx', sections:[{title:'a'}]}")).status());
        assertEquals(400, post("/api/notes", j("{name:'x', type:'md', sections:[]}")).status());
        assertEquals(400, post("/api/notes", j("{name:'x', type:'md', sections:[{title:'a', parent:0}]}")).status());
        assertEquals(400, post("/api/notes", "[1,2]").status());
        assertEquals(400, post("/api/notes", "{not json").status());
        assertEquals(400, get("/api/notes/..%2Fx").status());
        assertEquals(404, get("/api/notes/nothere").status());
    }

    @Test
    void checkboxesNameAndSyllabusTicks() throws Exception {
        String id = addNote();
        assertFalse(patch("/api/notes/" + id, j("{use:false}")).json().path("use").asBoolean());
        assertEquals("Renamed", patch("/api/notes/" + id, j("{name:'Renamed'}")).json().path("name").asText());
        assertEquals(400, patch("/api/notes/" + id, j("{size:3}")).status());

        assertEquals(204, patch("/api/notes/" + id + "/sections", j("{use:{'" + id + "-0002':false}}")).status());
        assertFalse(get("/api/notes/" + id + "/sections").json().path("sections").get(2).path("use").asBoolean());
        assertEquals(400, patch("/api/notes/" + id + "/sections", j("{use:{'other-0001':false}}")).status());
        assertEquals(204, patch("/api/notes/" + id + "/sections", j("{useAll:true}")).status());
        assertTrue(get("/api/notes/" + id + "/sections").json().path("sections").get(2).path("use").asBoolean());
    }

    @Test
    void replacingKeepsTicksCoverageAndMistakesByTitle() throws Exception {
        String id = addNote();
        patch("/api/notes/" + id, j("{use:false}"));
        patch("/api/notes/" + id + "/sections", j("{use:{'" + id + "-0002':false}}"));
        // A scorecard gives the HashMap section coverage and a possible mistake.
        post("/api/scorecards",
                j("{scorecard:{id:'sc1', at:1, settings:{round:'technical', type:'notes'}, evaluation:{questions:[]}},"
                + "coverage:[{section:'" + id + "-0001', score:2}],"
                + "noteIssues:[{note:'" + id
                + "', section:'Collections › HashMap', notesSay:'synchronized', correct:'not synchronized', "
                + "sure:true}]}"));

        Reply r = put("/api/notes/" + id, j("{name:'Java notes.md', type:'md', sections:["
                + "{title:'Threads', text:'Thread pools'}, {title:'Collections › HashMap', text:'Buckets and "
                + "hashing.'}]}"));
        assertEquals(200, r.status(), r.text());
        assertFalse(r.json().path("use").asBoolean(), "the note keeps its checkbox");
        assertEquals(1, r.json().path("openIssues").asInt());
        JsonNode secs = get("/api/notes/" + id + "/sections").json().path("sections");
        assertFalse(secs.get(0).path("use").asBoolean(), "Threads stays unticked");
        JsonNode cov = get("/api/coverage?note=" + id).json().path("sections");
        assertEquals(1, cov.path(id + "-0001").path("asked").asInt(), "coverage follows the title to its new id");
        assertEquals(2, cov.path(id + "-0001").path("lastScore").asInt());

        String issue = get("/api/notes/" + id).json().path("issues").get(0).path("id").asText();
        assertEquals("fixed",
                patch("/api/notes/" + id + "/issues/" + issue, j("{status:'fixed'}")).json().path("status").asText());
        assertEquals(0, get("/api/notes/" + id).json().path("openIssues").asInt());
        assertEquals(400, patch("/api/notes/" + id + "/issues/" + issue, j("{status:'gone'}")).status());
    }

    @Test
    void sectionsByIdLeaveOutDeletedOnes() throws Exception {
        String id = addNote();
        JsonNode r = get("/api/sections?ids=" + id + "-0002," + id + "-0009,zz-0001").json().path("sections");
        assertEquals(1, r.size());
        assertEquals("Java notes.md", r.get(0).path("noteName").asText());
        assertEquals("Runnable", r.get(0).path("text").asText());
        assertEquals(400, get("/api/sections").status());
    }

    @Test
    void deleteThenUndo() throws Exception {
        String id = addNote();
        post("/api/scorecards",
                j("{scorecard:{id:'sc1', at:1, evaluation:{questions:[]}}, coverage:[{section:'" + id
                + "-0001', score:4}]}"));
        Reply d = delete("/api/notes/" + id);
        assertEquals(200, d.status());
        assertFalse(exists("library/" + id));
        assertFalse(exists("coverage/" + id + ".json"));
        assertEquals(404, get("/api/notes/" + id).status());
        Reply u = post("/api/undo/" + d.json().path("undo").asText(), "{}");
        assertEquals(200, u.status(), u.text());
        assertEquals("note", u.json().path("restored").asText());
        assertEquals(3, get("/api/notes/" + id).json().path("sections").asInt());
        assertTrue(exists("coverage/" + id + ".json"));
        assertEquals(410, post("/api/undo/" + d.json().path("undo").asText(), "{}").status());
    }

    @Test
    void theResumeHasItsOwnPlace() throws Exception {
        assertEquals(204, get("/api/resume").status());
        Reply bad = put("/api/resume", j("{name:'cv.md', type:'md', sections:[{title:'a', text:'b'}]}"));
        assertEquals(400, bad.status());
        assertEquals("Please add your resume as a PDF.", bad.json().path("message").asText());

        Reply r = put("/api/resume",
                j("{name:'cv.pdf', type:'pdf', pages:1, sections:[{title:'Projects', pages:[1,1], text:'Chat app'}]}"));
        assertEquals(200, r.status(), r.text());
        assertTrue(r.json().path("isResume").asBoolean());
        String first = r.json().path("id").asText();
        assertEquals(0, get("/api/notes").json().path("notes").size(), "the resume is not in the notes list");
        assertEquals("Chat app",
                get("/api/resume/sections?text=1").json().path("sections").get(0).path("text").asText());
        assertFalse(patch("/api/resume", j("{use:false}")).json().path("use").asBoolean());

        // A PDF note moved to the Resume section replaces the old resume.
        String pdf = post("/api/notes", j("{name:'me.pdf', type:'pdf', sections:[{title:'p1', text:'x'}]}")).json()
                .path("id").asText();
        assertEquals(400, post("/api/notes/" + addNote() + "/make-resume", "{}").status());
        assertEquals(pdf, post("/api/notes/" + pdf + "/make-resume", "{}").json().path("id").asText());
        assertEquals(pdf, get("/api/resume").json().path("id").asText());
        assertFalse(exists("library/" + first));

        Reply d = delete("/api/resume");
        assertEquals(204, get("/api/resume").status());
        put("/api/resume", j("{name:'new.pdf', type:'pdf', sections:[{title:'a', text:'b'}]}"));
        Reply u = post("/api/undo/" + d.json().path("undo").asText(), "{}");
        assertEquals(409, u.status(), "a new resume took its place");
    }
}
