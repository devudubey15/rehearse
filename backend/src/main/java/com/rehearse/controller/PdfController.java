package com.rehearse.controller;

import com.rehearse.common.http.Request;
import com.rehearse.common.http.Response;
import com.rehearse.common.http.Router;
import com.rehearse.service.PdfJobService;

import java.io.IOException;

import static com.rehearse.common.http.Router.Access.OPEN;

/**
 * Reading PDFs (docs/api/09-pdf.md): the controller. Nothing here stores data in the data folder, so there is no
 * writer check. The work itself is in {@link PdfJobService}.
 */
public final class PdfController {

    /** The largest JSON body this controller reads. */
    private static final long PAGES_BODY = 64 * 1024;

    private final PdfJobService jobs;

    public PdfController(PdfJobService jobs) {
        this.jobs = jobs;
    }

    public void register(Router r) {
        r.post("/api/pdf", OPEN, this::upload);
        r.get("/api/pdf/{job}", this::progress);
        r.get("/api/pdf/{job}/result", this::result);
        r.post("/api/pdf/{job}/images", OPEN, this::images);
        r.delete("/api/pdf/{job}", OPEN, this::delete);
    }

    /** How far the reading has got. */
    private Response progress(Request req) throws IOException {
        return Response.ok(jobs.progress(req.param("job")));
    }

    /** The text of every page, once read. */
    private Response result(Request req) throws IOException {
        return Response.ok(jobs.result(req.param("job")));
    }

    /** Images of scanned pages, for the AI to read (NOTE-04). */
    private Response images(Request req) throws IOException {
        return Response.ok(jobs.images(req.param("job"), req.json(PAGES_BODY).get("pages")));
    }

    /** Stops the reading and removes its files. */
    private Response delete(Request req) throws IOException {
        jobs.delete(req.param("job"));
        return Response.empty();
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
