package com.rehearse.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.rehearse.common.json.Json;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** The text rules of NOTE-22 on made-up pages (no PDF needed). */
class PdfCleanTest {

    static PdfClean.Page page(int n, String... lines) {
        return new PdfClean.Page(n, String.join("\n", lines), false, false);
    }

    static JsonNode clean(List<PdfClean.Page> pages) {
        return PdfClean.result(pages, Json.MAPPER.createArrayNode(), List.of(), "T", List.of());
    }

    /** {@code count} body pages with a running header and footer and varied text. */
    static List<PdfClean.Page> bodyPages(int from, int count) {
        List<PdfClean.Page> out = new ArrayList<>();
        for (int n = from; n < from + count; n++) {
            List<String> l = new ArrayList<>();
            l.add("Core Java · Chapter 2 · " + (n + 100));
            for (int k = 0; k < 6; k++) {
                l.add(TestPdfs.SENTENCES[(n * 3 + k) % TestPdfs.SENTENCES.length]);
            }
            l.add("Page " + n + " of 300");
            out.add(page(n, l.toArray(String[]::new)));
        }
        return out;
    }

    @Test
    void headersFootersAndPageNumbersGo() {
        JsonNode r = clean(bodyPages(1, 20));
        for (JsonNode p : r.path("pages")) {
            String t = p.path("text").asText();
            assertEquals("content", p.path("kind").asText());
            assertFalse(t.contains("Core Java"), t);
            assertFalse(t.contains("of 300"), t);
            assertEquals(6, t.split("\n").length);
        }
        assertEquals(40, r.path("skipped").path("headerFooterLines").asInt());
    }

    @Test
    void aLineOnFewPagesStays() {
        List<PdfClean.Page> pages = bodyPages(1, 12);
        pages.set(5, page(6, "A heading only here", "Some text about Java classes.", "More words."));
        JsonNode r = clean(pages);
        assertTrue(r.path("pages").get(5).path("text").asText().startsWith("A heading only here"));
    }

    @Test
    void blankScannedAndFailedPages() {
        List<PdfClean.Page> pages = new ArrayList<>(bodyPages(1, 6));
        pages.add(new PdfClean.Page(7, "  \n ", false, false));
        pages.add(new PdfClean.Page(8, "", true, false));
        pages.add(new PdfClean.Page(9, null, false, true));
        JsonNode r = PdfClean.result(pages, Json.MAPPER.createArrayNode(), List.of(), "T", List.of(new int[] {9, 9}));
        assertEquals("blank", r.path("pages").get(6).path("kind").asText());
        assertEquals("scanned", r.path("pages").get(7).path("kind").asText());
        assertEquals("failed", r.path("pages").get(8).path("kind").asText());
        assertEquals("[7]", r.path("skipped").path("blankPages").toString());
        assertEquals(9, r.path("skipped").path("failed").get(0).path("from").asInt());
        assertFalse(r.path("scanned").asBoolean());
    }

    @Test
    void mostlyScannedPagesMakeAScannedPdf() {
        List<PdfClean.Page> pages = new ArrayList<>();
        for (int n = 1; n <= 10; n++) {
            pages.add(new PdfClean.Page(n, n == 1 ? "Title page" : "", n > 1, false));
        }
        assertTrue(clean(pages).path("scanned").asBoolean());
    }

    @Test
    void contentsGiveTheOutlineWithAnOffset() {
        List<PdfClean.Page> pages = new ArrayList<>();
        pages.add(page(1, "My Book"));
        pages.add(page(2, "Contents", "1 Basics .......... 1", "1.1 Variables .......... 2", "1.2 Loops .......... 3",
                "2 Objects .......... 5", "Index .......... 8"));
        pages.add(page(3, "1 Basics", "Text about basics of the language."));
        pages.add(page(4, "1.1 Variables", "Variables hold values."));
        pages.add(page(5, "1.2 Loops", "Loops repeat work."));
        pages.add(page(6, "Still loops", "More about loops here."));
        pages.add(page(7, "2 Objects", "Objects hold state."));
        pages.add(page(8, "More objects", "Objects and classes."));
        pages.add(page(9, "Even more", "Words."));
        pages.add(page(10, "Index", "array, 3, 4", "loop, 5"));
        JsonNode r = clean(pages);
        assertEquals("toc", r.path("pages").get(1).path("kind").asText());
        assertEquals("toc", r.path("outlineFrom").asText());
        JsonNode o = r.path("outline");
        assertEquals("1 Basics", o.get(0).path("title").asText());
        assertEquals(3, o.get(0).path("page").asInt(), "printed page 1 is page 3");
        assertEquals(2, o.get(1).path("level").asInt());
        assertEquals(7, o.get(3).path("page").asInt());
        assertEquals("toc", r.path("skipped").path("removed").get(0).path("what").asText());
    }

