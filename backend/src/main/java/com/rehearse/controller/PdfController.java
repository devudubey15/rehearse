package com.rehearse.controller;

import com.rehearse.common.http.Request;
import com.rehearse.common.http.Response;
import com.rehearse.common.http.Router;
import com.rehearse.service.PdfJobService;

import java.io.IOException;

/**
 * Reading PDFs (docs/api/09-pdf.md): the controller. Nothing here stores data in the data folder, so there is no
 * writer check. The work itself is in {@link PdfJobService}.
 */
public final class PdfController {

    private final PdfJobService jobs;

    public PdfController(PdfJobService jobs) {
        this.jobs = jobs;
    }

    public void register(Router r) {
        r.add("POST", "/api/pdf", Router.Access.OPEN, this::upload);
        r.get("/api/pdf/{job}", req -> Response.ok(jobs.progress(req.param("job"))));
        r.get("/api/pdf/{job}/result", req -> Response.ok(jobs.result(req.param("job"))));
        r.add("POST", "/api/pdf/{job}/images", Router.Access.OPEN,
                req -> Response.ok(jobs.images(req.param("job"), req.json(64 * 1024).get("pages"))));
        r.add("DELETE", "/api/pdf/{job}", Router.Access.OPEN, req -> {
            jobs.delete(req.param("job"));
            return Response.empty();
        });
    }

    /** The body is the PDF's bytes, streamed to a file (never held in memory whole). Reply 202. */
    private Response upload(Request req) throws IOException {
        long length = -1;
        String len = req.header("Content-Length");
        if (len != null) {
            try {
                length = Long.parseLong(len.strip());
            } catch (NumberFormatException e) {
                length = -1;
            }
        }
        return new Response(202, jobs.start(req.exchange().getRequestBody(), length));
    }
}
