package com.rehearse.provider.ai;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.json.Json;
import com.rehearse.model.Provider;
import com.rehearse.service.AiError;
import com.rehearse.service.Upstream;

import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

import static com.rehearse.provider.ai.ChatHttp.note;

/** Cloudflare Workers AI: chat is OpenAI-compatible, but the model list is Cloudflare's own search. */
public final class CloudflareProvider extends OpenAiCompatibleProvider {

    public CloudflareProvider(Upstream upstream) {
        super(upstream);
    }

    /** Workers AI's OpenAI address with an account ID (AI-40): the page builds it from the Account ID box. */
    private static final Pattern BASE = Pattern.compile(
            "https://api\\.cloudflare\\.com/client/v4/accounts/[0-9a-f]{32}/ai/v1/?");

    @Override
    public boolean serves(Provider p) {
        return p.id().equals("cloudflare");
    }

    @Override
    public String badBase(String base) {
        return BASE.matcher(base).matches() ? null
                : "That is not a Workers AI address. The app needs your Cloudflare Account ID: 32 letters"
                + " and numbers, in the Cloudflare dashboard under AI › Workers AI › Use REST API.";
    }

    /**
     * Cloudflare Workers AI has no OpenAI model list (GET …/ai/v1/models answers 405), so its own search
     * lists the text generation models: GET …/accounts/{id}/ai/models/search?task=Text Generation.
     */
    @Override
    public void models(Provider p, String base, String key, List<String> ids, ObjectNode info) {
        String b = ChatHttp.noSlash(base);
        if (b.isEmpty() || b.contains("<") || !b.endsWith("/ai/v1")) {
            throw new AiError("setup", "Enter your Cloudflare Account ID first.", 400);
        }
        String search = b.substring(0, b.length() - "/v1".length()) + "/models/search";
        Map<String, String> headers = key == null ? Map.of() : Map.of("authorization", "Bearer " + key);
        int per = 100;
        for (int page = 1; page <= 10; page++) {
            JsonNode j = upstream.getJson(search + "?task=Text%20Generation&per_page=" + per + "&page=" + page,
                    headers, p.name());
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
                        ctx = v.isTextual()
                                && v.asText().matches("\\d{1,9}")
                                ? Json.MAPPER.getNodeFactory().numberNode(Long.parseLong(v.asText())) : v;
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
}
