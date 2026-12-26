package com.rehearse.features.pdf;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;

import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;

/** One uploaded PDF. Its fields change on the reading thread and are read by requests, so access is synchronized. */
final class PdfJob {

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

    PdfJob(String id, Path file, int pages, String title, JsonNode outline, List<String> labels) {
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
}
