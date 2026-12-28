package com.rehearse.common.io;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.PosixFilePermissions;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class SafeFilesTest {

    @TempDir
    Path dir;

    @Test
    void writesAndReplacesWithoutLeavingTempFiles() throws IOException {
        Path f = dir.resolve("a/b/item.json");
        SafeFiles.write(f, "one".getBytes(StandardCharsets.UTF_8));
        SafeFiles.write(f, "two".getBytes(StandardCharsets.UTF_8));
        assertEquals("two", Files.readString(f));
        try (var s = Files.list(f.getParent())) {
            assertEquals(1, s.count(), "only the real file is left");
        }
    }

    @Test
    void aFailedWriteLeavesTheOldFileAsItWas() throws IOException {
        Path sub = Files.createDirectories(dir.resolve("ro"));
        Path f = sub.resolve("item.json");
        SafeFiles.write(f, "old".getBytes(StandardCharsets.UTF_8));
        // like a full disk: no new file can be made
        Files.setPosixFilePermissions(sub, PosixFilePermissions.fromString("r-x------"));
        try {
            assertThrows(IOException.class, () -> SafeFiles.write(f, "new".getBytes(StandardCharsets.UTF_8)));
            assertEquals("old", Files.readString(f));
        } finally {
            Files.setPosixFilePermissions(sub, PosixFilePermissions.fromString("rwx------"));
        }
        try (var s = Files.list(sub)) {
            assertEquals(1, s.count(), "no temporary file is left behind");
        }
    }

    @Test
    void ownerOnlyFilesHaveMode600() throws IOException {
        Path f = dir.resolve("config.json");
        SafeFiles.write(f, "{}".getBytes(StandardCharsets.UTF_8), true);
        assertEquals("rw-------", PosixFilePermissions.toString(Files.getPosixFilePermissions(f)));
    }

    @Test
    void copyAndDeleteTrees() throws IOException {
        SafeFiles.write(dir.resolve("src/x/1.json"), new byte[] {1});
        SafeFiles.write(dir.resolve("src/2.json"), new byte[] {2});
        SafeFiles.copyTree(dir.resolve("src"), dir.resolve("dst"));
        assertTrue(Files.exists(dir.resolve("dst/x/1.json")));
        SafeFiles.deleteTree(dir.resolve("src"));
        assertTrue(Files.notExists(dir.resolve("src")));
        SafeFiles.deleteTree(dir.resolve("missing")); // missing is fine
    }
}
