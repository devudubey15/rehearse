package com.rehearse.repository;

import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.storage.Store;

import java.io.IOException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.regex.Pattern;

import static com.rehearse.storage.DataLayout.INTERVIEW_RECORDINGS;
import static com.rehearse.storage.DataLayout.INTERVIEW_STATE;
import static com.rehearse.storage.DataLayout.recordingName;
import static com.rehearse.storage.DataLayout.recordingsDir;
import static com.rehearse.storage.DataLayout.scorecardFile;

/**
 * The spoken answers' recordings (SCORE-29, docs/database/README.md): interview/recordings/&lt;n&gt;.webm while the
 * interview goes on, then scorecards/&lt;id&gt;/recordings/&lt;n&gt;.webm. They go to the trash with their interview or
 * scorecard, because they live inside its folder.
 */
public final class RecordingRepository {

    private static final Pattern NAME = Pattern.compile("(\\d{1,5})\\.webm");

    /** One recording: its turn and its size. */
    public record Item(int n, long bytes) {
    }

    private final Store store;

    public RecordingRepository(Store store) {
        this.store = store;
    }

    /** The ongoing interview's state, or null. */
    public ObjectNode interviewState() {
        return store.read(INTERVIEW_STATE);
    }

    public boolean scorecardExists(String scorecardId) {
        return store.exists(scorecardFile(scorecardId));
    }

    /** A scorecard's recordings, in turn order. */
    public List<Item> list(String scorecardId) {
        return items(recordingsDir(scorecardId));
    }

    /** One recording of a scorecard, or null. */
    public byte[] read(String scorecardId, int n) {
        return store.readBytes(recordingsDir(scorecardId) + "/" + recordingName(n));
    }

    /** Every scorecard's recordings together: {count, bytes}. */
    public long[] totals() {
        long count = 0;
        long bytes = 0;
        for (String id : store.list("scorecards", false)) {
            for (Item i : list(id)) {
                count++;
                bytes += i.bytes();
            }
        }
        return new long[]{count, bytes};
    }

    private List<Item> items(String dir) {
        List<Item> out = new ArrayList<>();
        for (String name : store.list(dir, true)) {
            var m = NAME.matcher(name);
            if (m.matches()) {
                out.add(new Item(Integer.parseInt(m.group(1)), store.size(dir + "/" + name)));
            }
        }
        out.sort(Comparator.comparingInt(Item::n));
        return out;
    }

    // ---------- writing (inside write or writeVoid) ----------

    public void writeVoid(Store.IoWorkVoid work) {
        store.writeVoid(work);
    }

    public void putInterviewRecording(int n, byte[] audio) throws IOException {
        store.putBytes(INTERVIEW_RECORDINGS + "/" + recordingName(n), audio);
    }
}
