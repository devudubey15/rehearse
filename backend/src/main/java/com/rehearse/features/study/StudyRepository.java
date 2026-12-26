package com.rehearse.features.study;

import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.storage.Activity;
import com.rehearse.storage.Store;

import java.io.IOException;
import java.util.List;

/**
 * The study timer's files (docs/database/01-items.md): study/setup.json, study/run.json (the running
 * timer), study/plans/&lt;id&gt;.json, and the study minutes in activity/&lt;day&gt;.json.
 */
public final class StudyRepository {

    static final String SETUP = "study/setup.json";
    static final String RUN = "study/run.json";
    static final String PLANS = "study/plans";

    private final Store store;

    public StudyRepository(Store store) {
        this.store = store;
    }

    private static String planFile(String id) {
        return PLANS + "/" + id + ".json";
    }

    // ---------- reading ----------

    ObjectNode setup() {
        return store.read(SETUP);
    }

    ObjectNode run() {
        return store.read(RUN);
    }

    List<ObjectNode> plans() {
        return store.readAll(PLANS);
    }

    ObjectNode plan(String id) {
        return store.read(planFile(id));
    }

    /** The minutes studied on this day (STUDY-15). */
    int studyMinutes(String day) {
        return Activity.studyMinutes(Activity.read(store, day));
    }

    // ---------- writing (inside write or writeVoid) ----------

    <T> T write(Store.IoWork<T> work) {
        return store.write(work);
    }

    void writeVoid(Store.IoWorkVoid work) {
        store.writeVoid(work);
    }

    void putSetup(ObjectNode setup) throws IOException {
        store.put(SETUP, setup);
    }

    void putRun(ObjectNode run) throws IOException {
        store.put(RUN, run);
    }

    void removeRun() throws IOException {
        store.remove(RUN);
    }

    void putPlan(ObjectNode plan) throws IOException {
        store.put(planFile(plan.path("id").asText()), plan);
    }

    /** Moves the plan to the trash; returns the id for Undo (REL-06). */
    String trashPlan(String id) throws IOException {
        return store.trash("study-plan", id, List.of(planFile(id)), List.of());
    }

    /** Sets one timer run's minutes on this day; returns the day's total. */
    int putStudyMinutes(String day, String run, long minutes) throws IOException {
        return Activity.study(store, day, run, minutes);
    }
}
