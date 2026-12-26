package com.rehearse.common.time;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;

/**
 * The time and the day, from one clock. Features get this instead of reading the system clock, so
 * tests can set the day (like passing a clock interface in Go).
 */
public final class TimeSource {

    private final Clock clock;

    public TimeSource(Clock clock) {
        this.clock = clock;
    }

    public Clock clock() {
        return clock;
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
