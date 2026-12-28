package com.rehearse.storage;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.error.ApiException;
import com.rehearse.common.io.SafeFiles;
import com.rehearse.common.json.Json;
import com.rehearse.common.log.Log;
import com.rehearse.common.validation.Ids;

import java.io.IOException;
import java.nio.file.DirectoryStream;
import java.nio.file.Files;
import java.nio.file.NoSuchFileException;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.concurrent.locks.ReentrantLock;
import java.util.stream.Stream;

/**
 * The data folder: reading and writing small JSON files safely (docs/database/02-write-rules.md).
 *
 * Paths given to this class are relative to the data folder, such as "library/mj9x2k4qa7f3e/note.json".
 * They are always built from checked ids (see {@link Ids}), and {@link #path} refuses anything that
 * would leave the data folder.
 *
 * Writing: every change happens inside {@link #write}, which takes one lock for the whole server. So
 * two requests never change files at the same time, and a read-change-write (like adding a try to a
 * revision item) is safe. Reading needs no lock: files are replaced by an atomic rename, so a reader
 * always sees a whole file.
 */
public final class Store {

    /** The data version this app writes into every file as "v" (REL-07). */
    public static final int DATA_VERSION = 2;

    /** How long a deleted item can still be brought back with Undo (REL-06). */
    public static final Duration TRASH_KEEP = Duration.ofMinutes(10);

    /** A piece of work that may fail with an IOException, like a Go func that returns (T, error). */
    @FunctionalInterface
    public interface IoWork<T> {
        T run() throws IOException;
    }

    private final DataDir dirs;
    private final ReentrantLock lock = new ReentrantLock();
    private volatile String readOnlyMessage;

    public Store(DataDir dirs) {
        this.dirs = dirs;
    }

    public DataDir dirs() {
        return dirs;
    }

    public Path data() {
        return dirs.data();
    }

    // ---------- read-only mode (REL-07) ----------

    /** After a failed migration, or with data from a newer app, the server only reads. */
    public void setReadOnly(String message) {
        this.readOnlyMessage = message;
    }

    public boolean readOnly() {
        return readOnlyMessage != null;
    }

    public String readOnlyMessage() {
        return readOnlyMessage;
    }

    // ---------- paths ----------

    /** The full path of a data-relative path; refuses ".." tricks and absolute paths (SEC-06). */
    public Path path(String rel) {
        Path base = data().toAbsolutePath().normalize();
        Path p = base.resolve(rel).normalize();
        if (!p.startsWith(base) || p.equals(base)) {
            throw new IllegalArgumentException("path outside the data folder");
        }
        return p;
    }

    // ---------- reading ----------

    /** Reads one JSON object, or returns null when the file does not exist. */
    public ObjectNode read(String rel) {
        Path p = path(rel);
        try {
            byte[] bytes = Files.readAllBytes(p);
            JsonNode node = Json.MAPPER.readTree(bytes);
            if (node instanceof ObjectNode o) {
                return o;
            }
            throw new ApiException(500, "server_error", "A saved file is damaged: " + rel);
        } catch (NoSuchFileException e) {
            return null;
        } catch (JsonProcessingException e) {
            throw new ApiException(500, "server_error", "A saved file is damaged: " + rel);
        } catch (IOException e) {
            throw new ApiException(500, "server_error", "A saved file could not be read: " + rel);
        }
    }

    /** A file's size in bytes, or 0 when it does not exist. */
    public long size(String rel) {
        try {
            return Files.size(path(rel));
        } catch (IOException e) {
            return 0;
        }
    }

    /** A file's bytes, or null when it does not exist. */
    public byte[] readBytes(String rel) {
        try {
            return Files.readAllBytes(path(rel));
        } catch (NoSuchFileException e) {
            return null;
        } catch (IOException e) {
            throw new ApiException(500, "server_error", "A saved file could not be read: " + rel);
        }
    }

    public boolean exists(String rel) {
        return Files.exists(path(rel));
    }

    /**
     * Reads every "*.json" file in a folder, sorted by file name. Hidden files (temporary files start
     * with '.') and damaged files are skipped, so one bad file never hides all the others.
     */
    public List<ObjectNode> readAll(String relDir) {
        List<ObjectNode> out = new ArrayList<>();
        for (String name : list(relDir, true)) {
            if (!name.endsWith(".json")) {
                continue;
            }
            try {
                ObjectNode o = read(relDir + "/" + name);
                if (o != null) {
                    out.add(o);
                }
            } catch (ApiException e) {
                Log.code("store", null, "damaged_file_skipped");
            }
        }
        return out;
    }

