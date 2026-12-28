package com.rehearse.controller;

import com.rehearse.app.ApiTestBase;

import com.fasterxml.jackson.databind.JsonNode;
import com.rehearse.common.json.Json;
import com.rehearse.service.TestPdfs;
import org.junit.jupiter.api.Test;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.net.URI;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.Base64;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** Reading PDFs through the server (docs/api/09-pdf.md), with PDFs made by {@link TestPdfs}. */
class PdfControllerTest extends ApiTestBase {

    Reply upload(Path pdf) throws Exception {
        HttpRequest r = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + server.port() + "/api/pdf"))
                .header("X-MI-Token", server.token()).header("Content-Type", "application/pdf")
                .header("X-File-Name", "book%20one.pdf").timeout(Duration.ofSeconds(60))
                .POST(HttpRequest.BodyPublishers.ofFile(pdf)).build();
        HttpResponse<String> res = http.send(r, HttpResponse.BodyHandlers.ofString());
        return new Reply(res.statusCode(), Json.MAPPER.readTree(res.body()), res.body());
    }

    JsonNode waitDone(String job) throws Exception {
        long end = System.currentTimeMillis() + 90_000;
        while (System.currentTimeMillis() < end) {
            JsonNode p = get("/api/pdf/" + job).json();
            String s = p.path("status").asText();
            if (!s.equals("waiting") && !s.equals("reading")) {
                return p;
            }
            Thread.sleep(200);
        }
        throw new AssertionError("the PDF was not read in time");
    }

    @Test
    void aBookIsReadCleanedAndDrawn() throws Exception {
        Path pdf = TestPdfs.book(tmp.resolve("book.pdf"));
        Reply up = upload(pdf);
        assertEquals(202, up.status(), up.text());
        assertEquals(120, up.json().path("pages").asInt());
        assertEquals("reading", up.json().path("status").asText());
        String job = up.json().path("job").asText();

        JsonNode progress = waitDone(job);
        assertEquals("done", progress.path("status").asText());
        assertEquals(120, progress.path("done").asInt());
        assertEquals(3, progress.path("parts").size(), "50 + 50 + 20 pages");
        assertEquals("[done, done, done]", progress.path("parts").findValuesAsText("status").toString());

        JsonNode r = get("/api/pdf/" + job + "/result").json();
        JsonNode pages = r.path("pages");
        assertEquals(120, pages.size());
        assertEquals("front", pages.get(1).path("kind").asText());
        assertEquals("copyright", pages.get(1).path("why").asText());
        assertEquals("toc", pages.get(2).path("kind").asText());
        assertEquals("content", pages.get(3).path("kind").asText());
        String p4 = pages.get(3).path("text").asText();
        assertTrue(p4.startsWith("1 Introduction to Java"), p4);
        assertFalse(p4.contains("Sample Java Book"), "the running header is gone");
        assertFalse(p4.endsWith("1"), "the page number is gone");
        assertEquals("blank", pages.get(59).path("kind").asText());
        assertEquals("scanned", pages.get(60).path("kind").asText());
        assertEquals("back", pages.get(116).path("kind").asText());
        assertEquals("index", pages.get(119).path("why").asText());

        assertEquals("toc", r.path("outlineFrom").asText());
        JsonNode o = r.path("outline");
        assertEquals("1 Introduction to Java", o.get(0).path("title").asText());
        assertEquals(4, o.get(0).path("page").asInt(), "printed page 1 is page 4 (page labels)");
        assertEquals(2, o.get(1).path("level").asInt());
        assertEquals(53, o.get(3).path("page").asInt());
        assertFalse(r.path("scanned").asBoolean());
        assertEquals("[60]", r.path("skipped").path("blankPages").toString());
        assertTrue(r.path("skipped").path("headerFooterLines").asInt() > 200);
        assertEquals("Sample Java Book", r.path("info").path("title").asText());

        // Pages as images for the AI (NOTE-04): about 1.15 megapixels, JPEG.
        Reply img = post("/api/pdf/" + job + "/images", j("{pages:[61, 4]}"));
        assertEquals(200, img.status(), img.text());
        assertEquals(2, img.json().path("images").size());
        String url = img.json().path("images").get(0).path("dataUrl").asText();
        assertTrue(url.startsWith("data:image/jpeg;base64,"));
        BufferedImage picture = ImageIO.read(new ByteArrayInputStream(Base64.getDecoder().decode(url.substring(23))));
        double mp = picture.getWidth() * (double) picture.getHeight() / 1e6;
        assertTrue(mp > 1.0 && mp < 1.25, "megapixels: " + mp);

        assertEquals(400, post("/api/pdf/" + job + "/images", j("{pages:[1,2,3,4,5,6,7,8,9]}")).status());
        assertEquals(400, post("/api/pdf/" + job + "/images", j("{pages:[121]}")).status());

        // Done with it: the job and its file go away.
        assertEquals(204, delete("/api/pdf/" + job).status());
        assertEquals(404, get("/api/pdf/" + job).status());
        try (var files = Files.list(app.dirs.tmp().resolve("pdf"))) {
            assertEquals(0, files.count(), "the temporary file is deleted");
        }
    }

    @Test
    void bookmarksBecomeTheOutline() throws Exception {
        Reply up = upload(TestPdfs.withBookmarks(tmp.resolve("bm.pdf")));
        String job = up.json().path("job").asText();
        assertEquals("done", waitDone(job).path("status").asText());
        JsonNode r = get("/api/pdf/" + job + "/result").json();
        assertEquals("bookmarks", r.path("outlineFrom").asText());
        assertEquals(
                "[{\"title\":\"Chapter 1\",\"page\":2,\"level\":1},{\"title\":\"Section 1.1\",\"page\":3,\"level\":2},"
                + "{\"title\":\"Chapter 2\",\"page\":4,\"level\":1}]", r.path("outline").toString());
    }

    @Test
    void notAPdfIsUnreadable() throws Exception {
        Path f = Files.writeString(tmp.resolve("x.pdf"), "hello, I am not a PDF");
        Reply r = upload(f);
        assertEquals(422, r.status());
        assertEquals("pdf_unreadable", r.code());
    }

    @Test
    void aPasswordPdfIsLocked() throws Exception {
        Reply r = upload(TestPdfs.locked(tmp.resolve("locked.pdf")));
        assertEquals(422, r.status());
        assertEquals("pdf_locked", r.code());
    }

    @Test
    void overAThousandPagesIsTooMany() throws Exception {
        Reply r = upload(TestPdfs.blankPages(tmp.resolve("big.pdf"), 1001));
        assertEquals(413, r.status());
        assertEquals("too_many_pages", r.code());
        assertTrue(r.json().path("message").asText().startsWith("This PDF has 1,001 pages."));
        try (var files = Files.list(app.dirs.tmp().resolve("pdf"))) {
            assertEquals(0, files.count(), "a refused upload leaves no file");
        }
    }

    @Test
    void unknownJobsAndBadIds() throws Exception {
        assertEquals(404, get("/api/pdf/nope").status());
        assertEquals(404, get("/api/pdf/nope/result").status());
        assertEquals(400, get("/api/pdf/bad%20id").status());
        assertEquals(204, delete("/api/pdf/nope").status());
    }

    @Test
    void readingNeedsNoWriterRole() throws Exception {
        Path pdf = TestPdfs.simple(tmp.resolve("s.pdf"), 2);
        HttpRequest r = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + server.port() + "/api/pdf"))
                .header("X-MI-Token", server.token()).header("X-MI-Window", "window-other-000001")
                .POST(HttpRequest.BodyPublishers.ofFile(pdf)).build();
        assertEquals(202, http.send(r, HttpResponse.BodyHandlers.ofString()).statusCode());
    }
}
