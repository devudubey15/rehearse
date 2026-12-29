package com.rehearse.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.error.ApiException;
import com.rehearse.common.json.Json;
import com.rehearse.common.time.TimeSource;
import com.rehearse.common.validation.Fields;
import com.rehearse.common.validation.Ids;
import com.rehearse.repository.NoteRepository;
import com.rehearse.repository.ScorecardRepository;
import com.rehearse.repository.Topics;

import java.io.IOException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Supplier;

import static com.rehearse.common.json.JsonFields.copy;
import static com.rehearse.common.json.JsonFields.putScore;
import static com.rehearse.service.ScorecardSummaries.progressEntry;
import static com.rehearse.service.ScorecardSummaries.summaryOf;

/**
 * The rules of scorecards (docs/api/03-scorecards.md): saving a finished interview (with everything it
 * adds to the other lists), Fix my mistakes progress, Recheck and delete.
 */
public final class ScorecardService {

    /** At most this many revision items per interview (DAILY-10). */
    static final int MAX_QUESTION_ITEMS = 3;

    /** A finished interview as the page sends it; its form is checked by the controller. */
    public record NewScorecard(String id, ObjectNode scorecard, ArrayNode coverage, ArrayNode noteIssues,
                        ArrayNode revision, ObjectNode english) {
    }

    private final ScorecardRepository scorecards;
    private final NoteRepository notes;
    private final RevisionItems revisionItems;
    private final EnglishPatterns englishPatterns;
    private final Supplier<Topics> topics;
    private final TimeSource time;

    /** @param topics makes the topic list, read fresh inside each save */
    public ScorecardService(ScorecardRepository scorecards, NoteRepository notes, RevisionItems revisionItems,
                            EnglishPatterns englishPatterns, Supplier<Topics> topics, TimeSource time) {
        this.scorecards = scorecards;
        this.notes = notes;
        this.revisionItems = revisionItems;
        this.englishPatterns = englishPatterns;
        this.topics = topics;
        this.time = time;
    }

    // ---------- reading ----------

    /** The summaries, newest first; a damaged summary is left out. */
    public List<ObjectNode> list(int limit) {
        List<ObjectNode> all = new ArrayList<>();
        for (String id : scorecards.ids()) {
            if (!Ids.valid(id)) {
                continue;
            }
            try {
                ObjectNode s = scorecards.summary(id);
                if (s != null) {
                    all.add(Fields.view(s));
                }
            } catch (ApiException e) {
                // a damaged summary: leave it out
            }
        }
        all.sort(Comparator.comparingLong((ObjectNode s) -> s.path("at").asLong())
                .thenComparing(s -> s.path("id").asText()).reversed());
        return all.stream().limit(limit).toList();
    }

    /** One scorecard with its Fix my mistakes progress and its summary. */
    public ObjectNode one(String id) {
        ObjectNode sc = scorecards.scorecard(id);
        if (sc == null) {
            throw ApiException.notFound();
        }
        ObjectNode out = Fields.view(sc);
        ObjectNode fix = scorecards.fix(id);
        out.set("fix", fix == null ? Json.MAPPER.nullNode() : Fields.view(fix));
        ObjectNode summary = scorecards.summary(id);
        out.set("summary", summary == null ? Json.MAPPER.nullNode() : Fields.view(summary));
        return out;
    }

    // ---------- saving a finished interview ----------

