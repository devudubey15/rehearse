package com.rehearse.ai;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.Json;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;

/**
 * GET /api/models: the models a provider offers (AI-04), like server.py's list_models, plus the
 * optional "info" with each model's context size and whether it reads images, when the provider
 * says so (AI-29, AI-09). Fields a provider does not report are left out.
 */
public final class Models {

    private final Upstream upstream;
    private final AnthropicAuth anthropic;

    public Models(Upstream upstream, AnthropicAuth anthropic) {
        this.upstream = upstream;
        this.anthropic = anthropic;
    }

    /**
     * {"models": [...], "info": {...}}. {@code base} is the address in use (saved or default) and
     * {@code key} the saved key or null. Throws {@link AiError} when the provider cannot be asked.
     */
    public ObjectNode list(Provider p, String base, String key) {
        List<String> ids = new ArrayList<>();
        ObjectNode info = Json.MAPPER.createObjectNode();
        switch (p.kind()) {
            case "claude-code" -> ids.addAll(List.of("haiku", "sonnet", "opus"));
            case "anthropic" -> anthropic(base, key, ids, info);
            case "gemini" -> gemini(base, key, ids, info);
            default -> {
                if (p.id().equals("cloudflare")) {
                    cloudflare(p, base, key, ids, info);
                } else {
                    openAi(p, base, key, ids, info);
                }
            }
        }
        ObjectNode out = Json.MAPPER.createObjectNode();
        ArrayNode list = out.putArray("models");
        ids.forEach(list::add);
        if (!info.isEmpty()) {
            out.set("info", info);
        }
        return out;
    }

    private void anthropic(String base, String key, List<String> ids, ObjectNode info) {
        Map<String, String> headers = anthropic.headers(key);
        String after = null;
        for (int page = 0; page < 10; page++) {
            String q = "?limit=1000" + (after == null ? "" : "&after_id=" + URLEncoder.encode(after, StandardCharsets.UTF_8));
            JsonNode j = upstream.getJson(trim(base) + "/v1/models" + q, headers, "The Claude API");
            for (JsonNode m : j.path("data")) {
                String id = m.path("id").asText("");
                if (!id.isEmpty()) {
                    ids.add(id);
                    note(info, id, m.path("max_input_tokens"), null);
                }
            }
            if (!j.path("has_more").asBoolean(false) || j.path("last_id").asText("").isEmpty()) {
                break;
            }
            after = j.path("last_id").asText();
        }
    }

    /**
     * Cloudflare Workers AI has no OpenAI model list (GET …/ai/v1/models answers 405), so its own search
     * lists the text generation models: GET …/accounts/{id}/ai/models/search?task=Text Generation.
     */
    private void cloudflare(Provider p, String base, String key, List<String> ids, ObjectNode info) {
        String b = trim(base);
        if (b.isEmpty() || b.contains("<") || !b.endsWith("/ai/v1")) {
            throw new AiError("setup", "Enter your Cloudflare Account ID first.", 400);
        }
        String search = b.substring(0, b.length() - "/v1".length()) + "/models/search";
        Map<String, String> headers = key == null ? Map.of() : Map.of("authorization", "Bearer " + key);
        int per = 100;
        for (int page = 1; page <= 10; page++) {
            JsonNode j = upstream.getJson(search + "?task=Text%20Generation&per_page=" + per + "&page=" + page, headers, p.name());
            int n = 0;
            for (JsonNode m : j.path("result")) {
                n++;
                String id = m.path("name").asText("");
                if (!id.startsWith("@") || ids.contains(id)) {
                    continue;
                }
                ids.add(id);
                JsonNode ctx = null;
                for (JsonNode prop : m.path("properties")) {
                    if (prop.path("property_id").asText("").equals("context_window")) {
                        JsonNode v = prop.path("value");
                        ctx = v.isTextual() && v.asText().matches("\\d{1,9}") ? Json.MAPPER.getNodeFactory().numberNode(Long.parseLong(v.asText())) : v;
                    }
                }
                note(info, id, ctx == null ? Json.MAPPER.missingNode() : ctx, null);
            }
            if (n < per) {
                break;
            }
        }
        Collections.sort(ids);
    }

    private void gemini(String base, String key, List<String> ids, ObjectNode info) {
        JsonNode j = upstream.getJson(trim(base) + "/models?pageSize=1000", Map.of("x-goog-api-key", key == null ? "" : key), "Gemini");
        for (JsonNode m : j.path("models")) {
            String name = m.path("name").asText("");
            boolean chat = false;
            for (JsonNode method : m.path("supportedGenerationMethods")) {
                chat |= method.asText().equals("generateContent");
            }
            if (!name.isEmpty() && chat) {
                String id = name.startsWith("models/") ? name.substring(7) : name;
                ids.add(id);
                note(info, id, m.path("inputTokenLimit"), null);
            }
        }
        Collections.sort(ids);
    }

    /** OpenAI, Groq, OpenRouter, Ollama and Other: GET {base}/models. */
    private void openAi(Provider p, String base, String key, List<String> ids, ObjectNode info) {
        if (base.isEmpty()) {
            throw new AiError("setup", p.id().equals("cloudflare") ? "Enter your Cloudflare Account ID first." : "Enter the base URL first.", 400);
        }
        Map<String, String> headers = key == null ? Map.of() : Map.of("authorization", "Bearer " + key);
        JsonNode j = upstream.getJson(trim(base) + "/models", headers, p.name());
        for (JsonNode m : j.path("data")) {
            String id = m.path("id").asText("");
            if (id.isEmpty()) {
                continue;
            }
            ids.add(id);
            // Groq says context_window; OpenRouter says context_length and lists what the model reads.
            JsonNode ctx = m.has("context_window") ? m.path("context_window") : m.path("context_length");
            Boolean vision = null;
            JsonNode inputs = m.path("architecture").path("input_modalities");
            if (inputs.isArray()) {
                vision = false;
                for (JsonNode in : inputs) {
                    vision |= in.asText().equals("image");
                }
            }
            note(info, id, ctx, vision);
            // AI-38: OpenRouter's price 0, and Groq's free plan covers every model.
            JsonNode price = m.path("pricing");
            boolean free = p.id().equals("groq")
                    || (price.isObject() && zero(price.path("prompt")) && zero(price.path("completion")));
            if (free) {
                ObjectNode one = info.get(id) instanceof ObjectNode o ? o : info.putObject(id);
                one.put("free", true);
            }
        }
        Collections.sort(ids);
    }

    private static boolean zero(JsonNode price) {
        try {
            return !price.isMissingNode() && !price.isNull() && Double.parseDouble(price.asText("x")) == 0;
        } catch (NumberFormatException e) {
            return false;
        }
    }

    private static void note(ObjectNode info, String id, JsonNode context, Boolean vision) {
        ObjectNode one = Json.MAPPER.createObjectNode();
        if (context.canConvertToLong() && context.asLong() > 0) {
            one.put("context", context.asLong());
        }
        if (vision != null) {
            one.put("vision", vision);
        }
        if (!one.isEmpty()) {
            info.set(id, one);
        }
    }

    private static String trim(String base) {
        String b = base;
        while (b.endsWith("/")) {
            b = b.substring(0, b.length() - 1);
        }
        return b;
    }
}
