package com.rehearse.app;

import com.rehearse.common.time.TimeSource;
import com.rehearse.storage.DataDir;
import com.rehearse.storage.Migration;
import com.rehearse.storage.Store;
import com.rehearse.storage.WriterGate;

import java.time.Clock;

/**
 * The data side of one running server: the data folder, the store, the writer gate, the clock and the
 * start-up result. Only the wiring (app/) sees it whole; {@link Services} hands each endpoint just the
 * parts it uses.
 */
public final class AppContext {

    public static final String VERSION = "0.1.0";

    public final DataDir dirs;
    public final Store store;
    public final WriterGate gate;
    public final Clock clock;
    public final TimeSource time;
    private volatile Migration.Result migration;

    public AppContext(DataDir dirs, Store store, WriterGate gate, Clock clock, Migration.Result migration) {
        this.dirs = dirs;
        this.store = store;
        this.gate = gate;
        this.clock = clock;
        this.time = new TimeSource(clock);
        this.migration = migration;
    }

    public Migration.Result migration() {
        return migration;
    }

    /** Milliseconds since 1970, like JavaScript's Date.now(). */
    public long now() {
        return time.now();
    }

    /** Today in the computer's time zone, as YYYY-MM-DD (DAILY-14). */
    public String today() {
        return time.today();
    }

    /** The local day of a moment. */
    public String dayOf(long millis) {
        return time.dayOf(millis);
    }
}
