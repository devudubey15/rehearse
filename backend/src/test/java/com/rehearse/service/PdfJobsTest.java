package com.rehearse.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.rehearse.common.error.ApiException;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** Time limits, failed parts and stopping (REL-10), with small limits so the tests stay quick. */
class PdfJobsTest {

    @TempDir
    Path tmp;

    PdfJobService jobs;

    PdfJobService jobs(int partPages, long maxBytes, Duration partLimit, List<String> options) {
        jobs = new PdfJobService(tmp.resolve("pdf"), tmp.resolve("cache"),
                new PdfJobService.Settings(partPages, 1000, maxBytes, partLimit,
                Duration.ofSeconds(30), Duration.ofSeconds(30), Duration.ofHours(1), options));
        return jobs;
    }

    @AfterEach
    void close() {
        if (jobs != null) {
            jobs.close();
        }
    }

    String start(Path pdf) throws Exception {
        try (InputStream in = Files.newInputStream(pdf)) {
            return jobs.start(in, Files.size(pdf)).path("job").asText();
        }
    }

    JsonNode waitEnd(String id) throws Exception {
        long end = System.currentTimeMillis() + 90_000;
        while (System.currentTimeMillis() < end) {
            JsonNode p = jobs.progress(id);
            String s = p.path("status").asText();
            if (!s.equals("waiting") && !s.equals("reading")) {
                return p;
            }
            Thread.sleep(100);
        }
        throw new AssertionError("not finished in time");
    }

    @Test
    void aSlowPartIsLeftOutAndTheRestKept() throws Exception {
        // Page 3 takes 30 seconds; the part limit is 4 seconds, so part 3–4 is left out.
        jobs(2, 10_000_000, Duration.ofSeconds(4), List.of("-Drehearse.pdf.testPausePage=3"));
        String id = start(TestPdfs.simple(tmp.resolve("s.pdf"), 6));
        Thread.sleep(1500);
        ApiException early = assertThrows(ApiException.class, () -> jobs.result(id));
        assertEquals(409, early.status(), "no result while reading");
        JsonNode p = waitEnd(id);
        assertEquals("done", p.path("status").asText());
        assertEquals("failed", p.path("parts").get(1).path("status").asText());
        assertEquals("done", p.path("parts").get(2).path("status").asText());
        JsonNode r = jobs.result(id);
        assertEquals("failed", r.path("pages").get(2).path("kind").asText());
        assertEquals("content", r.path("pages").get(4).path("kind").asText());
        assertEquals(3, r.path("skipped").path("failed").get(0).path("from").asInt());
        assertEquals(4, r.path("skipped").path("failed").get(0).path("to").asInt());
    }

    @Test
    void nothingReadIsFailed() throws Exception {
        jobs(50, 10_000_000, Duration.ofMillis(1), List.of());
        String id = start(TestPdfs.simple(tmp.resolve("s.pdf"), 3));
        assertEquals("failed", waitEnd(id).path("status").asText());
        assertEquals(409, assertThrows(ApiException.class, () -> jobs.result(id)).status());
    }

    @Test
    void stoppingKillsTheWorkerAndDeletesTheFile() throws Exception {
        jobs(50, 10_000_000, Duration.ofSeconds(60), List.of("-Drehearse.pdf.testPausePage=1"));
        String id = start(TestPdfs.simple(tmp.resolve("s.pdf"), 3));
        Path file = tmp.resolve("pdf").resolve(id + ".pdf");
        assertTrue(Files.exists(file));
        long end = System.currentTimeMillis() + 10_000;
        while (workers(file) == 0 && System.currentTimeMillis() < end) {
            Thread.sleep(100);
        }
        assertEquals(1, workers(file), "the worker is running");
        jobs.delete(id);
        end = System.currentTimeMillis() + 5_000;
        while (workers(file) > 0 && System.currentTimeMillis() < end) {
            Thread.sleep(100);
        }
        assertEquals(0, workers(file), "the worker was stopped");
        assertFalse(Files.exists(file));
        assertEquals(404, assertThrows(ApiException.class, () -> jobs.progress(id)).status());
    }

    /** Worker processes reading this file. */
    static long workers(Path file) {
        return ProcessHandle.allProcesses()
                .filter(p -> p.info().arguments().map(a -> List.of(a).contains(file.toString())).orElse(false)).count();
    }

    @Test
    void aTooLargeUploadIsRefusedWhileCopying() throws Exception {
        jobs(50, 1000, Duration.ofSeconds(60), List.of());
        ApiException e = assertThrows(ApiException.class,
                () -> jobs.start(new ByteArrayInputStream(new byte[5000]), -1));
        assertEquals(413, e.status());
        assertEquals("too_large", e.code());
        try (var files = Files.list(tmp.resolve("pdf"))) {
            assertEquals(0, files.count());
        }
    }

    @Test
    void twoAtATimeTheThirdWaits() throws Exception {
        jobs(50, 10_000_000, Duration.ofSeconds(60), List.of("-Drehearse.pdf.testPausePage=1"));
        String a = start(TestPdfs.simple(tmp.resolve("a.pdf"), 2));
        String b = start(TestPdfs.simple(tmp.resolve("b.pdf"), 2));
        String c = start(TestPdfs.simple(tmp.resolve("c.pdf"), 2));
        Thread.sleep(1000);
        assertEquals("reading", jobs.progress(a).path("status").asText());
        assertEquals("reading", jobs.progress(b).path("status").asText());
        assertEquals("waiting", jobs.progress(c).path("status").asText());
    }
}
