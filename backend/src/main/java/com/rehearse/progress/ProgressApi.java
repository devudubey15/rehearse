package com.rehearse.progress;

import com.rehearse.api.App;
import com.rehearse.api.Fields;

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
import java.util.TreeMap;

/**
 * Progress data and the topic list (docs/api/05-progress.md). The server keeps the raw scores;
 * the page computes the ratings, labels, charts and "Since last time" from them (draft decision).
 */
public final class ProgressApi {

    private final App app;
    private final Store store;

    public ProgressApi(App app) {
        this.app = app;
        this.store = app.store;
    }

    public void register(Router r) {
        r.get("/api/progress", this::progress);
        r.get("/api/topics", this::topics);
        r.post("/api/topics", this::addTopics);
        r.patch("/api/topics/{id}", this::change);
        r.post("/api/topics/{id}/merge", this::merge);
    }

    private Res progress(Req req) {
        Topics topics = new Topics(app);
        ObjectNode out = Json.MAPPER.createObjectNode();
        ArrayNode list = out.putArray("topics");
        topics.active().stream().sorted(byName()).forEach(t -> list.add(Fields.view(t)));
        ArrayNode entries = out.putArray("entries");
        List<ObjectNode> all = new java.util.ArrayList<>(store.readAll("progress"));
        all.sort(Comparator.comparingLong(e -> e.path("at").asLong()));
        for (ObjectNode e : all) {
            ObjectNode v = Fields.view(e);
            // Entries made before 2026-12-21 have neither (docs/database/01-items.md).
            if (!v.has("habits")) {
                v.putArray("habits");
            }
            if (!v.has("competencies")) {
                v.putArray("competencies");
            }
            for (JsonNode q : v.path("questions")) {
                ObjectNode o = (ObjectNode) q;
                String topic = o.path("topic").asText(null);
                if (topic != null) {
                    String finalId = topics.finalId(topic);
                    o.put("topic", finalId);
                    ObjectNode t = topics.get(finalId);
                    if (t != null) {
                        o.put("subject", t.path("subject").asText());
                    }
                }
                o.remove("topicName");
            }
            entries.add(v);
        }
        return Res.ok(out);
    }

    private static Comparator<ObjectNode> byName() {
        return Comparator.comparing((ObjectNode t) -> t.path("subject").asText().toLowerCase())
                .thenComparing(t -> t.path("name").asText().toLowerCase());
    }

    private Res topics(Req req) {
        Map<String, ArrayNode> bySubject = new TreeMap<>(String.CASE_INSENSITIVE_ORDER);
        new Topics(app).active().stream().sorted(byName()).forEach(t ->
                bySubject.computeIfAbsent(t.path("subject").asText(), k -> Json.MAPPER.createArrayNode()).add(Fields.view(t)));
        ArrayNode subjects = Json.MAPPER.createArrayNode();
        bySubject.forEach((name, list) -> {
            ObjectNode s = subjects.addObject();
            s.put("name", name);
            s.set("topics", list);
        });
        return Res.ok(Map.of("subjects", subjects));
    }

    private Res addTopics(Req req) throws IOException {
        ObjectNode body = req.json(Req.ONE_MB);
        ArrayNode list = Fields.array(body, "topics", 2000, true);
        for (JsonNode t : list) {
            if (!(t instanceof ObjectNode o)) {
                throw Fields.bad("topics");
            }
            requireName(o, "name");
            requireName(o, "subject");
            Fields.texts(o, "sections", 1000, 200);
        }
        ArrayNode out = store.write(() -> {
            Topics topics = new Topics(app);
            ArrayNode res = Json.MAPPER.createArrayNode();
            for (JsonNode t : list) {
                ObjectNode topic = topics.resolve(t.path("subject").asText(), t.path("name").asText(),
                        t.get("sections") instanceof ArrayNode a ? a : null);
                res.add(Fields.view(topic));
            }
            return res;
        });
        return Res.ok(Map.of("topics", out));
    }

    private static String requireName(ObjectNode o, String field) {
        String s = Fields.str(o, field, 200, true);
        if (s.isBlank()) {
            throw Fields.bad(field);
        }
        return s.trim();
    }

    private Res change(Req req) throws IOException {
        String id = req.id("id");
        ObjectNode body = req.json(Req.ONE_MB);
        Fields.only(body, "name", "subject");
        String name = body.has("name") ? requireName(body, "name") : null;
        String subject = body.has("subject") ? requireName(body, "subject") : null;
        ObjectNode topic = store.write(() -> {
            Topics topics = new Topics(app);
            ObjectNode t = topics.get(id);
            if (t == null) {
                throw ApiException.notFound();
            }
            String newName = name != null ? name : t.path("name").asText();
            String newSubject = subject != null ? subject : t.path("subject").asText();
            ObjectNode other = topics.find(newSubject, newName);
            if (other != null && !other.path("id").asText().equals(id) && !Topics.merged(other)) {
                throw ApiException.conflict("A topic with this name already exists. Merge them instead.");
            }
            t.put("name", newName);
            t.put("subject", newSubject);
            topics.save(t);
            return t;
        });
        return Res.ok(Fields.view(topic));
    }

    private Res merge(Req req) throws IOException {
        String id = req.id("id");
        ObjectNode body = req.json(Req.ONE_MB);
        String into = Ids.check(Fields.str(body, "into", 128, true));
        if (into.equals(id)) {
            throw ApiException.badRequest("A topic cannot be merged into itself.");
        }
        ObjectNode target = store.write(() -> {
            Topics topics = new Topics(app);
            ObjectNode from = topics.get(id);
            ObjectNode to = topics.get(into);
            if (from == null || to == null) {
                throw ApiException.notFound();
            }
            if (Topics.merged(to) || Topics.merged(from)) {
                throw ApiException.badRequest("That topic was already merged into another one.");
            }
            from.put("mergedInto", into);
            ArrayNode sections = to.withArray("sections");
            for (JsonNode s : from.path("sections")) {
                boolean known = false;
                for (JsonNode x : sections) {
                    known |= x.asText().equals(s.asText());
                }
                if (!known) {
                    sections.add(s.asText());
                }
            }
            topics.save(from);
            topics.save(to);
            return to;
        });
        return Res.ok(Fields.view(target));
    }
}
