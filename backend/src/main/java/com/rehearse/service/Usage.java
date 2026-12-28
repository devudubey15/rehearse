package com.rehearse.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.error.ApiException;
import com.rehearse.common.json.Json;
import com.rehearse.common.log.Log;
import com.rehearse.model.Providers;
import com.rehearse.repository.UsageRepository;

import java.time.Clock;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * Counts every AI call per account and per local day, and remembers when a provider's limit opens
 * again, even after a restart (AI-17, AI-32). One small file per account: data/ai-usage/<account>.json
 * (docs/database/01-items.md, "AI usage"), with only the last 14 days.
 *
 * Counting must never break a chat: if the file cannot be written (disk full, read-only data), the
 * call still goes on and only the log notes it.
 */
public final class Usage {

    static final int KEEP_DAYS = 14;

    private final UsageRepository files;
    private final Clock clock;

    public Usage(UsageRepository files, Clock clock) {
        this.files = files;
        this.clock = clock;
    }


    /** The saved counts, or a new empty entry. */
    public ObjectNode read(String account, String provider) {
        ObjectNode doc = files.read(account);
        if (doc == null) {
            doc = Json.MAPPER.createObjectNode();
            doc.put("account", account);
            doc.put("provider", provider);
            doc.putObject("days");
            doc.putNull("pausedUntil");
            doc.putNull("reported");
            ObjectNode user = doc.putObject("userLimit");
            user.putNull("requestsPerDay");
            user.putNull("tokensPerDay");
        }
        if (!(doc.get("days") instanceof ObjectNode)) {
            doc.putObject("days");
        }
        return doc;
    }

    /**
     * Notes one call. {@code request} is false when the provider did not take it (a 429): then only
     * the pause and the reported limits change. {@code tokens} is the provider's count, or -1 to use
     * {@code estimate}. {@code pausedUntil} is when a limit opens again (epoch ms), 0 for "not paused"
     * after a good reply, or -1 to leave it as it is. {@code reported} is what the reply's headers said
     * about the limits, or null.
     */
    public void count(String account, String provider, boolean request, long tokens, long estimate, long pausedUntil,
            ObjectNode reported) {
        try {
            files.writeVoid(() -> {
                ObjectNode doc = read(account, provider);
                ObjectNode days = (ObjectNode) doc.get("days");
                if (request) {
                    String today = LocalDate.now(clock).toString();
                    ObjectNode day = days.get(today) instanceof ObjectNode o ? o : days.putObject(today);
                    boolean estimated = tokens < 0;
                    long n = estimated ? Math.max(0, estimate) : tokens;
                    day.put("requests", day.path("requests").asLong(0) + 1);
                    day.put("tokens", day.path("tokens").asLong(0) + n);
                    day.put("estimatedTokens", day.path("estimatedTokens").asLong(0) + (estimated ? n : 0));
                }
                keepRecent(days);
                if (reported != null) {
                    doc.set("reported", reported);
                }
                if (pausedUntil > 0) {
                    doc.put("pausedUntil", pausedUntil);
                } else if (pausedUntil == 0) {
                    doc.putNull("pausedUntil");
                }
                files.put(account, doc);
            });
        } catch (ApiException e) {
            Log.code("/api/chat", account, "usage_not_saved");
        }
    }

    static final int LEARN_DAYS = 7;

    /**
     * AI-41: the AI said its daily limit ran out, so what was used with it today is one sample of that limit
     * (the larger, when today already has one). Only the last {@link #LEARN_DAYS} days are kept.
     */
    public void learnDay(String account, String provider) {
        try {
            files.writeVoid(() -> {
                ObjectNode doc = read(account, provider);
                LocalDate todayDate = LocalDate.now(clock);
                String today = todayDate.toString();
                JsonNode day = doc.path("days").path(today);
                long requests = day.path("requests").asLong(0);
                long tokens = day.path("tokens").asLong(0);
                if (requests <= 0) {
                    return;
                }
                ObjectNode learned = doc.get("learned") instanceof ObjectNode o ? o : doc.putObject("learned");
                JsonNode old = learned.path(today);
                ObjectNode one = learned.putObject(today);
                one.put("requests", Math.max(requests, old.path("requests").asLong(0)));
                one.put("tokens", Math.max(tokens, old.path("tokens").asLong(0)));
                String oldest = todayDate.minusDays(LEARN_DAYS - 1).toString();
                List<String> keys = new ArrayList<>();
                learned.fieldNames().forEachRemaining(keys::add);
                keys.stream().filter(k -> k.compareTo(oldest) < 0).forEach(learned::remove);
                files.put(account, doc);
            });
        } catch (ApiException e) {
            Log.code("/api/chat", account, "usage_not_saved");
        }
    }

