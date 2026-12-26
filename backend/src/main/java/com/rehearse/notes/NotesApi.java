package com.rehearse.notes;

import com.rehearse.api.App;
import com.rehearse.api.Fields;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.ApiException;
import com.rehearse.Json;
import com.rehearse.http.Req;
import com.rehearse.http.Res;
import com.rehearse.http.Router;
import com.rehearse.store.Ids;
import com.rehearse.store.Store;

import java.io.IOException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Notes, their sections, the resume, coverage and possible mistakes (docs/api/01-notes.md).
 *
 * On disk (docs/database/01-items.md): library/&lt;noteId&gt;/note.json, library/&lt;noteId&gt;/sections/0007.json,
 * coverage/&lt;noteId&gt;.json. A note and its sections are always written together as one folder.
 */
public final class NotesApi {

    public static final Set<String> TYPES = Set.of("pdf", "md", "txt", "text");
    static final long NOTE_LIMIT = 32 * Req.ONE_MB;
    static final int MAX_SECTIONS = 20_000;
    static final String PDF_ONLY = "Please add your resume as a PDF.";

    private final App app;
    private final Store store;

    public NotesApi(App app) {
        this.app = app;
        this.store = app.store;
    }

    public void register(Router r) {
        r.get("/api/notes", this::list);
        r.post("/api/notes", this::add);
        r.get("/api/notes/{id}", this::one);
        r.put("/api/notes/{id}", this::replace);
        r.patch("/api/notes/{id}", this::change);
        r.delete("/api/notes/{id}", this::delete);
        r.get("/api/notes/{id}/sections", req -> Res.ok(tree(mustNote(req.id("id"), false), req)));
        r.patch("/api/notes/{id}/sections", this::tick);
        r.post("/api/notes/{id}/make-resume", this::makeResume);
        r.patch("/api/notes/{id}/issues/{issueId}", this::issue);
        r.get("/api/sections", this::sectionsByIds);
        r.get("/api/resume", req -> {
            ObjectNode resume = findResume();
            return resume == null ? Res.empty() : Res.ok(summary(resume));
        });
        r.put("/api/resume", this::putResume);
        r.patch("/api/resume", this::changeResume);
        r.delete("/api/resume", this::deleteResume);
        r.get("/api/resume/sections", req -> Res.ok(tree(mustResume(), req)));
        r.get("/api/coverage", this::coverage);
    }

    // ---------- paths ----------

    public static String noteFile(String id) {
        return "library/" + id + "/note.json";
    }

    public static String noteDir(String id) {
        return "library/" + id;
    }

    static String sectionsDir(String id) {
        return "library/" + id + "/sections";
    }

    public static String coverageFile(String id) {
        return "coverage/" + id + ".json";
    }

    public static String sectionId(String noteId, int order) {
        return noteId + "-" + String.format("%04d", order);
    }

    /** The file of a section id such as "mj9x2k4qa7f3e-0007", or null when the id has another form. */
    public static String sectionFile(String sectionId) {
        int dash = sectionId.lastIndexOf('-');
        if (dash <= 0) {
            return null;
        }
        String note = sectionId.substring(0, dash);
        String num = sectionId.substring(dash + 1);
        if (!Ids.valid(note) || !num.matches("[0-9]{4,9}")) {
            return null;
        }
        return sectionsDir(note) + "/" + num + ".json";
    }

    // ---------- reading ----------

    public ObjectNode note(String id) {
        return store.read(noteFile(id));
    }

    /** The note, or 404. {@code resume}: true for the resume only, false for normal notes only, null for either. */
    ObjectNode mustNote(String id, Boolean resume) {
        ObjectNode n = note(id);
        if (n == null || (resume != null && n.path("isResume").asBoolean(false) != resume)) {
            throw ApiException.notFound();
        }
        return n;
    }

