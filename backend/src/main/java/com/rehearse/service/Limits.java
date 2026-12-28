package com.rehearse.service;

import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.json.Json;

import java.net.http.HttpHeaders;
import java.time.Instant;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * What providers say about their limits in reply headers (AI-17, AI-31, AI-32):
 * <ul>
 * <li>Groq and OpenAI: x-ratelimit-limit-requests, x-ratelimit-remaining-tokens, x-ratelimit-reset-requests:
 * "2m59.56s"…</li>
 * <li>Claude API: anthropic-ratelimit-requests-limit, …-remaining, …-reset: "2026-12-21T10:00:00Z"</li>
 * <li>Anyone: Retry-After, in seconds or as a date</li>
 * <li>Gemini: no headers, but a 429 body with RetryInfo {"retryDelay": "37s"}</li>
 * </ul>
 */
public final class Limits {

    private static final Pattern DURATION_PART = Pattern.compile("(\\d+(?:\\.\\d+)?)(ms|h|m|s)");
    /** Google's words: "Please retry in 15h26m45s" or "retry in 41.2s". */
    private static final Pattern RETRY_IN = Pattern.compile(
            "(?i)retry in\\s+(?:(\\d+)h)?(?:(\\d+)m(?!s))?(?:(\\d+(?:\\.\\d+)?)s)?");
    private static final Pattern RETRY_DELAY = Pattern.compile("\"retryDelay\"\\s*:\\s*\"(\\d+(?:\\.\\d+)?)s\"");

    private Limits() {
    }

    /** "2m59.56s", "7.66s", "1h2m", "12ms" or a bare number of seconds, in milliseconds; -1 when unreadable. */
    static long durationMillis(String s) {
        if (s == null || s.isBlank()) {
            return -1;
        }
        String t = s.strip().toLowerCase(Locale.ROOT);
        if (t.matches("\\d+(\\.\\d+)?")) {
            return Math.round(Double.parseDouble(t) * 1000);
        }
        Matcher m = DURATION_PART.matcher(t);
        double ms = 0;
        int end = 0;
        while (m.find()) {
            if (m.start() != end) {
                return -1;
            }
            double n = Double.parseDouble(m.group(1));
            ms += switch (m.group(2)) {
                case "h" -> n * 3_600_000;
                case "m" -> n * 60_000;
                case "s" -> n * 1000;
                default -> n;
            };
            end = m.end();
        }
        return end == t.length() && end > 0 ? Math.round(ms) : -1;
    }

    /** A reset value as epoch ms: a date (Claude API), or a duration from now (Groq, OpenAI). 0 when unreadable. */
    static long resetValue(String v, long now) {
        if (v == null || v.isBlank()) {
            return 0;
        }
        try {
            return Instant.parse(v.strip()).toEpochMilli();
        } catch (DateTimeParseException e) {
            long d = durationMillis(v);
            return d >= 0 ? now + d : 0;
        }
    }

    /** Retry-After: seconds, or an HTTP date. 0 when absent. */
    static long retryAfter(HttpHeaders h, long now) {
        String v = h.firstValue("retry-after").orElse(null);
        if (v == null || v.isBlank()) {
            return 0;
        }
        if (v.strip().matches("\\d+(\\.\\d+)?")) {
            return now + Math.round(Double.parseDouble(v.strip()) * 1000);
        }
        try {
            return ZonedDateTime.parse(v.strip(), DateTimeFormatter.RFC_1123_DATE_TIME).toInstant().toEpochMilli();
        } catch (DateTimeParseException e) {
            return 0;
        }
    }

    private static String header(HttpHeaders h, String name) {
        return h == null ? null : h.firstValue(name).orElse(null);
    }

    private static long number(String v) {
        if (v == null) {
            return -1;
        }
        try {
            return Long.parseLong(v.strip());
        } catch (NumberFormatException e) {
            return -1;
        }
    }

    /** Which limit ran out: "tokens", "requests", or null when the headers do not say. */
    public static String reason(HttpHeaders h, String message) {
        if (number(header(h, "x-ratelimit-remaining-tokens")) == 0
                || number(header(h, "anthropic-ratelimit-tokens-remaining")) == 0
                || number(header(h, "anthropic-ratelimit-input-tokens-remaining")) == 0
                || number(header(h, "anthropic-ratelimit-output-tokens-remaining")) == 0) {
            return "tokens";
        }
        if (number(header(h, "x-ratelimit-remaining-requests")) == 0
                || number(header(h, "anthropic-ratelimit-requests-remaining")) == 0) {
            return "requests";
        }
        String low = message == null ? "" : message.toLowerCase(Locale.ROOT);
        if (low.contains("token")) {
            return "tokens";
        }
        if (low.contains("request")) {
            return "requests";
        }
        return null;
    }

