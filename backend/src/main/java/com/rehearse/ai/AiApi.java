package com.rehearse.ai;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.ApiException;
import com.rehearse.Json;
import com.rehearse.ai.Ai;
import com.rehearse.ai.Chat;
import com.rehearse.ai.Config;
import com.rehearse.ai.KeyTest;
import com.rehearse.ai.Models;
import com.rehearse.ai.Provider;
import com.rehearse.ai.Usage;
import com.rehearse.http.Req;
import com.rehearse.http.Res;
import com.rehearse.http.Router;

import java.util.List;
import java.util.Map;

/**
 * The AI settings (docs/api/06-settings-and-ai.md, "AI providers", "The backup list" and "Usage and
 * limits"): GET/POST /api/config, DELETE /api/config/{provider}/key, DELETE /api/config/{provider},
 * GET /api/models, PUT /api/ai/chain, GET /api/ai/usage and PUT /api/ai/limits/{provider}.
 *
 * The config and chain routes change config.json, not the data folder, so any window may call them (no writer
 * check). The user's own limits live in the data folder (data/ai-usage), so only the writer sets them.
 * No reply ever holds an API key: only "hasKey".
 */
public final class AiApi {

    private final Ai ai;
    private final Models models;
    private final Usage usage;
    private final KeyTest keyTest;

    private final Map<String, Long> openRouterAsked = new java.util.concurrent.ConcurrentHashMap<>();

    /**
     * AI-32 (decided on 2026-12-24: the AI tells its own limit): OpenRouter says its free-model allowance per UTC
     * day at GET /key. Asked in the background at most every 5 minutes per account; the answer shows in the next
     * GET /api/ai/usage. A failure only leaves the old numbers.
     */
    private void askOpenRouter() {
        long now = System.currentTimeMillis();
        for (Config.Account a : ai.config.accounts()) {
            String key = a.saved().path("key").asText("");
            if (!a.provider().id().equals("openrouter") || key.isEmpty() || now - openRouterAsked.getOrDefault(a.id(), 0L) < 300_000) {
                continue;
            }
            openRouterAsked.put(a.id(), now);
            String url = Config.base(a.provider(), a.saved()) + "/key";
            java.util.concurrent.CompletableFuture.runAsync(() -> {
                try {
                    JsonNode j = ai.upstream.getJson(url, Map.of("Authorization", "Bearer " + key), "OpenRouter", java.time.Duration.ofSeconds(8));
                    ObjectNode rep = com.rehearse.ai.Limits.openRouter(j, System.currentTimeMillis());
                    if (rep != null) {
                        usage.count(a.id(), a.provider().id(), false, 0, 0, -1, rep);
                    }
                } catch (RuntimeException e) {
                    // the count by the app stays
                }
            });
        }
    }

    public AiApi(Ai ai, Usage usage, Chat chat) {
        this.ai = ai;
        this.models = new Models(ai.upstream, ai.anthropic);
        this.usage = usage;
        this.keyTest = new KeyTest(ai.config, chat, usage);
    }

    public void register(Router r) {
        r.get("/api/config", req -> Res.ok(ai.config.view()));
        r.add("POST", "/api/config", Router.Access.OPEN, req -> {
            ai.config.save(req.json(64 * 1024));
            return Res.ok(Map.of("ok", true));
        });
        r.add("DELETE", "/api/config/{provider}/key", Router.Access.OPEN, req -> {
            ai.config.removeKey(req.param("provider"));
            return Res.ok(Map.of("ok", true));
        });
        r.add("DELETE", "/api/config/{provider}", Router.Access.OPEN, req -> chainReply(ai.config.remove(req.param("provider"))));
        r.get("/api/models", this::models);
        r.add("PUT", "/api/ai/chain", Router.Access.OPEN, req -> chainReply(ai.config.setChain(req.json(16 * 1024).get("order"))));
        r.add("POST", "/api/config/{provider}/accounts", Router.Access.OPEN,
                req -> addedReply(ai.config.addAccount(req.param("provider"))));
        r.add("POST", "/api/config/providers", Router.Access.OPEN, req -> addedReply(ai.config.addOwn(req.json(16 * 1024))));
        r.get("/api/ai/usage", req -> {
            askOpenRouter();
            return Res.ok(usage.view(ai.config.accounts()));
        });
        // AI-38: tiny calls that count like any call; config.json, so any window may test
        r.add("POST", "/api/ai/test/{account}", Router.Access.OPEN, req -> Res.ok(keyTest.run(req.param("account"), req.json(16 * 1024))));
        r.put("/api/ai/limits/{provider}", req -> {
            Config.Account a = ai.config.account(req.param("provider"));
            if (a == null) {
                throw ApiException.notFound("Unknown AI provider.");
            }
            return Res.ok(usage.setUserLimit(a.id(), a.provider().id(), req.json(4096)));
        });
    }

    /** {"account": id, "chain": [...]}: a new account or AI of your own, and the backup list as saved. */
    private static Res addedReply(Map.Entry<String, List<String>> added) {
        ObjectNode out = Json.MAPPER.createObjectNode();
        out.put("account", added.getKey());
        ArrayNode chain = out.putArray("chain");
        added.getValue().forEach(chain::add);
        return Res.ok(out);
    }

    /** {"chain": [...]}, the backup list as saved. */
    private static Res chainReply(List<String> saved) {
        ObjectNode out = Json.MAPPER.createObjectNode();
        ArrayNode chain = out.putArray("chain");
        saved.forEach(chain::add);
        return Res.ok(out);
    }

    /** HTTP 200 either way, as today: {"models": [...]} or {"error": "..."} (AI-04). */
    private Res models(Req req) {
        Config.Account a = ai.config.account(req.query("provider"));
        if (a == null) {
            return Res.ok(Map.of("error", "Unknown AI provider."));
        }
        Provider p = a.provider();
        ObjectNode pc = a.saved();
        try {
            return Res.ok(models.list(p, Config.base(p, pc), a.key()));
        } catch (ApiException e) {
            return Res.ok(Map.of("error", e.getMessage()));
        }
    }
}
