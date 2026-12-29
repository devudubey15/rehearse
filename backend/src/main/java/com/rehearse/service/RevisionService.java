package com.rehearse.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.error.ApiException;
import com.rehearse.common.json.Json;
import com.rehearse.common.time.TimeSource;
import com.rehearse.common.validation.Fields;
import com.rehearse.repository.DailyRepository;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Predicate;

import static com.rehearse.common.json.JsonFields.copy;
import static com.rehearse.common.json.JsonFields.putScore;

/**
 * The revision list (DAILY-10, DAILY-15, docs/api/04-daily-practice.md). The step rules are data rules,
 * so they live here: a good answer moves an item to the next step (due again after 3, then 7 days), the
 * third good answer in a row makes it "learned", and a bad answer sends it back to step 0, due the next day.
 */
public final class RevisionService {

    /** A story try without its Action or Result scores at most this (DAILY-15). */
    static final double STORY_CAP = 3;
    /** A question counts as answered well from this AI score (0-5). */
    static final double GOOD_SCORE = 4;

    /** One AI result of a session's check: the item, its try, and what the check found. */
    public record Result(String item, int attempt, double score, JsonNode missing, ArrayNode parts) {
    }

    private final DailyRepository repo;
    private final RevisionItems revisionItems;
    private final TimeSource time;

    public RevisionService(DailyRepository repo, RevisionItems revisionItems, TimeSource time) {
        this.repo = repo;
        this.revisionItems = revisionItems;
        this.time = time;
    }

    // ---------- the rules ----------

    /** An item for a reply. Items saved before stories existed read as {@code "story": false}. */
    static ObjectNode itemView(ObjectNode item) {
        ObjectNode out = Fields.view(item);
        if (!out.has("story")) {
            out.put("story", false);
        }
        return out;
    }

    /**
     * DAILY-15: a story told without its Action or Result never counts as good, so a score above
     * {@link #STORY_CAP} is lowered to it. Only when the check names the parts that came up.
     */
    static void capStory(JsonNode item, ObjectNode result) {
        if (!item.path("story").asBoolean(false) || !(result.get("parts") instanceof ArrayNode parts)) {
            return;
        }
        Set<String> came = new HashSet<>();
        parts.forEach(p -> came.add(p.asText()));
        JsonNode score = result.get("score");
        if ((!came.contains("action") || !came.contains("result")) && score != null && score.isNumber()
                && score.asDouble() > STORY_CAP) {
            putScore(result, "score", STORY_CAP);
        }
    }

    static boolean pending(JsonNode item) {
        return "pending".equals(item.path("status").asText());
    }

    static boolean due(JsonNode item, String today) {
        return pending(item) && item.path("due").asText("9999-12-31").compareTo(today) <= 0;
    }

    static boolean waiting(JsonNode item) {
        if ("removed".equals(item.path("status").asText())) {
            return false;
        }
        for (JsonNode a : item.path("attempts")) {
            if (a.path("result").isNull() || a.path("result").isMissingNode()) {
                return true;
            }
        }
        return false;
    }

    /**
     * The step rules (DAILY-10, DAILY-15). {@code day} is the day of the try: the next due date counts
     * from it, even when the AI check arrives later.
     */
    static void applyResult(ObjectNode item, JsonNode result, String day) {
        JsonNode score = result.get("score");
        if (score == null || !score.isNumber()) {
            return; // nothing to judge by
        }
        boolean good = score.asDouble() >= GOOD_SCORE;
        LocalDate d = LocalDate.parse(day);
        if (good) {
            int step = item.path("step").asInt() + 1;
            if (step >= 3) {
                item.put("step", 3);
                item.put("status", "learned");
            } else {
                item.put("step", step);
                item.put("due", d.plusDays(step == 1 ? 3 : 7).toString());
            }
        } else {
            item.put("step", 0);
            item.put("due", d.plusDays(1).toString());
        }
    }

    // ---------- reading ----------

    private ObjectNode mustItem(String id) {
        ObjectNode item = repo.item(id);
        if (item == null || "removed".equals(item.path("status").asText())) {
            throw ApiException.notFound();
        }
        return item;
    }

    public ObjectNode one(String id) {
        return itemView(mustItem(id));
    }

    /** The items of one view (due, pending, learned, waiting or all); due ones by due date. */
    public ObjectNode list(String view) {
        String today = time.today();
        Predicate<ObjectNode> keep = switch (view) {
            case "due" -> i -> due(i, today);
            case "pending" -> RevisionService::pending;
            case "learned" -> i -> "learned".equals(i.path("status").asText());
            case "waiting" -> RevisionService::waiting;
            case "all" -> i -> !"removed".equals(i.path("status").asText());
            default -> throw ApiException.badRequest("view must be due, pending, learned, waiting or all.");
        };
        List<ObjectNode> items = new ArrayList<>(repo.items().stream().filter(keep).toList());
        Comparator<ObjectNode> order = Comparator.comparingLong(i -> i.path("addedAt").asLong());
        if (view.equals("due")) {
            order = Comparator.comparing((ObjectNode i) -> i.path("due").asText()).thenComparing(order);
        }
        items.sort(order.thenComparing(i -> i.path("id").asText()));
        ArrayNode out = Json.MAPPER.createArrayNode();
        items.forEach(i -> out.add(itemView(i)));
        ObjectNode reply = Json.MAPPER.createObjectNode();
        reply.put("today", today);
        reply.set("items", out);
        return reply;
    }

