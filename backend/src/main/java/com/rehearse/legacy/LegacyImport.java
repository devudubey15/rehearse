package com.rehearse.legacy;

import com.rehearse.api.Activity;
import com.rehearse.api.App;
import com.rehearse.interview.InterviewApi;
import com.rehearse.notes.NotesApi;
import com.rehearse.reports.ScorecardsApi;
import com.rehearse.system.SystemApi;
import com.rehearse.progress.Topics;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.ApiException;
import com.rehearse.Json;
import com.rehearse.Log;
import com.rehearse.http.Req;
import com.rehearse.http.Res;
import com.rehearse.store.Ids;
import com.rehearse.store.Migration;
import com.rehearse.store.Store;

import java.io.IOException;
import java.nio.file.DirectoryStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * POST /api/legacy/import: turns today's /api/store data into the new items once
 * (docs/database/03-legacy-store.md, docs/api/14-migration.md).
 *
 * Each new item is written in one step and skipped when its id is already there, so running the
 * import again after a crash finishes the job without adding anything twice. The old folders are
 * removed only at the end, and a copy of everything goes to backups/ first.
 */
public final class LegacyImport {

    /** "Java notes · p.12–14 · first line" → pages 12 to 14. */
    private static final Pattern PAGES = Pattern.compile(" · p\\.(\\d+)(?:[–-](\\d+))?");

    private record Doc(String id, ObjectNode doc) {
    }

    private final App app;
    private final Store store;

    public LegacyImport(App app) {
        this.app = app;
        this.store = app.store;
    }

    public Res run(Req req) {
        ObjectNode counts = store.write(() -> {
            if (!SystemApi.legacyWaiting(store.data())) {
                throw ApiException.conflict("There is no old data to import.");
            }
            try {
                Migration.backup(app.dirs, "v0");
                ObjectNode c = Json.MAPPER.createObjectNode();
                importNotes(c);
                importReports(c);
                importSettings(c);
                importSession(c);
                for (String list : Store.LEGACY_LISTS) {
                    store.remove(list);
                }
                return c;
            } catch (IOException | RuntimeException e) {
                if (e instanceof ApiException a && a.status() == 409) {
                    throw a;
                }
                Log.error("/api/legacy/import", e);
                throw new ApiException(500, "server_error",
                        "The old data could not be imported. It is still there, and a copy is in backups/. Try again later.");
            }
        });
        return Res.ok(counts);
    }

    /** Every doc of an old list, sorted by id. Damaged files are skipped. */
    private List<Doc> legacy(String list) throws IOException {
        List<Doc> out = new ArrayList<>();
        Path dir = store.data().resolve(list);
        if (!Files.isDirectory(dir)) {
            return out;
        }
        try (DirectoryStream<Path> ds = Files.newDirectoryStream(dir, "*.json")) {
            for (Path f : ds) {
                String name = f.getFileName().toString();
                String id = name.substring(0, name.length() - ".json".length());
                if (!Ids.valid(id)) {
                    continue;
                }
                try {
                    if (Json.MAPPER.readTree(Files.readAllBytes(f)) instanceof ObjectNode o) {
                        out.add(new Doc(id, o));
                    }
                } catch (IOException e) {
                    // damaged: left out (it is still in the backup)
                }
            }
        }
        out.sort(Comparator.comparing(Doc::id));
        return out;
    }

    // ---------- notes and chunks ----------