    /** Saves the scorecard and everything it adds; returns its summary. A second save keeps the first. */
    public ObjectNode save(NewScorecard n) {
        String id = n.id();
        ObjectNode sc = n.scorecard();
        if (!sc.hasNonNull("at")) {
            sc.put("at", time.now());
        }
        // The English patterns: a detail of the feedback never refuses the scorecard (DAILY-17).
        ObjectNode english = n.english();
        int questionCount = sc.path("evaluation").path("questions").size();
        JsonNode answersNode = english == null ? null : english.get("answers");
        int englishAnswers = answersNode != null && answersNode.isIntegralNumber()
                && answersNode.asLong() >= 1
                && answersNode.asLong() <= 1_000 ? answersNode.asInt() : Math.max(1, questionCount);
        List<EnglishPatterns.Hit> englishHits = EnglishPatterns.readScorecardHits(english, questionCount);

        ObjectNode summary = scorecards.write(() -> {
            long at = sc.path("at").asLong();
            // 1. The scorecard and its summary. A second save keeps the first (and its Rechecks).
            ObjectNode sum;
            if (!scorecards.exists(id)) {
                sum = summaryOf(sc, null);
                scorecards.putNew(id, sc, sum);
            } else {
                sum = scorecards.summary(id);
                if (sum == null) {
                    sum = summaryOf(scorecards.scorecard(id), scorecards.fix(id));
                    scorecards.putSummary(id, sum);
                }
            }
            // 2. The Progress entry.
            if (!scorecards.hasProgress(id)) {
                scorecards.putProgress(id, progressEntry(scorecards.scorecard(id), topics.get()));
            }
            // 3. Coverage and possible mistakes in the notes.
            addCoverage(id, at, n.coverage());
            addIssues(id, at, n.noteIssues());
            // 4. Revision items.
            addRevision(id, n.revision());
            // 5. The English patterns of the whole interview, counted once per scorecard.
            if (english != null) {
                // Samples are dated with the interview (its "at"), and their q is the question's text.
                englishPatterns.apply(new EnglishPatterns.Check("interview", id, "", englishAnswers, at, null, null),
                        englishHits);
            }
            // 6. The calendar.
            scorecards.markInterview(time.today(), id);
            // 7. The ongoing interview is finished.
            scorecards.endInterview(id);
            return sum;
        });
        return Fields.view(summary);
    }

    /** Counts each asked section once per scorecard, by its title, so a replaced note keeps it (NOTE-19, NOTE-20). */
    private void addCoverage(String scorecard, long at, ArrayNode coverage) throws IOException {
        Map<String, ObjectNode> changed = new LinkedHashMap<>();
        for (JsonNode c : coverage) {
            String sectionId = c.path("section").asText();
            ObjectNode section = Ids.valid(sectionId) ? notes.section(sectionId) : null;
            if (section == null) {
                continue; // the note was deleted or replaced meanwhile
            }
            String noteId = section.path("note").asText();
            if (notes.note(noteId) == null) {
                continue;
            }
            ObjectNode cov = changed.get(noteId);
            if (cov == null) {
                cov = notes.coverage(noteId);
                if (cov == null) {
                    cov = Json.MAPPER.createObjectNode();
                    cov.put("note", noteId);
                    cov.putObject("byTitle");
                }
            }
            ObjectNode byTitle = cov.get("byTitle") instanceof ObjectNode bt ? bt : cov.putObject("byTitle");
            String title = section.path("title").asText();
            ObjectNode entry = byTitle.get(title) instanceof ObjectNode o ? o : byTitle.putObject(title);
            if (scorecard.equals(entry.path("lastScorecard").asText(null))) {
                continue; // counted already for this scorecard
            }
            entry.put("asked", entry.path("asked").asInt() + 1);
            entry.put("lastAt", at);
            copy(entry, "lastScore", c.get("score"));
            entry.put("lastScorecard", scorecard);
            changed.put(noteId, cov);
        }
        for (Map.Entry<String, ObjectNode> e : changed.entrySet()) {
            notes.putCoverage(e.getKey(), e.getValue());
        }
    }

    /** Possible mistakes in the notes (SCORE-14), once per scorecard, section and claim. */
    private void addIssues(String scorecard, long at, ArrayNode issues) throws IOException {
        Map<String, ObjectNode> changed = new LinkedHashMap<>();
        for (JsonNode i : issues) {
            String noteId = i.path("note").asText();
            if (!Ids.valid(noteId)) {
                continue;
            }
            ObjectNode note = changed.containsKey(noteId) ? changed.get(noteId) : notes.note(noteId);
            if (note == null) {
                continue;
            }
            ArrayNode list = note.withArray("issues");
            boolean known = false;
            for (JsonNode old : list) {
                known |= scorecard.equals(old.path("scorecard").asText())
                        && i.path("section").asText().equals(old.path("section").asText())
                        && i.path("notesSay").asText().equals(old.path("notesSay").asText());
            }
            if (known) {
                continue;
            }
            ObjectNode issue = list.addObject();
            issue.put("id", Ids.newId());
            issue.put("section", i.path("section").asText());
            copy(issue, "notesSay", i.get("notesSay"));
            copy(issue, "correct", i.get("correct"));
            copy(issue, "since", i.get("since"));
            issue.put("sure", i.path("sure").asBoolean(true));
            issue.put("scorecard", scorecard);
            issue.put("at", at);
            issue.put("status", "open");
            issue.putNull("statusAt");
            changed.put(noteId, note);
        }
        for (ObjectNode note : changed.values()) {
            notes.putNote(note);
        }
    }

