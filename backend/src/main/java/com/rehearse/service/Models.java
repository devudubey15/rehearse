package com.rehearse.service;

import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.json.Json;
import com.rehearse.model.Provider;

import java.util.ArrayList;
import java.util.List;

/**
 * GET /api/models: the models a provider offers (AI-04), like server.py's list_models, plus the
 * optional "info" with each model's context size and whether it reads images, when the provider
 * says so (AI-29, AI-09). Fields a provider does not report are left out.
 */
public final class Models {

    private final ChatProviderRegistry providers;

    public Models(ChatProviderRegistry providers) {
        this.providers = providers;
    }

    /**
     * {"models": [...], "info": {...}}. {@code base} is the address in use (saved or default) and
     * {@code key} the saved key or null. Throws {@link AiError} when the provider cannot be asked.
     */
    public ObjectNode list(Provider p, String base, String key) {
        List<String> ids = new ArrayList<>();
        ObjectNode info = Json.MAPPER.createObjectNode();
        providers.find(p).models(p, base, key, ids, info);
        ObjectNode out = Json.MAPPER.createObjectNode();
        ArrayNode list = out.putArray("models");
        ids.forEach(list::add);
        if (!info.isEmpty()) {
            out.set("info", info);
        }
        return out;
    }
}