    List<ObjectNode> allNotes() {
        List<ObjectNode> out = new ArrayList<>();
        for (String id : store.list("library", false)) {
            if (!Ids.valid(id)) {
                continue;
            }
            try {
                ObjectNode n = note(id);
                if (n != null) {
                    out.add(n);
                }
            } catch (ApiException e) {
                // a damaged note file: leave it out of the list
            }
        }
        out.sort(Comparator.comparingLong((ObjectNode n) -> n.path("addedAt").asLong()).thenComparing(n -> n.path("id").asText()));
        return out;
    }

    /** The resume, or null. If a crash left two, the newest one counts. */
    public ObjectNode findResume() {
        ObjectNode best = null;
        for (ObjectNode n : allNotes()) {
            if (n.path("isResume").asBoolean(false)) {
                best = n;
            }
        }
        return best;
    }

    ObjectNode mustResume() {
        ObjectNode r = findResume();
        if (r == null) {
            throw ApiException.notFound("There is no resume.");
        }
        return r;
    }

    /** The note summary: the note without its issues, plus how many issues are open. */
    static ObjectNode summary(ObjectNode note) {
        ObjectNode s = Fields.view(note, "issues");
        s.put("openIssues", openIssues(note));
        return s;
    }

    static int openIssues(ObjectNode note) {
        int open = 0;
        for (JsonNode i : note.path("issues")) {
            if ("open".equals(i.path("status").asText())) {
                open++;
            }
        }
        return open;
    }

    /** Every section of a note, in reading order. */
    List<ObjectNode> sections(String noteId) {
        List<ObjectNode> secs = store.readAll(sectionsDir(noteId));
        secs.sort(Comparator.comparingInt(s -> s.path("order").asInt()));
        return secs;
    }

    private ObjectNode tree(ObjectNode note, Req req) {
        boolean withText = "1".equals(req.query("text")) || "true".equals(req.query("text"));
        String id = note.path("id").asText();
        ObjectNode out = Json.MAPPER.createObjectNode();
        out.put("note", id);
        ArrayNode list = out.putArray("sections");
        for (ObjectNode s : sections(id)) {
            ObjectNode v = Fields.view(s, "note");
            String text = Fields.text(s, "text");
            if (!withText) {
                v.remove("text");
            }
            v.put("characters", text.length());
            list.add(v);
        }
        return out;
    }

    // ---------- notes ----------

    private Res list(Req req) {
        String folder = req.query("folder");
        ArrayNode out = Json.MAPPER.createArrayNode();
        for (ObjectNode n : allNotes()) {
            if (n.path("isResume").asBoolean(false)) {
                continue;
            }
            if (folder != null && !folder.equals(n.path("folder").asText(null))) {
                continue;
            }
            out.add(summary(n));
        }
        return Res.ok(Map.of("notes", out));
    }

    private Res one(Req req) {
        ObjectNode n = mustNote(req.id("id"), false);
        ObjectNode v = Fields.view(n);
        v.put("openIssues", openIssues(n));
        if (!v.has("issues")) {
            v.putArray("issues");
        }
        return Res.ok(v);
    }

    private Res add(Req req) throws IOException {
        ObjectNode body = req.json(NOTE_LIMIT);
        String id = Ids.newId();
        Built b = build(body, id, null, false);
        store.writeVoid(() -> store.putFolder(noteDir(id), b.files));
        return Res.created(summary(b.note));
    }

    private Res replace(Req req) throws IOException {
        String id = req.id("id");
        ObjectNode body = req.json(NOTE_LIMIT);
        ObjectNode note = store.write(() -> {
            ObjectNode old = mustNote(id, false);
            Built b = build(body, id, old, false);
            store.putFolder(noteDir(id), b.files);
            return b.note;
        });
        return Res.ok(summary(note));
    }

