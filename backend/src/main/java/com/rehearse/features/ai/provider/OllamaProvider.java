package com.rehearse.features.ai.provider;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.json.Json;
import com.rehearse.features.ai.AiError;
import com.rehearse.features.ai.Call;
import com.rehearse.features.ai.ChatOut;
import com.rehearse.features.ai.ChatRequest;
import com.rehearse.features.ai.Upstream;

import java.util.Map;

import static com.rehearse.features.ai.provider.ChatHttp.bytes;
import static com.rehearse.features.ai.provider.ChatHttp.parse;
import static com.rehearse.features.ai.provider.ChatHttp.trim;

/** Ollama on this computer: its own /api/chat with num_ctx; the model list is the OpenAI-style one. */
public final class OllamaProvider extends OpenAiCompatibleProvider {

    public OllamaProvider(Upstream upstream) {
        super(upstream);
    }

    @Override
    public String kind() {
        return "ollama";
    }

    /** One Ollama on this computer: no second account. */
    @Override
    public boolean manyAccounts() {
        return false;
    }

    /** Free but slower and weaker, so it is the last backup (AI-20). */
    @Override
    public boolean lastResort() {
        return true;
    }

    /**
     * Ollama's own /api/chat (the base address without /v1), with options.num_ctx sized from the
     * prompt, because Ollama silently cuts a prompt longer than its context (AI-20, AI-29).
     */
    @Override
    public void chat(ChatRequest req, Call call, ChatOut out) {
        String base = trim(req.base());
        if (base.endsWith("/v1")) {
            base = base.substring(0, base.length() - 3);
        }
        ObjectNode body = Json.MAPPER.createObjectNode();
        body.put("model", req.model());
        body.put("stream", true);
        ObjectNode msg = body.putArray("messages").addObject();
        msg.put("role", "user");
        msg.put("content", req.prompt());
        if (!req.images().isEmpty()) {
            ArrayNode imgs = msg.putArray("images");
            req.images().forEach(i -> imgs.add(i.base64()));
        }
        body.putObject("options").put("num_ctx", numCtx(req.prompt().length()));
        try (Upstream.Stream s = upstream.post(base + "/api/chat", bytes(body), Map.of("content-type", "application/json"), "Ollama", call)) {
            for (String line; (line = s.line()) != null;) {
                if (line.isBlank()) {
                    continue;
                }
                JsonNode ev = parse(line);
                if (ev.hasNonNull("error")) {
                    throw new AiError("upstream_error", "Ollama: " + Upstream.clip(ev.path("error").asText(), 300));
                }
                out.write(ev.path("message").path("content").asText(""));
                if (ev.path("done").asBoolean(false)) {
                    call.tokens(ev.path("prompt_eval_count").asLong(0) + ev.path("eval_count").asLong(0));
                }
            }
        }
    }

    /**
     * Draft rule: about 3 characters per token for the prompt (safe for Hinglish and code), plus room
     * for a 4096-token reply, rounded up to 2048, at least 8192 and at most 131072.
     */
    public static int numCtx(long promptChars) {
        long need = (promptChars + 2) / 3 + 4096;
        long rounded = (need + 2047) / 2048 * 2048;
        return (int) Math.max(8192, Math.min(131072, rounded));
    }

}
