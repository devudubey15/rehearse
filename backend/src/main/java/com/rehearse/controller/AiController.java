package com.rehearse.controller;

import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.error.ApiException;
import com.rehearse.common.http.Request;
import com.rehearse.common.http.Response;
import com.rehearse.common.http.Router;
import com.rehearse.common.json.Json;
import com.rehearse.model.Provider;
import com.rehearse.service.AiSettings;
import com.rehearse.service.ChatProvider;
import com.rehearse.service.ChatProviderRegistry;
import com.rehearse.service.ChatService;
import com.rehearse.service.KeyTest;
import com.rehearse.service.Models;
import com.rehearse.service.Usage;

import java.io.IOException;
import java.util.List;
import java.util.Map;

import static com.rehearse.common.http.Router.Access.OPEN;

/**
 * The AI settings (docs/api/06-settings-and-ai.md, "AI providers", "The backup list" and "Usage and
 * limits"): GET/POST /api/config, DELETE /api/config/{provider}/key, DELETE /api/config/{provider},
 * GET /api/models, PUT /api/ai/chain, GET /api/ai/usage and PUT /api/ai/limits/{provider}.
 *
 * The config and chain routes change config.json, not the data folder, so any window may call them (no writer
 * check). The user's own limits live in the data folder (data/ai-usage), so only the writer sets them.
 * No reply ever holds an API key: only "hasKey".
 */
public final class AiController {

    private final AiSettings config;
    private final Models models;
    private final Usage usage;
    private final KeyTest keyTest;

    private final ChatProviderRegistry providers;
    private final Map<String, Long> limitsAsked = new java.util.concurrent.ConcurrentHashMap<>();

    /**
     * AI-32 (decided on 2026-12-24: the AI tells its own limit): an AI that can say what is left of its limits
     * (OpenRouter: its free-model allowance per UTC day) is asked in the background at most every 5 minutes per
     * account; the answer shows in the next GET /api/ai/usage. A failure only leaves the old numbers.
     */
    private void askLimits() {
        long now = System.currentTimeMillis();
        for (AiSettings.Account a : config.accounts()) {
            String key = a.saved().path("key").asText("");
            ChatProvider c = providers.find(a.provider());
            if (!c.readsLimits() || key.isEmpty() || now - limitsAsked.getOrDefault(a.id(), 0L) < 300_000) {
                continue;
            }
            limitsAsked.put(a.id(), now);
            String base = AiSettings.base(a.provider(), a.saved());
            java.util.concurrent.CompletableFuture.runAsync(() -> {
                try {
                    ObjectNode rep = c.readLimits(base, key, System.currentTimeMillis());
                    if (rep != null) {
                        usage.count(a.id(), a.provider().id(), false, 0, 0, -1, rep);
                    }
                } catch (RuntimeException e) {
                    // the count by the app stays
                }
            });
        }
    }

    public AiController(AiSettings config, ChatProviderRegistry providers, Models models, Usage usage,
            ChatService chat) {
        this.config = config;
        this.providers = providers;
        this.models = models;
        this.usage = usage;
        this.keyTest = new KeyTest(config, chat, usage);
    }

    public void register(Router r) {
        r.get("/api/config", this::settings);
        r.post("/api/config", OPEN, this::saveSettings);
        r.delete("/api/config/{provider}/key", OPEN, this::removeKey);
        r.delete("/api/config/{provider}", OPEN, this::removeProvider);
        r.post("/api/config/{provider}/accounts", OPEN, this::addAccount);
        r.post("/api/config/providers", OPEN, this::addOwnAi);
        r.put("/api/ai/chain", OPEN, this::setChain);
        r.get("/api/models", this::models);
        r.get("/api/ai/usage", this::usageToday);
        r.post("/api/ai/test/{account}", OPEN, this::testKey);
        r.put("/api/ai/limits/{provider}", this::setLimit);
    }

    /** Every AI with its settings and status; keys are never sent back. */
    private Response settings(Request req) throws IOException {
        return Response.ok(config.view());
    }

    /** Saves one AI's address, model and key. */
    private Response saveSettings(Request req) throws IOException {
        config.save(req.json(Request.SETTINGS_BODY));
        return Response.done();
    }

    /** Removes an AI's key and keeps its other settings. */
    private Response removeKey(Request req) throws IOException {
        config.removeKey(req.param("provider"));
        return Response.done();
    }

    /** Removes an AI from the list, with its key. */
    private Response removeProvider(Request req) throws IOException {
        return chainReply(config.remove(req.param("provider")));
    }

    /** One more key for the same AI (AI-36). */
    private Response addAccount(Request req) throws IOException {
        return addedReply(config.addAccount(req.param("provider")));
    }

    /** The user's own OpenAI-compatible AI (AI-37). */
    private Response addOwnAi(Request req) throws IOException {
        return addedReply(config.addOwn(req.json(Request.SMALL_BODY)));
    }

    /** The order of the backup list (AI-12). */
    private Response setChain(Request req) throws IOException {
        return chainReply(config.setChain(req.json(Request.SMALL_BODY).get("order")));
    }

    /** What each AI has used today and what is left (AI-32). */
    private Response usageToday(Request req) throws IOException {
        askLimits();
        return Response.ok(usage.view(config.accounts()));
    }

    /** AI-38: tiny calls that count like any call; config.json only, so any window may test. */
    private Response testKey(Request req) throws IOException {
        return Response.ok(keyTest.run(req.param("account"), req.json(Request.SMALL_BODY)));
    }

    /** The user's own daily limit for an AI (AI-41). */
    private Response setLimit(Request req) throws IOException {
        AiSettings.Account a = config.account(req.param("provider"));
        if (a == null) {
            throw ApiException.notFound("Unknown AI provider.");
        }
        return Response.ok(usage.setUserLimit(a.id(), a.provider().id(), req.json(Request.TINY_BODY)));
    }

    /** {"account": id, "chain": [...]}: a new account or AI of your own, and the backup list as saved. */
    private static Response addedReply(Map.Entry<String, List<String>> added) {
        ObjectNode out = Json.MAPPER.createObjectNode();
        out.put("account", added.getKey());
        ArrayNode chain = out.putArray("chain");
        added.getValue().forEach(chain::add);
        return Response.ok(out);
    }

    /** {"chain": [...]}, the backup list as saved. */
    private static Response chainReply(List<String> saved) {
        ObjectNode out = Json.MAPPER.createObjectNode();
        ArrayNode chain = out.putArray("chain");
        saved.forEach(chain::add);
        return Response.ok(out);
    }

    /** HTTP 200 either way, as today: {"models": [...]} or {"error": "..."} (AI-04). */
    private Response models(Request req) {
        AiSettings.Account a = config.account(req.query("provider"));
        if (a == null) {
            return Response.ok(Map.of("error", "Unknown AI provider."));
        }
        Provider p = a.provider();
        ObjectNode pc = a.saved();
        try {
            return Response.ok(models.list(p, AiSettings.base(p, pc), a.key()));
        } catch (ApiException e) {
            return Response.ok(Map.of("error", e.getMessage()));
        }
    }
}
