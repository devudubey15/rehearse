package com.rehearse.storage;

import com.rehearse.common.error.ApiException;
import org.junit.jupiter.api.Test;

import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class WriterGateTest {

    private final AtomicLong clock = new AtomicLong(1_000_000_000L);
    private final WriterGate gate = new WriterGate(clock::get);

    @Test
    void firstWindowWinsAndASecondOneIsRefused() {
        assertTrue(gate.claim("window-a", false));
        assertTrue(gate.claim("window-a", false), "claiming again is fine");
        assertFalse(gate.claim("window-b", false));
        ApiException e = assertThrows(ApiException.class, () -> gate.check("window-b"));
        assertEquals(409, e.status());
        assertEquals("not_writer", e.code());
        gate.check("window-a");
    }

    @Test
    void useThisWindowTakesOver() {
        gate.claim("window-a", false);
        assertTrue(gate.claim("window-b", true));
        assertThrows(ApiException.class, () -> gate.check("window-a"));
        assertTrue(gate.isWriter("window-b"));
    }

    @Test
    void aSilentWriterCanBeReplacedAfterThreeMinutes() {
        gate.claim("window-a", false);
        clock.addAndGet(TimeUnit.MINUTES.toNanos(2));
        gate.seen("window-a"); // the writer pings
        clock.addAndGet(TimeUnit.MINUTES.toNanos(2));
        assertFalse(gate.claim("window-b", false), "still alive: it pinged 2 minutes ago");
        clock.addAndGet(TimeUnit.MINUTES.toNanos(2));
        assertTrue(gate.claim("window-b", false), "silent for 4 minutes");
    }

    @Test
    void noHeaderMeansNoWrites() {
        assertFalse(gate.claim(null, true));
        assertThrows(ApiException.class, () -> gate.check(null));
    }
}