    private Res change(Req req) throws IOException {
        String id = req.id("id");
        ObjectNode body = req.json(Req.ONE_MB);
        Fields.only(body, "use", "name");
        Boolean use = body.has("use") ? Fields.bool(body, "use", null) : null;
        String name = body.has("name") ? Fields.str(body, "name", 300, true) : null;
        ObjectNode note = store.write(() -> {
            ObjectNode n = mustNote(id, false);
            if (use != null) {
                n.put("use", use);
            }
            if (name != null) {
                n.put("name", name);
            }
            n.put("updatedAt", app.now());
            store.put(noteFile(id), n);
            return n;
        });
        return Res.ok(summary(note));
    }

    private Res delete(Req req) {
        String id = req.id("id");
        String undo = store.write(() -> {
            mustNote(id, false);
            return store.trash("note", id, List.of(noteDir(id), coverageFile(id)), List.of());
        });
        return Res.ok(Map.of("undo", undo));
    }

    private Res tick(Req req) throws IOException {
        String id = req.id("id");
        ObjectNode body = req.json(4 * Req.ONE_MB);
        Fields.only(body, "use", "useAll");
        boolean all = body.has("useAll") && Fields.bool(body, "useAll", null);
        ObjectNode changes = all ? null : Fields.object(body, "use", true);
        store.writeVoid(() -> {
            mustNote(id, false);
            if (all) {
                for (ObjectNode s : sections(id)) {
                    if (!s.path("use").asBoolean(true)) {
                        s.put("use", true);
                        store.put(sectionFile(s.path("id").asText()), s);
                    }
                }
                return;
            }
            Map<String, ObjectNode> found = new LinkedHashMap<>();
            for (Map.Entry<String, JsonNode> e : changes.properties()) {
                String file = Ids.valid(e.getKey()) && e.getKey().startsWith(id + "-") ? sectionFile(e.getKey()) : null;
                ObjectNode s = file == null ? null : store.read(file);
                if (s == null || !e.getValue().isBoolean()) {
                    throw ApiException.badRequest("That section is not in this note.");
                }
                found.put(file, s);
            }
            for (Map.Entry<String, ObjectNode> e : found.entrySet()) {
                boolean use = changes.get(e.getValue().path("id").asText()).asBoolean();
                if (e.getValue().path("use").asBoolean(true) != use) {
                    e.getValue().put("use", use);
                    store.put(e.getKey(), e.getValue());
                }
            }
        });
        return Res.empty();
    }

    private Res sectionsByIds(Req req) {
        String ids = req.query("ids");
        if (ids == null || ids.isEmpty()) {
            throw ApiException.badRequest("Give the section ids as ids=a,b,c.");
        }
        String[] list = ids.split(",");
        if (list.length > 50) {
            throw ApiException.badRequest("At most 50 sections at a time.");
        }
        for (String id : list) {
            Ids.check(id);
        }
        Map<String, String> noteNames = new HashMap<>();
        ArrayNode out = Json.MAPPER.createArrayNode();
        for (String id : list) {
            String file = sectionFile(id);
            ObjectNode s = file == null ? null : store.read(file);
            if (s == null) {
                continue; // deleted or replaced: the page says so (DAILY-07)
            }
            String noteId = s.path("note").asText();
            String noteName = noteNames.computeIfAbsent(noteId, k -> {
                ObjectNode n = Ids.valid(k) ? note(k) : null;
                return n == null ? "" : n.path("name").asText();
            });
            ObjectNode v = Json.MAPPER.createObjectNode();
            v.put("id", s.path("id").asText());
            v.put("note", noteId);
            v.put("noteName", noteName);
            for (String f : List.of("order", "parent", "level", "title", "pages", "use", "text")) {
                v.set(f, s.get(f));
            }
            out.add(v);
        }
        return Res.ok(Map.of("sections", out));
    }