    /**
     * The names in a folder, sorted, without hidden ones. With {@code files} true only regular files,
     * otherwise only folders. A missing folder gives an empty list.
     */
    public List<String> list(String relDir, boolean files) {
        Path dir = path(relDir);
        List<String> names = new ArrayList<>();
        if (!Files.isDirectory(dir)) {
            return names;
        }
        try (DirectoryStream<Path> ds = Files.newDirectoryStream(dir)) {
            for (Path p : ds) {
                String n = p.getFileName().toString();
                if (n.startsWith(".")) {
                    continue;
                }
                if (files ? Files.isRegularFile(p) : Files.isDirectory(p)) {
                    names.add(n);
                }
            }
        } catch (IOException e) {
            throw new ApiException(500, "server_error", "A folder could not be read.");
        }
        names.sort(Comparator.naturalOrder());
        return names;
    }

    // ---------- writing ----------

    /**
     * Runs {@code work} while holding the write lock. Any IOException becomes 507 save_failed (REL-09):
     * the page keeps its data and tries again. In read-only mode nothing runs: 409 data_too_new.
     */
    public <T> T write(IoWork<T> work) {
        lock.lock();
        try {
            if (readOnlyMessage != null) {
                throw new ApiException(409, "data_too_new", readOnlyMessage);
            }
            return work.run();
        } catch (IOException e) {
            Log.error("store", e);
            throw ApiException.saveFailed();
        } finally {
            lock.unlock();
        }
    }

    /** Same as {@link #write(IoWork)} for work that returns nothing. */
    public void writeVoid(IoWorkVoid work) {
        write(() -> {
            work.run();
            return null;
        });
    }

    @FunctionalInterface
    public interface IoWorkVoid {
        void run() throws IOException;
    }

    private void mustHoldLock() {
        if (!lock.isHeldByCurrentThread()) {
            throw new IllegalStateException("write outside Store.write");
        }
    }

    /** Writes one JSON object safely, with "v" first. Call inside {@link #write}. */
    public void put(String rel, ObjectNode doc) throws IOException {
        mustHoldLock();
        SafeFiles.write(path(rel), Json.MAPPER.writeValueAsBytes(versioned(doc)));
    }

    /** Writes a file's bytes safely, as they are (a recording; no "v": it is not JSON). Call inside {@link #write}. */
    public void putBytes(String rel, byte[] bytes) throws IOException {
        mustHoldLock();
        SafeFiles.write(path(rel), bytes);
    }

    /** Moves a file or folder to another place in the data folder (one rename). Call inside {@link #write}. */
    public void move(String fromRel, String toRel) throws IOException {
        mustHoldLock();
        Path to = path(toRel);
        Files.createDirectories(to.getParent());
        SafeFiles.rename(path(fromRel), to);
    }

    /** Deletes one file or folder. Call inside {@link #write}. */
    public void remove(String rel) throws IOException {
        mustHoldLock();
        SafeFiles.deleteTree(path(rel));
    }

    /**
     * Writes a whole folder in one step (docs/database/02-write-rules.md, "A folder written in one step").
     * The files are written into a hidden folder next to it, which is then renamed into place. If the
     * folder already exists, it is swapped out the same way, so a crash leaves either the whole old
     * folder or the whole new one. {@code files} maps paths inside the folder to their JSON.
     */
    public void putFolder(String relDir, Map<String, ObjectNode> files) throws IOException {
        mustHoldLock();
        Path target = path(relDir);
        Path parent = target.getParent();
        String name = target.getFileName().toString();
        Path fresh = parent.resolve(".new-" + name + "-" + Ids.random(6));
        try {
            for (Map.Entry<String, ObjectNode> e : files.entrySet()) {
                Path f = fresh.resolve(e.getKey()).normalize();
                if (!f.startsWith(fresh)) {
                    throw new IllegalArgumentException("bad file name in folder");
                }
                SafeFiles.write(f, Json.MAPPER.writeValueAsBytes(versioned(e.getValue())));
            }
            Files.createDirectories(fresh);
            if (Files.exists(target)) {
                Path old = parent.resolve(".old-" + name + "-" + Ids.random(6));
                SafeFiles.rename(target, old);
                SafeFiles.rename(fresh, target);
                SafeFiles.deleteTree(old);
            } else {
                SafeFiles.rename(fresh, target);
            }
        } catch (IOException | RuntimeException e) {
            SafeFiles.deleteTree(fresh);
            throw e;
        }
    }

    /** A copy of {@code doc} with "v" as its first field (the page never sends "v"; the server owns it). */
    public static ObjectNode versioned(ObjectNode doc) {
        ObjectNode out = Json.MAPPER.createObjectNode();
        out.put("v", DATA_VERSION);
        doc.fields().forEachRemaining(e -> {
            if (!e.getKey().equals("v")) {
                out.set(e.getKey(), e.getValue());
            }
        });
        return out;
    }

    // ---------- trash and Undo (REL-06) ----------

