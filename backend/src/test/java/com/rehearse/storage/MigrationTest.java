package com.rehearse.storage;

import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.json.Json;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

class MigrationTest {

    @TempDir
    Path tmp;

    DataDir dirs;
    Store store;

    @BeforeEach
    void setUp() throws IOException {
        dirs = new DataDir(tmp.resolve("rehearse"), tmp.resolve("conf"));
        store = new Store(dirs);
        store.startUp();
        Files.createDirectories(dirs.data().resolve("topics"));
        Files.writeString(dirs.data().resolve("topics/t1.json"), "{\"v\":1,\"name\":\"HashMap\"}");
        Files.writeString(dirs.data().resolve("settings.json"), "{\"v\":1,\"role\":\"Dev\"}");
        // Today's generic store has no "v"; migration leaves it to the one-time import.
        Files.createDirectories(dirs.data().resolve("notes"));
        Files.writeString(dirs.data().resolve("notes/old.json"), "{\"name\":\"legacy\"}");
    }

    /** A pretend version 2: adds a field to every file. */
    static final Map<Integer, Migration.Converter> TO_V2 = Map.of(1, (rel, doc) -> doc.put("migrated", rel));

    @Test
    void nothingToDoAtTheCurrentVersion() {
        Migration.Result r = new Migration(dirs, 1, Map.of()).run(store);
        assertEquals("none", r.state());
        assertFalse(store.readOnly());
        assertFalse(Files.exists(dirs.backups()));
    }

    @Test
    void oldFilesAreBackedUpThenConverted() throws IOException {
        Migration.Result r = new Migration(dirs, 2, TO_V2).run(store);
        assertEquals("done", r.state());
        assertEquals(1, r.from());
        ObjectNode t = (ObjectNode) Json.MAPPER.readTree(Files.readString(dirs.data().resolve("topics/t1.json")));
        assertEquals(2, t.get("v").asInt());
        assertEquals("topics/t1.json", t.get("migrated").asText());
        assertEquals("{\"name\":\"legacy\"}", Files.readString(dirs.data().resolve("notes/old.json")), "legacy store untouched");
        assertNotNull(r.backup());
        assertTrue(Files.readString(Path.of(r.backup()).resolve("topics/t1.json")).contains("\"v\":1"), "the backup has the old data");
        assertFalse(Files.exists(dirs.root().resolve("data.migrating")));
        assertFalse(store.readOnly());
    }

    @Test
    void aFolderStepSeesTheConvertedCopyBeforeItIsPutInPlace() throws IOException {
        Path[] seen = new Path[1];
        Migration.FolderStep step = (staging, current) -> {
            seen[0] = staging;
            assertEquals(2, current);
            assertTrue(Files.readString(staging.resolve("topics/t1.json")).contains("\"migrated\""), "files are converted first");
            assertTrue(Files.readString(dirs.data().resolve("topics/t1.json")).contains("\"v\":1"), "the data is not touched yet");
            Files.writeString(staging.resolve("settings.json"), "{\"v\":2,\"role\":\"from the step\"}");
        };
        Migration.Result r = new Migration(dirs, 2, TO_V2, Map.of(1, step)).run(store);
        assertEquals("done", r.state());
        assertEquals(dirs.root().resolve("data.migrating"), seen[0]);
        assertEquals("{\"v\":2,\"role\":\"from the step\"}", Files.readString(dirs.data().resolve("settings.json")));
        // A step for a version the data is already past does not run again.
        Migration.FolderStep never = (staging, current) -> {
            throw new AssertionError("ran again");
        };
        assertEquals("none", new Migration(dirs, 2, TO_V2, Map.of(1, never)).run(store).state());
    }

    @Test
    void aFailedFolderStepLeavesTheDataUntouched() throws IOException {
        Migration.Result r = new Migration(dirs, 2, TO_V2, Map.of(1, (staging, current) -> {
            throw new IOException("boom");
        })).run(store);
        assertEquals("failed", r.state());
        assertTrue(store.readOnly());
        assertEquals("{\"v\":1,\"role\":\"Dev\"}", Files.readString(dirs.data().resolve("settings.json")));
        assertFalse(Files.exists(dirs.root().resolve("data.migrating")));
    }

    @Test
    void aFailedConversionLeavesTheDataUntouchedAndReadOnly() throws IOException {
        Map<Integer, Migration.Converter> broken = Map.of(1, (rel, doc) -> {
            if (rel.startsWith("topics")) {
                throw new IllegalStateException("boom");
            }
            return doc;
        });
        Migration.Result r = new Migration(dirs, 2, broken).run(store);
        assertEquals("failed", r.state());
        assertTrue(store.readOnly());
        assertEquals("{\"v\":1,\"role\":\"Dev\"}", Files.readString(dirs.data().resolve("settings.json")));
        assertFalse(Files.exists(dirs.root().resolve("data.migrating")));
    }

    @Test
    void newerDataMakesTheServerReadOnly() throws IOException {
        Files.writeString(dirs.data().resolve("settings.json"), "{\"v\":5}");
        Migration.Result r = new Migration(dirs, 1, Map.of()).run(store);
        assertEquals("too_new", r.state());
        assertTrue(store.readOnly());
    }

    @Test
    void onlyTheLastThreeBackupsAreKept() throws IOException {
        for (String old : new String[] {"2026-01-01_00-00-00-v1", "2026-01-02_00-00-00-v1", "2026-01-03_00-00-00-v1"}) {
            Files.createDirectories(dirs.backups().resolve(old));
        }
        new Migration(dirs, 2, TO_V2).run(store);
        try (var s = Files.list(dirs.backups())) {
            assertEquals(3, s.count());
        }
        assertFalse(Files.exists(dirs.backups().resolve("2026-01-01_00-00-00-v1")));
    }

    @Test
    void aCrashBetweenTheTwoRenamesIsRepaired() throws IOException {
        Files.move(dirs.data(), dirs.root().resolve("data.old-2026-12-21_01-00-00"));
        Files.createDirectories(dirs.root().resolve("data.migrating"));
        Migration.Result r = new Migration(dirs, 1, Map.of()).run(store);
        assertEquals("none", r.state());
        assertTrue(Files.exists(dirs.data().resolve("settings.json")));
        assertFalse(Files.exists(dirs.root().resolve("data.migrating")));
    }
}
