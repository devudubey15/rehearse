package com.rehearse.ai;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.Json;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * The providers reached over HTTP (docs/api/07-chat.md, "How each provider is called"): the Claude
 * API, the OpenAI-compatible ones (OpenAI, Groq, OpenRouter, Other), Ollama and Gemini. Each sends the
 * prompt, then writes the reply's text to {@link ChatOut} as the pieces arrive, and notes the
 * provider's own token count in the {@link Call}.
 */
public final class HttpChat {

    /** Claude models that accept server-side refusal fallbacks (Claude Haiku has none). */
    static final Pattern FALLBACK_MODELS = Pattern.compile("^claude-(opus-5|sonnet-5-5|fable-5|mythos-5)");
    /** A 400 that names one of these means an older model rejected the newer optional settings. */
    private static final Pattern NEWER_SETTINGS = Pattern.compile("effort|output_config|fallback|beta|max_tokens", Pattern.CASE_INSENSITIVE);
    private static final Set<String> GEMINI_BLOCKED = Set.of("SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII");

    private final Upstream upstream;
    private final AnthropicAuth anthropic;

    public HttpChat(Upstream upstream, AnthropicAuth anthropic) {
        this.upstream = upstream;
        this.anthropic = anthropic;
    }

    // ---------- Claude API ----------

    public void anthropic(ChatRequest req, Call call, ChatOut out) {
        String url = trim(req.base()) + "/v1/messages";
        Map<String, String> headers = new LinkedHashMap<>(anthropic.headers(req.key()));
        ObjectNode body = Json.MAPPER.createObjectNode();
        body.put("model", req.model());
        body.put("max_tokens", 32000);
        body.put("stream", true);
        ObjectNode msg = body.putArray("messages").addObject();
        msg.put("role", "user");
        ArrayNode content = msg.putArray("content");
        for (ChatRequest.Image img : req.images()) {
            ObjectNode src = content.addObject().put("type", "image").putObject("source");
            src.put("type", "base64");
            src.put("media_type", img.mediaType());
            src.put("data", img.base64());
        }
        anthropicText(req.parts(), content);
        body.putObject("output_config").put("effort", req.effort());
        if (FALLBACK_MODELS.matcher(req.model()).find()) {
            body.put("fallbacks", "default"); // on a safety decline the API re-runs the request on a fallback model
            headers.put("anthropic-beta", "server-side-fallback-2026-07-01");
        }

        Upstream.Stream opened;
        try {
            opened = upstream.post(url, bytes(body), headers, "The Claude API", call);
        } catch (AiError e) {
            // An older model picked in AI settings can reject the newer optional settings: try once without them.
            if (e.http() != 400 || !NEWER_SETTINGS.matcher(e.getMessage()).find()) {
                throw e;
            }
            body.remove("output_config");
            body.remove("fallbacks");
            headers.remove("anthropic-beta");
            body.put("max_tokens", 8192);
            opened = upstream.post(url, bytes(body), headers, "The Claude API", call);
        }

        String stop = null;
        long input = -1;
        long output = -1;
        try (Upstream.Stream s = opened) {
            for (String data; (data = s.event()) != null;) {
                JsonNode ev = parse(data);
                switch (ev.path("type").asText("")) {
                    case "message_start" -> {
                        JsonNode u = ev.path("message").path("usage");
                        if (u.isObject()) {
                            input = u.path("input_tokens").asLong(0) + u.path("cache_creation_input_tokens").asLong(0)
                                    + u.path("cache_read_input_tokens").asLong(0);
                            output = u.path("output_tokens").asLong(0);
                        }
                    }
                    case "content_block_delta" -> {
                        JsonNode d = ev.path("delta");
                        if (d.path("type").asText().equals("text_delta")) {
                            out.write(d.path("text").asText(""));
                        }
                    }
                    case "message_delta" -> {
                        String r = ev.path("delta").path("stop_reason").asText("");
                        if (!r.isEmpty()) {
                            stop = r;
                        }
                        if (ev.path("usage").has("output_tokens")) {
                            output = ev.path("usage").path("output_tokens").asLong(0); // a running total
                        }
                    }
                    case "error" -> {
                        JsonNode err = ev.path("error");
                        String type = err.path("type").asText("");
                        String m = err.path("message").asText("");
                        if (type.equals("overloaded_error")) {
                            throw new AiError("upstream_error", "The Claude API is busy right now. Try again in a minute.", 502, 0, "server");
                        }
                        if (type.equals("rate_limit_error")) {
                            throw new AiError("rate_limited", m.isEmpty() ? "Too many requests." : m, 429, 0, Limits.reason(null, m));
                        }
                        throw new AiError("upstream_error", m.isEmpty() ? "The Claude API stopped with an error." : m);
                    }
                    default -> {
                        // ping, content_block_start/stop, message_stop
                    }
                }
            }
        }
        if (input >= 0) {
            call.tokens = input + Math.max(0, output);
        }
        if ("refusal".equals(stop)) {
            throw new AiError("refused", "Claude declined this request.");
        }
    }

