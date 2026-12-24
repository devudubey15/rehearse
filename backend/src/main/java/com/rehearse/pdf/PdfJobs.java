package com.rehearse.pdf;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.ApiException;
import com.rehearse.Json;
import com.rehearse.Log;
import com.rehearse.store.Ids;
import com.rehearse.store.SafeFiles;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

/**
 * Reading PDFs in the background (docs/api/09-pdf.md): each upload becomes a job; the PDF is read in
 * parts of 50 pages, each part by a new {@link PdfWorker} process with a time limit, so a broken part
 * is left out and the rest is kept (REL-10). At most 2 PDFs are read at the same time.
 *
 * Nothing goes to the data folder: the file lives in tmp/pdf/ (emptied when the server starts), and
 * a job is forgotten one hour after it finishes.
 */
public final class PdfJobs {

    /** The limits; all drafts. Tests use smaller times. */
    public record Settings(int partPages, int maxPages, long maxBytes, Duration partLimit, Duration infoLimit,
            Duration imagesLimit, Duration keep, List<String> workerOptions) {

        public static Settings defaults() {
            return new Settings(50, 1000, 256L * 1024 * 1024, Duration.ofSeconds(60), Duration.ofSeconds(30),
                    Duration.ofSeconds(60), Duration.ofHours(1), List.of());
        }
    }

    /** One part of a job: pages from..to and how it went. */
    static final class Part {
        final int from;
        final int to;
        volatile String status = "waiting";

        Part(int from, int to) {
            this.from = from;
            this.to = to;
        }
    }

    /** One uploaded PDF. Its fields change on the reading thread and are read by requests, so access is synchronized. */
    static final class Job {
        final String id;
        final Path file;
        final int pages;
        final String title;
        final JsonNode outline;
        final List<String> labels;
        final List<Part> parts = new ArrayList<>();
        final PdfClean.Page[] read;
        String status = "waiting";
        int done;
        ObjectNode result;
        long finishedAt;
        Process process;

        Job(String id, Path file, int pages, String title, JsonNode outline, List<String> labels) {
            this.id = id;
            this.file = file;
            this.pages = pages;
            this.title = title;
            this.outline = outline;
            this.labels = labels;
            this.read = new PdfClean.Page[pages];
        }

        synchronized boolean stopped() {
            return status.equals("cancelled");
        }
    }

    private final Path dir;
    private final Path fontCache;
    private final Settings settings;
    private final Map<String, Job> jobs = new ConcurrentHashMap<>();
    private final ExecutorService readers = Executors.newFixedThreadPool(2, r -> {
        Thread t = new Thread(r, "pdf-reader");
        t.setDaemon(true);
        return t;
    });

    /**
     * @param dir       where uploads wait (tmp/pdf)
     * @param fontCache where PDFBox keeps its list of the computer's fonts (instead of ~/.pdfbox.cache)
     */
    public PdfJobs(Path dir, Path fontCache, Settings settings) {
        this.dir = dir;
        this.fontCache = fontCache;
        this.settings = settings;
    }

    // ---------- upload ----------

    /** POST /api/pdf: saves the upload, checks it can be opened, and starts reading it. */
    public ObjectNode start(InputStream body, long length) throws IOException {
        forgetOld();
        if (length > settings.maxBytes()) {
            throw ApiException.tooLarge();
        }
        Files.createDirectories(dir);
        String id = Ids.newId();
        Path file = dir.resolve(id + ".pdf");
        try {
            copy(body, file);
            JsonNode info = infoOf(file);
            String error = info == null ? "unreadable" : info.path("error").asText("");
            if (error.equals("locked")) {
                throw new ApiException(422, "pdf_locked", "This PDF needs a password to open. Save a copy without the password, then add it.");
            }
            int pages = info == null ? 0 : info.path("pages").asInt(0);
            if (!error.isEmpty() || pages < 1) {
                throw new ApiException(422, "pdf_unreadable", "This file could not be opened as a PDF.");
            }
            if (pages > settings.maxPages()) {
                throw new ApiException(413, "too_many_pages", String.format(Locale.ENGLISH,
                        "This PDF has %,d pages. Rehearse reads up to %,d pages. Split it, or add only the chapters you need.",
                        pages, settings.maxPages()));
            }
            List<String> labels = new ArrayList<>();
            info.path("labels").forEach(l -> labels.add(l.asText("")));
            Job job = new Job(id, file, pages, info.path("title").asText(""), info.path("outline"), labels);
            for (int from = 1; from <= pages; from += settings.partPages()) {
                job.parts.add(new Part(from, Math.min(pages, from + settings.partPages() - 1)));
            }
            jobs.put(id, job);
            readers.submit(() -> read(job));
            ObjectNode out = Json.MAPPER.createObjectNode();
            out.put("job", id);
            out.put("pages", pages);
            out.put("status", "reading");
            return out;
        } catch (IOException | RuntimeException e) {
            if (!jobs.containsKey(id)) {
                Files.deleteIfExists(file);
            }
            throw e;
        }
    }

