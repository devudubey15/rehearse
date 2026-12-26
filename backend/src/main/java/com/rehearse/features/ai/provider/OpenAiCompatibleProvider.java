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

/**
 * The OpenAI-compatible providers (OpenAI, Groq, OpenRouter, Mistral, the others, and the ones the user adds, AI-37):
 * {base}/chat/completions with streaming. Other providers that differ in one part extend this class.
 */
public class OpenAiCompatibleProvider implements ChatProvider {

    /** AI-38: the providers whose free plan covers every model. */
    private static final Set<String> WHOLE_PLAN_FREE = Set.of("groq");

    protected final Upstream upstream;

    public OpenAiCompatibleProvider(Upstream upstream) {
        this.upstream = upstream;
    }

    @Override
    public String kind() {
        return "openai";
    }

    @Override
    public void chat(ChatRequest req, Call call, ChatOut out) {
        String who = req.provider().name().replaceAll("\\s*\\(.*\\)$", "");
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("content-type", "application/json");
        if (req.key() != null) {
            headers.put("authorization", "Bearer " + req.key());
        }
        ObjectNode body = Json.MAPPER.createObjectNode();
        body.put("model", req.model());
        body.put("stream", true);
        body.putObject("stream_options").put("include_usage", true);
        ObjectNode msg = body.putArray("messages").addObject();
        msg.put("role", "user");
        if (req.images().isEmpty()) {
            msg.put("content", req.prompt());
        } else {
            ArrayNode content = msg.putArray("content");
            content.addObject().put("type", "text").put("text", req.prompt());
            for (ChatRequest.Image img : req.images()) {
                content.addObject().put("type", "image_url").putObject("image_url")
                        .put("url", "data:" + img.mediaType() + ";base64," + img.base64());
            }
        }
        String url = trim(req.base()) + "/chat/completions";
        Upstream.Stream opened;
        try {
            opened = upstream.post(url, bytes(body), headers, who, call);
        } catch (AiError e) {
            // Some OpenAI-style servers do not know stream_options: try once without it.
            if (e.http() != 400 || !e.getMessage().contains("stream_options")) {
                throw e;
            }
            body.remove("stream_options");
            opened = upstream.post(url, bytes(body), headers, who, call);
        }
        try (Upstream.Stream s = opened) {
            for (String data; (data = s.event()) != null;) {
                if (data.strip().equals("[DONE]")) {
                    break;
                }
                JsonNode ev = parse(data);
                if (ev.hasNonNull("error")) {
                    throw new AiError("upstream_error", who + ": " + Upstream.upstreamMessage(data));
                }
                for (JsonNode ch : ev.path("choices")) {
                    JsonNode c = ch.path("delta").path("content");
                    if (c.isTextual()) {
                        out.write(c.asText());
                    }
                    if (ch.path("finish_reason").asText("").equals("content_filter")) {
                        throw new AiError("refused", who + " blocked this request.");
                    }
                }
                long t = openAiTokens(ev.path("usage"));
                if (t < 0) {
                    t = openAiTokens(ev.path("x_groq").path("usage"));
                }
                if (t >= 0) {
                    call.tokens(t);
                }
            }
        }
    }

    private static long openAiTokens(JsonNode u) {
        if (!u.isObject()) {
            return -1;
        }
        if (u.has("total_tokens")) {
            return u.path("total_tokens").asLong(0);
        }
        return u.path("prompt_tokens").asLong(0) + u.path("completion_tokens").asLong(0);
    }

    /** GET {base}/models (OpenAI, Groq, OpenRouter, Ollama and the others). */
    @Override
    public void models(Provider p, String base, String key, List<String> ids, ObjectNode info) {
        if (base.isEmpty()) {
            throw new AiError("setup", "Enter the base URL first.", 400);
        }
        Map<String, String> headers = key == null ? Map.of() : Map.of("authorization", "Bearer " + key);
        JsonNode j = upstream.getJson(ChatHttp.noSlash(base) + "/models", headers, p.name());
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
            boolean free = WHOLE_PLAN_FREE.contains(p.id())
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
}
