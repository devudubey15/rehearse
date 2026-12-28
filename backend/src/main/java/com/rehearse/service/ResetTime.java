package com.rehearse.service;

import java.time.DateTimeException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.Month;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.format.TextStyle;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Reads when a limit opens again from a provider's message (AI-17, AI-31), for "retryAt". The forms
 * seen from Claude Code:
 * <ul>
 * <li>"Claude AI usage limit reached|1766341800" (epoch seconds after a bar)</li>
 * <li>"You've hit your limit · resets 3:30am (Asia/Calcutta)"</li>
 * <li>"Weekly limit reached · resets Dec 24, 10am (Asia/Calcutta)"</li>
 * <li>"… try again in 2 hours" or "in 15 minutes"</li>
 * </ul>
 */
public final class ResetTime {

    private static final Pattern EPOCH = Pattern.compile("\\|(\\d{10})\\b");
    private static final Pattern DATE = Pattern.compile(
            "resets?\\s+(?:on\\s+)?([A-Za-z]{3})[a-z]*\\.?\\s+(\\d{1,2}),?\\s+"
            + "(?:at\\s+)?(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm)?"
            + "\\s*(?:\\(([^)]+)\\))?",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern CLOCK = Pattern.compile(
            "resets?\\s+(?:at\\s+)?(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm)?\\s*(?:\\(([^)]+)\\))?",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern AFTER = Pattern.compile(
            "(?:in|after)\\s+(\\d+)\\s*(hours?|hrs?|h\\b|minutes?|mins?)", Pattern.CASE_INSENSITIVE);

    private ResetTime() {
    }

    /** The moment in epoch milliseconds, or 0 when the text does not say. */
    public static long parse(String text, long nowMillis, ZoneId localZone) {
        if (text == null) {
            return 0;
        }
        Matcher m = EPOCH.matcher(text);
        if (m.find()) {
            return Long.parseLong(m.group(1)) * 1000;
        }
        ZonedDateTime now = Instant.ofEpochMilli(nowMillis).atZone(localZone);
        m = DATE.matcher(text);
        if (m.find()) {
            Month month = month(m.group(1));
            if (month != null) {
                ZoneId zone = zone(m.group(6), localZone);
                LocalTime time = time(m.group(3), m.group(4), m.group(5));
                int day = Integer.parseInt(m.group(2));
                ZonedDateTime base = now.withZoneSameInstant(zone);
                try {
                    ZonedDateTime at = ZonedDateTime.of(LocalDate.of(base.getYear(), month, day), time, zone);
                    if (!at.isAfter(base)) {
                        at = at.plusYears(1); // "Jan 2" written in December
                    }
                    return at.toInstant().toEpochMilli();
                } catch (DateTimeException e) {
                    return 0; // "Feb 31"
                }
            }
        }
        m = CLOCK.matcher(text);
        if (m.find()) {
            ZoneId zone = zone(m.group(4), localZone);
            ZonedDateTime base = now.withZoneSameInstant(zone);
            ZonedDateTime at = base.with(time(m.group(1), m.group(2), m.group(3)));
            if (!at.isAfter(base)) {
                at = at.plusDays(1);
            }
            return at.toInstant().toEpochMilli();
        }
        m = AFTER.matcher(text);
        if (m.find()) {
            long n = Long.parseLong(m.group(1));
            boolean hours = m.group(2).toLowerCase(Locale.ROOT).startsWith("h");
            return nowMillis + n * (hours ? 3_600_000L : 60_000L);
        }
        return 0;
    }

    private static LocalTime time(String hour, String minute, String amPm) {
        int h = Integer.parseInt(hour);
        int min = minute == null ? 0 : Integer.parseInt(minute);
        String ap = amPm == null ? "" : amPm.toLowerCase(Locale.ROOT);
        if (ap.equals("pm") && h < 12) {
            h += 12;
        }
        if (ap.equals("am") && h == 12) {
            h = 0;
        }
        return LocalTime.of(h % 24, Math.min(min, 59));
    }

    private static ZoneId zone(String name, ZoneId fallback) {
        if (name == null || name.isBlank()) {
            return fallback;
        }
        try {
            return ZoneId.of(name.strip());
        } catch (DateTimeException e) {
            return fallback;
        }
    }

    private static Month month(String abbr) {
        for (Month mo : Month.values()) {
            if (mo.getDisplayName(TextStyle.SHORT, Locale.ENGLISH).equalsIgnoreCase(abbr)) {
                return mo;
            }
        }
        return null;
    }
}
