package com.rehearse.storage;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.io.SafeFiles;
import com.rehearse.common.json.Json;
import com.rehearse.common.log.Log;

import java.io.IOException;
import java.nio.file.DirectoryStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;

/**
 * Converts old data to the current data version at start (REL-07, docs/database/02-write-rules.md,
 * "Migration").
 *
 * The steps: back up the whole data folder, convert a copy, and only when every file converted, put
 * the copy in place of the old folder. If anything fails, the old data stays exactly as it was and the
 * server starts read-only. Release 1 first wrote version 1; version 2 (2026-12-23, the English
 * patterns) is the first real change, with its converter and folder step in com.rehearse.repository.EnglishV2.
 */
public final class Migration {

    /** Turns one file from version n into version n + 1. */
    @FunctionalInterface
    public interface Converter {
        ObjectNode convert(String relPath, ObjectNode doc) throws Exception;
    }

    /**
     * A step over the whole converted copy, for a change that needs several files at once (version 2
     * reads old scorecards to fill the English pattern samples). It runs after every file is at the
     * current version, and before the copy is put in place, so a failure leaves the data as it was.
     */
    @FunctionalInterface
    public interface FolderStep {
        void apply(Path staging, int current) throws Exception;
    }

    /** What happened, for GET /api/status. state is "none", "done", "failed" or "too_new". */
    public record Result(String state, Integer from, int to, String backup, String message) {
    }

    static final int KEEP_BACKUPS = 3;
    private static final DateTimeFormatter STAMP = DateTimeFormatter.ofPattern("yyyy-MM-dd_HH-mm-ss");

    private final DataDir dirs;
    private final int current;
    private final Map<Integer, Converter> converters;
    private final Map<Integer, FolderStep> folderSteps;

    /** {@code converters} maps a version n to the converter from n to n + 1. */
    public Migration(DataDir dirs, int current, Map<Integer, Converter> converters) {
        this(dirs, current, converters, Map.of());
    }

    /**
     * {@code folderSteps} maps a version n to a step that runs once the data, which was older than
     * n + 1, is converted; steps run in version order.
     */
    public Migration(DataDir dirs, int current, Map<Integer, Converter> converters, Map<Integer,
            FolderStep> folderSteps) {
        this.dirs = dirs;
        this.current = current;
        this.converters = converters;
        this.folderSteps = folderSteps;
    }

    public Result run(Store store) {
        try {
            recover();
            int[] range = versions(dirs.data());
            if (range == null) {
                return new Result("none", null, current, null, null);
            }
            int min = range[0];
            int max = range[1];
            if (max > current) {
                String msg = "This data was saved by a newer version of Rehearse. Update the app to use it; nothing "
                        + "was changed.";
                store.setReadOnly(msg);
                return new Result("too_new", max, current, null, msg);
            }
            if (min >= current) {
                return new Result("none", null, current, null, null);
            }
            return migrate(store, min);
        } catch (IOException e) {
            Log.error("migration", e);
            String msg = "Your data could not be checked at start. Nothing was changed.";
            store.setReadOnly(msg);
            return new Result("failed", null, current, null, msg);
        }
    }

    private Result migrate(Store store, int from) {
        String stamp = LocalDateTime.now().format(STAMP);
        Path backup = null;
        Path staging = dirs.root().resolve("data.migrating");
        try {
            backup = backup(dirs, "v" + from);
            SafeFiles.deleteTree(staging);
            SafeFiles.copyTree(dirs.data(), staging);
            for (Path f : jsonFiles(staging)) {
                ObjectNode doc = (ObjectNode) Json.MAPPER.readTree(Files.readAllBytes(f));
                int v = doc.path("v").asInt(1);
                String rel = staging.relativize(f).toString();
                while (v < current) {
                    Converter c = converters.get(v);
                    if (c == null) {
                        throw new IOException("no converter from version " + v);
                    }
                    doc = c.convert(rel, doc);
                    v++;
                    doc.put("v", v);
                }
                SafeFiles.write(f, Json.MAPPER.writeValueAsBytes(doc));
            }
            for (int n = from; n < current; n++) {
                FolderStep step = folderSteps.get(n);
                if (step != null) {
                    step.apply(staging, current);
                }
            }
            Path old = dirs.root().resolve("data.old-" + stamp);
            SafeFiles.rename(dirs.data(), old);
            SafeFiles.rename(staging, dirs.data());
            SafeFiles.deleteTree(old);
            Log.info("Data converted from version " + from + " to " + current + "; copy in backups/"
                    + backup.getFileName());
            return new Result("done", from, current, backup.toString(), null);
        } catch (Exception e) {
            Log.error("migration", e);
            try {
                SafeFiles.deleteTree(staging);
            } catch (IOException ignored) {
                // the old data is untouched either way
            }
            boolean copied = backup != null && Files.isDirectory(backup);
            String msg = "Your data could not be converted to this version of Rehearse. It was left as it was"
                    + (copied ? ", and a copy is in " + backup : "") + ".";
            store.setReadOnly(msg);
            return new Result("failed", from, current, copied ? backup.toString() : null, msg);
        }
    }

