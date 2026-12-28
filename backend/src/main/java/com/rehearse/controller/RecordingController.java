package com.rehearse.controller;

import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.http.Replies;
import com.rehearse.common.http.Request;
import com.rehearse.common.http.Response;
import com.rehearse.common.http.Router;
import com.rehearse.common.validation.Fields;
import com.rehearse.common.validation.Ids;
import com.rehearse.service.RecordingService;

import java.io.IOException;

/**
 * The recordings of spoken answers (SCORE-29, docs/api/02-interview.md and 03-scorecards.md): this controller checks
 * each request and hands it to {@link RecordingService}.
 */
public final class RecordingController {

    private static final long LISTEN_BODY = 4096;

    private final RecordingService recordings;

    public RecordingController(RecordingService recordings) {
        this.recordings = recordings;
    }

    public void register(Router r) {
        r.put("/api/interview/recordings/{n}", this::save);
        r.get("/api/scorecards/{id}/recordings", this::list);
        r.get("/api/scorecards/{id}/recordings/{n}", this::audio);
        r.get("/api/recordings", this::totals);
        r.post("/api/speech/listen", this::listen);
    }

    /** The whole recording of one spoken answer, sent once when the answer is sent. */
    private Response save(Request req) throws IOException {
        int n = req.number("n", 99_999);
        String interview = req.query("interview");
        if (interview != null) {
            Ids.check(interview);
        }
        byte[] audio = req.body(RecordingService.MAX_BYTES);
        recordings.save(n, interview, req.header("Content-Type"), audio);
        return Response.empty();
    }

    private Response list(Request req) throws IOException {
        return Response.ok(recordings.list(Ids.check(req.id("id"))));
    }

    /** The audio itself; the page plays it from a blob: URL, because an audio element cannot send the token. */
    private Response audio(Request req) throws IOException {
        byte[] audio = recordings.audio(Ids.check(req.id("id")), req.number("n", 99_999));
        req.exchange().getResponseHeaders().set("Cache-Control", "no-store");
        Replies.bytes(req.exchange(), audio, "audio/webm");
        return Response.SENT;
    }

    /** ENG-07: {"scorecard", "n"}; the words of that answer's recording, heard again on local system. */
    private Response listen(Request req) throws IOException {
        ObjectNode body = req.json(LISTEN_BODY);
        String scorecard = Ids.check(Fields.str(body, "scorecard", 100, true));
        int n = Fields.integer(body, "n", 0, 99_999, true).intValue();
        return Response.ok(recordings.listen(scorecard, n));
    }

    private Response totals(Request req) throws IOException {
        return Response.ok(recordings.totals());
    }
}
