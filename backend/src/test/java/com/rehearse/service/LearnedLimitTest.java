package com.rehearse.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.rehearse.repository.UsageRepository;
import com.rehearse.storage.DataDir;
import com.rehearse.storage.Store;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Path;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** AI-41: the app learns an AI's daily limit from the days it said that limit ran out. */
class LearnedLimitTest {

    @TempDir
    Path tmp;

    static final long NOW = 1_798_000_000_000L;
    static final long MIN = 60_000L;

    @Test
    void onlyADailyLimitIsASample() {
        assertTrue(Limits.dailyLimit("You have used up your daily free allocation of 10,000 neurons.", 0, NOW));
        assertTrue(Limits.dailyLimit("Rate limit reached for requests per day (RPD): Limit 1000", NOW + 30 * MIN, NOW));
        assertTrue(Limits.dailyLimit("Too many requests", NOW + 5 * 60 * MIN, NOW), "it opens only hours later");
        assertTrue(Limits.dailyLimit("Your free credits are used up.", 0, NOW));
        assertFalse(Limits.dailyLimit("Too many requests", NOW + 40_000, NOW), "it opens within a minute");
        assertFalse(Limits.dailyLimit("Rate limit exceeded: 30 requests per minute (quota)", 0, NOW));
        assertFalse(Limits.dailyLimit("Too many requests", 0, NOW), "nothing says it is a daily limit");
        assertFalse(Limits.dailyLimit("Quota exceeded for metric: free_tier_requests, limit: 0, model: x", 0, NOW),
                "not free, not a limit");
    }

    @Test
    void theLearnedLimitIsTheAverageOfTheLast7Days() {
        Store store = new Store(new DataDir(tmp.resolve("share"), tmp.resolve("config")));
        ZoneId zone = ZoneId.of("Asia/Kolkata");
        Instant day0 = Instant.parse("2026-12-10T06:00:00Z");
        // day 1: 100 requests, then the daily limit; day 3: 120; and an old sample 9 days before the last day
        hit(store, zone, day0, 80);
        hit(store, zone, day0.plusSeconds(9 * 86400), 100);
        hit(store, zone, day0.plusSeconds(11 * 86400), 120);
        Usage u = new Usage(new UsageRepository(store), Clock.fixed(day0.plusSeconds(12 * 86400), zone));
        JsonNode e = u.entry("cloudflare", "cloudflare");
        assertEquals("learned", e.path("limit").path("source").asText());
        assertEquals(110, e.path("limit").path("requests").asLong(), "the day 9 days ago is too old");
        assertEquals(2, e.path("limit").path("samples").asInt());
        assertEquals(110, e.path("remaining").path("requests").asLong(), "nothing used yet on this day");
        // a published limit is beaten by a learned one
        Usage sn = new Usage(new UsageRepository(store), Clock.fixed(day0.plusSeconds(12 * 86400), zone));
        hit(store, zone, day0.plusSeconds(12 * 86400), 15, "sambanova");
        assertEquals("learned", sn.entry("sambanova", "sambanova").path("limit").path("source").asText());
        assertEquals(15, sn.entry("sambanova", "sambanova").path("limit").path("requests").asLong());
    }

    @Test
    void theSameDayKeepsTheLargerSampleAndNoUseIsNoSample() {
        Store store = new Store(new DataDir(tmp.resolve("share"), tmp.resolve("config")));
        ZoneId zone = ZoneId.of("Asia/Kolkata");
        Instant t = Instant.parse("2026-12-20T06:00:00Z");
        Usage u = new Usage(new UsageRepository(store), Clock.fixed(t, zone));
        u.learnDay("cloudflare", "cloudflare");
        assertEquals("null", u.entry("cloudflare", "cloudflare").path("limit").toString(),
                "nothing used today: no sample");
        hit(store, zone, t, 50);
        for (int i = 0; i < 5; i++) {
            u.count("cloudflare", "cloudflare", true, 10, 0, -1, null);
        }
        u.learnDay("cloudflare", "cloudflare");
        assertEquals(55, u.entry("cloudflare", "cloudflare").path("limit").path("requests").asLong());
        assertEquals(1, u.entry("cloudflare", "cloudflare").path("limit").path("samples").asInt());
    }

    static void hit(Store store, ZoneId zone, Instant at, int requests) {
        hit(store, zone, at, requests, "cloudflare");
    }

    static void hit(Store store, ZoneId zone, Instant at, int requests, String id) {
        Usage u = new Usage(new UsageRepository(store), Clock.fixed(at, zone));
        for (int i = 0; i < requests; i++) {
            u.count(id, id, true, 100, 0, -1, null);
        }
        u.learnDay(id, id);
    }
}
