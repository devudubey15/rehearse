package com.rehearse.features.pdf.worker;

import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.json.Json;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.cos.COSName;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDResources;
import org.apache.pdfbox.pdmodel.common.PDPageLabels;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.pdmodel.encryption.InvalidPasswordException;
import org.apache.pdfbox.pdmodel.graphics.PDXObject;
import org.apache.pdfbox.pdmodel.graphics.form.PDFormXObject;
import org.apache.pdfbox.pdmodel.interactive.documentnavigation.outline.PDDocumentOutline;
import org.apache.pdfbox.pdmodel.interactive.documentnavigation.outline.PDOutlineItem;
import org.apache.pdfbox.pdmodel.interactive.documentnavigation.outline.PDOutlineNode;
import org.apache.pdfbox.rendering.ImageType;
import org.apache.pdfbox.rendering.PDFRenderer;
import org.apache.pdfbox.text.PDFTextStripper;

import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageWriteParam;
import javax.imageio.ImageWriter;
import javax.imageio.stream.MemoryCacheImageOutputStream;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.util.Base64;

/**
 * The only place where PDFBox runs. It is started as a separate Java process by {@link PdfJobs}, so a
 * broken or huge PDF can never hang or crash the server (REL-10): the server gives each run a time
 * and memory limit, and kills it when the time is up.
 *
 * <pre>
 *   info   FILE              → {"pages", "title", "outline", "labels"} or {"error": "locked" | "unreadable"}
 *   text   FILE FROM TO      → one line per page: {"n", "text", "image"} or {"n", "failed": true}
 *   images FILE PAGE...      → one line per page: {"page", "jpeg": base64}
 * </pre>
 *
 * Every answer is JSON, one object per line, on standard output.
 */
public final class PdfWorker {

    /** Each page image has about this many pixels (like today's page), at most 3× scale. */
    static final double IMAGE_PIXELS = 1_150_000;
    static final float JPEG_QUALITY = 0.85f;

    private PdfWorker() {
    }

    public static void main(String[] args) throws Exception {
        PrintStream out = new PrintStream(System.out, false, StandardCharsets.UTF_8);
        if (args.length < 2) {
            System.exit(2);
        }
        File file = new File(args[1]);
        PDDocument doc;
        try {
            doc = Loader.loadPDF(file);
        } catch (InvalidPasswordException e) {
            print(out, Json.MAPPER.createObjectNode().put("error", "locked"));
            return;
        } catch (IOException | RuntimeException e) {
            print(out, Json.MAPPER.createObjectNode().put("error", "unreadable"));
            return;
        }
        try (doc) {
            switch (args[0]) {
                case "info" -> info(doc, out);
                case "text" -> text(doc, Integer.parseInt(args[2]), Integer.parseInt(args[3]), out);
                case "images" -> {
                    for (int i = 2; i < args.length; i++) {
                        image(doc, Integer.parseInt(args[i]), out);
                    }
                }
                default -> System.exit(2);
            }
        }
        out.flush();
    }

    private static void print(PrintStream out, ObjectNode line) throws IOException {
        out.println(Json.MAPPER.writeValueAsString(line));
        out.flush(); // the server reads each line as soon as it is written
    }

    // ---------- info ----------

    static void info(PDDocument doc, PrintStream out) throws IOException {
        ObjectNode o = Json.MAPPER.createObjectNode();
        int pages = doc.getNumberOfPages();
        o.put("pages", pages);
        String title = doc.getDocumentInformation() == null ? null : doc.getDocumentInformation().getTitle();
        o.put("title", title == null ? "" : clean(title).strip());
        ArrayNode outline = o.putArray("outline");
        try {
            PDDocumentOutline root = doc.getDocumentCatalog().getDocumentOutline();
            if (root != null) {
                walk(doc, root, 1, outline, new int[] {0});
            }
        } catch (IOException | RuntimeException e) {
            outline.removeAll(); // broken bookmarks: the page builds the tree another way
        }
        ArrayNode labels = o.putArray("labels");
        try {
            PDPageLabels pl = doc.getDocumentCatalog().getPageLabels();
            if (pl != null) {
                for (String l : pl.getLabelsByPageIndices()) {
                    labels.add(l == null ? "" : l);
                }
            }
        } catch (IOException | RuntimeException e) {
            labels.removeAll();
        }
        print(out, o);
    }

