package com.rehearse.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.error.ApiException;
import com.rehearse.common.json.Json;
import com.rehearse.common.time.TimeSource;
import com.rehearse.common.validation.Ids;
import com.rehearse.repository.NoteRepository;

import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * The rules of notes, their sections and the resume (docs/api/01-notes.md): deleting a note takes its sections and
 * coverage with it and can be undone (REL-06), there is one resume and it is a PDF (NOTE-08), and a replaced note keeps
 * its ticks for sections with the same title (NOTE-20). Every change is one write of the data folder.
 */
public final class NoteService {

    /** The largest note or resume body a request may send (32 MB, for big PDFs' text). */
    public static final long NOTE_LIMIT = 32 * 1024 * 1024L;

    private final NoteRepository notes;
    private final NoteBuilder builder;
    private final TimeSource time;

    public NoteService(NoteRepository notes, TimeSource time) {
        this.notes = notes;
        this.time = time;
        this.builder = new NoteBuilder(notes, time);
    }

    // ---------- reading ----------

    /** The note, or 404. {@code resume}: true for the resume only, false for normal notes only, null for either. */
    private ObjectNode mustNote(String id, Boolean resume) {
        ObjectNode n = notes.note(id);
        if (n == null || (resume != null && n.path("isResume").asBoolean(false) != resume)) {
            throw ApiException.notFound();
        }
        return n;
    }

    private ObjectNode mustResume() {
        ObjectNode r = notes.findResume();
        if (r == null) {
            throw ApiException.notFound("There is no resume.");
        }
        return r;
    }

    /** The notes (not the resume) as summaries, only those of {@code folder} when it is given. */
    public ArrayNode list(String folder) {
        ArrayNode out = Json.MAPPER.createArrayNode();
        for (ObjectNode n : notes.allNotes()) {
            if (n.path("isResume").asBoolean(false)) {
                continue;
            }
            if (folder != null && !folder.equals(n.path("folder").asText(null))) {
                continue;
            }
            out.add(NoteViews.summary(n));
        }
        return out;
    }

    public ObjectNode one(String id) {
        return NoteViews.full(mustNote(id, false));
    }

    public ObjectNode sections(String id, boolean withText) {
        mustNote(id, false);
        return NoteViews.tree(id, notes.sections(id), withText);
    }

    /** Sections by id, from any notes: one gone (deleted or replaced) is left out, and the page says so (DAILY-07). */
    public ArrayNode sectionsByIds(List<String> ids) {
        Map<String, String> noteNames = new HashMap<>();
        ArrayNode out = Json.MAPPER.createArrayNode();
        for (String id : ids) {
            ObjectNode s = notes.section(id);
            if (s == null) {
                continue;
            }
            String noteName = noteNames.computeIfAbsent(s.path("note").asText(), k -> {
                ObjectNode n = Ids.valid(k) ? notes.note(k) : null;
                return n == null ? "" : n.path("name").asText();
            });
            out.add(NoteViews.section(s, noteName));
        }
        return out;
    }

    /** How often each section was asked, by title, so a replaced note keeps it (NOTE-18, NOTE-20). */
    public ObjectNode coverage(String id) {
        mustNote(id, null);
        ObjectNode cov = notes.coverage(id);
        JsonNode byTitle = cov == null ? Json.MAPPER.createObjectNode() : cov.path("byTitle");
        ObjectNode out = Json.MAPPER.createObjectNode();
        out.put("note", id);
        ObjectNode secs = out.putObject("sections");
        for (ObjectNode s : notes.sections(id)) {
            JsonNode c = byTitle.get(s.path("title").asText());
            if (c instanceof ObjectNode o) {
                ObjectNode v = Json.MAPPER.createObjectNode();
                v.set("asked", o.get("asked"));
                v.set("lastAt", o.get("lastAt"));
                v.set("lastScore", o.get("lastScore"));
                secs.set(s.path("id").asText(), v);
            }
        }
        return out;
    }

    // ---------- changing notes ----------

    public ObjectNode add(ObjectNode body) {
        String id = Ids.newId();
        NoteBuilder.Built b = builder.build(body, id, null, false);
        notes.writeVoid(() -> notes.putNoteFolder(id, b.files()));
        return NoteViews.summary(b.note());
    }

    public ObjectNode replace(String id, ObjectNode body) {
        ObjectNode note = notes.write(() -> {
            ObjectNode old = mustNote(id, false);
            NoteBuilder.Built b = builder.build(body, id, old, false);
            notes.putNoteFolder(id, b.files());
            return b.note();
        });
        return NoteViews.summary(note);
    }

