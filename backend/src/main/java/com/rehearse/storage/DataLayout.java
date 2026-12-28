package com.rehearse.storage;

import com.rehearse.common.validation.Ids;

/**
 * Where the files that more than one feature reads or writes live in the data folder
 * (docs/database/). Keeping these paths here, below the repositories, means no repository needs another
 * one just to find a file. Paths only one repository uses stay in that repository.
 */
public final class DataLayout {

    private DataLayout() {
    }

    // ---------- settings ----------

    public static final String SETTINGS = "settings.json";

    // ---------- the ongoing interview ----------

    public static final String INTERVIEW_DIR = "interview";
    public static final String INTERVIEW_STATE = "interview/interview.json";

    /** The spoken answers' recordings of the ongoing interview, one {@code <n>.webm} per turn (SCORE-29). */
    public static final String INTERVIEW_RECORDINGS = "interview/recordings";

    // ---------- notes ----------

    public static String noteDir(String id) {
        return "library/" + id;
    }

    public static String noteFile(String id) {
        return noteDir(id) + "/note.json";
    }

    public static String sectionsDir(String id) {
        return noteDir(id) + "/sections";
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

    // ---------- scorecards and progress ----------

    public static String scorecardDir(String id) {
        return "scorecards/" + id;
    }

    public static String scorecardFile(String id) {
        return scorecardDir(id) + "/scorecard.json";
    }

    public static String summaryFile(String id) {
        return scorecardDir(id) + "/summary.json";
    }

    /** A scorecard's recordings, moved there from the interview when the scorecard was saved (SCORE-29). */
    public static String recordingsDir(String scorecardId) {
        return scorecardDir(scorecardId) + "/recordings";
    }

    /** One recording's file name: the turn number. */
    public static String recordingName(int n) {
        return n + ".webm";
    }

    public static String fixFile(String id) {
        return scorecardDir(id) + "/fix.json";
    }

    public static String progressFile(String id) {
        return "progress/" + id + ".json";
    }

    // ---------- revision ----------

    public static String revisionFile(String id) {
        return "revision/" + id + ".json";
    }
}
