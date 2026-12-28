package com.rehearse.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.error.ApiException;
import com.rehearse.common.json.Json;
import com.rehearse.common.time.TimeSource;
import com.rehearse.common.validation.Fields;
import com.rehearse.repository.NoteRepository;

import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Map;

import static com.rehearse.repository.NoteRepository.sectionId;

/** Makes a note and its sections from what the page sends (docs/api/01-notes.md, POST /api/notes). */
final class NoteBuilder {

    static final int MAX_SECTIONS = 20_000;
    static final String PDF_ONLY = "Please add your resume as a PDF.";

    private final NoteRepository notes;
    private final TimeSource time;

    NoteBuilder(NoteRepository notes, TimeSource time) {
        this.notes = notes;
        this.time = time;
    }

    /** A note and its files: "note.json" and "sections/0000.json"… */
    record Built(ObjectNode note, Map<String, ObjectNode> files) {
    }

    /**
     * Checks a POST /api/notes body and makes the note's files. {@code old} is the note being replaced
     * (it keeps its id, addedAt, use, issues and the syllabus ticks of sections with the same title).
     */
    Built build(ObjectNode body, String id, ObjectNode old, boolean resume) {
        String name = Fields.str(body, "name", 300, true);
        String type = Fields.oneOf(body, "type", NoteRepository.TYPES, null);
        if (resume && !type.equals("pdf")) {
            throw ApiException.badRequest(PDF_ONLY);
        }
        String source = Fields.str(body, "source", 1000, false);
        String folder = Fields.str(body, "folder", 300, false);
        Long size = Fields.integer(body, "size", 0, Long.MAX_VALUE, false);
        Long pages = Fields.integer(body, "pages", 0, 1_000_000, false);
        boolean readByAI = Fields.bool(body, "readByAI", false);
        ObjectNode skipped = Fields.object(body, "skipped", false);
        boolean use = old != null ? old.path("use").asBoolean(true) : Fields.bool(body, "use", true);
        ArrayNode secs = Fields.array(body, "sections", MAX_SECTIONS, true);
        if (secs.isEmpty()) {
            throw ApiException.badRequest("A note needs at least one section.");
        }

        Map<String, Boolean> oldTicks = new HashMap<>();
        if (old != null) {
            for (ObjectNode s : notes.sections(id)) {
                oldTicks.putIfAbsent(s.path("title").asText(), s.path("use").asBoolean(true));
            }
        }

        Map<String, ObjectNode> files = new LinkedHashMap<>();
        long characters = 0;
        for (int i = 0; i < secs.size(); i++) {
            ObjectNode sec = section(secs.get(i), i, id, oldTicks);
            characters += sec.path("text").asText().length();
            files.put("sections/" + String.format("%04d", i) + ".json", sec);
        }

        long now = time.now();
        ObjectNode note = Json.MAPPER.createObjectNode();
        note.put("id", id);
        note.put("name", name);
        note.put("type", type);
        note.put("source", source == null ? "" : source);
        note.put("folder", folder);
        if (size == null) {
            note.putNull("size");
        } else {
            note.put("size", size);
        }
        if (pages == null) {
            note.putNull("pages");
        } else {
            note.put("pages", pages);
        }
        note.put("readByAI", readByAI);
        note.set("skipped", skipped == null ? Json.MAPPER.nullNode() : skipped);
        note.put("characters", characters);
        note.put("sections", secs.size());
        note.put("use", use);
        note.put("isResume", resume);
        note.set("issues", old != null && old.get("issues") instanceof ArrayNode a ? a : Json.MAPPER.createArrayNode());
        note.put("addedAt", old != null ? old.path("addedAt").asLong(now) : now);
        note.put("updatedAt", now);
        Map<String, ObjectNode> all = new LinkedHashMap<>();
        all.put("note.json", note);
        all.putAll(files);
        return new Built(note, all);
    }

    /** One section of the request, checked, as its file: titles keep their old syllabus tick (NOTE-20). */
    private static ObjectNode section(JsonNode raw, int i, String id, Map<String, Boolean> oldTicks) {
        if (!(raw instanceof ObjectNode s)) {
            throw Fields.bad("sections");
        }
        String title = Fields.str(s, "title", 300, true);
        long level = orElse(Fields.integer(s, "level", 1, 50, false), 1L);
        Long parent = Fields.integer(s, "parent", 0, i - 1L, false);
        JsonNode pg = s.get("pages");
        if (pg != null && !pg.isNull() && !isPageRange(pg)) {
            throw Fields.bad("pages");
        }
        String text = orElse(Fields.str(s, "text", Integer.MAX_VALUE, false), "");

        ObjectNode sec = Json.MAPPER.createObjectNode();
        sec.put("id", sectionId(id, i));
        sec.put("note", id);
        sec.put("order", i);
        if (parent == null) {
            sec.putNull("parent");
        } else {
            sec.put("parent", sectionId(id, parent.intValue()));
        }
        sec.put("level", level);
        sec.put("title", title);
        sec.set("pages", pg == null ? Json.MAPPER.nullNode() : pg.deepCopy());
        sec.put("use", oldTicks.getOrDefault(title, true));
        sec.put("text", text);
        return sec;
    }

    /** [first, last] page numbers. */
    private static boolean isPageRange(JsonNode pg) {
        return pg.isArray() && pg.size() == 2 && pg.get(0).canConvertToInt() && pg.get(1).canConvertToInt();
    }

    private static <T> T orElse(T value, T fallback) {
        return value == null ? fallback : value;
    }
}
