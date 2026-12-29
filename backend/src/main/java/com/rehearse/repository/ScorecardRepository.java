package com.rehearse.repository;

import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.storage.Activity;
import com.rehearse.storage.Store;

import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static com.rehearse.storage.DataLayout.INTERVIEW_DIR;
import static com.rehearse.storage.DataLayout.INTERVIEW_RECORDINGS;
import static com.rehearse.storage.DataLayout.recordingsDir;
import static com.rehearse.storage.DataLayout.INTERVIEW_STATE;
import static com.rehearse.storage.DataLayout.fixFile;
import static com.rehearse.storage.DataLayout.progressFile;
import static com.rehearse.storage.DataLayout.revisionFile;
import static com.rehearse.storage.DataLayout.scorecardDir;
import static com.rehearse.storage.DataLayout.scorecardFile;
import static com.rehearse.storage.DataLayout.summaryFile;

/**
 * A scorecard's files (docs/database/01-items.md): scorecards/&lt;id&gt;/scorecard.json, summary.json (made by
 * the server, for the list), fix.json (Fix my mistakes progress) and progress/&lt;id&gt;.json (its Progress
 * entry). Saving a scorecard also touches files several features share (DataLayout): the revision items it
 * adds, the calendar, and the ongoing interview it finishes.
 */
public final class ScorecardRepository {

    private final Store store;

    public ScorecardRepository(Store store) {
        this.store = store;
    }

    // ---------- reading ----------

    /** The folder names under scorecards/ (not checked as ids). */
    public List<String> ids() {
        return store.list("scorecards", false);
    }

    public boolean exists(String id) {
        return store.exists(scorecardFile(id));
    }

    public ObjectNode scorecard(String id) {
        return store.read(scorecardFile(id));
    }

    public ObjectNode summary(String id) {
        return store.read(summaryFile(id));
    }

    public ObjectNode fix(String id) {
        return store.read(fixFile(id));
    }

    public ObjectNode progress(String id) {
        return store.read(progressFile(id));
    }

    public boolean hasProgress(String id) {
        return store.exists(progressFile(id));
    }

    public ObjectNode revisionItem(String id) {
        return store.read(revisionFile(id));
    }

    public boolean hasRevisionItem(String id) {
        return store.exists(revisionFile(id));
    }

    public List<ObjectNode> revisionItems() {
        return store.readAll("revision");
    }

    // ---------- writing (inside write or writeVoid) ----------

    public <T> T write(Store.IoWork<T> work) {
        return store.write(work);
    }

    public void writeVoid(Store.IoWorkVoid work) {
        store.writeVoid(work);
    }

    /** A new scorecard and its summary, as one folder. */
    public void putNew(String id, ObjectNode scorecard, ObjectNode summary) throws IOException {
        Map<String, ObjectNode> files = new LinkedHashMap<>();
        files.put("scorecard.json", scorecard);
        files.put("summary.json", summary);
        store.putFolder(scorecardDir(id), files);
    }

    public void putScorecard(String id, ObjectNode scorecard) throws IOException {
        store.put(scorecardFile(id), scorecard);
    }

    public void putSummary(String id, ObjectNode summary) throws IOException {
        store.put(summaryFile(id), summary);
    }

    public void putFix(String id, ObjectNode fix) throws IOException {
        store.put(fixFile(id), fix);
    }

    public void putProgress(String id, ObjectNode entry) throws IOException {
        store.put(progressFile(id), entry);
    }

    public void putRevisionItem(String id, ObjectNode item) throws IOException {
        store.put(revisionFile(id), item);
    }

    /** Moves the scorecard and its Progress entry to the trash; returns the id for Undo (REL-06). */
    public String trash(String id) throws IOException {
        return store.trash("scorecard", id, List.of(scorecardDir(id), progressFile(id)), List.of());
    }

    /** The calendar: this day had an interview. */
    public void markInterview(String day, String id) throws IOException {
        Activity.interview(store, day, id);
    }

    /** The calendar: this day had Fix my mistakes. */
    public void markFix(String day, String id) throws IOException {
        Activity.fix(store, day, id);
    }

    /**
     * The ongoing interview is finished once its scorecard is saved: its recordings move to the scorecard
     * (SCORE-29), then its folder goes.
     */
    public void endInterview(String id) throws IOException {
        ObjectNode ongoing = store.read(INTERVIEW_STATE);
        if (ongoing != null && id.equals(ongoing.path("id").asText())) {
            if (store.exists(INTERVIEW_RECORDINGS) && !store.exists(recordingsDir(id))) {
                store.move(INTERVIEW_RECORDINGS, recordingsDir(id));
            }
            store.remove(INTERVIEW_DIR);
        }
    }
}
