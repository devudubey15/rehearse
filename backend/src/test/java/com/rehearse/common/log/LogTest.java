package com.rehearse.common.log;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.OutputStream;
import java.io.PrintStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.PosixFilePermissions;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** server.log (PRIV-07, docs/api/12-system.md "The log"): only safe words, mode 600, under 1 MB. */
class LogTest {

    static final String SECRET = "my answer: HashMap uses buckets sk-ant-SECRET-KEY";

    @TempDir
    Path tmp;

    Path file;
    PrintStream err;
    Thread.UncaughtExceptionHandler handler;

    @BeforeEach
    void toTempFile() {
        err = System.err;
        handler = Thread.getDefaultUncaughtExceptionHandler();
        System.setErr(new PrintStream(OutputStream.nullOutputStream())); // the same lines also go to standard error
        file = tmp.resolve("server.log");
        Log.toFile(file);
    }

    @AfterEach
    void back() {
        Log.toFile(null);
        System.setErr(err);
        Thread.setDefaultUncaughtExceptionHandler(handler);
    }

    String log() throws Exception {
        return Files.readString(file);
    }

    @Test
    void theFileIsOnlyForTheUser() throws Exception {
        assertEquals("rw-------", PosixFilePermissions.toString(Files.getPosixFilePermissions(file)));
        Path old = tmp.resolve("old.log");
        Files.writeString(old, "x\n");
        Files.setPosixFilePermissions(old, PosixFilePermissions.fromString("rw-r--r--"));
        Log.toFile(old);
        assertEquals("rw-------", PosixFilePermissions.toString(Files.getPosixFilePermissions(old)));
    }

    @Test
    void anErrorIsOnlyItsPathTypeAndPlace() throws Exception {
        Log.error("/api/notes", new IllegalStateException(SECRET));
        Log.code("/api/chat", "groq", "rate_limited");
        Log.code("/api/chat/" + SECRET, SECRET, SECRET + "\nsecond line");
        String text = log();
        List<String> lines = text.lines().toList();
        assertEquals(3, lines.size(), text);
        assertTrue(lines.get(0)
                .matches("\\d{4}-\\d\\d-\\d\\d \\d\\d:\\d\\d:\\d\\d error /api/notes "
                        + "IllegalStateException at common\\.log\\.LogTest:\\d+"),
                lines.get(0));
        assertTrue(lines.get(1).endsWith(" /api/chat groq rate_limited"), lines.get(1));
        assertFalse(lines.get(0).contains("HashMap"), "never the exception's message");
        // Callers pass only fixed words; anything else is squashed into one word per part, on one line.
        String[] parts = lines.get(2).substring("2026-12-21 10:00:00 ".length()).split(" ");
        assertEquals(3, parts.length, lines.get(2));
        for (String part : parts) {
            assertTrue(part.matches("[A-Za-z0-9/_.~-]{1,120}"), part);
        }
    }

    @Test
    void anInfoLineStaysOneLine() throws Exception {
        Log.info("problem bank: a\nb\rc\td");
        assertEquals(1, log().lines().count());
        assertTrue(log().strip().endsWith("problem bank: a b c d"), log());
    }

    @Test
    void theFileStaysUnder1Mb() throws Exception {
        for (int i = 0; i < 25_000; i++) {
            Log.code("/api/chat", "groq", "rate_limited_" + i);
        }
        long size = Files.size(file);
        assertTrue(size <= Log.MAX_BYTES, "size " + size);
        String text = log();
        assertTrue(text.startsWith("20"), "starts at a whole line");
        assertTrue(text.strip().endsWith("rate_limited_24999"), "the newest line is kept");
        assertEquals("rw-------", PosixFilePermissions.toString(Files.getPosixFilePermissions(file)));
        assertFalse(Files.exists(tmp.resolve("server.log.tmp")));
    }

    @Test
    void anOldLargeLogIsTrimmedAtStart() throws Exception {
        Log.toFile(null);
        Files.writeString(file, ("old line\n").repeat(200_000));
        Log.toFile(file);
        assertTrue(Files.size(file) <= Log.KEEP_BYTES);
        assertTrue(log().startsWith("old line\n"));
    }

    @Test
    void anUncaughtExceptionIsOnlyItsType() throws Exception {
        Log.catchUncaught();
        Thread t = new Thread(() -> {
            throw new IllegalArgumentException(SECRET);
        });
        t.start();
        t.join();
        String text = log();
        assertTrue(text.contains(" error thread IllegalArgumentException"), text);
        assertFalse(text.contains("HashMap"), text);
    }

    @Test
    void aMissingFolderDoesNotStopTheServer() {
        Log.toFile(tmp.resolve("gone/server.log"));
        Log.code("/api/chat", null, "x"); // nothing to assert: it must not throw
    }
}