    private void importNotes(ObjectNode counts) throws IOException {
        Map<String, List<ObjectNode>> chunks = new HashMap<>();
        for (Doc c : legacy("chunks")) {
            ObjectNode chunk = c.doc;
            if (!chunk.has("n")) {
                Matcher m = Pattern.compile("-(\\d+)$").matcher(c.id);
                chunk.put("n", m.find() ? Integer.parseInt(m.group(1)) : 0);
            }
            chunks.computeIfAbsent(chunk.path("note").asText(), k -> new ArrayList<>()).add(chunk);
        }
        List<Doc> notes = legacy("notes");
        NotesApi api = new NotesApi(app);
        String resumeId = null;
        if (api.findResume() == null) {
            long newest = Long.MIN_VALUE;
            for (Doc n : notes) {
                if (n.doc.path("resume").asBoolean(false) && "pdf".equals(n.doc.path("kind").asText())
                        && n.doc.path("at").asLong() >= newest) {
                    newest = n.doc.path("at").asLong();
                    resumeId = n.id;
                }
            }
        }
        int imported = 0;
        boolean resume = false;
        for (Doc n : notes) {
            if (store.exists(NotesApi.noteDir(n.id))) {
                continue;
            }
            List<ObjectNode> list = chunks.getOrDefault(n.id, List.of());
            list.sort(Comparator.comparingInt(c -> c.path("n").asInt()));
            String type = n.doc.path("kind").asText("text");
            if (!NotesApi.TYPES.contains(type)) {
                type = "text";
            }
            Map<String, ObjectNode> files = new LinkedHashMap<>();
            long characters = 0;
            Set<Integer> seen = new java.util.HashSet<>();
            for (ObjectNode c : list) {
                int order = c.path("n").asInt();
                if (order < 0 || !seen.add(order)) {
                    continue;
                }
                String title = c.path("title").asText("");
                String text = c.path("text").asText("");
                characters += text.length();
                ObjectNode s = Json.MAPPER.createObjectNode();
                s.put("id", NotesApi.sectionId(n.id, order));
                s.put("note", n.id);
                s.put("order", order);
                s.putNull("parent");
                s.put("level", 1);
                s.put("title", title);
                Matcher m = PAGES.matcher(title);
                if (type.equals("pdf") && m.find()) {
                    ArrayNode pages = s.putArray("pages");
                    pages.add(Integer.parseInt(m.group(1)));
                    pages.add(Integer.parseInt(m.group(2) != null ? m.group(2) : m.group(1)));
                } else {
                    s.putNull("pages");
                }
                s.put("use", true);
                s.put("text", text);
                files.put("sections/" + String.format("%04d", order) + ".json", s);
            }
            long at = n.doc.path("at").asLong(app.now());
            boolean isResume = n.id.equals(resumeId);
            ObjectNode note = Json.MAPPER.createObjectNode();
            note.put("id", n.id);
            note.put("name", n.doc.path("name").asText(""));
            note.put("type", type);
            note.put("source", n.doc.path("name").asText(""));
            note.putNull("folder");
            ScorecardsApi.copy(note, "size", n.doc.get("size"));
            ScorecardsApi.copy(note, "pages", n.doc.get("pages"));
            note.put("readByAI", n.doc.path("ocr").asBoolean(false));
            note.putNull("skipped");
            note.put("characters", characters);
            note.put("sections", files.size());
            note.put("use", n.doc.path("on").asBoolean(true));
            note.put("isResume", isResume);
            note.putArray("issues");
            note.put("addedAt", at);
            note.put("updatedAt", at);
            Map<String, ObjectNode> all = new LinkedHashMap<>();
            all.put("note.json", note);
            all.putAll(files);
            store.putFolder(NotesApi.noteDir(n.id), all);
            if (isResume) {
                resume = true;
            } else {
                imported++;
            }
        }
        counts.put("notes", imported);
        counts.put("resume", resume);
    }

    // ---------- reports ----------

    private void importReports(ObjectNode counts) throws IOException {
        int imported = 0;
        Topics topics = new Topics(app);
        for (Doc d : legacy("reports")) {
            String id = d.id;
            if (store.exists(ScorecardsApi.scorecardFile(id))) {
                continue;
            }
            ObjectNode sc = scorecard(id, d.doc);
            Map<String, ObjectNode> files = new LinkedHashMap<>();
            files.put("scorecard.json", sc);
            files.put("summary.json", ScorecardsApi.summaryOf(sc, null));
            store.putFolder(ScorecardsApi.dir(id), files);
            if (!store.exists(ScorecardsApi.progressFile(id))) {
                store.put(ScorecardsApi.progressFile(id), ScorecardsApi.progressEntry(forProgress(sc), topics, true));
            }
            Activity.interview(store, app.dayOf(sc.path("at").asLong()), id);
            imported++;
        }
        counts.put("scorecards", imported);
    }

    /** A legacy report in the new scorecard shape (docs/database/03-legacy-store.md). */
    static ObjectNode scorecard(String id, ObjectNode r) {
        ObjectNode sc = Json.MAPPER.createObjectNode();
        sc.put("id", id);
        sc.put("at", r.path("at").asLong(0));
        ScorecardsApi.copy(sc, "minutes", r.get("mins"));
        sc.set("settings", r.get("settings") instanceof ObjectNode s ? s.deepCopy() : Json.MAPPER.createObjectNode());
        ScorecardsApi.copy(sc, "interviewer", r.get("interviewer"));
        sc.putArray("ai");
        ObjectNode ev = sc.putObject("evaluation");
        for (String f : List.of("overall", "verdict", "summary", "strengths", "improve", "communication", "topics")) {
            ScorecardsApi.copy(ev, f, r.get(f));
        }
        ArrayNode qs = ev.putArray("questions");
        JsonNode old = r.path("questions");
        for (int i = 0; i < old.size(); i++) {
            ObjectNode q = old.get(i) instanceof ObjectNode o ? o.deepCopy() : Json.MAPPER.createObjectNode();
            q.put("n", i);
            q.put("kind", "question");
            for (String f : List.of("subject", "topic", "sections", "missedPart", "star", "curveball", "notesIssue",
                    "keyPointsUsed", "rechecked")) {
                if (!q.has(f)) {
                    q.putNull(f);
                }
            }
            qs.add(q);
        }
        ScorecardsApi.copy(ev, "nextSteps", r.get("next_steps"));
        sc.putNull("sinceLast");
        ScorecardsApi.copy(sc, "stats", r.get("stats"));
        sc.putNull("focus");
        sc.putArray("problems");
        ArrayNode turns = sc.putArray("turns");
        for (JsonNode t : r.path("turns")) {
            if (t instanceof ObjectNode o) {
                turns.add(turn(o));
            }
        }
        return sc;
    }

