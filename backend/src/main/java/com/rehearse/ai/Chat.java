package com.rehearse.ai;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.ApiException;
import com.rehearse.store.Ids;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * POST /api/chat without the HTTP part (docs/api/07-chat.md): checks the request, runs it on the
 * chosen provider, keeps the running calls so DELETE /api/chat/{id} can stop them, and counts usage.
 */
public final class Chat {

    public static final long MAX_BODY = 40L * 1024 * 1024;
    static final int MAX_IMAGES = 8;
    private static final Pattern DATA_URL = Pattern.compile("data:(image/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)");
    private static final Map<String, String> SLOT = Map.of("quick", "fast", "default", "main", "complex", "best");
    private static final Map<String, String> EFFORT = Map.of("quick", "low", "default", "medium", "complex", "high");

    private final Ai ai;
    private final ClaudeCode claudeCode;
    private final HttpChat httpChat;
    private final Usage usage;
    private final Map<String, Call> running = new ConcurrentHashMap<>();
    /** account + "\n" + model → until when that model is at its limit (AI-39); in memory only. */
    private final Map<String, Long> limited = new ConcurrentHashMap<>();

    public Chat(Ai ai, ClaudeCode claudeCode, HttpChat httpChat, Usage usage) {
        this.ai = ai;
        this.claudeCode = claudeCode;
        this.httpChat = httpChat;
        this.usage = usage;
    }

    /** Checks the request body, in server.py's order. Every problem is an error before the first byte. */
    public ChatRequest prepare(ObjectNode body) {
        Config.Account a = ai.config.account(body.path("provider").asText(null));
        if (a == null) {
            throw new AiError("setup", "Pick an AI provider in the settings.", 400);
        }
        Provider p = a.provider();
        ObjectNode pc = a.saved();
        String notReady = ai.config.notReady(p, pc);
        if (notReady != null) {
            if (notReady.equals("cli_missing")) {
                throw new AiError("setup", "Claude Code was not found on this computer. Install it and sign in once by running claude in a terminal.", 400);
            }
            throw new AiError(notReady.equals("no_key") ? "no_key" : "setup", "Set up " + a.name() + " in AI settings first.", 400);
        }
        String tier = body.path("tier").asText("");
        if (!SLOT.containsKey(tier)) {
            tier = "default";
        }
        List<ChatRequest.Part> parts = parts(body);
        List<ChatRequest.Image> images = new ArrayList<>();
        for (JsonNode x : body.path("images")) {
            if (images.size() >= MAX_IMAGES) {
                break;
            }
            Matcher m = x.isTextual() ? DATA_URL.matcher(x.asText()) : null;
            if (m != null && m.matches()) {
                images.add(new ChatRequest.Image(m.group(1), m.group(2)));
            }
        }
        if (!images.isEmpty() && !p.vision()) {
            throw new AiError("setup", p.name() + " cannot read images here. Pick another AI to read scanned PDFs.", 400);
        }
        if (parts.stream().allMatch(x -> x.text().isBlank())) {
            throw ApiException.badRequest("The prompt is empty.");
        }
        String key = pc.path("key").asText("");
        return new ChatRequest(p, a.id(), tier, model(Config.models(p, pc), tier), EFFORT.get(tier), parts, images,
                key.isEmpty() ? null : key, Config.base(p, pc));
    }

    /** "prompt" as one part, or the "parts" list (AI-27). */
    private static List<ChatRequest.Part> parts(ObjectNode body) {
        List<ChatRequest.Part> out = new ArrayList<>();
        JsonNode parts = body.get("parts");
        if (parts != null && parts.isArray()) {
            for (JsonNode part : parts) {
                if (!part.path("text").isTextual()) {
                    throw ApiException.badRequest("Each part needs a text.");
                }
                out.add(new ChatRequest.Part(part.path("text").asText(), part.path("stable").asBoolean(false)));
            }
            return out;
        }
        JsonNode prompt = body.get("prompt");
        String text = prompt == null || prompt.isNull() ? "" : prompt.isTextual() ? prompt.asText() : prompt.toString();
        out.add(new ChatRequest.Part(text, false));
        return out;
    }

    /**
     * The account's one model (AI-06, since 2026-12-23): main, or the first slot set in an older file.
     * The tier changes only the effort.
     */
    static String model(Map<String, String> models, String tier) {
        for (String slot : List.of("main", SLOT.get(tier), "fast", "best")) {
            String m = models.get(slot);
            if (m != null && !m.isEmpty()) {
                return m;
            }
        }
        return "";
    }

    /** A new call. With an id from the page, it can be stopped by {@link #cancel}. */
    public Call start(String id) {
        Call call = new Call(id);
        if (id != null) {
            Ids.check(id);
            if (running.putIfAbsent(id, call) != null) {
                throw ApiException.conflict("A call with this id is already running.");
            }
        }
        return call;
    }

    /** DELETE /api/chat/{id}: stops it if it is still running. */
    public void cancel(String id) {
        Call call = running.get(id);
        if (call != null) {
            call.cancel();
        }
    }

    /**
     * Runs the call and writes the text to {@code out}. Throws {@link AiError} on failure; the caller
     * decides how the page hears about it (a JSON error before the first byte, NUL + JSON after).
     */
    public void run(ChatRequest req, Call call, ChatOut out) {
        try {
            attempt(req, call, out);
        } finally {
            done(call);
        }
    }

