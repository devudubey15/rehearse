package com.rehearse.controller;

import com.rehearse.app.ApiTestBase;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;

import java.net.URI;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** Listen to your answer (SCORE-29): saved with the interview, moved to the scorecard, trashed with either. */
class RecordingControllerTest extends ApiTestBase {

    /** A tiny WebM: the EBML start and some bytes. */
    static byte[] webm(int size, int fill) {
        byte[] b = new byte[size];
        Arrays.fill(b, (byte) fill);
        b[0] = 0x1a;
        b[1] = 0x45;
        b[2] = (byte) 0xdf;
        b[3] = (byte) 0xa3;
        return b;
    }

    HttpResponse<byte[]> send(String method, String path, String type, byte[] body) throws Exception {
        HttpRequest.Builder b = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + server.port() + path))
                .header("X-MI-Token", server.token()).header("X-MI-Window", WINDOW);
        if (type != null) {
            b.header("Content-Type", type);
        }
        b.method(method, body == null ? HttpRequest.BodyPublishers.noBody()
                : HttpRequest.BodyPublishers.ofByteArray(body));
        return http.send(b.build(), HttpResponse.BodyHandlers.ofByteArray());
    }

    int record(int n, String query, byte[] audio) throws Exception {
        return send("PUT", "/api/interview/recordings/" + n + query, "audio/webm;codecs=opus", audio).statusCode();
    }

    String code(HttpResponse<byte[]> r) {
        String t = new String(r.body(), StandardCharsets.UTF_8);
        int i = t.indexOf("\"code\":\"");
        return i < 0 ? "" : t.substring(i + 8, t.indexOf('"', i + 8));
    }

    @Test
    void recordingsMoveWithTheScorecardAndPlayBack() throws Exception {
        assertEquals(404, record(1, "", webm(100, 1)), "no ongoing interview");
        put("/api/interview", j("{id:'sc1', status:'live'}"));
        assertEquals(204, record(1, "?interview=sc1", webm(3000, 1)));
        assertEquals(204, record(3, "", webm(500, 3)));
        assertEquals(204, record(3, "", webm(800, 4)), "sent again: replaced");
        assertEquals(409, record(5, "?interview=other1", webm(100, 5)), "a late upload of another interview");
        assertTrue(exists("interview/recordings/1.webm"));

        assertEquals(201, post("/api/scorecards", j(ScorecardControllerTest.body("sc1", 1766300000000L))).status());
        assertFalse(exists("interview/recordings"), "the interview is finished");
        assertTrue(exists("scorecards/sc1/recordings/3.webm"));
        JsonNode items = get("/api/scorecards/sc1/recordings").json().path("items");
        assertEquals("[{\"n\":1,\"bytes\":3000},{\"n\":3,\"bytes\":800}]", items.toString());
        HttpResponse<byte[]> audio = send("GET", "/api/scorecards/sc1/recordings/3", null, null);
        assertEquals(200, audio.statusCode());
        assertEquals("audio/webm", audio.headers().firstValue("Content-Type").orElse(""));
        assertEquals("no-store", audio.headers().firstValue("Cache-Control").orElse(""));
        assertArrayEquals(webm(800, 4), audio.body());
        assertEquals(404, send("GET", "/api/scorecards/sc1/recordings/2", null, null).statusCode());
        assertEquals(404, get("/api/scorecards/nope1/recordings").status());
        JsonNode totals = get("/api/recordings").json();
        assertEquals(2, totals.path("count").asInt());
        assertEquals(3800, totals.path("bytes").asLong());

        // deleting the scorecard trashes them; Undo brings them back
        String undo = delete("/api/scorecards/sc1").json().path("undo").asText();
        assertEquals(0, get("/api/recordings").json().path("count").asInt());
        assertEquals(404, get("/api/scorecards/sc1/recordings").status());
        assertEquals(200, post("/api/undo/" + undo, null).status());
        assertEquals(2, get("/api/scorecards/sc1/recordings").json().path("items").size());
    }

    @Test
    void discardingTheInterviewTrashesItsRecordings() throws Exception {
        put("/api/interview", j("{id:'iv2', status:'live'}"));
        assertEquals(204, record(0, "?interview=iv2", webm(200, 1)));
        String undo = delete("/api/interview?practised=1").json().path("undo").asText();
        assertFalse(exists("interview/recordings/0.webm"));
        assertEquals(200, post("/api/undo/" + undo, null).status());
        assertTrue(exists("interview/recordings/0.webm"), "Undo brings the recording back");
    }

    @Test
    void theSecondListenNeedsTheEngineOnThisLaptop() throws Exception {
        put("/api/interview", j("{id:'sc4', status:'live'}"));
        assertEquals(204, record(1, "", webm(300, 1)));
        assertEquals(201, post("/api/scorecards", j(ScorecardControllerTest.body("sc4", 1766300000000L))).status());
        HttpResponse<byte[]> r = send("POST", "/api/speech/listen", "application/json",
                "{\"scorecard\":\"sc4\",\"n\":1}".getBytes(StandardCharsets.UTF_8));
        assertEquals(400, r.statusCode());
        assertEquals("setup", code(r));
        assertEquals(400, post("/api/speech/listen", j("{scorecard:'../x', n:1}")).status());
        assertEquals(400, post("/api/speech/listen", j("{scorecard:'sc4', n:-1}")).status());
    }

    @Test
    void wordsThatWereNotClearAreSavedWithTheScorecard() throws Exception {
        put("/api/interview", j("{id:'sc5', status:'live'}"));
        assertEquals(201, post("/api/scorecards", j(ScorecardControllerTest.body("sc5", 1766300000000L))).status());
        String word = "{w:'HashMap', heard:'hash map', q:0, n:1, start:3.12, end:3.58, why:'differs', times:2}";
        assertEquals(204, put("/api/scorecards/sc5/clarity", j("{words:[" + word + "], count:3}")).status());
        JsonNode c = get("/api/scorecards/sc5").json().path("evaluation").path("english")
                .path("clarity");
        assertEquals("HashMap", c.path("words").path(0).path("w").asText());
        assertEquals("hash map", c.path("words").path(0).path("heard").asText());
        assertEquals(3, c.path("count").asInt());
        assertTrue(c.path("at").isNumber(), "the server adds the time");
        JsonNode entry = get("/api/progress").json().path("entries").path(0);
        assertEquals(3, entry.path("speaking").path("unclearWords").asInt(), "the Speaking window's count (PROG-07)");

        assertEquals(404, put("/api/scorecards/nope1/clarity", j("{words:[], count:0}")).status());
        String eleven = String.join(",", java.util.Collections.nCopies(11, word));
        for (String bad : new String[]{"{words:[" + eleven + "], count:11}", "{words:[" + word + "], count:0}",
                "{words:[" + word.replace("differs", "accent") + "], count:1}",
                "{words:[" + word.replace("end:3.58", "end:1") + "], count:1}",
                "{words:[" + word.replace("times:2", "times:2, extra:1") + "], count:1}", "{count:1}"}) {
            assertEquals(400, put("/api/scorecards/sc5/clarity", j(bad)).status(), bad);
        }
    }

    @Test
    void onlyAudioIsTaken() throws Exception {
        put("/api/interview", j("{id:'iv3', status:'live'}"));
        HttpResponse<byte[]> r = send("PUT", "/api/interview/recordings/1", "audio/webm",
                "not audio".getBytes(StandardCharsets.UTF_8));
        assertEquals(400, r.statusCode());
        assertEquals("bad_request", code(r));
        assertEquals(400, send("PUT", "/api/interview/recordings/1", "text/plain", webm(100, 1)).statusCode());
        byte[] ogg = "OggS-and-more".getBytes(StandardCharsets.UTF_8);
        assertEquals(204, send("PUT", "/api/interview/recordings/2", "audio/ogg", ogg).statusCode());
        assertEquals(400, send("PUT", "/api/interview/recordings/x", "audio/webm", webm(100, 1)).statusCode());
        assertEquals(400, record(4, "?interview=../x", webm(100, 1)));
        assertFalse(exists("interview/recordings/1.webm"));
    }
}
