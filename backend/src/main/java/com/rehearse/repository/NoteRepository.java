package com.rehearse.repository;

import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.error.ApiException;
import com.rehearse.common.validation.Ids;
import com.rehearse.storage.DataLayout;
import com.rehearse.storage.Store;

import java.io.IOException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static com.rehearse.storage.DataLayout.coverageFile;
import static com.rehearse.storage.DataLayout.noteDir;
import static com.rehearse.storage.DataLayout.noteFile;
import static com.rehearse.storage.DataLayout.sectionFile;
import static com.rehearse.storage.DataLayout.sectionsDir;

/**
 * The notes' files (docs/database/01-items.md): library/&lt;noteId&gt;/note.json,
 * library/&lt;noteId&gt;/sections/0007.json
 * and coverage/&lt;noteId&gt;.json. A note and its sections are always written together as one folder. Other features
 * read notes and the resume through this class.
 */
public final class NoteRepository {

    /** The kinds of notes (NOTE-01): no Word files. */
    public static final Set<String> TYPES = Set.of("pdf", "md", "txt", "text");

    private final Store store;

    /** The id of a note's section, such as "mj9x2k4qa7f3e-0007" (the note id and its order). */
    public static String sectionId(String noteId, int order) {
        return DataLayout.sectionId(noteId, order);
    }

    public NoteRepository(Store store) {
        this.store = store;
    }

    // ---------- reading ----------

    public ObjectNode note(String id) {
        return store.read(noteFile(id));
    }

    public List<ObjectNode> allNotes() {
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
        out.sort(Comparator.comparingLong((ObjectNode n) -> n.path("addedAt").asLong())
                .thenComparing(n -> n.path("id").asText()));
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

    /** Every section of a note, in reading order. */
    public List<ObjectNode> sections(String noteId) {
        List<ObjectNode> secs = store.readAll(sectionsDir(noteId));
        secs.sort(Comparator.comparingInt(s -> s.path("order").asInt()));
        return secs;
    }

    /** One section by its id, or null (also for an id that names no section file). */
    public ObjectNode section(String id) {
        String file = sectionFile(id);
        return file == null ? null : store.read(file);
    }

    /** How often each section title was asked (NOTE-19), or null. */
    public ObjectNode coverage(String noteId) {
        return store.read(coverageFile(noteId));
    }

    // ---------- writing (inside write or writeVoid) ----------

    /** Runs {@code work} as one change of the data folder: the one writing window, under the store's lock. */
    public <T> T write(Store.IoWork<T> work) {
        return store.write(work);
    }

    public void writeVoid(Store.IoWorkVoid work) {
        store.writeVoid(work);
    }

    /** The note with all its sections, as one folder: never half a note. */
    public void putNoteFolder(String id, Map<String, ObjectNode> files) throws IOException {
        store.putFolder(noteDir(id), files);
    }

    public void putNote(ObjectNode note) throws IOException {
        store.put(noteFile(note.path("id").asText()), note);
    }

    /** A saved scorecard counts its sections here (inside the scorecard's own write). */
    public void putCoverage(String noteId, ObjectNode coverage) throws IOException {
        store.put(coverageFile(noteId), coverage);
    }

    public void putSection(ObjectNode section) throws IOException {
        store.put(sectionFile(section.path("id").asText()), section);
    }

    /** Moves the note and its coverage to the trash; returns the id for Undo (REL-06). */
    public String trash(String kind, String id) throws IOException {
        return store.trash(kind, id, List.of(noteDir(id), coverageFile(id)), List.of());
    }

    /** Removes the note and its coverage for good (a replaced resume). */
    public void remove(String id) throws IOException {
        store.remove(noteDir(id));
        store.remove(coverageFile(id));
    }
}
