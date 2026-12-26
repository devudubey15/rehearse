package com.rehearse.features.system;

import com.rehearse.app.ApiTestBase;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;

import java.nio.file.Files;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class SystemApiTest extends ApiTestBase {

    @Test
    void statusShowsTheDataFolderAndTheOldStore() throws Exception {
        JsonNode s = get("/api/status").json();
        assertEquals(app.dirs.data().toString(), s.path("dataDir").asText());
        assertEquals(2, s.path("dataVersion").asInt());
        assertEquals("none", s.path("migration").path("state").asText());
        assertFalse(s.path("legacyStore").asBoolean());
        put("/api/store/notes/n1", "{\"name\":\"x\"}");
        assertTrue(get("/api/status").json().path("legacyStore").asBoolean());
    }

    @Test
    void settingsAreKeptAsSent() throws Exception {
        assertEquals(204, get("/api/settings").status());
        assertEquals(204, put("/api/settings", j("{type:'industry', mins:20, future:{x:1}}")).status());
        JsonNode s = get("/api/settings").json();
        assertEquals(20, s.path("mins").asInt());
        assertEquals(1, s.path("future").path("x").asInt());
        assertFalse(s.has("v"));
        assertTrue(Files.readString(app.dirs.data().resolve("settings.json")).startsWith("{\"v\":2"));
    }

    @Test
    void appStateHasDefaultsAndKeepsNewFields() throws Exception {
        JsonNode d = get("/api/app-state").json();
        assertFalse(d.path("firstRunDone").asBoolean());
        assertTrue(d.path("theme").isNull());
        JsonNode s = patch("/api/app-state", j("{theme:'dark', newThing:3}")).json();
        assertEquals("dark", s.path("theme").asText());
        assertEquals(3, s.path("newThing").asInt());
        assertFalse(s.path("micNoticeShown").asBoolean());
        assertEquals(400, patch("/api/app-state", j("{theme:'blue'}")).status());
        assertEquals(400, patch("/api/app-state", j("{firstRunDone:'yes'}")).status());
    }

    @Test
    void undoOfSomethingUnknownIsExpired() throws Exception {
        assertEquals(410, post("/api/undo/nothing", "{}").status());
        assertEquals(400, post("/api/undo/..", "{}").status());
    }
}
