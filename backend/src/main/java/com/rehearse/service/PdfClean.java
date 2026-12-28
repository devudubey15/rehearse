package com.rehearse.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.json.Json;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Turns the raw text of each page into the result of GET /api/pdf/{job}/result
 * (docs/api/09-pdf.md, "What is removed, without AI", NOTE-22): it drops page numbers and repeated
 * headers and footers, and marks blank, scanned, table-of-contents, front-matter and back-matter
 * pages, so removed parts never reach the AI. Plain text work: PDFBox never runs here.
 *
 * Every rule is a draft, to be tuned on real PDFs. When in doubt, a page is kept as content.
 */
public final class PdfClean {

    /** One page as the worker read it. {@code text} is null for a page that could not be read. */
    public record Page(int n, String text, boolean image, boolean failed) {
    }

    /** How many neighbouring pages (each side) are compared to find repeated headers and footers. */
    static final int WINDOW = 8;

    private static final Pattern PAGE_NUMBER = Pattern.compile(
            "^(?:page\\s+)?(?:\\d{1,4}|[ivxlcdm]{1,7})(?:\\s*(?:of|/)\\s*\\d{1,4})?$", Pattern.CASE_INSENSITIVE);
    private static final Pattern TOC_LINE = Pattern.compile(
            "^(?<title>.*\\p{L}.*?)(?:\\s*[.·…_]{2,}\\s*|\\s+)(?<page>\\d{1,4}|[ivxlcdm]{1,7})$",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern CONTENTS_HEADING = Pattern.compile("^(?:table of\\s+)?contents$",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern INDEX_LINE = Pattern.compile(
            "^\\p{L}[^,]{0,80},\\s*"
            + "\\d{1,4}(?:\\s*[-–]\\s*\\d{1,4})?(?:\\s*,\\s*\\d{1,4}(?:\\s*[-–]\\s*\\d{1,4})?)*$");
    private static final Pattern CHAPTER_HEADING = Pattern.compile(
            "^(?:chapter|unit|lesson|module|part)\\s+(?:\\d+|one|i)\\b|^1(?:\\.|\\s)\\s*\\p{L}",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern NEW_CHAPTER = Pattern.compile("^(?:chapter|part|appendix)\\b",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern NUMBERED = Pattern.compile("^(\\d+(?:\\.\\d+)*)\\.?\\s+\\p{L}");

    private PdfClean() {
    }

    /**
     * @param outline the PDF's bookmarks ({title, page, level}), possibly empty
     * @param labels  the printed page label of each page (index 0 = page 1), possibly empty
     * @param failed  the page ranges [from, to] whose part could not be read
     */
    public static ObjectNode result(List<Page> pages, JsonNode outline, List<String> labels, String title,
            List<int[]> failed) {
        int total = pages.size();
        List<List<String>> lines = new ArrayList<>();
        for (Page p : pages) {
            lines.add(p.text() == null ? new ArrayList<>() : nonEmptyLines(p.text()));
        }
        int removedLines = dropPageNumbers(lines) + dropRepeated(lines);

        String[] kind = new String[total];
        String[] why = new String[total];
        for (int i = 0; i < total; i++) {
            Page p = pages.get(i);
            if (p.failed() || p.text() == null) {
                kind[i] = "failed";
            } else if (lines.get(i).isEmpty()) {
                kind[i] = p.image() ? "scanned" : "blank";
            } else {
                kind[i] = "content";
            }
        }
        List<Integer> tocPages = markToc(lines, kind);
        ArrayNode outlineOut = Json.MAPPER.createArrayNode();
        String outlineFrom = "none";
        if (outline != null && outline.isArray() && outline.size() > 0) {
            outline.forEach(outlineOut::add);
            outlineFrom = "bookmarks";
        } else {
            ArrayNode fromToc = outlineFromToc(lines, tocPages, labels, total);
            if (fromToc.size() >= 2) {
                outlineOut = fromToc;
                outlineFrom = "toc";
            }
        }
        markFront(lines, kind, why, firstChapter(lines, outlineOut, kind));
        markBack(lines, kind, why);

        // ---- the reply ----
        ObjectNode out = Json.MAPPER.createObjectNode();
        ArrayNode pageList = out.putArray("pages");
        List<Integer> blank = new ArrayList<>();
        int scanned = 0;
        for (int i = 0; i < total; i++) {
            ObjectNode o = pageList.addObject();
            o.put("n", i + 1);
            o.put("text", kind[i].equals("content") ? String.join("\n", lines.get(i)) : "");
            o.put("kind", kind[i]);
            if (why[i] != null) {
                o.put("why", why[i]);
            }
            if (kind[i].equals("blank")) {
                blank.add(i + 1);
            }
            if (kind[i].equals("scanned")) {
                scanned++;
            }
        }
        out.set("outline", outlineOut);
        out.put("outlineFrom", outlineFrom);
        int readable = (int) java.util.stream.IntStream.range(0, total)
                .filter(i -> !kind[i].equals("failed") && !kind[i].equals("blank")).count();
        out.put("scanned", scanned > 0 && scanned * 2 > readable);
        ObjectNode skipped = out.putObject("skipped");
        ArrayNode bl = skipped.putArray("blankPages");
        blank.forEach(bl::add);
        ArrayNode removed = skipped.putArray("removed");
        for (int i = 0; i < total;) {
            String what = kind[i].equals("toc") ? "toc" : kind[i].equals("front")
                    || kind[i].equals("back") ? why[i] : null;
            if (what == null) {
                i++;
                continue;
            }
            int j = i;
            while (j + 1 < total && what.equals(kind[j + 1].equals("toc") ? "toc" : why[j + 1])) {
                j++;
            }
            removed.addObject().put("what", what).put("from", i + 1).put("to", j + 1);
            i = j + 1;
        }
        ArrayNode fl = skipped.putArray("failed");
        for (int[] f : failed) {
            fl.addObject().put("from", f[0]).put("to", f[1]);
        }
        skipped.put("headerFooterLines", removedLines);
        ObjectNode info = out.putObject("info");
        info.put("title", title == null ? "" : title);
        info.put("pages", total);
        return out;
    }

    static List<String> nonEmptyLines(String text) {
        List<String> out = new ArrayList<>();
        for (String l : text.split("\n")) {
            String t = l.strip();
            if (!t.isEmpty()) {
                out.add(t);
            }
        }
        return out;
    }

    // ---------- headers, footers and page numbers ----------

    /** A top or bottom line (3 each) that is only a page number. Returns how many were dropped. */
    static int dropPageNumbers(List<List<String>> lines) {
        int n = 0;
        for (List<String> page : lines) {
            for (int k = 0; k < 3 && !page.isEmpty() && PAGE_NUMBER.matcher(page.get(page.size() - 1)).matches(); k++) {
                page.remove(page.size() - 1);
                n++;
            }
            for (int k = 0; k < 3 && !page.isEmpty() && PAGE_NUMBER.matcher(page.get(0)).matches(); k++) {
                page.remove(0);
                n++;
            }
        }
        return n;
    }

    /** The line with its numbers ignored, for comparing headers like "Chapter 3 · 45" and "Chapter 3 · 46". */
    static String key(String line) {
        return line.toLowerCase(Locale.ROOT).replaceAll("\\d+", "#").replaceAll("\\s+", " ").strip();
    }

    /**
     * Drops a line among the top 3 or bottom 3 of a page that also sits there on at least half of the
     * pages around it (and on at least 3 pages). Returns how many were dropped.
     */
    static int dropRepeated(List<List<String>> lines) {
        int total = lines.size();
        List<Set<String>> edge = new ArrayList<>();
        for (List<String> page : lines) {
            Set<String> s = new HashSet<>();
            for (int k = 0; k < Math.min(3, page.size()); k++) {
                s.add(key(page.get(k)));
                s.add(key(page.get(page.size() - 1 - k)));
            }
            edge.add(s);
        }
        int dropped = 0;
        for (int i = 0; i < total; i++) {
            int from = Math.max(0, i - WINDOW);
            int to = Math.min(total - 1, i + WINDOW);
            int withText = 0;
            Map<String, Integer> seen = new HashMap<>();
            for (int j = from; j <= to; j++) {
                if (!lines.get(j).isEmpty()) {
                    withText++;
                }
                for (String k : edge.get(j)) {
                    seen.merge(k, 1, Integer::sum);
                }
            }
            if (withText < 4) {
                continue; // too few pages around to tell
            }
            int need = Math.max(3, (withText + 1) / 2);
            List<String> page = lines.get(i);
            Set<Integer> drop = new HashSet<>();
            for (int k = 0; k < Math.min(3, page.size()); k++) {
                for (int idx : new int[] {k, page.size() - 1 - k}) {
                    if (seen.getOrDefault(key(page.get(idx)), 0) >= need) {
                        drop.add(idx);
                    }
                }
            }
            List<Integer> order = new ArrayList<>(drop);
            order.sort(java.util.Comparator.reverseOrder());
            for (int idx : order) {
                page.remove(idx);
                dropped++;
            }
        }
        return dropped;
    }

    // ---------- table of contents ----------

    /** Marks contents pages in the first part of the book. Returns their indexes. */
    static List<Integer> markToc(List<List<String>> lines, String[] kind) {
        int total = lines.size();
        int limit = Math.max(30, total / 5);
        List<Integer> toc = new ArrayList<>();
        for (int i = 0; i < Math.min(total, limit); i++) {
            if (!kind[i].equals("content")) {
                continue;
            }
            List<String> page = lines.get(i);
            long matching = page.stream().filter(l -> TOC_LINE.matcher(l).matches()).count();
            boolean heading = CONTENTS_HEADING.matcher(page.get(0)).matches() && matching >= 3;
            boolean mostly = matching >= 5 && matching * 2 >= page.size();
            boolean goesOn = !toc.isEmpty() && toc.get(toc.size() - 1) == i - 1 && matching >= 3
                    && matching * 5 >= page.size() * 2;
            if (heading || mostly || goesOn) {
                kind[i] = "toc";
                toc.add(i);
            }
        }
        return toc;
    }

    /**
     * The outline from the contents pages: each "Title ..... 45" line, with the printed page number
     * matched to a real page by the page labels, or else by the offset that puts most titles at the
     * top of their page. Levels come from numbering ("2.3.1" is level 3).
     */
    static ArrayNode outlineFromToc(List<List<String>> lines, List<Integer> tocPages, List<String> labels, int total) {
        record Entry(String title, String printed) {
        }
        List<Entry> entries = new ArrayList<>();
        for (int i : tocPages) {
            for (String l : lines.get(i)) {
                Matcher m = TOC_LINE.matcher(l);
                if (m.matches()) {
                    String t = m.group("title").replaceAll("[.·…_\\s]+$", "").strip();
                    if (!t.isEmpty() && !CONTENTS_HEADING.matcher(t).matches()) {
                        entries.add(new Entry(t, m.group("page")));
                    }
                }
            }
        }
        ArrayNode out = Json.MAPPER.createArrayNode();
        if (entries.isEmpty()) {
            return out;
        }
        Map<String, Integer> byLabel = new HashMap<>();
        for (int i = 0; i < labels.size(); i++) {
            byLabel.putIfAbsent(labels.get(i).strip().toLowerCase(Locale.ROOT), i + 1);
        }
        int offset = bestOffset(lines, entries.stream().map(e -> new String[] {e.title(), e.printed()}).toList(), total,
                tocPages.isEmpty() ? 0 : tocPages.get(tocPages.size() - 1) + 1);
        for (Entry e : entries) {
            Integer page = byLabel.get(e.printed().toLowerCase(Locale.ROOT));
            if (page == null && e.printed().matches("\\d+")) {
                page = Integer.parseInt(e.printed()) + offset;
            }
            if (page == null || page < 1 || page > total) {
                continue;
            }
            out.addObject().put("title", e.title()).put("page", page).put("level", level(e.title()));
        }
        return out;
    }

    /** The offset (0 to 60) that puts most titles within the first 5 lines of their page. */
    private static int bestOffset(List<List<String>> lines, List<String[]> entries, int total, int afterToc) {
        int best = 0;
        int bestScore = 0;
        for (int d = 0; d <= 60; d++) {
            int score = 0;
            for (String[] e : entries) {
                if (!e[1].matches("\\d+")) {
                    continue;
                }
                int page = Integer.parseInt(e[1]) + d;
                if (page < 1 || page > total || page <= afterToc) {
                    continue;
                }
                String want = norm(e[0]);
                List<String> top = lines.get(page - 1);
                for (int k = 0; k < Math.min(5, top.size()); k++) {
                    String have = norm(top.get(k));
                    if (!want.isEmpty() && (have.contains(want) || want.contains(have) && have.length() >= 6)) {
                        score++;
                        break;
                    }
                }
            }
            if (score > bestScore) {
                bestScore = score;
                best = d;
            }
        }
        return best;
    }

    private static String norm(String s) {
        String t = s.toLowerCase(Locale.ROOT).replaceAll("[^\\p{L}\\p{N} ]", "").replaceAll("\\s+", " ").strip();
        return t.length() > 30 ? t.substring(0, 30) : t;
    }

    static int level(String title) {
        Matcher m = NUMBERED.matcher(title);
        if (m.find()) {
            return Math.min(6, m.group(1).split("\\.").length);
        }
        return 1;
    }

    // ---------- front and back matter ----------

    /** The first real chapter: the first outline entry that is not front matter, or a "Chapter 1" heading. */
    static int firstChapter(List<List<String>> lines, ArrayNode outline, String[] kind) {
        for (JsonNode e : outline) {
            String t = e.path("title").asText("");
            int page = e.path("page").asInt(0);
            if (page >= 1 && page <= lines.size() && frontWhy(List.of(t), true) == null
                    && !CONTENTS_HEADING.matcher(t).matches()) {
                return page - 1;
            }
        }
        int limit = Math.min(lines.size(), Math.max(30, lines.size() / 5));
        for (int i = 0; i < limit; i++) {
            if (kind[i].equals("content") && !lines.get(i).isEmpty()
                    && CHAPTER_HEADING.matcher(lines.get(i).get(0)).find()) {
                return i;
            }
        }
        return Math.min(lines.size(), Math.max(0, Math.min(30, lines.size() * 15 / 100)));
    }

    /** Front matter before the first chapter: copyright, dedication, acknowledgements, about the author. */
    static void markFront(List<List<String>> lines, String[] kind, String[] why, int firstChapter) {
        for (int i = 0; i < firstChapter && i < lines.size(); i++) {
            if (!kind[i].equals("content")) {
                continue;
            }
            String w = frontWhy(lines.get(i), false);
            if (w != null) {
                kind[i] = "front";
                why[i] = w;
            }
        }
    }

    /** Why a page is front matter, or null. {@code titleOnly}: judge an outline title, not a page. */
    static String frontWhy(List<String> page, boolean titleOnly) {
        if (page.isEmpty()) {
            return null;
        }
        String first = page.get(0).toLowerCase(Locale.ROOT);
        String all = String.join(" ", page).toLowerCase(Locale.ROOT);
        if (first.startsWith("acknowledg")) {
            return "acknowledgements";
        }
        if (first.matches("about the authors?\\b.*")) {
            return "about_author";
        }
        if (first.startsWith("dedicat")) {
            return "dedication";
        }
        if (first.equals("copyright")) {
            return "copyright";
        }
        if (titleOnly) {
            return null;
        }
        if (all.contains("all rights reserved") || all.contains("isbn")
                || all.matches(".*(©|\\(c\\)|copyright)\\s*\\d{4}.*")) {
            return "copyright";
        }
        int words = all.split("\\s+").length;
        if (words < 60 && (first.startsWith("to ") || first.startsWith("for ") || first.startsWith("in memory of"))) {
            return "dedication";
        }
        return null;
    }

    /**
     * Back matter in the last quarter: from a page that starts with "Index", "Bibliography",
     * "References", "Glossary" or "About the author" to the end, stopping at a new "Chapter" or
     * "Appendix". Index pages (lines like "polymorphism, 45, 112") are marked even without a heading.
     */
    static void markBack(List<List<String>> lines, String[] kind, String[] why) {
        int total = lines.size();
        int start = total - Math.max(1, total / 4);
        String run = null;
        for (int i = Math.max(0, start); i < total; i++) {
            List<String> page = lines.get(i);
            String heading = page.isEmpty() ? "" : page.get(0).toLowerCase(Locale.ROOT).strip();
            String w = backWhy(heading);
            if (w != null) {
                run = w;
            } else if (NEW_CHAPTER.matcher(heading).find()) {
                run = null;
            }
            String mark = run;
            if (mark == null && looksLikeIndex(page)) {
                mark = "index";
            }
            if (mark != null && (kind[i].equals("content") || kind[i].equals("scanned"))) {
                kind[i] = "back";
                why[i] = mark;
            }
        }
    }

    static String backWhy(String heading) {
        String h = heading.replaceAll("[^a-z ]", "").strip();
        if (h.matches("(?:general |subject |author )?index")) {
            return "index";
        }
        if (h.matches("bibliography|references|works cited|further reading")) {
            return "bibliography";
        }
        if (h.equals("glossary")) {
            return "glossary";
        }
        if (h.matches("about the authors?")) {
            return "about_author";
        }
        return null;
    }

    static boolean looksLikeIndex(List<String> page) {
        long n = page.stream().filter(l -> INDEX_LINE.matcher(l).matches()).count();
        return n >= 8 && n * 2 >= page.size();
    }
}