    /**
     * The prompt as text blocks. When some parts are stable (the same on every turn), each part is its
     * own block and the last stable one is marked for the prompt cache (AI-27); otherwise one block.
     */
    static void anthropicText(List<ChatRequest.Part> parts, ArrayNode content) {
        int lastStable = -1;
        for (int i = 0; i < parts.size(); i++) {
            if (parts.get(i).stable() && !parts.get(i).text().isEmpty()) {
                lastStable = i;
            }
        }
        if (lastStable < 0) {
            StringBuilder sb = new StringBuilder();
            parts.forEach(p -> sb.append(p.text()));
            content.addObject().put("type", "text").put("text", sb.toString());
            return;
        }
        for (int i = 0; i < parts.size(); i++) {
            String t = parts.get(i).text();
            if (t.isEmpty()) {
                continue;
            }
            ObjectNode block = content.addObject().put("type", "text").put("text", t);
            if (i == lastStable) {
                block.putObject("cache_control").put("type", "ephemeral");
            }
        }
    }

    // ---------- OpenAI, Groq, OpenRouter, Other ----------

    public void openAi(ChatRequest req, Call call, ChatOut out) {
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
                    call.tokens = t;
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

    // ---------- Ollama ----------

    /**
     * Ollama's own /api/chat (the base address without /v1), with options.num_ctx sized from the
     * prompt, because Ollama silently cuts a prompt longer than its context (AI-20, AI-29).
     */
    public void ollama(ChatRequest req, Call call, ChatOut out) {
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
                    call.tokens = ev.path("prompt_eval_count").asLong(0) + ev.path("eval_count").asLong(0);
                }
            }
        }
    }

    /**
     * Draft rule: about 3 characters per token for the prompt (safe for Hinglish and code), plus room
     * for a 4096-token reply, rounded up to 2048, at least 8192 and at most 131072.
     */
    static int numCtx(long promptChars) {
        long need = (promptChars + 2) / 3 + 4096;
        long rounded = (need + 2047) / 2048 * 2048;
        return (int) Math.max(8192, Math.min(131072, rounded));
    }

    // ---------- Gemini ----------

    public void gemini(ChatRequest req, Call call, ChatOut out) {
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
                    call.tokens = ev.path("usageMetadata").path("totalTokenCount").asLong(0);
                }
            }
        }
    }

    // ---------- helpers ----------

    private static byte[] bytes(ObjectNode body) {
        try {
            return Json.MAPPER.writeValueAsBytes(body);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    private static JsonNode parse(String s) {
        try {
            JsonNode n = Json.MAPPER.readTree(s);
            return n == null ? Json.MAPPER.createObjectNode() : n;
        } catch (IOException e) {
            return Json.MAPPER.createObjectNode();
        }
    }

    static String trim(String base) {
        String b = base == null ? "" : base.strip();
        while (b.endsWith("/")) {
            b = b.substring(0, b.length() - 1);
        }
        return b;
    }

    /** Percent-encodes everything but letters, digits and "-._" (as server.py's quote(model, safe='-._')). */
    static String pathPart(String s) {
        StringBuilder sb = new StringBuilder();
        for (byte b : s.getBytes(StandardCharsets.UTF_8)) {
            int c = b & 0xff;
            if (Character.isLetterOrDigit(c) && c < 128 || c == '-' || c == '.' || c == '_') {
                sb.append((char) c);
            } else {
                sb.append('%').append(String.format("%02X", c));
            }
        }
        return sb.toString();
    }
}
