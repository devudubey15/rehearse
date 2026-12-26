package com.rehearse.features.ai.provider;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.json.Json;
import com.rehearse.features.ai.AiError;
import com.rehearse.features.ai.Call;
import com.rehearse.features.ai.ChatOut;
import com.rehearse.features.ai.ChatProvider;
import com.rehearse.features.ai.ChatRequest;
import com.rehearse.features.ai.Provider;
import com.rehearse.features.ai.Upstream;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static com.rehearse.features.ai.provider.ChatHttp.bytes;
import static com.rehearse.features.ai.provider.ChatHttp.note;
import static com.rehearse.features.ai.provider.ChatHttp.parse;
import static com.rehearse.features.ai.provider.ChatHttp.trim;

import static com.rehearse.features.ai.provider.ChatHttp.pathPart;

/** Google Gemini: streamGenerateContent with server-sent events. */
public final class GeminiProvider implements ChatProvider {

    private static final Set<String> GEMINI_BLOCKED = Set.of("SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII");

    private final Upstream upstream;

    public GeminiProvider(Upstream upstream) {
        this.upstream = upstream;
    }

    @Override
    public String kind() {
        return "gemini";
    }

    @Override
    public void chat(ChatRequest req, Call call, ChatOut out) {
        String model = req.model().startsWith("models/") ? req.model().substring(7) : req.model();
        String url = trim(req.base()) + "/models/" + pathPart(model) + ":streamGenerateContent?alt=sse";
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("content-type", "application/json");
        headers.put("x-goog-api-key", req.key() == null ? "" : req.key());
        ObjectNode body = Json.MAPPER.createObjectNode();
        ObjectNode turn = body.putArray("contents").addObject();
        turn.put("role", "user");
        ArrayNode parts = turn.putArray("parts");
        for (ChatRequest.Image img : req.images()) {
            ObjectNode d = parts.addObject().putObject("inline_data");
            d.put("mime_type", img.mediaType());
            d.put("data", img.base64());
        }
        parts.addObject().put("text", req.prompt());
        try (Upstream.Stream s = upstream.post(url, bytes(body), headers, "Gemini", call)) {
            for (String data; (data = s.event()) != null;) {
                JsonNode ev = parse(data);
                if (ev.hasNonNull("error")) {
                    throw new AiError("upstream_error", "Gemini: " + Upstream.upstreamMessage(data));
                }
                if (!ev.path("promptFeedback").path("blockReason").asText("").isEmpty()) {
                    throw new AiError("refused", "Gemini blocked this request.");
                }
                for (JsonNode c : ev.path("candidates")) {
                    for (JsonNode part : c.path("content").path("parts")) {
                        if (!part.path("thought").asBoolean(false) && part.path("text").isTextual()) {
                            out.write(part.path("text").asText());
                        }
                    }
                    if (GEMINI_BLOCKED.contains(c.path("finishReason").asText(""))) {
                        throw new AiError("refused", "Gemini blocked this request.");
                    }
                }
                if (ev.path("usageMetadata").has("totalTokenCount")) {
                    call.tokens(ev.path("usageMetadata").path("totalTokenCount").asLong(0));
                }
            }
        }
    }

    @Override
    public void models(Provider p, String base, String key, List<String> ids, ObjectNode info) {
        JsonNode j = upstream.getJson(ChatHttp.noSlash(base) + "/models?pageSize=1000", Map.of("x-goog-api-key", key == null ? "" : key), "Gemini");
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
}
