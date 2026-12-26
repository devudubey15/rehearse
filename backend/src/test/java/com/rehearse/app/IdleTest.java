package com.rehearse.app;

import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.util.concurrent.atomic.AtomicLong;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** APP-03: the server stops after a while without requests, but never while one is running. */
class IdleTest {

    static final long MINUTE = 60_000_000_000L;

    @Test
    void countsFromTheLastRequest() {
        AtomicLong now = new AtomicLong(5 * MINUTE);
        Idle idle = new Idle(now::get);
        Duration limit = Duration.ofMinutes(15);
        now.addAndGet(14 * MINUTE);
        assertFalse(idle.over(limit));
        now.addAndGet(MINUTE);
        assertTrue(idle.over(limit), "15 minutes after start, with no request");

        idle.begin();
        idle.end();
        now.addAndGet(14 * MINUTE);
        assertFalse(idle.over(limit), "a request starts the 15 minutes again");
        now.addAndGet(2 * MINUTE);
        assertTrue(idle.over(limit));
    }

    @Test
    void aRunningRequestKeepsItAwake() {
        AtomicLong now = new AtomicLong(0);
        Idle idle = new Idle(now::get);
        idle.begin(); // a long AI answer
        now.addAndGet(60 * MINUTE);
        assertFalse(idle.over(Duration.ofMinutes(15)));
        idle.end();
        assertFalse(idle.over(Duration.ofMinutes(15)), "the 15 minutes count from when it ended");
        now.addAndGet(15 * MINUTE);
        assertTrue(idle.over(Duration.ofMinutes(15)));
    }

    @Test
    void anExtraEndDoesNotHideARunningRequest() {
        AtomicLong now = new AtomicLong(0);
        Idle idle = new Idle(now::get);
        idle.end();
        idle.begin();
        now.addAndGet(60 * MINUTE);
        assertFalse(idle.over(Duration.ofMinutes(15)));
    }
}
