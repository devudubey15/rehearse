package com.rehearse.features.notes;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.json.Json;
import com.rehearse.common.validation.Fields;

import java.util.List;

/** What the page sees of a note and its sections (docs/api/01-notes.md). Never changes anything. */
final class NoteViews {

    private NoteViews() {
    }

    /** The note summary: the note without its issues, plus how many issues are open. */
    static ObjectNode summary(ObjectNode note) {
        ObjectNode s = Fields.view(note, "issues");
        s.put("openIssues", openIssues(note));
        return s;
    }

    /** The whole note, with its issues (an empty list when it has none). */
    static ObjectNode full(ObjectNode note) {
        ObjectNode v = Fields.view(note);
        v.put("openIssues", openIssues(note));
        if (!v.has("issues")) {
            v.putArray("issues");
        }
        return v;
    }

    static int openIssues(ObjectNode note) {
        int open = 0;
        for (JsonNode i : note.path("issues")) {
            if ("open".equals(i.path("status").asText())) {
                open++;
            }
        }
        return open;
    }

    /** The sections of a note in reading order: their size always, their text only when asked. */
    static ObjectNode tree(String noteId, List<ObjectNode> sections, boolean withText) {
        ObjectNode out = Json.MAPPER.createObjectNode();
        out.put("note", noteId);
        ArrayNode list = out.putArray("sections");
        for (ObjectNode s : sections) {
            ObjectNode v = Fields.view(s, "note");
            String text = Fields.text(s, "text");
            if (!withText) {
                v.remove("text");
            }
            v.put("characters", text.length());
            list.add(v);
        }
        return out;
    }

    /** One section for GET /api/sections: with its note's name. */
    static ObjectNode section(ObjectNode s, String noteName) {
        ObjectNode v = Json.MAPPER.createObjectNode();
        v.put("id", s.path("id").asText());
        v.put("note", s.path("note").asText());
        v.put("noteName", noteName);
        for (String f : List.of("order", "parent", "level", "title", "pages", "use", "text")) {
            v.set(f, s.get(f));
        }
        return v;
    }
}