    /** The counts for Home's revision card. */
    public ObjectNode summary() {
        String today = time.today();
        int dueToday = 0;
        int pendingCount = 0;
        int learned = 0;
        int waitingCount = 0;
        for (ObjectNode i : repo.items()) {
            dueToday += due(i, today) ? 1 : 0;
            pendingCount += pending(i) ? 1 : 0;
            learned += "learned".equals(i.path("status").asText()) ? 1 : 0;
            waitingCount += waiting(i) ? 1 : 0;
        }
        ObjectNode out = Json.MAPPER.createObjectNode();
        out.put("today", today);
        out.put("dueToday", dueToday);
        out.put("pending", pendingCount);
        out.put("learned", learned);
        out.put("waiting", waitingCount);
        return out;
    }

    // ---------- changing the list ----------

    /**
     * The user's own picks from today's scorecard (SCORE-25). No limit of 3; each item is "user". An item
     * already on the list is skipped, and so is a question already pending from another interview; a removed one
     * comes back.
     */
    public Map<String, List<String>> addPicked(String scorecard, ArrayNode items) {
        return repo.write(() -> {
            ObjectNode sc = repo.scorecard(scorecard);
            if (sc == null) {
                throw ApiException.notFound();
            }
            if (!time.dayOf(sc.path("at").asLong()).equals(time.today())) {
                throw new ApiException(409, "not_today", "Questions can be added only on the day of the interview.");
            }
            int count = sc.path("evaluation").path("questions").size();
            for (JsonNode r : items) {
                if (r.path("question").asInt() >= count) {
                    throw Fields.bad("question"); // checked first, so nothing is half added
                }
            }
            List<String> added = new ArrayList<>();
            List<String> skipped = new ArrayList<>();
            for (JsonNode r : items) {
                String id = scorecard + "-q" + r.path("question").asInt();
                ObjectNode old = repo.item(id);
                boolean onList = old != null && !"removed".equals(old.path("status").asText());
                if (onList || old == null && RevisionItems.pendingSame(repo.items(), r.get("text"))) {
                    skipped.add(id);
                    continue;
                }
                repo.putItem(id, revisionItems.create(scorecard, r, "user"));
                added.add(id);
            }
            return Map.of("added", added, "skipped", skipped);
        });
    }

    /** A try in the revision session; it moves the steps only when the item was due. */
    public ObjectNode attempt(String id, String where, String answer, ObjectNode result) {
        ObjectNode item = repo.write(() -> {
            ObjectNode it = repo.item(id);
            if (it == null) {
                throw ApiException.notFound();
            }
            if ("removed".equals(it.path("status").asText())) {
                throw ApiException.conflict("This item was removed from the revision list.");
            }
            String today = time.today();
            ArrayNode attempts = it.withArray("attempts");
            ObjectNode a = attempts.addObject();
            a.put("n", attempts.size() - 1);
            a.put("at", time.now());
            a.put("where", where);
            a.put("answer", answer == null ? "" : answer);
            boolean counts = due(it, today);
            a.put("counts", counts);
            if (result != null) {
                capStory(it, result);
            }
            a.set("result", result == null ? Json.MAPPER.nullNode() : result);
            if (result == null) {
                a.putNull("checkedAt");
            } else {
                a.put("checkedAt", time.now());
                if (counts) {
                    applyResult(it, result, today);
                }
            }
            repo.putItem(id, it);
            repo.markRevision(today);
            return it;
        });
        return itemView(item);
    }

    /** The results of one AI check of the session's tries (DAILY-15); a try checked already is left. */
    public ArrayNode results(List<Result> list) {
        Map<String, ObjectNode> changed = repo.write(() -> {
            Map<String, ObjectNode> done = new LinkedHashMap<>();
            for (Result r : list) {
                String id = r.item();
                ObjectNode it = done.containsKey(id) ? done.get(id) : repo.item(id);
                if (it == null || "removed".equals(it.path("status").asText())) {
                    continue;
                }
                JsonNode a = it.path("attempts").get(r.attempt());
                if (!(a instanceof ObjectNode at)
                        || !(at.path("result").isNull() || at.path("result").isMissingNode())) {
                    continue; // no such try, or checked already
                }
                ObjectNode result = Json.MAPPER.createObjectNode();
                putScore(result, "score", r.score());
                copy(result, "missing", r.missing());
                if (r.parts() != null) {
                    result.set("parts", r.parts());
                }
                capStory(it, result);
                at.set("result", result);
                at.put("checkedAt", time.now());
                if (at.path("counts").asBoolean(false) && pending(it)) {
                    applyResult(it, result, time.dayOf(at.path("at").asLong(time.now())));
                }
                done.put(id, it);
            }
            for (Map.Entry<String, ObjectNode> e : done.entrySet()) {
                repo.putItem(e.getKey(), e.getValue());
            }
            return done;
        });
        ArrayNode items = Json.MAPPER.createArrayNode();
        changed.values().forEach(i -> items.add(itemView(i)));
        return items;
    }

    /** Takes an item off the list (it stays, marked removed); returns the id for Undo. */
    public String remove(String id) {
        return repo.write(() -> {
            ObjectNode it = mustItem(id);
            String u = repo.trashItem(id);
            it.put("status", "removed");
            it.put("removedBy", "user");
            repo.putItem(id, it);
            return u;
        });
    }
}
