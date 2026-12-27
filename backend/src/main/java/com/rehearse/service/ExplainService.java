package com.rehearse.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.error.ApiException;
import com.rehearse.common.json.Json;
import com.rehearse.common.time.TimeSource;
import com.rehearse.common.validation.Fields;
import com.rehearse.repository.EnglishRepository;

import java.io.IOException;
import java.time.LocalDate;
import java.util.List;

/**
 * Explain practice (DAILY-18, docs/api/04-daily-practice.md): one small file per day. The page picks the
 * prompts and makes each check with one AI call; the server keeps them, counts the English patterns of
 * each check (DAILY-17) and marks the day for the calendar (DAILY-14).
 */
public final class ExplainService {

    public static final int MAX_PROMPTS = 5;
    /** "Try again with the fix" is the second and last try of a prompt. */
    public static final int MAX_TRIES = 2;

    /** One try as the page sends it; {@code check} and {@code hits} are null while it waits for its check. */
    public record NewTry(int prompt, int n, String answer, Long seconds, boolean voice, ObjectNode check,
                  List<EnglishPatterns.Hit> hits) {
    }

    private final EnglishRepository repo;
    private final EnglishPatterns english;
    private final TimeSource time;

    public ExplainService(EnglishRepository repo, EnglishPatterns english, TimeSource time) {
        this.repo = repo;
        this.english = english;
        this.time = time;
    }

    private ObjectNode mustDay(String date) {
        ObjectNode d = repo.explainDay(date);
        if (d == null) {
            throw ApiException.notFound("No explain practice that day.");
        }
        return d;
    }

    /** True for a text written as a day, YYYY-MM-DD. */
    public static boolean isDay(String s) {
        return EnglishRepository.DATE.matcher(s).matches();
    }

    public ObjectNode day(String date) {
        return Fields.view(mustDay(date));
    }

    /** The last {@code days} days that had practice, newest first, with each try's score. */
    public ArrayNode days(int days) {
        LocalDate today = LocalDate.parse(time.today());
        ArrayNode out = Json.MAPPER.createArrayNode();
        for (int i = 0; i < days; i++) {
            String date = today.minusDays(i).toString();
            ObjectNode d;
            try {
                d = repo.explainDay(date);
            } catch (ApiException e) {
                continue; // a damaged day: leave it out
            }
            if (d == null) {
                continue;
            }
            ObjectNode s = out.addObject();
            s.put("date", date);
            s.put("status", d.path("status").asText());
            int prompts = d.path("prompts").size();
            s.put("prompts", prompts);
            ArrayNode scores = s.putArray("scores");
            for (int p = 0; p < prompts; p++) {
                ArrayNode pair = scores.addArray();
                for (int n = 0; n < MAX_TRIES; n++) {
                    JsonNode t = findTry(d, p, n);
                    JsonNode score = t == null ? null : t.path("check").get("score");
                    if (score != null && score.isNumber()) {
                        pair.add(score);
                    } else {
                        pair.addNull();
                    }
                }
            }
        }
        return out;
    }

    /** Practice is only for today or a past day. */
    public void notInTheFuture(String date) {
        if (date.compareTo(time.today()) > 0) {
            throw ApiException.badRequest("The day cannot be in the future.");
        }
    }

    /** Starts the day with its prompts, or changes its focus or status; the prompts are fixed after a try. */
    public ObjectNode change(String date, ObjectNode focus, ArrayNode prompts, String status) {
        ObjectNode day = repo.write(() -> {
            ObjectNode d = repo.explainDay(date);
            if (d == null) {
                if (prompts == null) {
                    throw ApiException.notFound("No explain practice that day: send its prompts first.");
                }
                d = Json.MAPPER.createObjectNode();
                d.put("date", date);
                d.put("status", "in_progress");
                d.putNull("focus");
                d.putArray("tries");
            }
            if (prompts != null) {
                if (d.path("tries").size() > 0) {
                    throw ApiException.conflict("The prompts cannot change after a try.");
                }
                d.set("prompts", prompts);
            }
            if (focus != null) {
                d.set("focus", focus);
            }
            if (status != null) {
                d.put("status", status);
            }
            repo.putExplainDay(date, d);
            return d;
        });
        return Fields.view(day);
    }

    private static ObjectNode findTry(JsonNode day, int prompt, int n) {
        for (JsonNode t : day.path("tries")) {
            if (t.path("prompt").asInt(-1) == prompt && t.path("n").asInt(-1) == n && t instanceof ObjectNode o) {
                return o;
            }
        }
        return null;
    }

    /** A try (the second only after the first); one already checked cannot change. */
    public ObjectNode addTry(String date, NewTry nt) {
        ObjectNode day = repo.write(() -> {
            ObjectNode d = mustDay(date);
            if (nt.prompt() >= d.path("prompts").size()) {
                throw ApiException.badRequest("There is no such prompt that day.");
            }
            if (nt.n() > 0 && findTry(d, nt.prompt(), nt.n() - 1) == null) {
                throw ApiException.badRequest("The first try of this prompt comes before the second.");
            }
            ObjectNode old = findTry(d, nt.prompt(), nt.n());
            if (old != null && !old.path("check").isNull() && !old.path("check").isMissingNode()) {
                throw ApiException.conflict("This try is already checked.");
            }
            ObjectNode t = old != null ? old : d.withArray("tries").addObject();
            t.removeAll();
            t.put("prompt", nt.prompt());
            t.put("n", nt.n());
            t.put("at", time.now());
            t.put("answer", nt.answer() == null ? "" : nt.answer());
            if (nt.seconds() == null) {
                t.putNull("seconds");
            } else {
                t.put("seconds", nt.seconds());
            }
            t.put("voice", nt.voice());
            fill(t, nt.check(), nt.hits(), date);
            repo.putExplainDay(date, d);
            return d;
        });
        return Fields.view(day);
    }

    /** The check of a try that waited for it. */
    public ObjectNode addCheck(String date, int prompt, int n, ObjectNode check, List<EnglishPatterns.Hit> hits) {
        ObjectNode day = repo.write(() -> {
            ObjectNode d = mustDay(date);
            ObjectNode t = findTry(d, prompt, n);
            if (t == null) {
                throw ApiException.notFound("There is no such try.");
            }
            if (!t.path("check").isNull() && !t.path("check").isMissingNode()) {
                throw ApiException.conflict("This try is already checked.");
            }
            fill(t, check, hits, date);
            repo.putExplainDay(date, d);
            return d;
        });
        return Fields.view(day);
    }

    /** Puts the check on a try (or marks it waiting), and counts its English patterns. Inside a write. */
    private void fill(ObjectNode t, ObjectNode check, List<EnglishPatterns.Hit> hits, String date) throws IOException {
        if (check == null) {
            t.putNull("check");
            t.putNull("checkedAt");
            return;
        }
        t.set("check", check);
        t.put("checkedAt", time.now());
        int prompt = t.path("prompt").asInt();
        String key = "p" + prompt + "-t" + t.path("n").asInt();
        // One explained answer; each correction with a pattern is one sample of this prompt (DAILY-17).
        english.apply(new EnglishPatterns.Check("practice", date, key, 1, null, null, prompt), hits);
        repo.markExplain(time.today());
    }
}
