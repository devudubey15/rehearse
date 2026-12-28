package com.rehearse.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.error.ApiException;
import com.rehearse.common.json.Json;
import com.rehearse.common.validation.Fields;
import com.rehearse.repository.ProgressRepository;
import com.rehearse.repository.Topics;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

/**
 * The rules of Progress and the topic list (docs/api/05-progress.md). The server keeps the raw scores;
 * the page computes the ratings, labels, charts and "Since last time" from them (draft decision).
 */
public final class ProgressService {

    /** One topic as the page asks for it. */
    public record NewTopic(String subject, String name, ArrayNode sections) {
    }

    private final ProgressRepository repo;

    public ProgressService(ProgressRepository repo) {
        this.repo = repo;
    }

    /** The active topics and every entry, oldest first, with merged topics followed to the one that holds them. */
    public ObjectNode progress() {
        Topics topics = repo.topics();
        ObjectNode out = Json.MAPPER.createObjectNode();
        ArrayNode list = out.putArray("topics");
        topics.active().stream().sorted(byName()).forEach(t -> list.add(Fields.view(t)));
        ArrayNode entries = out.putArray("entries");
        List<ObjectNode> all = new ArrayList<>(repo.entries());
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
        return out;
    }

    private static Comparator<ObjectNode> byName() {
        return Comparator.comparing((ObjectNode t) -> t.path("subject").asText().toLowerCase())
                .thenComparing(t -> t.path("name").asText().toLowerCase());
    }

    /** The active topics grouped by subject, both by name. */
    public ArrayNode subjects() {
        Map<String, ArrayNode> bySubject = new TreeMap<>(String.CASE_INSENSITIVE_ORDER);
        repo.topics().active().stream().sorted(byName()).forEach(t ->
                bySubject.computeIfAbsent(t.path("subject").asText(), k -> Json.MAPPER.createArrayNode())
                        .add(Fields.view(t)));
        ArrayNode subjects = Json.MAPPER.createArrayNode();
        bySubject.forEach((name, list) -> {
            ObjectNode s = subjects.addObject();
            s.put("name", name);
            s.set("topics", list);
        });
        return subjects;
    }

    /** Finds each topic by subject and name, making the new ones (PROG-02). */
    public ArrayNode addTopics(List<NewTopic> list) {
        return repo.write(() -> {
            Topics topics = repo.topics();
            ArrayNode res = Json.MAPPER.createArrayNode();
            for (NewTopic t : list) {
                res.add(Fields.view(topics.resolve(t.subject(), t.name(), t.sections())));
            }
            return res;
        });
    }

    /** Renames a topic or moves it to another subject; a name that is taken asks for a merge (PROG-03). */
    public ObjectNode change(String id, String name, String subject) {
        ObjectNode topic = repo.write(() -> {
            Topics topics = repo.topics();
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
        return Fields.view(topic);
    }

    /** Merges one topic into another: the old one keeps its file with "mergedInto", so its scores move (PROG-03). */
    public ObjectNode merge(String id, String into) {
        if (into.equals(id)) {
            throw ApiException.badRequest("A topic cannot be merged into itself.");
        }
        ObjectNode target = repo.write(() -> {
            Topics topics = repo.topics();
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
        return Fields.view(target);
    }
}