    private void copy(InputStream in, Path file) throws IOException {
        long n = 0;
        byte[] buf = new byte[64 * 1024];
        try (OutputStream out = Files.newOutputStream(file)) {
            for (int r; (r = in.read(buf)) > 0;) {
                n += r;
                if (n > settings.maxBytes()) {
                    throw ApiException.tooLarge();
                }
                out.write(buf, 0, r);
            }
        }
    }

    private JsonNode infoOf(Path file) {
        List<JsonNode> lines = run(null, settings.infoLimit(), "info", file.toString());
        return lines == null || lines.isEmpty() ? null : lines.get(0);
    }

    // ---------- reading ----------

    private void read(Job job) {
        synchronized (job) {
            if (job.stopped()) {
                return;
            }
            job.status = "reading";
        }
        List<int[]> failed = new ArrayList<>();
        for (Part part : job.parts) {
            if (job.stopped()) {
                return;
            }
            part.status = "reading";
            List<JsonNode> lines = run(job, settings.partLimit(), "text", job.file.toString(), String.valueOf(part.from), String.valueOf(part.to));
            boolean ok = lines != null && lines.size() == part.to - part.from + 1 && !lines.get(0).has("error");
            synchronized (job) {
                if (job.stopped()) {
                    return;
                }
                if (ok) {
                    for (JsonNode l : lines) {
                        int n = l.path("n").asInt(0);
                        if (n >= part.from && n <= part.to) {
                            boolean bad = l.path("failed").asBoolean(false);
                            job.read[n - 1] = new PdfClean.Page(n, bad ? null : l.path("text").asText(""), l.path("image").asBoolean(false), bad);
                        }
                    }
                }
                for (int n = part.from; n <= part.to; n++) {
                    if (job.read[n - 1] == null) {
                        job.read[n - 1] = new PdfClean.Page(n, null, false, true);
                        ok = false;
                    }
                }
                part.status = ok ? "done" : "failed";
                if (!ok) {
                    failed.add(new int[] {part.from, part.to});
                }
                job.done = part.to;
            }
        }
        ObjectNode result = null;
        boolean anyRead = false;
        for (PdfClean.Page p : job.read) {
            anyRead |= !p.failed();
        }
        if (anyRead) {
            try {
                result = PdfClean.result(List.of(job.read), job.outline, job.labels, job.title, failed);
            } catch (RuntimeException e) {
                Log.error("/api/pdf", e);
            }
        }
        synchronized (job) {
            if (job.stopped()) {
                return;
            }
            job.result = result;
            job.status = result == null ? "failed" : "done";
            job.finishedAt = System.currentTimeMillis();
        }
    }

    /**
     * Runs the worker and returns its output lines, or null when it broke the time limit, crashed,
     * or was stopped. The output goes to a file first, so a chatty PDF can never fill a pipe.
     */
    List<JsonNode> run(Job job, Duration limit, String... args) {
        Path out = dir.resolve((job == null ? "info" : job.id) + "-" + Ids.random(6) + ".out");
        List<String> cmd = new ArrayList<>();
        cmd.add(Path.of(System.getProperty("java.home"), "bin", "java").toString());
        cmd.addAll(List.of("-Xmx768m", "-XX:+UseSerialGC", "-XX:TieredStopAtLevel=1", "-Djava.awt.headless=true",
                "-Dfile.encoding=UTF-8", "-Djava.io.tmpdir=" + dir, "-Dpdfbox.fontcache=" + fontCache,
                "-Dorg.apache.commons.logging.Log=org.apache.commons.logging.impl.NoOpLog"));
        cmd.addAll(settings.workerOptions());
        cmd.addAll(List.of("-cp", System.getProperty("java.class.path"), PdfWorker.class.getName()));
        cmd.addAll(List.of(args));
        Process p = null;
        try {
            Files.createDirectories(fontCache);
            p = new ProcessBuilder(cmd).redirectOutput(out.toFile()).redirectError(ProcessBuilder.Redirect.DISCARD)
                    .redirectInput(ProcessBuilder.Redirect.from(new java.io.File("/dev/null"))).start();
            if (job != null) {
                synchronized (job) {
                    if (job.stopped()) {
                        p.destroyForcibly();
                        return null;
                    }
                    job.process = p;
                }
            }
            if (!p.waitFor(limit.toMillis(), TimeUnit.MILLISECONDS)) {
                p.destroyForcibly();
                p.waitFor(5, TimeUnit.SECONDS);
                return null;
            }
            if (p.exitValue() != 0) {
                return null;
            }
            List<JsonNode> lines = new ArrayList<>();
            for (String l : Files.readAllLines(out, StandardCharsets.UTF_8)) {
                if (!l.isBlank()) {
                    lines.add(Json.MAPPER.readTree(l));
                }
            }
            return lines;
        } catch (IOException e) {
            return null;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return null;
        } finally {
            if (p != null && p.isAlive()) {
                p.destroyForcibly();
            }
            if (job != null) {
                synchronized (job) {
                    job.process = null;
                }
            }
            try {
                Files.deleteIfExists(out);
            } catch (IOException ignored) {
                // tmp/ is emptied at the next start anyway
            }
        }
    }

