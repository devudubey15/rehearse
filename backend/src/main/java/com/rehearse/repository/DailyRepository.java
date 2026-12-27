package com.rehearse.repository;

import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.storage.Activity;
import com.rehearse.storage.Store;

import java.io.IOException;
import java.util.List;

import static com.rehearse.storage.DataLayout.revisionFile;
import static com.rehearse.storage.DataLayout.scorecardFile;

/**
 * Daily practice's files (docs/database/01-items.md): revision/&lt;id&gt;.json (one per question on the
 * revision list), my-answers/&lt;id&gt;.json, and the calendar's activity/&lt;day&gt;.json. It also reads a
 * scorecard, for the questions the user picks from it.
 */
public final class DailyRepository {

    private final Store store;

    public DailyRepository(Store store) {
        this.store = store;
    }

    public static String answerFile(String id) {
        return "my-answers/" + id + ".json";
    }

    // ---------- reading ----------

    public ObjectNode item(String id) {
        return store.read(revisionFile(id));
    }

    public List<ObjectNode> items() {
        return store.readAll("revision");
    }

    public ObjectNode scorecard(String id) {
        return store.read(scorecardFile(id));
    }

    public ObjectNode answer(String id) {
        return store.read(answerFile(id));
    }

    public List<ObjectNode> answers() {
        return store.readAll("my-answers");
    }

    /** One day of the calendar, or null when nothing happened. */
    public ObjectNode activity(String day) {
        return store.read(Activity.file(day));
    }

    /** Whether a day of the calendar (as {@link #activity} reads it) counts as practised. */
    public static boolean practised(ObjectNode activity) {
        return Activity.practised(activity);
    }

    /** The study minutes of a day of the calendar. */
    public static int studyMinutes(ObjectNode activity) {
        return Activity.studyMinutes(activity);
    }

    // ---------- writing (inside write or writeVoid) ----------

    public <T> T write(Store.IoWork<T> work) {
        return store.write(work);
    }

    public void writeVoid(Store.IoWorkVoid work) {
        store.writeVoid(work);
    }

    public void putItem(String id, ObjectNode item) throws IOException {
        store.put(revisionFile(id), item);
    }

    /** Keeps a copy of the item for Undo (the item itself stays, marked removed); returns the Undo id. */
    public String trashItem(String id) throws IOException {
        return store.trash("revision", id, List.of(), List.of(revisionFile(id)));
    }

    /** The calendar: a revision try on this day. */
    public void markRevision(String day) throws IOException {
        Activity.revision(store, day);
    }

    public void putAnswer(ObjectNode answer) throws IOException {
        store.put(answerFile(answer.path("id").asText()), answer);
    }

    /** Moves the answer to the trash; returns the id for Undo (REL-06). */
    public String trashAnswer(String id) throws IOException {
        return store.trash("my-answer", id, List.of(answerFile(id)), List.of());
    }
}