    @Test
    void pageLabelsMatchPrintedNumbers() {
        List<PdfClean.Page> pages = new ArrayList<>();
        pages.add(page(1, "Contents", "Start here .......... 1", "Next part .......... 2", "Last part .......... 3"));
        pages.add(page(2, "Preface words"));
        pages.add(page(3, "Start here", "a"));
        pages.add(page(4, "Next part", "b"));
        pages.add(page(5, "Last part", "c"));
        JsonNode r = PdfClean.result(pages, Json.MAPPER.createArrayNode(), List.of("i", "ii", "1", "2", "3"), "T",
                List.of());
        assertEquals(3, r.path("outline").get(0).path("page").asInt());
        assertEquals(5, r.path("outline").get(2).path("page").asInt());
    }

    @Test
    void bookmarksComeFirst() {
        ArrayNode bm = Json.MAPPER.createArrayNode();
        bm.addObject().put("title", "Chapter 1").put("page", 2).put("level", 1);
        JsonNode r = PdfClean.result(
                List.of(page(1, "Contents", "Chapter 1 .......... 1", "Chapter 2 .......... 2",
                "Chapter 3 .......... 3"),
                page(2, "Chapter 1", "x")), bm, List.of(), "T", List.of());
        assertEquals("bookmarks", r.path("outlineFrom").asText());
        assertEquals(1, r.path("outline").size());
    }

    @Test
    void frontMatterBeforeTheFirstChapter() {
        List<PdfClean.Page> pages = new ArrayList<>();
        pages.add(page(1, "The Big Book", "By Someone"));
        pages.add(page(2, "Copyright © 2026 Press", "All rights reserved."));
        pages.add(page(3, "To my mother, who taught me to read."));
        pages.add(page(4, "Acknowledgements", "Many people helped with this book over the years."));
        pages.add(page(5, "Chapter 1 Getting started", "Real content starts here."));
        pages.add(page(6, "To be precise, this is content", "and must stay."));
        for (int n = 7; n <= 20; n++) {
            pages.add(page(n, "Words " + TestPdfs.SENTENCES[n], TestPdfs.SENTENCES[n + 1]));
        }
        JsonNode r = clean(pages);
        JsonNode p = r.path("pages");
        assertEquals("content", p.get(0).path("kind").asText(), "a title page is kept: when in doubt, keep");
        assertEquals("copyright", p.get(1).path("why").asText());
        assertEquals("dedication", p.get(2).path("why").asText());
        assertEquals("acknowledgements", p.get(3).path("why").asText());
        assertEquals("content", p.get(4).path("kind").asText());
        assertEquals("content", p.get(5).path("kind").asText(), "after chapter 1, nothing is front matter");
        assertEquals("", p.get(1).path("text").asText(), "removed pages never carry text");
    }

    @Test
    void backMatterAtTheEnd() {
        List<PdfClean.Page> pages = new ArrayList<>();
        for (int n = 1; n <= 30; n++) {
            pages.add(page(n, "Section " + TestPdfs.SENTENCES[n % 40], TestPdfs.SENTENCES[(n + 1) % 40]));
        }
        pages.add(page(31, "Bibliography", "Knuth, The Art of Computer Programming."));
        pages.add(page(32, "Smith, Java in Practice."));
        pages.add(page(33, "Appendix A Tools", "Install the JDK first."));
        List<String> index = new ArrayList<>();
        for (int k = 0; k < 10; k++) {
            index.add("term" + (char) ('a' + k) + ", " + (10 + k) + ", " + (40 + k));
        }
        pages.add(page(34, index.toArray(String[]::new)));
        JsonNode p = clean(pages).path("pages");
        assertEquals("bibliography", p.get(30).path("why").asText());
        assertEquals("bibliography", p.get(31).path("why").asText(), "the run goes on");
        assertEquals("content", p.get(32).path("kind").asText(), "an appendix stops it");
        assertEquals("index", p.get(33).path("why").asText(), "index lines without a heading");
    }

    @Test
    void referencesInTheMiddleStay() {
        List<PdfClean.Page> pages = new ArrayList<>();
        for (int n = 1; n <= 40; n++) {
            pages.add(page(n, n == 10 ? "References" : "Part " + TestPdfs.SENTENCES[n % 40],
                    TestPdfs.SENTENCES[(n + 3) % 40]));
        }
        assertEquals("content", clean(pages).path("pages").get(9).path("kind").asText());
    }

    @Test
    void levelsFromNumbering() {
        assertEquals(1, PdfClean.level("3 Inheritance"));
        assertEquals(2, PdfClean.level("3.2 Overriding"));
        assertEquals(3, PdfClean.level("3.2.1 Rules"));
        assertEquals(1, PdfClean.level("Appendix"));
    }
}
