package com.rehearse.repository;

import com.rehearse.common.time.TimeSource;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.json.Json;
import com.rehearse.common.validation.Ids;
import com.rehearse.storage.Store;

import java.io.IOException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * The topic list (PROG-02, PROG-03), read once per request: topics/&lt;id&gt;.json.
 *
 * Topics are matched by subject and name without regard to case, so "HashMap internals" is one topic
 * in every interview. A merged topic keeps its file with "mergedInto", so old scores still find their place.
 */
public final class Topics {

    static final String DIR = "topics";

    private final TimeSource time;
    private final Store store;
    private final Map<String, ObjectNode> byId = new LinkedHashMap<>();
    private final Map<String, String> byKey = new HashMap<>();

    public Topics(Store store, TimeSource time) {
        this.store = store;
        this.time = time;
        for (ObjectNode t : store.readAll(DIR)) {
            add(t);
        }
    }

    private void add(ObjectNode t) {
        String id = t.path("id").asText();
        byId.put(id, t);
        String k = key(t.path("subject").asText(), t.path("name").asText());
        String had = byKey.get(k);
        if (had == null || (merged(byId.get(had)) && !merged(t))) {
            byKey.put(k, id);
        }
    }

    static String key(String subject, String name) {
        return subject.trim().toLowerCase(Locale.ROOT) + "\n" + name.trim().toLowerCase(Locale.ROOT);
    }

    public static boolean merged(ObjectNode t) {
        JsonNode m = t.get("mergedInto");
        return m != null && !m.isNull();
    }

    public ObjectNode get(String id) {
        return byId.get(id);
    }

    /** The topic with this subject and name, or null. */
    public ObjectNode find(String subject, String name) {
        String id = byKey.get(key(subject, name));
        return id == null ? null : byId.get(id);
    }

    /** Follows "mergedInto" to the topic that now holds the scores. */
    public String finalId(String id) {
        String cur = id;
        for (int hops = 0; hops < 100 && cur != null; hops++) {
            ObjectNode t = byId.get(cur);
            if (t == null || !merged(t)) {
                return cur;
            }
            cur = t.get("mergedInto").asText();
        }
        return cur;
    }

    public List<ObjectNode> active() {
        List<ObjectNode> out = new ArrayList<>();
        for (ObjectNode t : byId.values()) {
            if (!merged(t)) {
                out.add(t);
            }
        }
        return out;
    }

    /** The topic with this subject and name; made and saved when it is new. Call inside Store.write. */
    public ObjectNode resolve(String subject, String name, ArrayNode sections) throws IOException {
        ObjectNode t = find(subject, name);
        if (t != null) {
            return t;
        }
        t = Json.MAPPER.createObjectNode();
        t.put("id", Ids.newId());
        t.put("name", name.trim());
        t.put("subject", subject.trim());
        t.set("sections", sections == null ? Json.MAPPER.createArrayNode() : sections.deepCopy());
        t.putNull("mergedInto");
        t.put("createdAt", time.now());
        save(t);
        add(t);
        return t;
    }

    public void save(ObjectNode t) throws IOException {
        store.put(DIR + "/" + t.path("id").asText() + ".json", t);
    }

    /** Rebuilds the name index after a rename. */
    void reindex() {
        List<ObjectNode> all = new ArrayList<>(byId.values());
        byId.clear();
        byKey.clear();
        all.forEach(this::add);
    }
}
