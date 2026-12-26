package com.rehearse.features.notes;

import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.http.Request;
import com.rehearse.common.http.Response;
import com.rehearse.common.http.Router;
import com.rehearse.common.validation.Fields;

import java.io.IOException;
import java.util.Map;

/** The resume (NOTE-08, docs/api/01-notes.md, "The resume"): the controller. One resume, a PDF; the work is in {@link NoteService}. */
public final class ResumeApi {

    private final NoteService notes;

    public ResumeApi(NoteService notes) {
        this.notes = notes;
    }

    public void register(Router r) {
        r.get("/api/resume", req -> {
            ObjectNode resume = notes.resume();
            return resume == null ? Response.empty() : Response.ok(resume);
        });
        r.put("/api/resume", req -> Response.ok(notes.putResume(req.json(NotesApi.NOTE_LIMIT))));
        r.patch("/api/resume", this::change);
        r.delete("/api/resume", req -> Response.ok(Map.of("undo", notes.deleteResume())));
        r.get("/api/resume/sections", req -> Response.ok(notes.resumeSections(NotesApi.withText(req))));
    }

    private Response change(Request req) throws IOException {
        ObjectNode body = req.json(Request.ONE_MB);
        Fields.only(body, "use");
        boolean use = Fields.bool(body, "use", null);
        return Response.ok(notes.changeResume(use));
    }
}
