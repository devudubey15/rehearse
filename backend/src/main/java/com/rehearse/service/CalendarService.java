package com.rehearse.service;

import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.error.ApiException;
import com.rehearse.common.json.Json;
import com.rehearse.common.time.TimeSource;
import com.rehearse.repository.DailyRepository;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.time.temporal.TemporalAdjusters;

/** The calendar and the streak (DAILY-14): which days had practice, and what kind. */
public final class CalendarService {

    private final DailyRepository repo;
    private final TimeSource time;

    public CalendarService(DailyRepository repo, TimeSource time) {
        this.repo = repo;
        this.time = time;
    }

    /** The days from {@code from} to {@code to} (null: this month's first and last day), and the streak. */
    public ObjectNode calendar(LocalDate fromOrNull, LocalDate toOrNull) {
        LocalDate today = LocalDate.parse(time.today());
        LocalDate from = fromOrNull != null ? fromOrNull : today.withDayOfMonth(1);
        LocalDate to = toOrNull != null ? toOrNull : today.with(TemporalAdjusters.lastDayOfMonth());
        long span = ChronoUnit.DAYS.between(from, to);
        if (span < 0 || span > 400) {
            throw ApiException.badRequest("Ask for at most 400 days, with from before to.");
        }
        ObjectNode out = Json.MAPPER.createObjectNode();
        out.put("today", today.toString());
        ObjectNode days = out.putObject("days");
        for (LocalDate d = from; !d.isAfter(to); d = d.plusDays(1)) {
            ObjectNode a = repo.activity(d.toString());
            if (DailyRepository.practised(a)) {
                ObjectNode v = days.putObject(d.toString());
                v.put("interviews", a.path("interviews").size());
                v.put("fix", a.path("fix").size() > 0);
                v.put("revision", a.path("revision").asInt());
                v.put("explain", a.path("explain").asBoolean(false));
                v.put("study", DailyRepository.studyMinutes(a));
            }
        }
        ObjectNode streak = out.putObject("streak");
        LocalDate start = practised(today) ? today : today.minusDays(1);
        int current = 0;
        for (LocalDate d = start; current < 3660 && practised(d); d = d.minusDays(1)) {
            current++;
        }
        streak.put("current", current);
        ArrayNode week = streak.putArray("thisWeek");
        for (LocalDate d = today.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY)); !d.isAfter(
                today); d = d.plusDays(1)) {
            if (practised(d)) {
                week.add(d.toString());
            }
        }
        return out;
    }

    private boolean practised(LocalDate d) {
        return DailyRepository.practised(repo.activity(d.toString()));
    }
}