    private static final Pattern SAYS_DAY = Pattern.compile(
            "(?i)per ?day|perday|daily|\\bday\\b|\\bdays\\b|24 ?h|requests_per_day|rpd\\b|tpd\\b");
    private static final Pattern SAYS_SHORT = Pattern.compile(
            "(?i)per ?minute|perminute|\\bminute|per ?second|\\bsecond|\\brpm\\b|\\btpm\\b|\\brps\\b");
    private static final Pattern SAYS_QUOTA = Pattern.compile(
            "(?i)quota|allocation|allowance|credits?\\b|free tier|free plan|neurons");
    private static final Pattern LIMIT_ZERO = Pattern.compile("(?i)limit\\s*:\\s*0\\b");

    /**
     * Whether a 429 is about a daily limit, so what was used that day is a sample of it (AI-41). {@code said} is the
     * provider's own message, {@code retryAt} when it opens again (0 when nobody says). A per-minute limit is never a
     * sample, and neither is "limit: 0" (a model outside the free plan).
     */
    static boolean dailyLimit(String said, long retryAt, long now) {
        String s = said == null ? "" : said;
        if (LIMIT_ZERO.matcher(s).find()) {
            return false;
        }
        if (SAYS_DAY.matcher(s).find()) {
            return true;
        }
        if (retryAt > 0) {
            return retryAt - now >= 60 * 60 * 1000L;
        }
        return !SAYS_SHORT.matcher(s).find() && SAYS_QUOTA.matcher(s).find();
    }

    /** When a 429 opens again (epoch ms), or 0 when nobody says. */
    static long retryAt(HttpHeaders h, String body, long now) {
        long at = h == null ? 0 : retryAfter(h, now);
        if (at > 0) {
            return at;
        }
        String reason = reason(h, null);
        String[][] pairs = {
            {"x-ratelimit-reset-tokens", "tokens"}, {"x-ratelimit-reset-requests", "requests"},
            {"anthropic-ratelimit-tokens-reset", "tokens"}, {"anthropic-ratelimit-input-tokens-reset", "tokens"},
            {"anthropic-ratelimit-output-tokens-reset", "tokens"}, {"anthropic-ratelimit-requests-reset", "requests"},
        };
        long earliest = 0;
        for (String[] p : pairs) {
            long v = resetValue(header(h, p[0]), now);
            if (v <= 0) {
                continue;
            }
            if (p[1].equals(reason)) {
                return v; // the limit that ran out says when it refills
            }
            earliest = earliest == 0 ? v : Math.min(earliest, v);
        }
        if (earliest > 0) {
            return earliest;
        }
        Matcher m = body == null ? null : RETRY_DELAY.matcher(body);
        if (m != null && m.find()) {
            return now + Math.round(Double.parseDouble(m.group(1)) * 1000);
        }
        Matcher in = body == null ? null : RETRY_IN.matcher(body);
        if (in != null && in.find() && (in.group(1) != null || in.group(2) != null || in.group(3) != null)) {
            double secs = (in.group(1) == null ? 0 : Long.parseLong(in.group(1)) * 3600)
                    + (in.group(2) == null ? 0 : Long.parseLong(in.group(2)) * 60)
                    + (in.group(3) == null ? 0 : Double.parseDouble(in.group(3)));
            return now + Math.round(secs * 1000);
        }
        return 0;
    }

