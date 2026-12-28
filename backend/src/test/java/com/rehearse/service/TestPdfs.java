package com.rehearse.service;

import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.common.PDPageLabelRange;
import org.apache.pdfbox.pdmodel.common.PDPageLabels;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.pdmodel.encryption.AccessPermission;
import org.apache.pdfbox.pdmodel.encryption.StandardProtectionPolicy;
import org.apache.pdfbox.pdmodel.font.PDType1Font;
import org.apache.pdfbox.pdmodel.font.Standard14Fonts;
import org.apache.pdfbox.pdmodel.graphics.image.LosslessFactory;
import org.apache.pdfbox.pdmodel.graphics.image.PDImageXObject;
import org.apache.pdfbox.pdmodel.interactive.documentnavigation.destination.PDPageFitDestination;
import org.apache.pdfbox.pdmodel.interactive.documentnavigation.outline.PDDocumentOutline;
import org.apache.pdfbox.pdmodel.interactive.documentnavigation.outline.PDOutlineItem;

import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;

/** Makes small PDF files for the tests with PDFBox itself (no PDFs are stored in the project). */
public final class TestPdfs {

    private TestPdfs() {
    }

    static {
        // PDFBox writes its list of the computer's fonts to ~/.pdfbox.cache unless this folder exists,
        // so point it at a folder of the build (mvn sets the property) or of the temp folder.
        String dir = System.getProperty("pdfbox.fontcache");
        Path cache = dir != null ? Path.of(dir) : Path.of(System.getProperty("java.io.tmpdir"), "rehearse-test-pdfbox");
        try {
            Files.createDirectories(cache);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
        System.setProperty("pdfbox.fontcache", cache.toString());
    }

    static final String[] SENTENCES = {
        "Java runs on a virtual machine that hides the operating system.",
                "A class groups fields and the methods that use them.",
        "Objects are created with the new keyword and live on the heap.",
        "Interfaces describe what a type can do, not how.",
        "Inheritance lets a class reuse and extend another class.",
        "Polymorphism picks the method of the real object at run time.",
        "Encapsulation keeps the fields private behind small methods.",
        "The garbage collector frees objects nobody points at.",
        "Exceptions carry errors up the call stack until caught.",
        "Generics let a list hold one type and check it early.",
        "A HashMap finds a value by its key in constant time.", "Threads run code side by side inside one program.",
        "Records are short classes that only carry data.", "Streams turn loops over lists into small steps.",
        "Lambdas are short functions passed as values.", "The final keyword stops a variable from changing.",
        "Static members belong to the class, not to an object.", "Packages group classes and avoid clashing names.",
        "Strings cannot change once they are made.", "An array has a fixed length chosen when it is made.",
        "Abstract classes can hold code and still leave gaps.", "Overloading means one name with different parameters.",
        "Overriding means a subclass replaces a method.", "The equals method compares what objects hold.",
        "A constructor sets up a new object before use.", "Access modifiers decide who can see a member.",
        "Autoboxing turns int into Integer when needed.", "Switch can match strings and enum values.",
        "A try block with resources closes files by itself.", "Annotations add notes the compiler can read.",
        "Enums list a fixed set of named values.", "Immutable objects are safe to share between threads.",
        "The JIT compiler turns hot code into machine code.", "Synchronized blocks let one thread in at a time.",
        "Optional says a value may be missing.", "The var keyword lets the compiler find the type.",
        "Text blocks keep long strings readable.", "Sealed classes list who may extend them.",
        "Modules decide which packages others can use.", "Javadoc comments become the reference pages.",
    };

    static void write(PDDocument doc, PDPage page, List<String> lines) throws IOException {
        PDType1Font font = new PDType1Font(Standard14Fonts.FontName.HELVETICA);
        try (PDPageContentStream cs = new PDPageContentStream(doc, page)) {
            cs.beginText();
            cs.setFont(font, 11);
            cs.newLineAtOffset(60, 780);
            for (String l : lines) {
                cs.showText(l);
                cs.newLineAtOffset(0, -18);
            }
            cs.endText();
        }
    }

    static void picture(PDDocument doc, PDPage page) throws IOException {
        BufferedImage img = new BufferedImage(200, 300, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = img.createGraphics();
        g.setColor(Color.WHITE);
        g.fillRect(0, 0, 200, 300);
        g.setColor(Color.BLACK);
        g.drawString("scanned text", 20, 40);
        g.dispose();
        PDImageXObject x = LosslessFactory.createFromImage(doc, img);
        try (PDPageContentStream cs = new PDPageContentStream(doc, page)) {
            cs.drawImage(x, 60, 100, 400, 600);
        }
    }

    /**
     * A 120-page book without bookmarks: title (1), copyright (2), contents (3), chapters from page 4
     * (printed page 1), a blank page (60), a scanned page (61), and the index (117–120). Every text
     * page has the header "Sample Java Book" and its printed page number at the bottom.
     */
    public static Path book(Path file) throws IOException {
        try (PDDocument doc = new PDDocument()) {
            for (int n = 1; n <= 120; n++) {
                PDPage page = new PDPage(PDRectangle.A4);
                doc.addPage(page);
                int printed = n - 3;
                List<String> lines = new ArrayList<>();
                if (n == 1) {
                    lines.addAll(List.of("Sample Java Book", "A Test Author"));
                } else if (n == 2) {
                    lines.addAll(
                            List.of("Copyright 2026 Test Press", "All rights reserved.", "ISBN 978-0-00-000000-0"));
                } else if (n == 3) {
                    lines.addAll(List.of("Contents", "1 Introduction to Java .......... 1", "1.1 History .......... 2",
                            "2 Classes and Objects .......... 20", "3 Inheritance .......... 50",
                            "Index .......... 114"));
                } else if (n == 60) {
                    continue; // blank
                } else if (n == 61) {
                    picture(doc, page);
                    continue;
                } else if (n >= 117) {
                    lines.add("Sample Java Book");
                    if (n == 117) {
                        lines.add("Index");
                    }
                    String[] words = {"abstract class", "array", "boxing", "class", "constructor", "enum", "equals",
                            "final",
                        "generics", "hashmap", "interface", "lambda"};
                    for (int k = 0; k < words.length; k++) {
                        lines.add(words[k] + ", " + (n + k) + ", " + (2 * n + k));
                    }
                    lines.add(String.valueOf(printed));
                } else {
                    lines.add("Sample Java Book");
                    switch (printed) {
                        case 1 -> lines.add("1 Introduction to Java");
                        case 2 -> lines.add("1.1 History");
                        case 20 -> lines.add("2 Classes and Objects");
                        case 50 -> lines.add("3 Inheritance");
                        default -> {
                        }
                    }
                    for (int k = 0; k < 8; k++) {
                        lines.add(SENTENCES[(n * 3 + k) % SENTENCES.length]);
                    }
                    lines.add(String.valueOf(printed));
                }
                write(doc, page, lines);
            }
            PDPageLabels labels = new PDPageLabels(doc);
            PDPageLabelRange roman = new PDPageLabelRange();
            roman.setStyle(PDPageLabelRange.STYLE_ROMAN_LOWER);
            labels.setLabelItem(0, roman);
            PDPageLabelRange decimal = new PDPageLabelRange();
            decimal.setStyle(PDPageLabelRange.STYLE_DECIMAL);
            labels.setLabelItem(3, decimal);
            doc.getDocumentCatalog().setPageLabels(labels);
            doc.getDocumentInformation().setTitle("Sample Java Book");
            doc.save(file.toFile());
        }
        return file;
    }

    /** 5 pages with bookmarks: "Chapter 1" on page 2 with "Section 1.1" on page 3, "Chapter 2" on page 4. */
    public static Path withBookmarks(Path file) throws IOException {
        try (PDDocument doc = new PDDocument()) {
            for (int n = 1; n <= 5; n++) {
                PDPage page = new PDPage(PDRectangle.A4);
                doc.addPage(page);
                write(doc, page, List.of("Page " + n + " words", SENTENCES[n]));
            }
            PDDocumentOutline outline = new PDDocumentOutline();
            doc.getDocumentCatalog().setDocumentOutline(outline);
            PDOutlineItem ch1 = item(doc, "Chapter 1", 1);
            ch1.addLast(item(doc, "Section 1.1", 2));
            outline.addLast(ch1);
            outline.addLast(item(doc, "Chapter 2", 3));
            doc.save(file.toFile());
        }
        return file;
    }

    private static PDOutlineItem item(PDDocument doc, String title, int index) {
        PDOutlineItem item = new PDOutlineItem();
        item.setTitle(title);
        PDPageFitDestination dest = new PDPageFitDestination();
        dest.setPage(doc.getPage(index));
        item.setDestination(dest);
        return item;
    }

    /** A PDF that needs the password "user" to open. */
    public static Path locked(Path file) throws IOException {
        try (PDDocument doc = new PDDocument()) {
            PDPage page = new PDPage();
            doc.addPage(page);
            write(doc, page, List.of("Secret"));
            StandardProtectionPolicy p = new StandardProtectionPolicy("owner", "user", new AccessPermission());
            p.setEncryptionKeyLength(128);
            doc.protect(p);
            doc.save(file.toFile());
        }
        return file;
    }

    /** {@code n} blank pages. */
    public static Path blankPages(Path file, int n) throws IOException {
        try (PDDocument doc = new PDDocument()) {
            for (int i = 0; i < n; i++) {
                doc.addPage(new PDPage());
            }
            doc.save(file.toFile());
        }
        return file;
    }

    /** {@code n} pages, each with one line of text. */
    public static Path simple(Path file, int n) throws IOException {
        try (PDDocument doc = new PDDocument()) {
            for (int i = 1; i <= n; i++) {
                PDPage page = new PDPage();
                doc.addPage(page);
                write(doc, page, List.of(SENTENCES[i % SENTENCES.length]));
            }
            doc.save(file.toFile());
        }
        return file;
    }
}
