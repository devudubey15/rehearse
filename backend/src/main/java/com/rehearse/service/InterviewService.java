package com.rehearse.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.error.ApiException;
import com.rehearse.common.json.Json;
import com.rehearse.common.time.TimeSource;
import com.rehearse.common.validation.Fields;
import com.rehearse.repository.InterviewRepository;

import java.util.Map;

/**
 * The rules of the ongoing interview (docs/api/02-interview.md): one unfinished interview at a time, every piece
 * belongs to it, one with a scorecard is finished, and discarding it can be undone (REL-06). The server reads only
 * id, status and n; everything else is the page's own data, kept as it was sent.
 */
public final class InterviewService {

    private final InterviewRepository interview;
    private final TimeSource time;

    public InterviewService(InterviewRepository interview, TimeSource time) {
        this.interview = interview;
        this.time = time;
    }

    /** The interview with its turns, editor and parts, or null when there is none. */
    public ObjectNode get() {
        ObjectNode state = interview.state();
        if (state == null) {
            return null;
        }
        String id = state.path("id").asText();
        if (interview.finished(id)) {
            // A crash came between saving the scorecard and removing the interview: it is finished.
            if (!interview.readOnly()) {
                interview.writeVoid(() -> {
                    ObjectNode again = interview.state();
                    if (again != null && id.equals(again.path("id").asText())) {
                        interview.removeAll();
                    }
                });
            }
            return null;
        }
        ObjectNode out = Fields.view(state);
        ArrayNode turns = out.putArray("turns");
        for (ObjectNode t : interview.turns()) {
            turns.add(Fields.view(t, "interview"));
        }
        ObjectNode editor = interview.editor();
        out.set("editor", editor == null ? Json.MAPPER.nullNode() : Fields.view(editor, "interview"));
        ObjectNode parts = out.putObject("parts");
        for (ObjectNode p : interview.parts()) {
            parts.set(p.path("key").asText(), p.get("piece"));
        }
        return out;
    }

    /** Saves the state (its id is checked by the controller). */
    public void save(String id, ObjectNode state) {
        state.put("updatedAt", time.now());
        interview.writeVoid(() -> {
            ObjectNode old = interview.state();
            if (old != null && !id.equals(old.path("id").asText())) {
                throw ApiException.conflict("Another interview is unfinished.");
            }
            if (interview.finished(id)) {
                throw ApiException.conflict("This interview is already finished.");
            }
            interview.putState(state);
        });
    }

    /** The ongoing interview must be the one {@code sentId} names: 404 when there is none, 409 when it differs. */
    private void mustBeOngoing(String sentId) {
        ObjectNode state = interview.state();
        if (state == null) {
            throw ApiException.notFound("There is no ongoing interview.");
        }
        if (!sentId.equals(state.path("id").asText())) {
            throw ApiException.conflict("This belongs to another interview.");
        }
    }

    /** One turn; its "interview" field names the interview it belongs to. */
    public void turn(int n, ObjectNode turn) {
        turn.put("n", n);
        interview.writeVoid(() -> {
            mustBeOngoing(Fields.str(turn, "interview", 128, true));
            interview.putTurn(n, turn);
        });
    }

    /** The coding round's code, the SQL query and the design notes (CODE-08, SD-02). */
    public void editor(String interviewId, Map<String, String> texts) {
        ObjectNode doc = Json.MAPPER.createObjectNode();
        doc.put("interview", interviewId);
        texts.forEach(doc::put);
        doc.put("at", time.now());
        interview.writeVoid(() -> {
            mustBeOngoing(interviewId);
            interview.putEditor(doc);
        });
    }

    /** One piece the page keeps under its own key (a plan, a diary note…). */
    public void part(String interviewId, String key, JsonNode piece) {
        ObjectNode doc = Json.MAPPER.createObjectNode();
        doc.put("interview", interviewId);
        doc.put("key", key);
        doc.set("piece", piece);
        doc.put("at", time.now());
        interview.writeVoid(() -> {
            mustBeOngoing(interviewId);
            interview.putPart(key, doc);
        });
    }

    /**
     * Discards the interview; returns the id for Undo, or null when there was none. {@code practised}: "End without a
     * scorecard" (INT-37), so the day counts as practised.
     */
    public String discard(boolean practised) {
        return interview.write(() -> {
            ObjectNode state = interview.state();
            if (state == null) {
                if (interview.folderLeft()) {
                    interview.removeAll(); // pieces without a state: nothing the user could get back
                }
                return null;
            }
            if (practised) {
                interview.markEnded(time.today(), state.path("id").asText());
            }
            return interview.trash(state.path("id").asText());
        });
    }
}