    /** The learned daily limit (AI-41): the average of the samples of the last 7 days, or null without one. */
    static long[] learned(JsonNode doc, LocalDate today) {
        String oldest = today.minusDays(LEARN_DAYS - 1).toString();
        long req = 0, tok = 0, n = 0;
        for (var it = doc.path("learned").fields(); it.hasNext(); ) {
            var f = it.next();
            if (f.getKey().compareTo(oldest) < 0 || f.getKey().compareTo(today.toString()) > 0) {
                continue;
            }
            req += f.getValue().path("requests").asLong(0);
            tok += f.getValue().path("tokens").asLong(0);
            n++;
        }
        return n == 0 ? null : new long[] {Math.round((double) req / n), Math.round((double) tok / n), n};
    }

    /** Drops all but the newest {@link #KEEP_DAYS} days (the keys are YYYY-MM-DD, so they sort by date). */
    private static void keepRecent(ObjectNode days) {
        List<String> keys = new ArrayList<>();
        days.fieldNames().forEachRemaining(keys::add);
        Collections.sort(keys);
        for (int i = 0; i < keys.size() - KEEP_DAYS; i++) {
            days.remove(keys.get(i));
        }
    }

    /** Characters ÷ 4, rounded up: the estimate when a provider sends no count. */
    public static long estimate(long chars) {
        return (chars + 3) / 4;
    }

    /** Today's numbers for an account, for tests. */
    public JsonNode today(String account) {
        ObjectNode doc = files.read(account);
        return doc == null ? Json.MAPPER.createObjectNode() : doc.path("days").path(LocalDate.now(clock).toString());
    }

    // ---------- GET /api/ai/usage and PUT /api/ai/limits/{provider} ----------

    /** GET /api/ai/usage: today's date and one entry per provider, in the providers table's order. */
    public ObjectNode view(List<AiSettings.Account> accounts) {
        ObjectNode out = Json.MAPPER.createObjectNode();
        out.put("today", LocalDate.now(clock).toString());
        ArrayNode list = out.putArray("providers");
        for (AiSettings.Account a : accounts) {
            list.add(entry(a.id(), a.provider().id()));
        }
        return out;
    }

