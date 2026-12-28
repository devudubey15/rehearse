package com.rehearse.controller;

import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.error.ApiException;
import com.rehearse.common.http.Request;
import com.rehearse.common.http.Response;
import com.rehearse.common.http.Router;
import com.rehearse.common.validation.Fields;
import com.rehearse.common.validation.Ids;
import com.rehearse.service.NoteService;

import java.io.IOException;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Notes, their sections, coverage and possible mistakes (docs/api/01-notes.md): the controller. It reads and checks
 * the request, then {@link NoteService} does the work; the resume has its own controller, {@link ResumeController}.
 */
public final class NotesController {

    /** The largest list of ticked sections (a big book has thousands). */
    private static final long TICKS_BODY = 4 * Request.ONE_MB;


    private final NoteService notes;

    public NotesController(NoteService notes) {
        this.notes = notes;
    }

    public void register(Router r) {
        r.get("/api/notes", this::list);
        r.post("/api/notes", this::add);
        r.get("/api/notes/{id}", this::one);
        r.put("/api/notes/{id}", this::replace);
        r.patch("/api/notes/{id}", this::change);
        r.delete("/api/notes/{id}", this::delete);
        r.get("/api/notes/{id}/sections", this::sections);
        r.patch("/api/notes/{id}/sections", this::tick);
        r.post("/api/notes/{id}/make-resume", this::makeResume);
        r.patch("/api/notes/{id}/issues/{issueId}", this::issue);
        r.get("/api/sections", this::sectionsByIds);
        r.get("/api/coverage", this::coverage);
    }

    /** The notes, or only those of one folder. */
    private Response list(Request req) throws IOException {
        return Response.ok(Map.of("notes", notes.list(req.query("folder"))));
    }

    /** A new note with its sections. */
    private Response add(Request req) throws IOException {
        return Response.created(notes.add(req.json(NoteService.NOTE_LIMIT)));
    }

    /** One note, without its sections. */
    private Response one(Request req) throws IOException {
        return Response.ok(notes.one(req.id("id")));
    }

    /** Deletes a note and its sections, with Undo (NOTE-07). */
    private Response delete(Request req) throws IOException {
        return Response.undo(notes.delete(req.id("id")));
    }

    /** A note's sections; with text=1 also their text. */
    private Response sections(Request req) throws IOException {
        return Response.ok(notes.sections(req.id("id"), req.flag("text")));
    }

    /** Moves a note that is a resume into the Resume box (NOTE-08). */
    private Response makeResume(Request req) throws IOException {
        return Response.ok(notes.makeResume(req.id("id")));
    }

    /** Which sections of a note the interviews have covered. */
    private Response coverage(Request req) throws IOException {
        return Response.ok(notes.coverage(Ids.check(req.query("note"))));
    }

    /** ?text=1 asks for the sections' text too. */
    private Response replace(Request req) throws IOException {
        String id = req.id("id");
        return Response.ok(notes.replace(id, req.json(NoteService.NOTE_LIMIT)));
    }

    private Response change(Request req) throws IOException {
        String id = req.id("id");
        ObjectNode body = req.json(Request.ONE_MB);
        Fields.only(body, "use", "name");
        Boolean use = body.has("use") ? Fields.bool(body, "use", null) : null;
        String name = body.has("name") ? Fields.str(body, "name", 300, true) : null;
        return Response.ok(notes.change(id, use, name));
    }

    private Response tick(Request req) throws IOException {
        String id = req.id("id");
        ObjectNode body = req.json(TICKS_BODY);
        Fields.only(body, "use", "useAll");
        boolean all = body.has("useAll") && Fields.bool(body, "useAll", null);
        ObjectNode changes = all ? null : Fields.object(body, "use", true);
        notes.tick(id, all, changes);
        return Response.empty();
    }

    private Response issue(Request req) throws IOException {
        String id = req.id("id");
        String issueId = req.id("issueId");
        ObjectNode body = req.json(Request.ONE_MB);
        String status = Fields.oneOf(body, "status", Set.of("open", "fixed", "notes_right"), null);
        return Response.ok(notes.issue(id, issueId, status));
    }

    /** ?ids=a,b,c: at most 50 sections at a time. */
    private Response sectionsByIds(Request req) {
        String ids = req.query("ids");
        if (ids == null || ids.isEmpty()) {
            throw ApiException.badRequest("Give the section ids as ids=a,b,c.");
        }
        List<String> list = Arrays.asList(ids.split(","));
        if (list.size() > 50) {
            throw ApiException.badRequest("At most 50 sections at a time.");
        }
        for (String id : list) {
            Ids.check(id);
        }
        return Response.ok(Map.of("sections", notes.sectionsByIds(list)));
    }
}