    /** Old questions have no topic, so Progress uses the report's topics: 0-10 halved to 0-5, subject "Other". */
    private static ObjectNode forProgress(ObjectNode sc) {
        ObjectNode copy = sc.deepCopy();
        ObjectNode ev = (ObjectNode) copy.get("evaluation");
        ArrayNode qs = ev.putArray("questions");
        int i = 0;
        for (JsonNode t : sc.path("evaluation").path("topics")) {
            String title = t.path("title").asText(t.path("name").asText("")).trim();
            if (title.isEmpty() || !t.path("score").isNumber()) {
                continue;
            }
            ObjectNode q = qs.addObject();
            q.put("n", i++);
            q.put("subject", "Other");
            q.put("topic", title);
            ScorecardsApi.putScore(q, "score", Math.round(t.path("score").asDouble() / 2 * 10) / 10.0);
            q.put("kind", "question");
        }
        return copy;
    }

    /** A turn renamed for the new shape: code → isCode, meta → judgement, secs → seconds. */
    static ObjectNode turn(ObjectNode t) {
        ObjectNode out = Json.MAPPER.createObjectNode();
        t.properties().forEach(e -> {
            String k = switch (e.getKey()) {
                case "code" -> "isCode";
                case "meta" -> "judgement";
                case "secs" -> "seconds";
                default -> e.getKey();
            };
            out.set(k, e.getValue().deepCopy());
        });
        return out;
    }

    // ---------- settings and the ongoing interview ----------

    private void importSettings(ObjectNode counts) throws IOException {
        ObjectNode old = store.read("meta/settings.json");
        boolean done = false;
        if (old != null && !store.exists(SystemApi.SETTINGS)) {
            ObjectNode s = Json.MAPPER.createObjectNode();
            s.put("type", "industry");
            s.setAll(old);
            s.put("type", "industry");
            s.remove("id");
            store.put(SystemApi.SETTINGS, s);
            done = true;
        }
        counts.put("settings", done);
    }

    private void importSession(ObjectNode counts) throws IOException {
        ObjectNode old = store.read("meta/session.json");
        boolean done = false;
        if (old != null && Set.of("planning", "live", "reporting").contains(old.path("status").asText())
                && old.get("plan") instanceof ObjectNode && !store.exists(InterviewApi.DIR)) {
            String id = Ids.newId();
            ObjectNode st = Json.MAPPER.createObjectNode();
            st.put("id", id);
            st.put("startedAt", old.path("at").asLong(app.now()));
            st.put("status", old.path("status").asText());
            ScorecardsApi.copy(st, "settings", old.get("settings"));
            st.set("plan", old.get("plan").deepCopy());
            ObjectNode state = st.putObject("state");
            Set<String> inState = Set.of("phase", "topic", "follow", "nudged", "opening", "qcount", "activeMs", "topicStartMin");
            st.putArray("diary");
            ScorecardsApi.copy(st, "resumeNote", old.get("cv"));
            st.set("sectionRefs", old.get("refs") instanceof ObjectNode r ? r.deepCopy() : Json.MAPPER.createObjectNode());
            st.putNull("coding");
            st.putNull("handsOn");
            st.putNull("sql");
            Set<String> mapped = Set.of("id", "at", "status", "settings", "plan", "cv", "refs", "turns");
            old.properties().forEach(e -> {
                if (inState.contains(e.getKey())) {
                    state.set(e.getKey(), e.getValue().deepCopy());
                } else if (!mapped.contains(e.getKey())) {
                    st.set(e.getKey(), e.getValue().deepCopy()); // focus and anything newer, kept as it is
                }
            });
            st.put("updatedAt", app.now());
            Map<String, ObjectNode> files = new LinkedHashMap<>();
            files.put("interview.json", st);
            JsonNode turns = old.path("turns");
            for (int i = 0; i < turns.size() && i <= 99_999; i++) {
                if (turns.get(i) instanceof ObjectNode t) {
                    ObjectNode nt = turn(t);
                    nt.put("interview", id);
                    nt.put("n", i);
                    files.put("turns/" + String.format("%05d", i) + ".json", nt);
                }
            }
            store.putFolder(InterviewApi.DIR, files);
            done = true;
        }
        counts.put("interview", done);
    }
}
