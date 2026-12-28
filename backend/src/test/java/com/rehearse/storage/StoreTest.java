package com.rehearse.storage;

import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.error.ApiException;
import com.rehearse.common.json.Json;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.PosixFilePermissions;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class StoreTest {

    @TempDir
    Path tmp;

    Store store;

    @BeforeEach
    void setUp() throws IOException {
        store = new Store(new DataDir(tmp.resolve("share/rehearse"), tmp.resolve("config/rehearse")));
        store.startUp();
    }

    static ObjectNode obj(String json) throws IOException {
        return (ObjectNode) Json.MAPPER.readTree(json);
    }

    @Test
    void putAddsTheDataVersionFirstAndReadGivesItBack() throws IOException {
        store.writeVoid(() -> store.put("topics/t1.json", obj("{\"name\":\"HashMap\",\"v\":7}")));
        String text = Files.readString(store.path("topics/t1.json"));
        assertTrue(text.startsWith("{\"v\":2,"), text);
        assertEquals("HashMap", store.read("topics/t1.json").get("name").asText());
        assertNull(store.read("topics/missing.json"));
    }

    @Test
    void theRootFolderIsPrivate() throws IOException {
        assertEquals("rwx------", PosixFilePermissions.toString(Files.getPosixFilePermissions(store.dirs().root())));
    }

    @Test
    void pathsCannotLeaveTheDataFolder() {
        assertThrows(IllegalArgumentException.class, () -> store.path("../server.json"));
        assertThrows(IllegalArgumentException.class, () -> store.path("/etc/passwd"));
        assertThrows(IllegalArgumentException.class, () -> store.path("a/../../x"));
    }

    @Test
    void writingOutsideTheLockIsABug() {
        assertThrows(IllegalStateException.class, () -> store.put("x.json", obj("{}")));
    }

    @Test
    void aDiskErrorBecomesSaveFailed() throws IOException {
        Files.createDirectories(store.path("topics"));
        Files.setPosixFilePermissions(store.path("topics"), PosixFilePermissions.fromString("r-x------"));
        try {
            ApiException e = assertThrows(ApiException.class,
                    () -> store.writeVoid(() -> store.put("topics/t.json", obj("{}"))));
            assertEquals(507, e.status());
            assertEquals("save_failed", e.code());
        } finally {
            Files.setPosixFilePermissions(store.path("topics"), PosixFilePermissions.fromString("rwx------"));
        }
    }

    @Test
    void readOnlyModeRefusesWrites() {
        store.setReadOnly("newer data");
        ApiException e = assertThrows(ApiException.class, () -> store.writeVoid(() -> { }));
        assertEquals(409, e.status());
        assertEquals("data_too_new", e.code());
    }

    @Test
    void readAllSkipsHiddenAndDamagedFiles() throws IOException {
        store.writeVoid(() -> {
            store.put("revision/b.json", obj("{\"id\":\"b\"}"));
            store.put("revision/a.json", obj("{\"id\":\"a\"}"));
        });
        Files.writeString(store.path("revision/c.json"), "{broken");
        Files.writeString(store.path("revision/.d.json.x.tmp"), "{}");
        List<ObjectNode> all = store.readAll("revision");
        assertEquals(List.of("a", "b"), all.stream().map(o -> o.get("id").asText()).toList());
    }

    @Test
    void aFolderIsWrittenAndReplacedInOneStep() throws IOException {
        Map<String, ObjectNode> v1 = new LinkedHashMap<>();
        v1.put("note.json", obj("{\"name\":\"first\"}"));
        v1.put("sections/0000.json", obj("{\"title\":\"A\"}"));
        v1.put("sections/0001.json", obj("{\"title\":\"B\"}"));
        store.writeVoid(() -> store.putFolder("library/n1", v1));
        assertEquals(List.of("0000.json", "0001.json"), store.list("library/n1/sections", true));

        Map<String, ObjectNode> v2 = new LinkedHashMap<>();
        v2.put("note.json", obj("{\"name\":\"second\"}"));
        v2.put("sections/0000.json", obj("{\"title\":\"C\"}"));
        store.writeVoid(() -> store.putFolder("library/n1", v2));
        assertEquals("second", store.read("library/n1/note.json").get("name").asText());
        assertEquals(List.of("0000.json"), store.list("library/n1/sections", true));
        try (var s = Files.list(store.path("library"))) {
            assertEquals(1, s.count(), "no .new- or .old- folder is left");
        }
    }

    @Test
    void aFailedFolderWriteKeepsTheOldFolder() throws IOException {
        Map<String, ObjectNode> v1 = Map.of("note.json", obj("{\"name\":\"first\"}"));
        store.writeVoid(() -> store.putFolder("library/n1", v1));
        Map<String, ObjectNode> bad = new LinkedHashMap<>();
        bad.put("note.json", obj("{\"name\":\"second\"}"));
        bad.put("../../escape.json", obj("{}"));
        assertThrows(RuntimeException.class, () -> store.writeVoid(() -> store.putFolder("library/n1", bad)));
        assertEquals("first", store.read("library/n1/note.json").get("name").asText());
        try (var s = Files.list(store.path("library"))) {
            assertEquals(1, s.count());
        }
    }

    @Test
    void startUpCleansUpAfterACrash() throws IOException {
        // A finished folder whose old copy was left behind, an unfinished new folder, an old folder whose
        // replacement never arrived, and a temporary file.
        Files.createDirectories(store.path("library/kept"));
        Files.createDirectories(store.path("library/.old-kept-abc123"));
        Files.createDirectories(store.path("library/.new-half-def456/sections"));
        Files.createDirectories(store.path("library/.old-lost-ghi789"));
        Files.writeString(store.path("library/.old-lost-ghi789/note.json"), "{\"name\":\"lost\"}");
        Files.writeString(store.path(".settings.json.zz.tmp"), "{");
        Files.createDirectories(store.dirs().tmp().resolve("pdf"));
        store.startUp();
        assertEquals(List.of("kept", "lost"), store.list("library", false));
        assertEquals("lost", store.read("library/lost/note.json").get("name").asText());
        assertFalse(Files.exists(store.path(".settings.json.zz.tmp")));
        assertFalse(Files.exists(store.dirs().tmp().resolve("pdf")));
    }

    @Test
    void deletesGoToTheTrashAndCanBeUndone() throws IOException {
        store.writeVoid(() -> {
            store.put("library/n1/note.json", obj("{\"name\":\"n\"}"));
            store.put("coverage/n1.json", obj("{\"byTitle\":{}}"));
            store.put("revision/r1.json", obj("{\"status\":\"pending\"}"));
        });
        String undo = store.write(() -> {
            String u = store.trash("note", "n1", List.of("library/n1", "coverage/n1.json", "missing.json"),
                    List.of("revision/r1.json"));
            store.put("revision/r1.json", obj("{\"status\":\"removed\"}"));
            return u;
        });
        assertFalse(store.exists("library/n1"));
        assertEquals("removed", store.read("revision/r1.json").get("status").asText());

        ObjectNode manifest = store.undo(undo);
        assertEquals("note", manifest.get("kind").asText());
        assertEquals("n", store.read("library/n1/note.json").get("name").asText());
        assertTrue(store.exists("coverage/n1.json"));
        assertEquals("pending", store.read("revision/r1.json").get("status").asText());

        ApiException gone = assertThrows(ApiException.class, () -> store.undo(undo));
        assertEquals(410, gone.status());
    }

    @Test
    void undoRefusesWhenSomethingNewTookThePlace() throws IOException {
        store.writeVoid(() -> store.put("interview/interview.json", obj("{\"id\":\"old\"}")));
        String undo = store.write(() -> store.trash("interview", "old", List.of("interview"), List.of()));
        store.writeVoid(() -> store.put("interview/interview.json", obj("{\"id\":\"new\"}")));
        ApiException e = assertThrows(ApiException.class, () -> store.undo(undo));
        assertEquals(409, e.status());
        assertEquals("new", store.read("interview/interview.json").get("id").asText());
    }

    @Test
    void oldTrashIsEmptied() throws IOException {
        store.writeVoid(() -> store.put("my-answers/a.json", obj("{}")));
        String undo = store.write(() -> store.trash("my-answer", "a", List.of("my-answers/a.json"), List.of()));
        assertEquals(0, store.purgeTrash(System.currentTimeMillis()));
        assertEquals(1, store.purgeTrash(System.currentTimeMillis() + Store.TRASH_KEEP.toMillis() + 1000));
        assertEquals(410, assertThrows(ApiException.class, () -> store.undo(undo)).status());
    }
}
