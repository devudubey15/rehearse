package com.rehearse.repository;

import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.validation.Ids;
import com.rehearse.storage.Activity;
import com.rehearse.storage.Store;

import java.io.IOException;
import java.util.Comparator;
import java.util.List;

import static com.rehearse.storage.DataLayout.INTERVIEW_DIR;
import static com.rehearse.storage.DataLayout.INTERVIEW_STATE;
import static com.rehearse.storage.DataLayout.scorecardFile;

/**
 * The ongoing interview's files (docs/database/01-items.md): interview/interview.json (the state),
 * interview/turns/00012.json (one per turn), interview/editor.json and interview/parts/&lt;key&gt;.json.
 */
public final class InterviewRepository {

    private final Store store;

    public InterviewRepository(Store store) {
        this.store = store;
    }

    // ---------- reading ----------

    /** The state, or null when no interview is going on. */
    public ObjectNode state() {
        return store.read(INTERVIEW_STATE);
    }

    /** The turns in order. */
    public List<ObjectNode> turns() {
        List<ObjectNode> list = store.readAll(INTERVIEW_DIR + "/turns");
        list.sort(Comparator.comparingInt(t -> t.path("n").asInt()));
        return list;
    }

    public ObjectNode editor() {
        return store.read(INTERVIEW_DIR + "/editor.json");
    }

    public List<ObjectNode> parts() {
        return store.readAll(INTERVIEW_DIR + "/parts");
    }

    /** Whether this interview already has its scorecard, so it is finished. */
    public boolean finished(String id) {
        return Ids.valid(id) && store.exists(scorecardFile(id));
    }

    /** Whether pieces are left without a state (a crash between two writes). */
    public boolean folderLeft() {
        return store.exists(INTERVIEW_DIR);
    }

    /** True when the data folder may not be changed (another window writes, or a newer data version). */
    public boolean readOnly() {
        return store.readOnly();
    }

    // ---------- writing (inside write or writeVoid) ----------

    public <T> T write(Store.IoWork<T> work) {
        return store.write(work);
    }

    public void writeVoid(Store.IoWorkVoid work) {
        store.writeVoid(work);
    }

    public void putState(ObjectNode state) throws IOException {
        store.put(INTERVIEW_STATE, state);
    }

    public void putTurn(int n, ObjectNode turn) throws IOException {
        store.put(INTERVIEW_DIR + "/turns/" + String.format("%05d", n) + ".json", turn);
    }

    public void putEditor(ObjectNode doc) throws IOException {
        store.put(INTERVIEW_DIR + "/editor.json", doc);
    }

    public void putPart(String key, ObjectNode doc) throws IOException {
        store.put(INTERVIEW_DIR + "/parts/" + key + ".json", doc);
    }

    /** Removes the whole interview folder for good. */
    public void removeAll() throws IOException {
        store.remove(INTERVIEW_DIR);
    }

    /** Moves the whole interview folder to the trash; returns the id for Undo (REL-06). */
    public String trash(String id) throws IOException {
        return store.trash("interview", id, List.of(INTERVIEW_DIR), List.of());
    }

    /** "End without a scorecard" (INT-37): the day counts as practised, nothing else is counted. */
    public void markEnded(String day, String id) throws IOException {
        Activity.ended(store, day, id);
    }
}