    /**
     * One account's entry (docs/api/06-settings-and-ai.md, "GET /api/ai/usage"):
     * <ul>
     * <li>{@code limit}: the user's own limit when they entered one, else what the provider reported, else null;</li>
     * <li>{@code remaining}: the provider's own number while its report is still current, else the limit
     * minus today's count;</li>
     * <li>{@code resetAt}: when the provider said it refills, else the next local midnight (null without a limit);</li>
     * <li>{@code pausedUntil}: while a rate limit is still closed, else null.</li>
     * </ul>
     */
    public ObjectNode entry(String account, String provider) {
        long now = clock.millis();
        ObjectNode doc = read(account, provider);
        JsonNode day = doc.path("days").path(LocalDate.now(clock).toString());
        long requests = day.path("requests").asLong(0);
        long tokens = day.path("tokens").asLong(0);
        JsonNode user = doc.path("userLimit");
        JsonNode rep = doc.get("reported") instanceof ObjectNode o ? o : null;

        ObjectNode e = Json.MAPPER.createObjectNode();
        e.put("account", account);
        e.put("requests", requests);
        e.put("tokens", tokens);
        Providers.Published pub = Providers.PUBLISHED.get(provider);
        boolean hasPub = pub != null && (pub.requestsPerDay() > 0 || pub.tokensPerDay() > 0);
        long[] learned = learned(doc, LocalDate.now(clock));
        String source = positive(user.get("requestsPerDay")) != null
                || positive(user.get("tokensPerDay")) != null ? "user"
                : rep != null
                && (positive(rep.get("requestsLimit")) != null || positive(rep.get("tokensLimit")) != null) ? "provider"
                : learned != null ? "learned"
                : hasPub ? "published"
                : null;
        if (source == null) {
            e.putNull("limit");
            e.putNull("remaining");
            e.putNull("resetAt");
        } else {
            boolean byUser = source.equals("user"), byPub = source.equals("published"),
                    byLearned = source.equals("learned");
            Long reqLimit = byLearned ? (learned[0] > 0 ? learned[0] : null)
                    : byPub ? (pub.requestsPerDay() > 0 ? pub.requestsPerDay() : null)
                    : positive(byUser ? user.get("requestsPerDay") : rep.get("requestsLimit"));
            Long tokLimit = byLearned ? (learned[1] > 0 ? learned[1] : null)
                    : byPub ? (pub.tokensPerDay() > 0 ? pub.tokensPerDay() : null)
                    : positive(byUser ? user.get("tokensPerDay") : rep.get("tokensLimit"));
            ObjectNode limit = e.putObject("limit");
            putOrNull(limit, "requests", reqLimit);
            putOrNull(limit, "tokens", tokLimit);
            limit.put("source", source);
            if (byLearned) {
                limit.put("samples", learned[2]);
            }

            long reportReset = rep == null ? 0 : rep.path("resetAt").asLong(0);
            boolean current = !byUser && !byPub && !byLearned && (reportReset > now
                    || reportReset <= 0
                    && LocalDate.ofInstant(java.time.Instant.ofEpochMilli(rep.path("at").asLong(0)), clock.getZone())
                            .equals(LocalDate.now(clock)));
            ObjectNode remaining = e.putObject("remaining");
            if (current) {
                putOrNull(remaining, "requests", nonNegative(rep.get("requestsRemaining")));
                putOrNull(remaining, "tokens", nonNegative(rep.get("tokensRemaining")));
                remaining.put("source", "provider");
            } else {
                putOrNull(remaining, "requests", reqLimit == null ? null : Math.max(0, reqLimit - requests));
                putOrNull(remaining, "tokens", tokLimit == null ? null : Math.max(0, tokLimit - tokens));
                remaining.put("source", "count");
            }
            long midnight = LocalDate.now(clock).plusDays(1).atStartOfDay(clock.getZone()).toInstant().toEpochMilli();
            e.put("resetAt", current && reportReset > now ? reportReset : midnight);
        }
        long paused = doc.path("pausedUntil").asLong(0);
        if (paused > now) {
            e.put("pausedUntil", paused);
        } else {
            e.putNull("pausedUntil");
        }
        return e;
    }

    /**
     * PUT /api/ai/limits/{provider}: the user's own daily limits (AI-32). A field that is null clears
     * that limit; a field left out stays as it was. Returns the account's entry.
     */
    public ObjectNode setUserLimit(String account, String provider, JsonNode body) {
        ObjectNode change = Json.MAPPER.createObjectNode();
        for (String f : new String[] {"requestsPerDay", "tokensPerDay"}) {
            if (!body.has(f)) {
                continue;
            }
            JsonNode v = body.get(f);
            if (v.isNull()) {
                change.putNull(f);
            } else if (v.isIntegralNumber() && v.canConvertToLong() && v.asLong() >= 1 && v.asLong() <= MAX_LIMIT) {
                change.put(f, v.asLong());
            } else {
                throw ApiException.badRequest(f + " must be a whole number from 1 to " + MAX_LIMIT + ", or null.");
            }
        }
        files.writeVoid(() -> {
            ObjectNode doc = read(account, provider);
            ObjectNode user = doc.get("userLimit") instanceof ObjectNode o ? o : doc.putObject("userLimit");
            change.fields().forEachRemaining(f -> user.set(f.getKey(), f.getValue()));
            for (String f : new String[] {"requestsPerDay", "tokensPerDay"}) {
                if (!user.has(f)) {
                    user.putNull(f);
                }
            }
            files.put(account, doc);
        });
        return entry(account, provider);
    }

    static final long MAX_LIMIT = 1_000_000_000_000L;

    private static Long positive(JsonNode v) {
        return v != null && v.isIntegralNumber() && v.asLong() > 0 ? v.asLong() : null;
    }

    private static Long nonNegative(JsonNode v) {
        return v != null && v.isIntegralNumber() && v.asLong() >= 0 ? v.asLong() : null;
    }

    private static void putOrNull(ObjectNode o, String name, Long v) {
        if (v == null) {
            o.putNull(name);
        } else {
            o.put(name, v);
        }
    }
}
