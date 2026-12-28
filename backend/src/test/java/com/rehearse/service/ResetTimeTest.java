package com.rehearse.service;

import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.time.ZoneId;

import static org.junit.jupiter.api.Assertions.assertEquals;

class ResetTimeTest {

    static final ZoneId INDIA = ZoneId.of("Asia/Kolkata");
    /** 2026-12-21 15:30 in India. */
    static final long NOW = Instant.parse("2026-12-21T10:00:00Z").toEpochMilli();

    static long at(String utc) {
        return Instant.parse(utc).toEpochMilli();
    }

    @Test
    void epochAfterABar() {
        assertEquals(1766341800000L, ResetTime.parse("Claude AI usage limit reached|1766341800", NOW, INDIA));
    }

    @Test
    void clockTimeLaterToday() {
        assertEquals(at("2026-12-21T10:30:00Z"),
                ResetTime.parse("You've hit your limit · resets 4pm (Asia/Kolkata)", NOW, INDIA));
        assertEquals(at("2026-12-21T10:45:00Z"), ResetTime.parse("resets at 4:15 pm", NOW, INDIA));
    }

    @Test
    void clockTimeAlreadyPassedMeansTomorrow() {
        assertEquals(at("2026-12-21T22:00:00Z"), ResetTime.parse("resets 3:30am (Asia/Calcutta)", NOW, INDIA));
    }

    @Test
    void anotherTimeZone() {
        // 3am in New York on 22 December is 08:00 UTC.
        assertEquals(at("2026-12-22T08:00:00Z"), ResetTime.parse("resets 3am (America/New_York)", NOW, INDIA));
    }

    @Test
    void anUnknownZoneUsesTheComputers() {
        assertEquals(at("2026-12-21T10:30:00Z"), ResetTime.parse("resets 4pm (Mars/Base)", NOW, INDIA));
    }

    @Test
    void weeklyLimitWithADate() {
        assertEquals(at("2026-12-24T04:30:00Z"),
                ResetTime.parse("Weekly limit reached · resets Dec 24, 10am (Asia/Kolkata)", NOW, INDIA));
        // A date earlier in the year means next year.
        assertEquals(at("2027-01-02T04:30:00Z"), ResetTime.parse("resets Jan 2, 10am", NOW, INDIA));
    }

    @Test
    void inSomeHoursOrMinutes() {
        assertEquals(NOW + 2 * 3_600_000L, ResetTime.parse("try again in 2 hours", NOW, INDIA));
        assertEquals(NOW + 15 * 60_000L, ResetTime.parse("Please retry after 15 minutes.", NOW, INDIA));
    }

    @Test
    void nothingToRead() {
        assertEquals(0, ResetTime.parse("Too many requests", NOW, INDIA));
        assertEquals(0, ResetTime.parse(null, NOW, INDIA));
    }
}