    private Res issue(Req req) throws IOException {
        String id = req.id("id");
        String issueId = req.id("issueId");
        ObjectNode body = req.json(Req.ONE_MB);
        String status = Fields.oneOf(body, "status", Set.of("open", "fixed", "notes_right"), null);
        ObjectNode issue = store.write(() -> {
            ObjectNode n = mustNote(id, null);
            for (JsonNode i : n.path("issues")) {
                if (issueId.equals(i.path("id").asText()) && i instanceof ObjectNode o) {
                    o.put("status", status);
                    if (status.equals("open")) {
                        o.putNull("statusAt");
                    } else {
                        o.put("statusAt", app.now());
                    }
                    n.put("updatedAt", app.now());
                    store.put(noteFile(id), n);
                    return o;
                }
            }
            throw ApiException.notFound();
        });
        return Res.ok(issue);
    }

    // ---------- the resume (NOTE-08) ----------

    private Res putResume(Req req) throws IOException {
        ObjectNode body = req.json(NOTE_LIMIT);
        String id = Ids.newId();
        Built b = build(body, id, null, true);
        store.writeVoid(() -> {
            ObjectNode old = findResume();
            store.putFolder(noteDir(id), b.files);
            if (old != null) {
                removeNote(old.path("id").asText());
            }
        });
        return Res.ok(summary(b.note));
    }

    private Res makeResume(Req req) {
        String id = req.id("id");
        ObjectNode note = store.write(() -> {
            ObjectNode n = mustNote(id, false);
            if (!"pdf".equals(n.path("type").asText())) {
                throw ApiException.badRequest(PDF_ONLY);
            }
            ObjectNode old = findResume();
            n.put("isResume", true);
            n.put("updatedAt", app.now());
            store.put(noteFile(id), n);
            if (old != null) {
                removeNote(old.path("id").asText());
            }
            return n;
        });
        return Res.ok(summary(note));
    }

    private Res changeResume(Req req) throws IOException {
        ObjectNode body = req.json(Req.ONE_MB);
        Fields.only(body, "use");
        boolean use = Fields.bool(body, "use", null);
        ObjectNode note = store.write(() -> {
            ObjectNode n = mustResume();
            n.put("use", use);
            n.put("updatedAt", app.now());
            store.put(noteFile(n.path("id").asText()), n);
            return n;
        });
        return Res.ok(summary(note));
    }

    private Res deleteResume(Req req) {
        String undo = store.write(() -> {
            String id = mustResume().path("id").asText();
            return store.trash("resume", id, List.of(noteDir(id), coverageFile(id)), List.of());
        });
        return Res.ok(Map.of("undo", undo));
    }

    private void removeNote(String id) throws IOException {
        store.remove(noteDir(id));
        store.remove(coverageFile(id));
    }

    // ---------- coverage (NOTE-18) ----------

    private Res coverage(Req req) {
        String id = Ids.check(req.query("note"));
        mustNote(id, null);
        ObjectNode cov = store.read(coverageFile(id));
        JsonNode byTitle = cov == null ? Json.MAPPER.createObjectNode() : cov.path("byTitle");
        ObjectNode out = Json.MAPPER.createObjectNode();
        out.put("note", id);
        ObjectNode secs = out.putObject("sections");
        for (ObjectNode s : sections(id)) {
            JsonNode c = byTitle.get(s.path("title").asText());
            if (c instanceof ObjectNode o) {
                ObjectNode v = Json.MAPPER.createObjectNode();
                v.set("asked", o.get("asked"));
                v.set("lastAt", o.get("lastAt"));
                v.set("lastScore", o.get("lastScore"));
                secs.set(s.path("id").asText(), v);
            }
        }
        return Res.ok(out);
    }

    // ---------- building a note from a request ----------

    record Built(ObjectNode note, Map<String, ObjectNode> files) {
    }

