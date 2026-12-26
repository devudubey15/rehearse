package com.rehearse.app;

import java.time.Duration;
import java.util.function.LongSupplier;

/**
 * Whether the server has had no request for a while (APP-03), so it can stop by itself.
 *
 * Time is measured on the monotonic clock (System.nanoTime), which on Linux does not count time
 * asleep: closing the laptop lid does not end the server. A request that is still running, such as a
 * long AI answer, keeps it awake. Like keeping a time.Time of the last request in Go, but with a
 * clock that never jumps when the wall clock is changed.
 */
public final class Idle {

    private final LongSupplier nanos;
    private int running;
    private long last;

    /** {@code nanos}: the clock, System::nanoTime outside tests. */
    public Idle(LongSupplier nanos) {
        this.nanos = nanos;
        this.last = nanos.getAsLong();
    }

    /** A request starts. */
    public synchronized void begin() {
        running++;
        last = nanos.getAsLong();
    }

    /** A request ends. */
    public synchronized void end() {
        running = Math.max(0, running - 1);
        last = nanos.getAsLong();
    }

    /** True when no request is running and none has ended for {@code limit}. */
    public synchronized boolean over(Duration limit) {
        return running == 0 && nanos.getAsLong() - last >= limit.toNanos();
    }
}