    /** Bookmarks in order, with their depth. At most 5,000, and 8 levels deep, against loops. */
    private static void walk(PDDocument doc, PDOutlineNode node, int level, ArrayNode out, int[] count) throws IOException {
        if (level > 8) {
            return;
        }
        for (PDOutlineItem item : node.children()) {
            if (++count[0] > 5000) {
                return;
            }
            String title = item.getTitle() == null ? "" : clean(item.getTitle()).strip();
            PDPage page = item.findDestinationPage(doc);
            int index = page == null ? -1 : doc.getPages().indexOf(page);
            if (!title.isEmpty() && index >= 0) {
                out.addObject().put("title", title).put("page", index + 1).put("level", level);
            }
            walk(doc, item, level + 1, out, count);
        }
    }

    // ---------- text ----------

    static void text(PDDocument doc, int from, int to, PrintStream out) throws IOException {
        PDFTextStripper stripper = new PDFTextStripper();
        stripper.setLineSeparator("\n");
        int last = Math.min(to, doc.getNumberOfPages());
        for (int n = from; n <= last; n++) {
            testPause(n);
            ObjectNode line = Json.MAPPER.createObjectNode().put("n", n);
            try {
                stripper.setStartPage(n);
                stripper.setEndPage(n);
                line.put("text", clean(stripper.getText(doc)));
                line.put("image", hasImage(doc.getPage(n - 1).getResources(), 0));
            } catch (IOException | RuntimeException e) {
                line.removeAll();
                line.put("n", n).put("failed", true);
            }
            print(out, line);
        }
    }

    /** True when the page draws a picture (a scanned page is one big picture). Looks 3 levels into forms. */
    static boolean hasImage(PDResources res, int depth) throws IOException {
        if (res == null || depth > 3) {
            return false;
        }
        for (COSName name : res.getXObjectNames()) {
            if (res.isImageXObject(name)) {
                return true;
            }
            PDXObject x = res.getXObject(name);
            if (x instanceof PDFormXObject form && hasImage(form.getResources(), depth + 1)) {
                return true;
            }
        }
        return false;
    }

    /** Only for tests of the time limit: -Drehearse.pdf.testPausePage=N makes page N take 30 seconds. */
    private static void testPause(int n) {
        if (Integer.getInteger("rehearse.pdf.testPausePage", -1) == n) {
            try {
                Thread.sleep(30_000);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        }
    }

    // ---------- images ----------

    static void image(PDDocument doc, int n, PrintStream out) throws IOException {
        if (n < 1 || n > doc.getNumberOfPages()) {
            return;
        }
        try {
            PDRectangle box = doc.getPage(n - 1).getCropBox();
            double area = Math.max(1, box.getWidth() * box.getHeight());
            float scale = (float) Math.min(3, Math.sqrt(IMAGE_PIXELS / area));
            BufferedImage img = new PDFRenderer(doc).renderImage(n - 1, scale, ImageType.RGB);
            ObjectNode line = Json.MAPPER.createObjectNode().put("page", n);
            line.put("jpeg", Base64.getEncoder().encodeToString(jpeg(img)));
            print(out, line);
        } catch (IOException | RuntimeException e) {
            // a page that cannot be drawn is left out
        }
    }

    static byte[] jpeg(BufferedImage img) throws IOException {
        ImageWriter writer = ImageIO.getImageWritersByFormatName("jpeg").next();
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        try (MemoryCacheImageOutputStream ios = new MemoryCacheImageOutputStream(bytes)) {
            writer.setOutput(ios);
            ImageWriteParam p = writer.getDefaultWriteParam();
            p.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
            p.setCompressionQuality(JPEG_QUALITY);
            writer.write(null, new IIOImage(img, null, null), p);
        } finally {
            writer.dispose();
        }
        return bytes.toByteArray();
    }

    /** Drops control characters other than line breaks and tabs (a PDF can hold anything). */
    static String clean(String s) {
        StringBuilder sb = new StringBuilder(s.length());
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '\n' || c == '\t' || c >= 0x20 && c != 0x7f && c != '\uFFFE' && c != '\uFFFF') {
                sb.append(c);
            }
        }
        return sb.toString();
    }
}
