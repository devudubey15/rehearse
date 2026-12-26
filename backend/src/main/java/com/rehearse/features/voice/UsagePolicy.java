package com.rehearse.features.voice;

import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.features.ai.AiError;

import java.time.Instant;
import java.time.YearMonth;
import java.time.ZoneId;
import java.time.ZoneOffset;

/** The rules every voice's free amount follows (VOICE-07, VOICE-08): months, the 90% stop, credit and limits. */
public final class UsagePolicy {

    private UsagePolicy() {
    }

    /** How long a service that reported a limit without saying until when is left alone. */
    public static final long LIMIT_PAUSE_MS = 60 * 60 * 1000L;

    /** The service stops at 90% of the free amount, so a late count never turns into a bill. */
    public static long stopAt(long free) {
        return free * 9 / 10;
    }

    public static String month(long now) {
        return YearMonth.from(Instant.ofEpochMilli(now).atZone(ZoneOffset.UTC)).toString();
    }

    public static long nextMonth(long now) {
        return YearMonth.from(Instant.ofEpochMilli(now).atZone(ZoneOffset.UTC)).plusMonths(1)
                .atDay(1).atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli();
    }

    /** The month before {@code month} (YYYY-MM). */
    static String monthBefore(String month) {
        return month(YearMonth.parse(month).atDay(1).minusDays(1).atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli());
    }

    /** The day in Pacific time, when Google's daily limits start again. */
    public static String pacificDay(long now) {
        return Instant.ofEpochMilli(now).atZone(ZoneId.of("America/Los_Angeles")).toLocalDate().toString();
    }

    /** Characters a service spoke in a month, for one voice type. */
    public static long used(ObjectNode conf, String service, String month, String type) {
        return conf.path("tts").path("used").path(service).path(month).path(type).asLong(0);
    }

    /** A limit the service reported (429) is still running: the app asks it again only after this time (VOICE-08). */
    public static boolean limited(ObjectNode sc, long now) {
        return sc.path("limitedUntil").asLong(0) > now;
    }

    /** A used-up credit stops the service until a check, a new key, or (Cartesia, ElevenLabs) its next month. */
    public static boolean creditGone(ObjectNode sc, long now) {
        if (!sc.path("creditGone").asBoolean(false)) {
            return false;
        }
        long until = sc.path("creditUntil").asLong(0);
        return until == 0 || now < until;
    }

    /** The usage of a monthly free amount, or of none when {@code free} is null (the default of most services). */
    public static void monthlyUsage(TtsProvider p, ObjectNode u, ObjectNode sc, Long free, long now) {
        if (free == null) {
            u.putNull("free");
            u.putNull("stopAt");
            return;
        }
        u.put("period", "month");
        u.put("free", free);
        u.put("stopAt", stopAt(free));
        if (p.creditService()) {
            u.put("creditGone", creditGone(sc, now));
        }
    }

    /** Never past 90% of the month's free amount (VOICE-07); throws rate_limited until next month. */
    public static void checkMonthly(TtsProvider p, ObjectNode conf, String text, String type, Long free, long now) {
        if (free != null && used(conf, p.id(), month(now), type) + text.length() > stopAt(free)) {
            throw (AiError) new AiError("rate_limited", free == 0
                    ? "This voice has no free amount, so the browser voice speaks. Pick another voice."
                    : "This month's free characters of " + p.name() + " are nearly used, so the browser voice speaks until next month.",
                    429, 0, "free_limit").with("retryAt", nextMonth(now));
        }
    }
}
