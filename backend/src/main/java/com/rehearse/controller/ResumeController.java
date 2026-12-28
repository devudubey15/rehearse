package com.rehearse.controller;

import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.http.Request;
import com.rehearse.common.http.Response;
import com.rehearse.common.http.Router;
import com.rehearse.common.validation.Fields;
import com.rehearse.service.NoteService;

import java.io.IOException;

/**
 * The resume (NOTE-08, docs/api/01-notes.md, "The resume"): the controller. One resume, a PDF; the work is in
 * {@link NoteService}.
 */
public final class ResumeController {

    private final NoteService notes;

    public ResumeController(NoteService notes) {
        this.notes = notes;
    }

    public void register(Router r) {
        r.get("/api/resume", this::resume);
        r.put("/api/resume", this::replace);
        r.patch("/api/resume", this::change);
        r.delete("/api/resume", this::remove);
        r.get("/api/resume/sections", this::sections);
    }

    /** The resume, or 204 when there is none. */
    private Response resume(Request req) throws IOException {
        return Response.okOrEmpty(notes.resume());
    }

    /** Sets the resume (one PDF), replacing the old one. */
    private Response replace(Request req) throws IOException {
        return Response.ok(notes.putResume(req.json(NoteService.NOTE_LIMIT)));
    }

    /** Removes the resume, with Undo. */
    private Response remove(Request req) throws IOException {
        return Response.undo(notes.deleteResume());
    }

    /** The resume's sections; with text=1 also their text. */
    private Response sections(Request req) throws IOException {
        return Response.ok(notes.resumeSections(req.flag("text")));
    }

    private Response change(Request req) throws IOException {
        ObjectNode body = req.json(Request.ONE_MB);
        Fields.only(body, "use");
        boolean use = Fields.bool(body, "use", null);
        return Response.ok(notes.changeResume(use));
    }
}