    /**
     * At most MAX_QUESTION_ITEMS revision items; one saved before keeps its progress, and a question already pending
     * from another interview is not added again (DAILY-10).
     */
    private void addRevision(String scorecard, ArrayNode items) throws IOException {
        int questions = 0;
        for (JsonNode r : items) {
            if (questions++ >= MAX_QUESTION_ITEMS) {
                continue;
            }
            String id = scorecard + "-q" + r.path("question").asInt();
            if (scorecards.hasRevisionItem(id)) {
                continue; // saved before: keep its progress
            }
            if (RevisionItems.pendingSame(scorecards.revisionItems(), r.get("text"))) {
                continue; // the same question is on the list from an earlier interview
            }
            scorecards.putRevisionItem(id, revisionItems.create(scorecard, r, "auto"));
        }
    }

    // ---------- changing a saved scorecard ----------

    /** Moves the scorecard to the trash; returns the id for Undo (REL-06). */
    public String delete(String id) {
        return scorecards.write(() -> {
            if (!scorecards.exists(id)) {
                throw ApiException.notFound();
            }
            return scorecards.trash(id);
        });
    }

    /** Fix my mistakes progress (DAILY-06): kept, shown in the list, and counted on the calendar. */
    public void fix(String id, ObjectNode progress) {
        if (!progress.has("at")) {
            progress.put("at", time.now());
        }
        scorecards.writeVoid(() -> {
            ObjectNode sc = scorecards.scorecard(id);
            if (sc == null) {
                throw ApiException.notFound();
            }
            scorecards.putFix(id, progress);
            scorecards.putSummary(id, summaryOf(sc, progress));
            scorecards.markFix(time.today(), id);
        });
    }

    /**
     * Words that were not clear (ENG-07): saved as the scorecard's evaluation.english.clarity, and their count goes to
     * its Progress entry for the Speaking window (PROG-07).
     */
    public void clarity(String id, ObjectNode clarity) {
        clarity.put("at", time.now());
        scorecards.writeVoid(() -> {
            ObjectNode sc = scorecards.scorecard(id);
            if (sc == null) {
                throw ApiException.notFound();
            }
            ObjectNode eval = sc.get("evaluation") instanceof ObjectNode o ? o : sc.putObject("evaluation");
            ObjectNode english = eval.get("english") instanceof ObjectNode o ? o : eval.putObject("english");
            english.set("clarity", clarity);
            scorecards.putScorecard(id, sc);
            ObjectNode entry = scorecards.progress(id);
            if (entry != null) {
                ObjectNode speaking = entry.get("speaking") instanceof ObjectNode o ? o : entry.putObject("speaking");
                speaking.put("unclearWords", clarity.path("count").asLong());
                scorecards.putProgress(id, entry);
            }
        });
    }

    /**
     * A question judged again by the best model (SCORE-18), once per question. The new score also goes to
     * its Progress entry, and a good score takes its pending revision item away.
     */
    public ObjectNode recheck(String id, int n, double score, String reason, String model) {
        return scorecards.write(() -> {
            ObjectNode sc = scorecards.scorecard(id);
            JsonNode list = sc == null ? null : sc.path("evaluation").path("questions");
            if (list == null || !(list.get(n) instanceof ObjectNode q)) {
                throw ApiException.notFound();
            }
            if (q.hasNonNull("rechecked")) {
                throw ApiException.conflict("This question was already rechecked.");
            }
            ObjectNode r = Json.MAPPER.createObjectNode();
            copy(r, "from", q.get("score"));
            putScore(r, "score", score);
            r.put("reason", reason);
            r.put("model", model);
            r.put("at", time.now());
            putScore(q, "score", score);
            q.set("rechecked", r);
            scorecards.putScorecard(id, sc);

            ObjectNode entry = scorecards.progress(id);
            if (entry != null) {
                int qn = q.path("n").asInt(n);
                for (JsonNode pq : entry.path("questions")) {
                    if (pq.path("n").asInt() == qn && pq instanceof ObjectNode o) {
                        putScore(o, "score", score);
                    }
                }
                scorecards.putProgress(id, entry);
            }
            if (score >= 3) {
                String itemId = id + "-q" + n;
                ObjectNode item = scorecards.revisionItem(itemId);
                if (item != null && "pending".equals(item.path("status").asText())) {
                    item.put("status", "removed");
                    item.put("removedBy", "recheck");
                    scorecards.putRevisionItem(itemId, item);
                }
            }
            return q;
        });
    }
}
