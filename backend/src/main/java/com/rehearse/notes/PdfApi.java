package com.rehearse.notes;

import com.rehearse.http.Req;
import com.rehearse.http.Res;
import com.rehearse.http.Router;
import com.rehearse.pdf.PdfJobs;

import java.io.IOException;

/**
 * Reading PDFs (docs/api/09-pdf.md). Nothing here stores data in the data folder, so there is no
 * writer check. The work itself is in {@link PdfJobs}.
 */
public final class PdfApi {

    private final PdfJobs jobs;

    public PdfApi(PdfJobs jobs) {
        this.jobs = jobs;
    }

    public void register(Router r) {
        r.add("POST", "/api/pdf", Router.Access.OPEN, this::upload);
        r.get("/api/pdf/{job}", req -> Res.ok(jobs.progress(req.param("job"))));
        r.get("/api/pdf/{job}/result", req -> Res.ok(jobs.result(req.param("job"))));
        r.add("POST", "/api/pdf/{job}/images", Router.Access.OPEN,
                req -> Res.ok(jobs.images(req.param("job"), req.json(64 * 1024).get("pages"))));
        r.add("DELETE", "/api/pdf/{job}", Router.Access.OPEN, req -> {
            jobs.delete(req.param("job"));
            return Res.empty();
        });
    }

    /** The body is the PDF's bytes, streamed to a file (never held in memory whole). Reply 202. */
    private Res upload(Req req) throws IOException {
        long length = -1;
        String len = req.header("Content-Length");
        if (len != null) {
            try {
                length = Long.parseLong(len.strip());
            } catch (NumberFormatException e) {
                length = -1;
            }
        }
        return new Res(202, jobs.start(req.exchange().getRequestBody(), length));
    }
}
