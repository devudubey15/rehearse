package com.rehearse.controller;

import com.rehearse.common.error.ApiException;
import com.rehearse.common.http.Request;
import com.rehearse.common.http.Response;
import com.rehearse.common.http.Router;
import com.rehearse.service.CalendarService;

import java.io.IOException;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;

/**
 * The calendar endpoint (DAILY-14, docs/api/04-daily-practice.md): reads the days asked for, then calls
 * {@link CalendarService}.
 */
public final class CalendarController {

    private final CalendarService calendar;

    public CalendarController(CalendarService calendar) {
        this.calendar = calendar;
    }

    public void register(Router r) {
        r.get("/api/calendar", this::days);
    }

    /** The practised days between from and to (DAILY-14). */
    private Response days(Request req) throws IOException {
        return Response.ok(calendar.calendar(day(req, "from"), day(req, "to")));
    }

    /** A YYYY-MM-DD day from the query, or null when it is not given. */
    private static LocalDate day(Request req, String name) {
        String s = req.query(name);
        if (s == null) {
            return null;
        }
        try {
            if (!s.matches("[0-9]{4}-[0-9]{2}-[0-9]{2}")) {
                throw new DateTimeParseException("bad", s, 0);
            }
            return LocalDate.parse(s);
        } catch (DateTimeParseException e) {
            throw ApiException.badRequest("Days are written YYYY-MM-DD.");
        }
    }
}
