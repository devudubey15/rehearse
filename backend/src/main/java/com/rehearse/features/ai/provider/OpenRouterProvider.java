package com.rehearse.features.ai.provider;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.features.ai.Limits;
import com.rehearse.features.ai.Provider;
import com.rehearse.features.ai.Upstream;

import java.time.Duration;
import java.util.Map;

/** OpenRouter: OpenAI-compatible, and it tells its free-model allowance per UTC day at GET /key (AI-32). */
public final class OpenRouterProvider extends OpenAiCompatibleProvider {

    public OpenRouterProvider(Upstream upstream) {
        super(upstream);
    }

    @Override
    public boolean serves(Provider p) {
        return p.id().equals("openrouter");
    }

    @Override
    public boolean readsLimits() {
        return true;
    }

    @Override
    public ObjectNode readLimits(String base, String key, long now) {
        JsonNode j = upstream.getJson(base + "/key", Map.of("Authorization", "Bearer " + key), "OpenRouter", Duration.ofSeconds(8));
        return Limits.openRouter(j, now);
    }
}
