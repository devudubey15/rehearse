package com.rehearse.interview;

import com.rehearse.api.Activity;
import com.rehearse.api.App;
import com.rehearse.api.Fields;
import com.rehearse.reports.ScorecardsApi;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.ApiException;
import com.rehearse.Json;
import com.rehearse.http.Req;
import com.rehearse.http.Res;
import com.rehearse.http.Router;
import com.rehearse.store.Ids;
import com.rehearse.store.Store;

import java.io.IOException;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * The ongoing interview, saved in small pieces so it survives a crash (docs/api/02-interview.md).
 *
 * On disk: interview/interview.json (the state), interview/turns/00012.json (one per turn),
 * interview/editor.json, interview/parts/&lt;key&gt;.json. The server reads only id, status and n;
 * everything else is the page's own data, kept as it was sent.
 */
public final class InterviewApi {

    public static final String DIR = "interview";
    public static final String STATE = "interview/interview.json";
    static final Set<String> STATUSES = Set.of("planning", "live", "paused", "reporting");
    static final int MAX_TEXT = 200_000;

    private final App app;
    private final Store store;

    public InterviewApi(App app) {
        this.app = app;
        this.store = app.store;
    }

    public void register(Router r) {
        r.get("/api/interview", this::get);
        r.put("/api/interview", this::save);
        r.put("/api/interview/turns/{n}", this::turn);
        r.put("/api/interview/editor", this::editor);
        r.put("/api/interview/parts/{key}", this::part);
        r.delete("/api/interview", this::discard);
    }

    private Res get(Req req) {
        ObjectNode state = store.read(STATE);
        if (state == null) {
            return Res.empty();
        }
        String id = state.path("id").asText();
        if (Ids.valid(id) && store.exists(ScorecardsApi.scorecardFile(id))) {
            // A crash came between saving the scorecard and removing the interview: it is finished.
            if (!store.readOnly()) {
                store.writeVoid(() -> {
                    ObjectNode again = store.read(STATE);
                    if (again != null && id.equals(again.path("id").asText())) {
                        store.remove(DIR);
                    }
                });
            }
            return Res.empty();
        }
        ObjectNode out = Fields.view(state);
        ArrayNode turns = out.putArray("turns");
        List<ObjectNode> list = store.readAll(DIR + "/turns");
        list.sort(Comparator.comparingInt(t -> t.path("n").asInt()));
        for (ObjectNode t : list) {
            turns.add(Fields.view(t, "interview"));
        }
        ObjectNode editor = store.read(DIR + "/editor.json");
        out.set("editor", editor == null ? Json.MAPPER.nullNode() : Fields.view(editor, "interview"));
        ObjectNode parts = out.putObject("parts");
        for (ObjectNode p : store.readAll(DIR + "/parts")) {
            parts.set(p.path("key").asText(), p.get("piece"));
        }
        return Res.ok(out);
    }

    private Res save(Req req) throws IOException {
        ObjectNode body = req.json(4 * Req.ONE_MB);
        String id = Ids.check(Fields.str(body, "id", 128, true));
        Fields.oneOf(body, "status", STATUSES, null);
        for (String f : List.of("turns", "editor", "parts")) {
            if (body.has(f)) {
                throw ApiException.badRequest("Save \"" + f + "\" with its own request.");
            }
        }
        body.put("updatedAt", app.now());
        store.writeVoid(() -> {
            ObjectNode old = store.read(STATE);
            if (old != null && !id.equals(old.path("id").asText())) {
                throw ApiException.conflict("Another interview is unfinished.");
            }
            if (store.exists(ScorecardsApi.scorecardFile(id))) {
                throw ApiException.conflict("This interview is already finished.");
            }
            store.put(STATE, body);
        });
        return Res.empty();
    }

    /** The ongoing interview's id, checked against the "interview" field of a piece (409 when it differs). */
    private void mustBeOngoing(ObjectNode body) {
        String sent = Fields.str(body, "interview", 128, true);
        ObjectNode state = store.read(STATE);
        if (state == null) {
            throw ApiException.notFound("There is no ongoing interview.");
        }
        if (!sent.equals(state.path("id").asText())) {
            throw ApiException.conflict("This belongs to another interview.");
        }
    }

    private Res turn(Req req) throws IOException {
        int n = req.number("n", 99_999);
        ObjectNode body = req.json(256 * 1024);
        Fields.oneOf(body, "who", Set.of("ai", "me"), null);
        if (body.has("via") && !body.get("via").isNull()) {
            Fields.oneOf(body, "via", Set.of("voice", "typed", "skip"), null);
        }
        body.put("n", n);
        store.writeVoid(() -> {
            mustBeOngoing(body);
            store.put(DIR + "/turns/" + String.format("%05d", n) + ".json", body);
        });
        return Res.empty();
    }

    private Res editor(Req req) throws IOException {
        ObjectNode body = req.json(3 * Req.ONE_MB);
        Fields.only(body, "interview", "code", "query", "designNotes");
        ObjectNode doc = Json.MAPPER.createObjectNode();
        doc.put("interview", Fields.str(body, "interview", 128, true));
        for (String f : List.of("code", "query", "designNotes")) {
            doc.put(f, Fields.str(body, f, MAX_TEXT, false));
        }
        doc.put("at", app.now());
        store.writeVoid(() -> {
            mustBeOngoing(doc);
            store.put(DIR + "/editor.json", doc);
        });
        return Res.empty();
    }

    private Res part(Req req) throws IOException {
        String key = req.id("key");
        ObjectNode body = req.json(Req.ONE_MB);
        JsonNode piece = body.get("piece");
        if (piece == null) {
            throw Fields.bad("piece");
        }
        ObjectNode doc = Json.MAPPER.createObjectNode();
        doc.put("interview", Fields.str(body, "interview", 128, true));
        doc.put("key", key);
        doc.set("piece", piece);
        doc.put("at", app.now());
        store.writeVoid(() -> {
            mustBeOngoing(doc);
            store.put(DIR + "/parts/" + key + ".json", doc);
        });
        return Res.empty();
    }

    private Res discard(Req req) {
        boolean practised = "1".equals(req.query("practised"));
        String undo = store.write(() -> {
            ObjectNode state = store.read(STATE);
            if (state == null) {
                if (store.exists(DIR)) {
                    store.remove(DIR); // pieces without a state: nothing the user could get back
                }
                return null;
            }
            if (practised) {
                Activity.ended(store, app.today(), state.path("id").asText());
            }
            return store.trash("interview", state.path("id").asText(), List.of(DIR), List.of());
        });
        return undo == null ? Res.empty() : Res.ok(Map.of("undo", undo));
    }
}