    // ---------- asking about a job ----------

    private Job job(String id) {
        forgetOld();
        Job job = jobs.get(Ids.check(id));
        if (job == null) {
            throw ApiException.notFound("This PDF job has ended. Add the file again.");
        }
        return job;
    }

    /** GET /api/pdf/{job}. */
    public ObjectNode progress(String id) {
        Job job = job(id);
        synchronized (job) {
            ObjectNode out = Json.MAPPER.createObjectNode();
            out.put("job", job.id);
            out.put("status", job.status);
            out.put("pages", job.pages);
            out.put("done", job.done);
            ArrayNode parts = out.putArray("parts");
            for (Part p : job.parts) {
                parts.addObject().put("from", p.from).put("to", p.to).put("status", p.status);
            }
            return out;
        }
    }

    /** GET /api/pdf/{job}/result: only when it is done. */
    public ObjectNode result(String id) {
        Job job = job(id);
        synchronized (job) {
            if (!job.status.equals("done")) {
                throw ApiException.conflict("This PDF is not read yet (" + job.status + ").");
            }
            return job.result;
        }
    }

    /** POST /api/pdf/{job}/images: at most 8 pages as JPEG data URLs (NOTE-04, NOTE-19). */
    public ObjectNode images(String id, JsonNode pages) {
        Job job = job(id);
        if (pages == null || !pages.isArray() || pages.isEmpty() || pages.size() > 8) {
            throw ApiException.badRequest("Send 1 to 8 page numbers.");
        }
        List<String> args = new ArrayList<>(List.of("images", job.file.toString()));
        for (JsonNode n : pages) {
            if (!n.canConvertToInt() || !n.isIntegralNumber() || n.asInt() < 1 || n.asInt() > job.pages) {
                throw ApiException.badRequest("Page numbers go from 1 to " + job.pages + ".");
            }
            args.add(String.valueOf(n.asInt()));
        }
        synchronized (job) {
            if (!job.status.equals("done")) {
                throw ApiException.conflict("This PDF is still being read.");
            }
        }
        List<JsonNode> lines = run(null, settings.imagesLimit(), args.toArray(String[]::new));
        ObjectNode out = Json.MAPPER.createObjectNode();
        ArrayNode list = out.putArray("images");
        if (lines != null) {
            for (JsonNode l : lines) {
                if (l.has("page") && l.path("jpeg").isTextual()) {
                    list.addObject().put("page", l.path("page").asInt()).put("dataUrl", "data:image/jpeg;base64," + l.path("jpeg").asText());
                }
            }
        }
        return out;
    }

    /** DELETE /api/pdf/{job}: stops reading and deletes the file. Nothing to do for an unknown job. */
    public void delete(String id) {
        Job job = jobs.remove(Ids.check(id));
        if (job == null) {
            return;
        }
        Process p;
        synchronized (job) {
            if (!job.status.equals("done") && !job.status.equals("failed")) {
                job.status = "cancelled";
            }
            p = job.process;
        }
        if (p != null) {
            p.destroyForcibly();
        }
        try {
            Files.deleteIfExists(job.file);
        } catch (IOException e) {
            Log.error("/api/pdf", e);
        }
    }

    /** Forgets jobs that finished more than an hour ago, and deletes their files. */
    void forgetOld() {
        long now = System.currentTimeMillis();
        for (Job job : jobs.values()) {
            boolean old;
            synchronized (job) {
                old = job.finishedAt > 0 && now - job.finishedAt > settings.keep().toMillis();
            }
            if (old) {
                delete(job.id);
            }
        }
    }

    /** Stops everything (tests, and when the server stops). */
    public void close() {
        for (String id : List.copyOf(jobs.keySet())) {
            delete(id);
        }
        readers.shutdownNow();
        try {
            SafeFiles.deleteTree(dir);
        } catch (IOException ignored) {
            // emptied at the next start
        }
    }
}