    /**
     * What the reply's headers say about the limits, for data/ai-usage (docs/database/01-items.md):
     * {at, requestsLimit, requestsRemaining, tokensLimit, tokensRemaining, resetAt}, or null when they say nothing.
     */
    static ObjectNode reported(HttpHeaders h, long now) {
        String[] req = {"x-ratelimit-limit-requests", "x-ratelimit-remaining-requests", "x-ratelimit-reset-requests"};
        if (header(h, "x-ratelimit-limit-requests-day") != null) {
            // SambaNova: per minute in the plain names, per day in the "-day" names; the day is what counts
            req = new String[] {"x-ratelimit-limit-requests-day", "x-ratelimit-remaining-requests-day",
                    "x-ratelimit-reset-requests-day"};
        }
        String[] tok = {"x-ratelimit-limit-tokens", "x-ratelimit-remaining-tokens", "x-ratelimit-reset-tokens"};
        if (header(h, req[0]) == null && header(h, tok[0]) == null) {
            req = new String[] {"anthropic-ratelimit-requests-limit", "anthropic-ratelimit-requests-remaining",
                    "anthropic-ratelimit-requests-reset"};
            tok = new String[] {"anthropic-ratelimit-tokens-limit", "anthropic-ratelimit-tokens-remaining",
                    "anthropic-ratelimit-tokens-reset"};
        }
        long reqLimit = number(header(h, req[0]));
        long tokLimit = number(header(h, tok[0]));
        if (reqLimit < 0 && tokLimit < 0) {
            return null;
        }
        ObjectNode o = Json.MAPPER.createObjectNode();
        o.put("at", now);
        put(o, "requestsLimit", reqLimit);
        put(o, "requestsRemaining", number(header(h, req[1])));
        put(o, "tokensLimit", tokLimit);
        put(o, "tokensRemaining", number(header(h, tok[1])));
        long reset = resetValue(header(h, req[2]), now);
        if (reset <= 0) {
            reset = resetValue(header(h, tok[2]), now);
        }
        put(o, "resetAt", reset > 0 ? reset : -1);
        return o;
    }

    private static final Pattern QUOTA_DAY = Pattern.compile("\"quotaId\"\\s*:\\s*\"[^\"]*PerDay[^\"]*\"");
    private static final Pattern QUOTA_VALUE = Pattern.compile("\"quotaValue\"\\s*:\\s*\"?(\\d+)");
    static final java.time.ZoneId PACIFIC = java.time.ZoneId.of("America/Los_Angeles");

    /**
     * Gemini's 429 body (google.rpc.QuotaFailure) names the quota it hit; when it is a per-day request quota, its
     * quotaValue is the daily limit, which resets at midnight Pacific time. Null when the body says no such thing.
     */
    public static ObjectNode fromQuotaBody(String body, long now) {
        if (body == null) {
            return null;
        }
        Matcher day = QUOTA_DAY.matcher(body);
        if (!day.find()) {
            return null;
        }
        Matcher v = QUOTA_VALUE.matcher(body);
        if (!v.find(day.start()) && !v.find(0)) {
            return null;
        }
        long limit = Long.parseLong(v.group(1));
        if (limit <= 0) {
            return null;
        }
        ObjectNode o = Json.MAPPER.createObjectNode();
        o.put("at", now);
        o.put("requestsLimit", limit);
        o.put("requestsRemaining", 0);
        o.putNull("tokensLimit");
        o.putNull("tokensRemaining");
        o.put("resetAt",
                java.time.Instant.ofEpochMilli(now).atZone(PACIFIC).toLocalDate().plusDays(1).atStartOfDay(PACIFIC)
                .toInstant().toEpochMilli());
        return o;
    }

    /**
     * OpenRouter's GET /key reply: data.free_model_daily_requests {used, limit, remaining}, per UTC day.
     * Null when the reply has no such numbers.
     */
    public static ObjectNode openRouter(com.fasterxml.jackson.databind.JsonNode reply, long now) {
        com.fasterxml.jackson.databind.JsonNode f = reply == null ? null
                : reply.path("data").path("free_model_daily_requests");
        if (f == null || !f.path("limit").canConvertToLong() || f.path("limit").asLong(0) <= 0) {
            return null;
        }
        long limit = f.path("limit").asLong();
        long remaining = f.has("remaining") ? Math.max(0, f.path("remaining").asLong())
                : Math.max(0, limit - f.path("used").asLong(0));
        ObjectNode o = Json.MAPPER.createObjectNode();
        o.put("at", now);
        o.put("requestsLimit", limit);
        o.put("requestsRemaining", Math.min(limit, remaining));
        o.putNull("tokensLimit");
        o.putNull("tokensRemaining");
        java.time.ZoneId utc = java.time.ZoneOffset.UTC;
        o.put("resetAt",
                java.time.Instant.ofEpochMilli(now).atZone(utc).toLocalDate().plusDays(1).atStartOfDay(utc).toInstant()
                .toEpochMilli());
        return o;
    }

    private static void put(ObjectNode o, String name, long v) {
        if (v >= 0) {
            o.put(name, v);
        } else {
            o.putNull(name);
        }
    }
}
