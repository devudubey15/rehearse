package com.rehearse.features.english;

import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.validation.Ids;
import com.rehearse.storage.Activity;
import com.rehearse.storage.Store;

import java.io.IOException;
import java.util.List;
import java.util.regex.Pattern;

import static com.rehearse.storage.DataLayout.scorecardFile;

/**
 * The English files (docs/database/01-items.md): english/&lt;patternId&gt;.json (one per pattern),
 * english-checks.json (every check counted, in the version 2 shape) and explain/&lt;YYYY-MM-DD&gt;.json
 * (one explain practice day). It also reads a scorecard's questions, the samples' text.
 */
public final class EnglishRepository {

    /** The form of a day, YYYY-MM-DD. */
    static final Pattern DATE = Pattern.compile("[0-9]{4}-[0-9]{2}-[0-9]{2}");

    private final Store store;

    public EnglishRepository(Store store) {
        this.store = store;
    }

    static String patternFile(String id) {
        return "english/" + id + ".json";
    }

    static String explainFile(String date) {
        return "explain/" + date + ".json";
    }

    // ---------- reading ----------

    ObjectNode pattern(String id) {
        return store.read(patternFile(id));
    }

    List<ObjectNode> patterns() {
        return store.readAll("english");
    }

    /** english-checks.json, always in the version 2 shape. */
    ObjectNode checks() {
        return EnglishPatterns.readChecks(store);
    }

    /** One explain practice day, or null (also for a text that is no day). */
    ObjectNode explainDay(String date) {
        return DATE.matcher(date).matches() ? store.read(explainFile(date)) : null;
    }

    /** A scorecard, for its questions' text, or null. */
    ObjectNode scorecard(String id) {
        return Ids.valid(id) ? store.read(scorecardFile(id)) : null;
    }

    // ---------- writing (inside write or writeVoid) ----------

    <T> T write(Store.IoWork<T> work) {
        return store.write(work);
    }

    void putPattern(String id, ObjectNode pattern) throws IOException {
        store.put(patternFile(id), pattern);
    }

    void putChecks(ObjectNode checks) throws IOException {
        store.put(EnglishPatterns.CHECKS, checks);
    }

    void putExplainDay(String date, ObjectNode day) throws IOException {
        store.put(explainFile(date), day);
    }

    /** The calendar: this day had explain practice (DAILY-14). */
    void markExplain(String day) throws IOException {
        Activity.explain(store, day);
    }
}