    /** Ticks or unticks the note, and renames it; a null leaves that part as it is. */
    public ObjectNode change(String id, Boolean use, String name) {
        ObjectNode note = notes.write(() -> {
            ObjectNode n = mustNote(id, false);
            if (use != null) {
                n.put("use", use);
            }
            if (name != null) {
                n.put("name", name);
            }
            n.put("updatedAt", time.now());
            notes.putNote(n);
            return n;
        });
        return NoteViews.summary(note);
    }

    /** Moves the note to the trash; returns the id for Undo. */
    public String delete(String id) {
        return notes.write(() -> {
            mustNote(id, false);
            return notes.trash("note", id);
        });
    }

    /** The syllabus ticks (NOTE-15): every section on, or {sectionId: true|false}. */
    public void tick(String id, boolean all, ObjectNode changes) {
        notes.writeVoid(() -> {
            mustNote(id, false);
            if (all) {
                for (ObjectNode s : notes.sections(id)) {
                    if (!s.path("use").asBoolean(true)) {
                        s.put("use", true);
                        notes.putSection(s);
                    }
                }
                return;
            }
            Map<String, ObjectNode> found = new LinkedHashMap<>();
            for (Map.Entry<String, JsonNode> e : changes.properties()) {
                ObjectNode s = Ids.valid(e.getKey())
                        && e.getKey().startsWith(id + "-") ? notes.section(e.getKey()) : null;
                if (s == null || !e.getValue().isBoolean()) {
                    throw ApiException.badRequest("That section is not in this note.");
                }
                found.put(e.getKey(), s);
            }
            for (ObjectNode s : found.values()) {
                boolean use = changes.get(s.path("id").asText()).asBoolean();
                if (s.path("use").asBoolean(true) != use) {
                    s.put("use", use);
                    notes.putSection(s);
                }
            }
        });
    }

    /** A possible mistake in the notes (NOTE-11): open, fixed or "my notes are right". */
    public ObjectNode issue(String id, String issueId, String status) {
        return notes.write(() -> {
            ObjectNode n = mustNote(id, null);
            for (JsonNode i : n.path("issues")) {
                if (issueId.equals(i.path("id").asText()) && i instanceof ObjectNode o) {
                    o.put("status", status);
                    if (status.equals("open")) {
                        o.putNull("statusAt");
                    } else {
                        o.put("statusAt", time.now());
                    }
                    n.put("updatedAt", time.now());
                    notes.putNote(n);
                    return o;
                }
            }
            throw ApiException.notFound();
        });
    }

    // ---------- the resume (NOTE-08) ----------

    /** The resume's summary, or null when there is none. */
    public ObjectNode resume() {
        ObjectNode r = notes.findResume();
        return r == null ? null : NoteViews.summary(r);
    }

    public ObjectNode resumeSections(boolean withText) {
        ObjectNode r = mustResume();
        String id = r.path("id").asText();
        return NoteViews.tree(id, notes.sections(id), withText);
    }

    /** A new resume replaces the old one. */
    public ObjectNode putResume(ObjectNode body) {
        String id = Ids.newId();
        NoteBuilder.Built b = builder.build(body, id, null, true);
        notes.writeVoid(() -> {
            ObjectNode old = notes.findResume();
            notes.putNoteFolder(id, b.files());
            if (old != null) {
                notes.remove(old.path("id").asText());
            }
        });
        return NoteViews.summary(b.note());
    }

    /** A PDF among the notes becomes the resume (NOTE-08), and the old resume goes. */
    public ObjectNode makeResume(String id) {
        ObjectNode note = notes.write(() -> {
            ObjectNode n = mustNote(id, false);
            if (!"pdf".equals(n.path("type").asText())) {
                throw ApiException.badRequest(NoteBuilder.PDF_ONLY);
            }
            ObjectNode old = notes.findResume();
            n.put("isResume", true);
            n.put("updatedAt", time.now());
            notes.putNote(n);
            if (old != null) {
                notes.remove(old.path("id").asText());
            }
            return n;
        });
        return NoteViews.summary(note);
    }

    public ObjectNode changeResume(boolean use) {
        ObjectNode note = notes.write(() -> {
            ObjectNode n = mustResume();
            n.put("use", use);
            n.put("updatedAt", time.now());
            notes.putNote(n);
            return n;
        });
        return NoteViews.summary(note);
    }

    public String deleteResume() {
        return notes.write(() -> notes.trash("resume", mustResume().path("id").asText()));
    }
}
