package com.rehearse.api;

import com.rehearse.store.DataDir;
import com.rehearse.store.Migration;
import com.rehearse.store.Store;
import com.rehearse.store.WriterGate;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;

/**
 * What every endpoint shares: the data folder, the writer gate, the clock and the start-up result.
 * One App per running server. Passing it around (instead of global variables) keeps the endpoints
 * easy to test, like passing a struct of dependencies to handlers in Go.
 */
public final class App {

    public static final String VERSION = "0.1.0";

    public final DataDir dirs;
    public final Store store;
    public final WriterGate gate;
    public final Clock clock;
    private volatile Migration.Result migration;

    public App(DataDir dirs, Store store, WriterGate gate, Clock clock, Migration.Result migration) {
        this.dirs = dirs;
        this.store = store;
        this.gate = gate;
        this.clock = clock;
        this.migration = migration;
    }

    public Migration.Result migration() {
        return migration;
    }

    /** Milliseconds since 1970, like JavaScript's Date.now(). */
    public long now() {
        return clock.millis();
    }

    /** Today in the computer's time zone, as YYYY-MM-DD (DAILY-14). */
    public String today() {
        return LocalDate.now(clock).toString();
    }

    /** The local day of a moment. */
    public String dayOf(long millis) {
        return LocalDate.ofInstant(Instant.ofEpochMilli(millis), clock.getZone()).toString();
    }
}
