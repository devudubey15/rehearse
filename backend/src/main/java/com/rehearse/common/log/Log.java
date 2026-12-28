package com.rehearse.common.log;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.StandardOpenOption;
import java.nio.file.attribute.PosixFilePermissions;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;

/**
 * The server's log, ~/.local/share/rehearse/server.log (docs/api/12-system.md, "The log").
 *
 * PRIV-07: a line holds only the time, the request path, the provider and the error type or code.
 * Never notes, answers, prompts, AI replies, code, My answers or keys, and never an exception's
 * message (it could quote any of those). That is why these methods take only short, fixed words.
 *
 * The server writes the file itself, readable only by the user (mode 600), and keeps it under 1 MB:
 * when it grows past that, only the newest 256 KB stay. Each line also goes to standard error, for a
 * terminal; the launcher throws standard error away, so nothing else (such as a Java crash message)
 * can reach the log.
 */
public final class Log {

    static final long MAX_BYTES = 1_000_000;
    static final int KEEP_BYTES = 256 * 1024;

    private static final DateTimeFormatter TIME = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");

    private static Path file;

    private Log() {
    }

    /**
     * Writes the log to {@code f} from now on (null: only standard error). Creates it with mode 600,
     * and trims it first when an older run left it over 1 MB.
     */
    public static synchronized void toFile(Path f) {
        file = f;
        if (f == null) {
            return;
        }
        try {
            if (!Files.exists(f)) {
                Files.createFile(f, PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rw-------")));
            } else {
                Files.setPosixFilePermissions(f, PosixFilePermissions.fromString("rw-------"));
            }
            trimIfLarge(f);
        } catch (IOException | UnsupportedOperationException e) {
            file = null; // the log must never stop the server
        }
    }

    /** Logs any exception no code caught, by its type only, instead of Java printing its message. */
    public static void catchUncaught() {
        Thread.setDefaultUncaughtExceptionHandler((t, e) -> error("thread", e));
    }

    /** A plain line, such as "Rehearse is running at …". Only for messages written by this program itself. */
    public static void info(String text) {
        write(LocalDateTime.now().format(TIME) + " " + text.replaceAll("[\\r\\n\\t]", " "));
    }

    /** An error while handling a request: the path, and the error's type (its class name), never its message. */
    public static void error(String path, Throwable e) {
        write(LocalDateTime.now().format(TIME) + " error " + safe(path) + " " + e.getClass().getSimpleName()
                + where(e));
    }

    /** An error with a code, such as an AI provider's "rate_limited". */
    public static void code(String path, String provider, String code) {
        write(LocalDateTime.now().format(TIME) + " " + safe(path) + (provider == null ? "" : " " + safe(provider))
                + " " + safe(code));
    }

    private static synchronized void write(String line) {
        System.err.println(line);
        if (file == null) {
            return;
        }
        try {
            Files.write(file, (line + "\n").getBytes(StandardCharsets.UTF_8), StandardOpenOption.CREATE,
                    StandardOpenOption.APPEND);
            trimIfLarge(file);
        } catch (IOException e) {
            // A full disk or a removed folder must not stop the server; standard error still has the line.
        }
    }

    /** Over 1 MB: keeps only the newest 256 KB, from the start of a line, written to a temp file and renamed. */
    private static void trimIfLarge(Path f) throws IOException {
        long size = Files.size(f);
        if (size <= MAX_BYTES) {
            return;
        }
        byte[] tail;
        try (var ch = Files.newByteChannel(f, StandardOpenOption.READ)) {
            ch.position(size - KEEP_BYTES);
            tail = new byte[KEEP_BYTES];
            var buf = java.nio.ByteBuffer.wrap(tail);
            while (buf.hasRemaining() && ch.read(buf) > 0) {
                // read until the buffer is full
            }
        }
        int start = 0;
        while (start < tail.length && tail[start] != '\n') {
            start++;
        }
        start = Math.min(start + 1, tail.length);
        Path tmp = f.resolveSibling(f.getFileName() + ".tmp");
        Files.deleteIfExists(tmp);
        Files.createFile(tmp, PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rw-------")));
        Files.write(tmp, java.util.Arrays.copyOfRange(tail, start, tail.length), StandardOpenOption.TRUNCATE_EXISTING);
        Files.move(tmp, f, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
    }

    /** The place in our code where it happened (class and line): useful for a bug report, and holds no user data. */
    private static String where(Throwable e) {
        for (StackTraceElement el : e.getStackTrace()) {
            if (el.getClassName().startsWith("com.rehearse")) {
                return " at " + el.getClassName().substring("com.rehearse.".length()) + ":" + el.getLineNumber();
            }
        }
        return "";
    }

    /** Keeps only characters that can appear in a path or a code word, and at most 120 of them. */
    public static String safe(String s) {
        if (s == null) {
            return "-";
        }
        String t = s.replaceAll("[^A-Za-z0-9/_.~-]", "_");
        return t.length() > 120 ? t.substring(0, 120) : t;
    }
}
