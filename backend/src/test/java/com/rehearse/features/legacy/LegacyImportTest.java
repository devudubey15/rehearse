package com.rehearse.features.legacy;

import com.rehearse.app.ApiTestBase;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;

import java.nio.file.Files;
import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class LegacyImportTest extends ApiTestBase {

    void legacy(String rel, String json) throws Exception {
        Path f = app.dirs.data().resolve(rel);
        Files.createDirectories(f.getParent());
        Files.writeString(f, json);
    }

    @Test
    void oldDataBecomesNewItemsOnce() throws Exception {
        legacy("notes/n1.json", "{\"name\": \"Java.md\", \"kind\": \"md\", \"size\": 10, \"chars\": 9, \"chunks\": 2, \"on\": false, \"resume\": false, \"at\": 100}");
        legacy("chunks/n1-0000.json", "{\"note\": \"n1\", \"n\": 0, \"title\": \"Intro\", \"text\": \"Hello\"}");
        legacy("chunks/n1-0001.json", "{\"note\": \"n1\", \"n\": 1, \"title\": \"More\", \"text\": \"Java\"}");
        legacy("chunks/gone-0000.json", "{\"note\": \"gone\", \"n\": 0, \"title\": \"x\", \"text\": \"y\"}");
        legacy("notes/cv.json", "{\"name\": \"cv.pdf\", \"kind\": \"pdf\", \"pages\": 2, \"resume\": true, \"at\": 200, \"ocr\": false}");
        legacy("chunks/cv-0000.json", "{\"note\": \"cv\", \"n\": 0, \"title\": \"cv · p.1–2 · Projects\", \"text\": \"Chat app\"}");
        legacy("reports/r1.json", "{\"overall\": 6, \"verdict\": \"Lean hire\", \"summary\": \"ok\", \"strengths\": [], \"improve\": [],"
                + " \"communication\": {\"score\": 7}, \"topics\": [{\"title\": \"OOP\", \"score\": 7, \"note\": \"\"}],"
                + " \"questions\": [{\"q\": \"What is OOP?\", \"score\": 3, \"missed\": [], \"better\": \"\", \"revise\": \"\"}],"
                + " \"next_steps\": [\"read\"], \"at\": 1766300000000, \"mins\": 12, \"settings\": {\"role\": \"Dev\", \"round\": \"technical\"},"
                + " \"stats\": {\"wpm\": 100}, \"turns\": [{\"who\": \"me\", \"text\": \"hi\", \"via\": \"voice\", \"code\": false, \"meta\": {\"score\": 3}}]}");
        legacy("rindex/r1.json", "{\"at\": 1766300000000, \"verdict\": \"Lean hire\"}");
        legacy("meta/settings.json", "{\"role\": \"Dev\", \"mins\": 20}");
        legacy("meta/session.json", "{\"at\": 5, \"status\": \"live\", \"settings\": {}, \"plan\": {\"topics\": []}, \"phase\": \"topics\", \"topic\": 1,"
                + " \"cv\": \"cv\", \"refs\": {\"c1\": \"n1-0001\"}, \"turns\": [{\"who\": \"ai\", \"text\": \"Hi\", \"secs\": 3}]}");

        assertTrue(get("/api/status").json().path("legacyStore").asBoolean());
        Reply r = post("/api/legacy/import", "{}");
        assertEquals(200, r.status(), r.text());
        assertEquals(1, r.json().path("notes").asInt());
        assertTrue(r.json().path("resume").asBoolean());
        assertEquals(1, r.json().path("scorecards").asInt());
        assertTrue(r.json().path("settings").asBoolean());
        assertTrue(r.json().path("interview").asBoolean());

        JsonNode note = get("/api/notes/n1").json();
        assertFalse(note.path("use").asBoolean());
        assertEquals(9, note.path("characters").asInt());
        assertEquals("Java", get("/api/sections?ids=n1-0001").json().path("sections").get(0).path("text").asText());
        assertEquals("[1,2]", get("/api/resume/sections").json().path("sections").get(0).path("pages").toString());

        JsonNode sc = get("/api/scorecards/r1").json();
        assertEquals(12, sc.path("minutes").asInt());
        assertEquals("read", sc.path("evaluation").path("nextSteps").get(0).asText());
        assertTrue(sc.path("turns").get(0).has("judgement"));
        JsonNode entry = get("/api/progress").json().path("entries").get(0);
        assertEquals(3.5, entry.path("questions").get(0).path("score").asDouble(), "topic score 7 of 10 → 3.5 of 5");
        assertEquals("Other", entry.path("questions").get(0).path("subject").asText());

        assertEquals("industry", get("/api/settings").json().path("type").asText());
        JsonNode iv = get("/api/interview").json();
        assertEquals("cv", iv.path("resumeNote").asText());
        assertEquals("n1-0001", iv.path("sectionRefs").path("c1").asText());
        assertEquals(1, iv.path("state").path("topic").asInt());
        assertEquals(3, iv.path("turns").get(0).path("seconds").asInt());

        assertFalse(get("/api/status").json().path("legacyStore").asBoolean());
        assertFalse(exists("notes"));
        assertFalse(exists("rindex"));
        try (var s = Files.list(app.dirs.backups())) {
            Path backup = s.findFirst().orElseThrow();
            assertTrue(Files.exists(backup.resolve("reports/r1.json")), "the old data is in the backup");
        }
        assertEquals(409, post("/api/legacy/import", "{}").status(), "nothing left to import");
    }

    @Test
    void runningAgainAfterACrashAddsNothingTwice() throws Exception {
        legacy("notes/n1.json", "{\"name\": \"a.md\", \"kind\": \"md\", \"at\": 1}");
        legacy("chunks/n1-0000.json", "{\"note\": \"n1\", \"n\": 0, \"title\": \"A\", \"text\": \"new\"}");
        // The first run got as far as writing the note, then stopped.
        post("/api/notes", ApiTestBase.j("{name:'other.md', type:'md', sections:[{title:'x', text:'y'}]}"));
        app.store.writeVoid(() -> app.store.putFolder("library/n1", java.util.Map.of("note.json",
                ApiTestBase.j("{id:'n1', name:'a.md', type:'md', isResume:false, use:true, addedAt:1, sections:0}"))));
        Reply r = post("/api/legacy/import", "{}");
        assertEquals(0, r.json().path("notes").asInt());
        assertEquals(2, get("/api/notes").json().path("notes").size());
    }
}