    /**
     * Moves files out of the data folder into trash/&lt;undoId&gt;/ so a delete can be undone.
     * {@code moves} are renamed (instant); {@code copies} are files that are about to be changed in
     * place, kept as they are now. Returns the undo id. Call inside {@link #write}.
     */
    public String trash(String kind, String id, List<String> moves, List<String> copies) throws IOException {
        mustHoldLock();
        String undoId = Ids.newId();
        Path box = dirs.trash().resolve(undoId);
        Files.createDirectories(box);
        ObjectNode manifest = Json.MAPPER.createObjectNode();
        manifest.put("undo", undoId);
        manifest.put("at", System.currentTimeMillis());
        manifest.put("kind", kind);
        manifest.put("id", id);
        ArrayNode mv = manifest.putArray("moves");
        ArrayNode cp = manifest.putArray("restore");
        for (String rel : copies) {
            Path src = path(rel);
            if (Files.exists(src)) {
                Path dst = box.resolve("before").resolve(rel);
                Files.createDirectories(dst.getParent());
                Files.copy(src, dst);
                cp.add(rel);
            }
        }
        for (String rel : moves) {
            Path src = path(rel);
            if (Files.exists(src)) {
                SafeFiles.rename(src, box.resolve("files").resolve(rel));
                mv.add(rel);
            }
        }
        SafeFiles.write(box.resolve("manifest.json"), Json.MAPPER.writeValueAsBytes(versioned(manifest)));
        return undoId;
    }

    /**
     * Puts back what {@link #trash} moved away. 410 undo_expired when it is gone; 409 conflict when
     * something new has taken the place (then nothing is changed). Returns the manifest.
     */
    public ObjectNode undo(String undoId) {
        Ids.check(undoId);
        return write(() -> {
            Path box = dirs.trash().resolve(undoId);
            Path mf = box.resolve("manifest.json");
            if (!Files.exists(mf)) {
                throw new ApiException(410, "undo_expired", "It is too late to undo this.");
            }
            ObjectNode manifest = (ObjectNode) Json.MAPPER.readTree(Files.readAllBytes(mf));
            for (JsonNode rel : manifest.withArray("moves")) {
                if (Files.exists(path(rel.asText()))) {
                    throw ApiException.conflict("Something new has taken its place, so it cannot be brought back.");
                }
            }
            for (JsonNode rel : manifest.withArray("moves")) {
                SafeFiles.rename(box.resolve("files").resolve(rel.asText()), path(rel.asText()));
            }
            for (JsonNode rel : manifest.withArray("restore")) {
                SafeFiles.write(path(rel.asText()), Files.readAllBytes(box.resolve("before").resolve(rel.asText())));
            }
            SafeFiles.deleteTree(box);
            return manifest;
        });
    }

    /** Deletes trash older than {@link #TRASH_KEEP}. Returns how many entries were removed. */
    public int purgeTrash(long nowMillis) {
        int removed = 0;
        Path t = dirs.trash();
        if (!Files.isDirectory(t)) {
            return 0;
        }
        lock.lock();
        try (DirectoryStream<Path> ds = Files.newDirectoryStream(t)) {
            for (Path box : ds) {
                long at = Files.getLastModifiedTime(box).toMillis();
                try {
                    JsonNode m = Json.MAPPER.readTree(Files.readAllBytes(box.resolve("manifest.json")));
                    at = m.path("at").asLong(at);
                } catch (IOException ignored) {
                    // no manifest: an unfinished trash entry, judged by its folder time
                }
                if (nowMillis - at > TRASH_KEEP.toMillis()) {
                    SafeFiles.deleteTree(box);
                    removed++;
                }
            }
        } catch (IOException e) {
            Log.error("trash", e);
        } finally {
            lock.unlock();
        }
        return removed;
    }

    // ---------- start-up clean-up ----------

    /**
     * Cleans up after a crash (docs/database/02-write-rules.md): deletes leftover temporary files and
     * unfinished ".new-" folders, puts back an ".old-" folder whose replacement never arrived, empties
     * tmp/, and removes old trash. Call once at start, before accepting requests.
     */
    public void startUp() throws IOException {
        dirs.create();
        lock.lock();
        try (Stream<Path> walk = Files.walk(data())) {
            List<Path> all = walk.sorted(Comparator.reverseOrder()).toList();
            for (Path p : all) {
                String n = p.getFileName().toString();
                if (n.startsWith(".") && n.endsWith(".tmp") && Files.isRegularFile(p)) {
                    Files.deleteIfExists(p);
                } else if (n.startsWith(".new-") && Files.isDirectory(p)) {
                    SafeFiles.deleteTree(p);
                } else if (n.startsWith(".old-") && Files.isDirectory(p)) {
                    String original = n.substring(".old-".length(), Math.max(".old-".length(), n.lastIndexOf('-')));
                    Path target = p.resolveSibling(original);
                    if (!original.isEmpty() && !Files.exists(target)) {
                        SafeFiles.rename(p, target); // the crash came between the two renames
                    } else {
                        SafeFiles.deleteTree(p);
                    }
                }
            }
        } finally {
            lock.unlock();
        }
        SafeFiles.deleteTree(dirs.tmp());
        Files.createDirectories(dirs.tmp());
        purgeTrash(System.currentTimeMillis());
    }
}