    /**
     * Like {@link #run}, but when the model is at its limit before any text, the account's next working
     * model answers instead (AI-39). The model that answered is in {@code call.model}.
     */
    public void runChosen(ChatRequest req, Call call, ChatOut out) {
        try {
            long now = System.currentTimeMillis();
            List<String> order = order(req.model(), ai.config.account(req.account()));
            List<String> fresh = new ArrayList<>();
            long soonest = Long.MAX_VALUE;
            for (String m : order) {
                Long until = limited.get(req.account() + "\n" + m);
                if (until == null || until <= now) {
                    fresh.add(m);
                } else {
                    soonest = Math.min(soonest, until);
                }
            }
            if (fresh.isEmpty()) {
                throw (AiError) new AiError("rate_limited", "Every working model of this AI is at its limit for now.", 429)
                        .with("retryAt", soonest);
            }
            for (int i = 0; ; i++) {
                String m = fresh.get(i);
                ChatRequest r = m.equals(req.model()) ? req : new ChatRequest(req.provider(), req.account(), req.tier(), m,
                        req.effort(), req.parts(), req.images(), req.key(), req.base());
                call.model = m;
                try {
                    attempt(r, call, out);
                    limited.remove(req.account() + "\n" + m);
                    return;
                } catch (AiError e) {
                    if (!e.code().equals("rate_limited") || out.chars() > 0 || call.cancelled() || i + 1 >= fresh.size()) {
                        throw e;
                    }
                    Object at = e.body().get("retryAt");
                    long retryAt = at instanceof Number n && n.longValue() > System.currentTimeMillis() ? n.longValue()
                            : System.currentTimeMillis() + 60_000;
                    limited.put(req.account() + "\n" + m, retryAt);
                }
            }
        } finally {
            done(call);
        }
    }

    /**
     * The chosen model, then the account's other models that worked in the last key check (AI-39): the
     * chosen model's kind first, then full, big and light, the quickest first; at most 5 more.
     */
    static List<String> order(String chosen, Config.Account a) {
        List<String> out = new ArrayList<>(List.of(chosen));
        JsonNode checked = a == null ? null : a.saved().path("checked");
        if (checked == null || !checked.isObject()) {
            return out;
        }
        List<String> ok = new ArrayList<>();
        checked.fields().forEachRemaining(e -> {
            if (e.getValue().path("ok").asBoolean(false) && !e.getKey().equals(chosen)) {
                ok.add(e.getKey());
            }
        });
        String want = ModelKind.of(chosen);
        List<String> rank = List.of("full", "big", "light");
        ok.sort(java.util.Comparator.<String>comparingInt(m -> ModelKind.of(m).equals(want) ? -1 : rank.indexOf(ModelKind.of(m)))
                .thenComparingLong(m -> checked.path(m).path("ms").asLong(Long.MAX_VALUE)));
        out.addAll(ok.subList(0, Math.min(5, ok.size())));
        return out;
    }

    private void done(Call call) {
        if (call.id() != null) {
            running.remove(call.id(), call);
        }
    }

    /** One try on one model. Counts the usage; leaves the call in {@code running}. */
    private void attempt(ChatRequest req, Call call, ChatOut out) {
        long pausedUntil = -1;
        try {
            switch (req.provider().kind()) {
                case "claude-code" -> claudeCode.chat(req, call, out);
                case "anthropic" -> httpChat.anthropic(req, call, out);
                case "openai" -> httpChat.openAi(req, call, out);
                case "ollama" -> httpChat.ollama(req, call, out);
                case "gemini" -> httpChat.gemini(req, call, out);
                default -> throw new AiError("setup", "Unknown kind of AI provider.", 400);
            }
            out.finish();
            if (out.chars() == 0) {
                throw new AiError("empty_completion", "The AI sent an empty reply.");
            }
            pausedUntil = 0; // it answered, so it is not paused any more
            Config.Account acc = ai.config.account(req.account());
            if (acc != null && !"ok".equals(Config.checkState(acc.saved()))) {
                // an answer is a passed check too (AI-10): "Ready" from now on
                ObjectNode one = com.rehearse.Json.MAPPER.createObjectNode();
                one.put("model", req.model() == null ? "" : req.model());
                one.put("ok", true);
                ai.config.saveChecked(acc.id(), java.util.List.of(one));
            }
        } catch (AiError e) {
            if (e.code().equals("bad_key") && !call.keyCheck) {
                ai.config.markBadKey(req.account());
            }
            if (e.code().equals("rate_limited")) {
                Object at = e.body().get("retryAt");
                long retryAt = at instanceof Number n ? n.longValue() : 0;
                pausedUntil = retryAt > 0 ? retryAt : -1;
                if (Limits.dailyLimit(e.said(), retryAt, System.currentTimeMillis())) {
                    usage.learnDay(req.account(), req.provider().id()); // AI-41: what was used today is a sample
                }
            }
            throw e;
        } finally {
            if (call.sent || pausedUntil > 0 || call.reported != null) {
                usage.count(req.account(), req.provider().id(), call.sent, call.tokens,
                        Usage.estimate(req.prompt().length() + out.chars()), pausedUntil, call.reported);
            }
        }
    }
}
