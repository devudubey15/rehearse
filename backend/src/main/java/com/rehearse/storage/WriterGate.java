package com.rehearse.storage;

import com.rehearse.common.error.ApiException;

import java.util.concurrent.TimeUnit;
import java.util.function.LongSupplier;

/**
 * Only one app window may write data (REL-08, docs/api/12-system.md, "One writing window").
 *
 * Every page load makes a random window id and sends it in the X-MI-Window header. The first window
 * to claim becomes the writer. Another window can take over with "Use this window", or claim freely
 * once the writer has been silent for 3 minutes (the page pings every minute, so silence means the
 * window is gone). The writer is kept in memory only.
 */
public final class WriterGate {

    /** How long the writer may be silent before another window can claim without taking over. */
    public static final long STALE_NANOS = TimeUnit.MINUTES.toNanos(3);

    private final LongSupplier nanos;
    private String writer;
    private long lastSeen;

    public WriterGate() {
        this(System::nanoTime);
    }

    /** {@code nanos} is the clock: monotonic, so changing the computer's time does not matter (REL-05). */
    public WriterGate(LongSupplier nanos) {
        this.nanos = nanos;
    }

    /** POST /api/window. Returns true when {@code window} is now the writer. */
    public synchronized boolean claim(String window, boolean takeOver) {
        if (window == null) {
            return false;
        }
        long now = nanos.getAsLong();
        if (takeOver || writer == null || writer.equals(window) || now - lastSeen > STALE_NANOS) {
            writer = window;
            lastSeen = now;
            return true;
        }
        return false;
    }

    /** Called on every request: the writer's requests keep its role alive. */
    public synchronized void seen(String window) {
        if (window != null && window.equals(writer)) {
            lastSeen = nanos.getAsLong();
        }
    }

    public synchronized boolean isWriter(String window) {
        return window != null && window.equals(writer);
    }

    /** Throws 409 not_writer unless {@code window} is the writer. Call before any data write. */
    public synchronized void check(String window) {
        if (!isWriter(window)) {
            throw new ApiException(409, "not_writer", "Rehearse is already open in another window.");
        }
        lastSeen = nanos.getAsLong();
    }
}
