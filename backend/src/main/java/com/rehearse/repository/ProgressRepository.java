package com.rehearse.repository;

import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.time.TimeSource;
import com.rehearse.storage.Store;

import java.util.List;

/**
 * Progress's files (docs/database/01-items.md): topics/&lt;id&gt;.json (the topic list, read through
 * {@link Topics}) and progress/&lt;scorecard&gt;.json (one entry per scorecard, written by the scorecard's save).
 */
public final class ProgressRepository {

    private final Store store;
    private final TimeSource time;

    public ProgressRepository(Store store, TimeSource time) {
        this.store = store;
        this.time = time;
    }

    /** The topic list, read now: inside a write it sees every change made before. */
    public Topics topics() {
        return new Topics(store, time);
    }

    /** Every scorecard's Progress entry, in no order. */
    public List<ObjectNode> entries() {
        return store.readAll("progress");
    }

    public <T> T write(Store.IoWork<T> work) {
        return store.write(work);
    }
}