    /**
     * Checks a POST /api/notes body and makes the note's files. {@code old} is the note being replaced
     * (it keeps its id, addedAt, use, issues and the syllabus ticks of sections with the same title).
     */
    Built build(ObjectNode body, String id, ObjectNode old, boolean resume) {
        String name = Fields.str(body, "name", 300, true);
        String type = Fields.oneOf(body, "type", TYPES, null);
        if (resume && !type.equals("pdf")) {
            throw ApiException.badRequest(PDF_ONLY);
        }
        String source = Fields.str(body, "source", 1000, false);
        String folder = Fields.str(body, "folder", 300, false);
        Long size = Fields.integer(body, "size", 0, Long.MAX_VALUE, false);
        Long pages = Fields.integer(body, "pages", 0, 1_000_000, false);
        boolean readByAI = Fields.bool(body, "readByAI", false);
        ObjectNode skipped = Fields.object(body, "skipped", false);
        boolean use = old != null ? old.path("use").asBoolean(true) : Fields.bool(body, "use", true);
        ArrayNode secs = Fields.array(body, "sections", MAX_SECTIONS, true);
        if (secs.isEmpty()) {
            throw ApiException.badRequest("A note needs at least one section.");
        }

        Map<String, Boolean> oldTicks = new HashMap<>();
        if (old != null) {
            for (ObjectNode s : sections(id)) {
                oldTicks.putIfAbsent(s.path("title").asText(), s.path("use").asBoolean(true));
            }
        }

        Map<String, ObjectNode> files = new LinkedHashMap<>();
        long characters = 0;
        for (int i = 0; i < secs.size(); i++) {
            if (!(secs.get(i) instanceof ObjectNode s)) {
                throw Fields.bad("sections");
            }
            String title = Fields.str(s, "title", 300, true);
            long level = orElse(Fields.integer(s, "level", 1, 50, false), 1L);
            Long parent = Fields.integer(s, "parent", 0, i - 1L, false);
            JsonNode pg = s.get("pages");
            if (pg != null && !pg.isNull() && !(pg.isArray() && pg.size() == 2 && pg.get(0).canConvertToInt() && pg.get(1).canConvertToInt())) {
                throw Fields.bad("pages");
            }
            String text = orElse(Fields.str(s, "text", Integer.MAX_VALUE, false), "");
            characters += text.length();

            ObjectNode sec = Json.MAPPER.createObjectNode();
            sec.put("id", sectionId(id, i));
            sec.put("note", id);
            sec.put("order", i);
            if (parent == null) {
                sec.putNull("parent");
            } else {
                sec.put("parent", sectionId(id, parent.intValue()));
            }
            sec.put("level", level);
            sec.put("title", title);
            sec.set("pages", pg == null ? Json.MAPPER.nullNode() : pg.deepCopy());
            sec.put("use", oldTicks.getOrDefault(title, true));
            sec.put("text", text);
            files.put("sections/" + String.format("%04d", i) + ".json", sec);
        }

        long now = app.now();
        ObjectNode note = Json.MAPPER.createObjectNode();
        note.put("id", id);
        note.put("name", name);
        note.put("type", type);
        note.put("source", source == null ? "" : source);
        note.put("folder", folder);
        if (size == null) {
            note.putNull("size");
        } else {
            note.put("size", size);
        }
        if (pages == null) {
            note.putNull("pages");
        } else {
            note.put("pages", pages);
        }
        note.put("readByAI", readByAI);
        note.set("skipped", skipped == null ? Json.MAPPER.nullNode() : skipped);
        note.put("characters", characters);
        note.put("sections", secs.size());
        note.put("use", use);
        note.put("isResume", resume);
        note.set("issues", old != null && old.get("issues") instanceof ArrayNode a ? a : Json.MAPPER.createArrayNode());
        note.put("addedAt", old != null ? old.path("addedAt").asLong(now) : now);
        note.put("updatedAt", now);
        Map<String, ObjectNode> all = new LinkedHashMap<>();
        all.put("note.json", note);
        all.putAll(files);
        return new Built(note, all);
    }

    private static <T> T orElse(T value, T fallback) {
        return value == null ? fallback : value;
    }
}
