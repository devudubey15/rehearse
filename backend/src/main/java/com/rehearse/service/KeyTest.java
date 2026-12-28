package com.rehearse.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.error.ApiException;
import com.rehearse.common.json.Json;
import com.rehearse.model.ChatRequest;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.regex.Pattern;

/**
 * POST /api/ai/test/{account} without the HTTP part (AI-38, docs/api/06-settings-and-ai.md): sends each model one
 * tiny prompt through {@link ChatService#run}, so every try is counted and the limits a provider reports are kept, and
 * says
 * per model whether it answered.
 */
public final class KeyTest {

    static final int MAX_MODELS = 25;
    static final String PROMPT = "Reply with the single word OK.";
    /** Gemini's 429 for a model outside the free plan: "... limit: 0, model: ...". */
    private static final Pattern LIMIT_ZERO = Pattern.compile("limit\\s*:\\s*0\\b");
    /** A model that does not do chat: Gemini's "only supports Interactions API", "does not support chat"… */
    private static final Pattern NOT_CHAT = Pattern.compile(
            "(?i)interactions api|not supported for (generatecontent|chat)|does not support chat|not a chat model");

    private final AiSettings config;
    private final ChatService chat;
    private final Usage usage;

    public KeyTest(AiSettings config, ChatService chat, Usage usage) {
        this.config = config;
        this.chat = chat;
        this.usage = usage;
    }

    public ObjectNode run(String accountId, JsonNode body) {
        AiSettings.Account a = config.account(accountId);
        if (a == null) {
            throw ApiException.badRequest("Unknown AI provider.");
        }
        LinkedHashSet<String> models = new LinkedHashSet<>();
        for (JsonNode m : body == null ? Json.MAPPER.createArrayNode() : body.path("models")) {
            String s = m.asText("").strip();
            if (!s.isEmpty() && s.length() <= 200) {
                models.add(s);
            }
        }
        if (models.isEmpty() || models.size() > MAX_MODELS) {
            throw ApiException.badRequest("Send 1 to " + MAX_MODELS + " model names.");
        }
        ObjectNode out = Json.MAPPER.createObjectNode();
        ArrayNode results = out.putArray("results");
        List<ObjectNode> saved = new ArrayList<>();
        String notReady = config.notReady(a.provider(), a.saved());
        ObjectNode stop = null; // after a bad key or an account that needs a plan, the rest are not tried
        // A model refused with 401/403 after another model of this check worked is closed to this key, not a bad key
        boolean worked = body != null && body.path("worked").asBoolean(false);
        for (String model : models) {
            ObjectNode r = results.addObject().put("model", model);
            if (stop != null) {
                boolean plan = "needs_plan".equals(stop.path("code").asText());
                fail(r, stop.path("code").asText(),
                        plan ? stop.path("message").asText() : "Not tried: the key was not accepted.");
                if (plan) {
                    r.put("notTried", true);
                }
                continue;
            }
            if (notReady != null && !notReady.equals("no_model")) {
                fail(r, "not_ready", "Set it up first: " + switch (notReady) {
                    case "no_key" -> "enter a key.";
                    case "no_base" -> "enter the address.";
                    case "cli_missing" -> "Claude Code is not installed.";
                    default -> notReady;
                });
                continue;
            }
            long start = System.nanoTime();
            try {
                ChatRequest req = new ChatRequest(a.provider(), a.id(), "quick", model, "low",
                        List.of(new ChatRequest.Part(PROMPT, false)), List.of(), a.key(),
                        AiSettings.base(a.provider(), a.saved()));
                Call call = chat.start(null);
                call.keyCheck = true;
                StringBuilder text = new StringBuilder();
                chat.run(req, call, new ChatOut(text::append, call));
                r.put("ok", true).put("ms", (System.nanoTime() - start) / 1_000_000);
                worked = true;
            } catch (AiError e) {
                classify(r, e);
                if ("bad_key".equals(r.path("code").asText())) {
                    if (worked) {
                        fail(r, "no_access", "Your key cannot use this model.");
                    } else {
                        stop = r;
                    }
                } else if ("needs_plan".equals(r.path("code").asText())) {
                    stop = r;
                }
            }
            saved.add(r);
        }
        config.saveChecked(a.id(), saved);
        out.set("usage", usage.entry(a.id(), a.provider().id()));
        return out;
    }

    static void classify(ObjectNode r, AiError e) {
        String msg = e.getMessage() == null ? "" : e.getMessage();
        if (e.http() == 402) {
            // the account, not the model: a subscription, a payment method or credit is missing (Mistral, SambaNova…)
            String said = msg.replaceFirst("^.*? returned 402:\\s*", "").strip();
            fail(r, "needs_plan", said.isEmpty() ? "The account needs a plan or a payment method." : said);
            return;
        }
        switch (e.code()) {
            case "rate_limited" -> {
                if (LIMIT_ZERO.matcher(msg).find()) {
                    fail(r, "not_free", "Not on the free plan.");
                } else {
                    fail(r, "limited", "Limit reached for now. Try again later.");
                    Object at = e.body().get("retryAt");
                    if (at instanceof Number n) {
                        r.put("retryAt", n.longValue());
                    }
                }
            }
            case "bad_key", "no_key" -> fail(r, "bad_key", "The key was not accepted.");
            case "setup" -> fail(r, "not_ready", msg);
            default -> {
                if (NOT_CHAT.matcher(msg).find()) {
                    fail(r, "not_chat", "Not a chat model.");
                    return;
                }
                boolean notFound = "not_found".equals(e.reason());
                fail(r, notFound ? "not_found" : "error", notFound ? "Model not found." : msg);
            }
        }
    }

    private static void fail(ObjectNode r, String code, String message) {
        r.put("ok", false).put("code", code).put("message", message);
    }
}
