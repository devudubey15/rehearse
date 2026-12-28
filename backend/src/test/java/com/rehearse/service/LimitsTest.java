package com.rehearse.service;

import org.junit.jupiter.api.Test;

import java.net.http.HttpHeaders;
import java.time.Instant;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

class LimitsTest {

    static final long NOW = Instant.parse("2026-12-21T10:00:00Z").toEpochMilli();

    static HttpHeaders headers(String... kv) {
        java.util.Map<String, List<String>> m = new java.util.LinkedHashMap<>();
        for (int i = 0; i < kv.length; i += 2) {
            m.put(kv[i], List.of(kv[i + 1]));
        }
        return HttpHeaders.of(m, (a, b) -> true);
    }

    @Test
    void durations() {
        assertEquals(179_560, Limits.durationMillis("2m59.56s"));
        assertEquals(7_660, Limits.durationMillis("7.66s"));
        assertEquals(3_720_000, Limits.durationMillis("1h2m"));
        assertEquals(12, Limits.durationMillis("12ms"));
        assertEquals(60_000, Limits.durationMillis("60"));
        assertEquals(-1, Limits.durationMillis("soon"));
        assertEquals(-1, Limits.durationMillis(""));
    }

    @Test
    void retryAfterInSecondsOrAsADate() {
        assertEquals(NOW + 30_000, Limits.retryAt(headers("retry-after", "30"), null, NOW));
        // Google's words in a 429 (Gemini TTS, 2026-12-26)
        assertEquals(NOW + (15 * 3600 + 26 * 60 + 45) * 1000L,
                Limits.retryAt(null, "Please retry in 15h26m45s or upgrade your tier", NOW));
        assertEquals(NOW + 41_200, Limits.retryAt(null, "Please retry in 41.2s.", NOW));
        assertEquals(NOW + 120_000, Limits.retryAt(null, "retry in 2m", NOW));
        assertEquals(0, Limits.retryAt(null, "retry in a while", NOW));
        assertEquals(Instant.parse("2026-12-21T10:05:00Z").toEpochMilli(),
                Limits.retryAt(headers("retry-after", "Mon, 21 Dec 2026 10:05:00 GMT"), null, NOW));
    }

    @Test
    void theLimitThatRanOutSaysWhen() {
        HttpHeaders h = headers("x-ratelimit-remaining-requests", "0", "x-ratelimit-reset-requests", "5m",
                "x-ratelimit-remaining-tokens", "100", "x-ratelimit-reset-tokens", "2s");
        assertEquals("requests", Limits.reason(h, null));
        assertEquals(NOW + 300_000, Limits.retryAt(h, null, NOW));
    }

    @Test
    void claudeApiResetsAreDates() {
        HttpHeaders h = headers("anthropic-ratelimit-tokens-remaining", "0", "anthropic-ratelimit-tokens-reset",
                "2026-12-21T10:00:45Z");
        assertEquals("tokens", Limits.reason(h, null));
        assertEquals(NOW + 45_000, Limits.retryAt(h, null, NOW));
    }

    @Test
    void geminiRetryDelayInTheBody() {
        assertEquals(NOW + 37_500, Limits.retryAt(headers(), "{\"details\":[{\"retryDelay\": \"37.5s\"}]}", NOW));
    }

    @Test
    void nothingKnown() {
        assertEquals(0, Limits.retryAt(headers(), "{}", NOW));
        assertNull(Limits.reason(headers(), "Too many"));
        assertNull(Limits.reported(headers(), NOW));
    }

    @Test
    void reportedLimits() {
        var r = Limits.reported(
                headers("x-ratelimit-limit-requests", "14400", "x-ratelimit-remaining-requests", "14370",
                "x-ratelimit-reset-requests", "2m59.56s"), NOW);
        assertEquals(NOW, r.path("at").asLong());
        assertEquals(14400, r.path("requestsLimit").asInt());
        assertEquals(14370, r.path("requestsRemaining").asInt());
        assertEquals(true, r.path("tokensLimit").isNull());
        assertEquals(NOW + 179_560, r.path("resetAt").asLong());
    }

    @Test
    void sambaNovaPerDayHeadersWinOverPerMinute() {
        var r = Limits.reported(headers("x-ratelimit-limit-requests", "20", "x-ratelimit-remaining-requests", "19",
                "x-ratelimit-limit-requests-day", "20", "x-ratelimit-remaining-requests-day", "7"), NOW);
        assertEquals(20, r.path("requestsLimit").asLong());
        assertEquals(7, r.path("requestsRemaining").asLong());
    }

    @Test
    void geminiTellsItsDailyLimitInThe429Body() {
        String body = "{\"error\":{\"code\":429,\"status\":\"RESOURCE_EXHAUSTED\","
                + "\"details\":[{\"@type\":\"type.googleapis.com/google.rpc.QuotaFailure\","
                + "\"violations\":[{\"quotaMetric\":\"generativelanguage.googleapis.com/"
                + "generate_content_free_tier_requests\","
                + "\"quotaId\":\"GenerateRequestsPerDayPerProjectPerModel-FreeTier\","
                + "\"quotaDimensions\":{\"model\":\"gemini-flash\"},\"quotaValue\":\"20\"}]},"
                + "{\"@type\":\"type.googleapis.com/google.rpc.RetryInfo\",\"retryDelay\":\"37s\"}]}}";
        var r = Limits.fromQuotaBody(body, NOW);
        assertEquals(20, r.path("requestsLimit").asLong());
        assertEquals(0, r.path("requestsRemaining").asLong());
        // 2026-12-21 10:00 UTC is 02:00 Pacific, so it refills at 2026-12-22 00:00 Pacific = 08:00 UTC
        assertEquals(Instant.parse("2026-12-22T08:00:00Z").toEpochMilli(), r.path("resetAt").asLong());
        String perMinute = body.replace("PerDay", "PerMinute");
        assertNull(Limits.fromQuotaBody(perMinute, NOW));
        assertNull(Limits.fromQuotaBody("{}", NOW));
    }

    @Test
    void openRouterSaysItsFreeModelAllowance() throws Exception {
        var j = com.rehearse.common.json.Json.MAPPER.readTree(
                "{\"data\":{\"label\":\"x\",\"free_model_daily_requests\":{\"used\":12,\"limit\":50,"
                + "\"remaining\":38}}}");
        var r = Limits.openRouter(j, NOW);
        assertEquals(50, r.path("requestsLimit").asLong());
        assertEquals(38, r.path("requestsRemaining").asLong());
        assertEquals(Instant.parse("2026-12-22T00:00:00Z").toEpochMilli(), r.path("resetAt").asLong());
        assertNull(Limits.openRouter(com.rehearse.common.json.Json.MAPPER.readTree("{\"data\":{}}"), NOW));
    }
}