    /** Cleans up after a crash in the middle of a migration. */
    void recover() throws IOException {
        SafeFiles.deleteTree(dirs.root().resolve("data.migrating"));
        if (!Files.exists(dirs.data())) {
            List<Path> olds = new ArrayList<>();
            if (Files.isDirectory(dirs.root())) {
                try (DirectoryStream<Path> ds = Files.newDirectoryStream(dirs.root(), "data.old-*")) {
                    ds.forEach(olds::add);
                }
            }
            olds.sort(Comparator.reverseOrder());
            if (!olds.isEmpty()) {
                SafeFiles.rename(olds.get(0), dirs.data()); // the crash came between the two renames
            }
        }
    }

    /** The lowest and highest "v" in the data folder, or null when it holds no versioned files. */
    static int[] versions(Path data) throws IOException {
        if (!Files.isDirectory(data)) {
            return null;
        }
        int min = Integer.MAX_VALUE;
        int max = Integer.MIN_VALUE;
        for (Path f : jsonFiles(data)) {
            JsonNode doc;
            try {
                doc = Json.MAPPER.readTree(Files.readAllBytes(f));
            } catch (IOException e) {
                continue; // a damaged file is reported when it is read, not here
            }
            int v = doc.path("v").asInt(1);
            min = Math.min(min, v);
            max = Math.max(max, v);
        }
        return min == Integer.MAX_VALUE ? null : new int[] {min, max};
    }

    /** Every "*.json" file under a data folder, except hidden ones and today's generic store. */
    static List<Path> jsonFiles(Path data) throws IOException {
        try (Stream<Path> walk = Files.walk(data)) {
            return walk.filter(Files::isRegularFile)
                    .filter(p -> p.getFileName().toString().endsWith(".json"))
                    .filter(p -> {
                        Path rel = data.relativize(p);
                        for (Path part : rel) {
                            if (part.toString().startsWith(".")) {
                                return false;
                            }
                        }
                        return true;
                    })
                    .sorted()
                    .toList();
        }
    }

    /**
     * Copies the whole data folder to backups/&lt;YYYY-MM-DD_HH-MM-SS&gt;-&lt;label&gt;/ and keeps only the newest
     * {@link #KEEP_BACKUPS} copies (REL-07). Used before a migration.
     */
    public static Path backup(DataDir dirs, String label) throws IOException {
        String stamp = LocalDateTime.now().format(STAMP);
        Path backup = dirs.backups().resolve(stamp + "-" + label);
        for (int i = 2; Files.exists(backup); i++) {
            backup = dirs.backups().resolve(stamp + "-" + label + "-" + i);
        }
        SafeFiles.copyTree(dirs.data(), backup);
        pruneBackups(dirs);
        return backup;
    }

    private static void pruneBackups(DataDir dirs) throws IOException {
        List<Path> all = new ArrayList<>();
        try (DirectoryStream<Path> ds = Files.newDirectoryStream(dirs.backups())) {
            ds.forEach(all::add);
        }
        all.sort(Comparator.comparing(p -> p.getFileName().toString()));
        for (int i = 0; i < all.size() - KEEP_BACKUPS; i++) {
            SafeFiles.deleteTree(all.get(i));
        }
    }
}
