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

import com.rehearse.features.ai.AnthropicAuth;
import com.rehearse.features.ai.Limits;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

import static com.rehearse.features.ai.provider.ChatHttp.bytes;
import static com.rehearse.features.ai.provider.ChatHttp.note;
import static com.rehearse.features.ai.provider.ChatHttp.parse;
import static com.rehearse.features.ai.provider.ChatHttp.trim;

/** The Claude API, pay per use (AI-02): /v1/messages with streaming, the prompt cache and refusal fallbacks. */
public final class AnthropicProvider implements ChatProvider {

    /** Claude models that accept server-side refusal fallbacks (Claude Haiku has none). */
    public static final Pattern FALLBACK_MODELS = Pattern.compile("^claude-(opus-5|sonnet-5-5|fable-5|mythos-5)");
    /** A 400 that names one of these means an older model rejected the newer optional settings. */
    private static final Pattern NEWER_SETTINGS = Pattern.compile("effort|output_config|fallback|beta|max_tokens", Pattern.CASE_INSENSITIVE);

    private final Upstream upstream;
    private final AnthropicAuth anthropic;

    public AnthropicProvider(Upstream upstream, AnthropicAuth anthropic) {
        this.upstream = upstream;
        this.anthropic = anthropic;
    }

    @Override
    public String kind() {
        return "anthropic";
    }

    /** Signed in with "ant auth login": no key to paste. */
    @Override
    public boolean signedIn() {
        return anthropic.canSignIn();
    }

    @Override
    public void chat(ChatRequest req, Call call, ChatOut out) {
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
            call.tokens(input + Math.max(0, output));
        }
        if ("refusal".equals(stop)) {
            throw new AiError("refused", "Claude declined this request.");
        }
    }

    /**
     * The prompt as text blocks. When some parts are stable (the same on every turn), each part is its
     * own block and the last stable one is marked for the prompt cache (AI-27); otherwise one block.
     */
    public static void anthropicText(List<ChatRequest.Part> parts, ArrayNode content) {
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

    @Override
    public void models(Provider p, String base, String key, List<String> ids, ObjectNode info) {
        Map<String, String> headers = anthropic.headers(key);
        String after = null;
        for (int page = 0; page < 10; page++) {
            String q = "?limit=1000" + (after == null ? "" : "&after_id=" + URLEncoder.encode(after, StandardCharsets.UTF_8));
            JsonNode j = upstream.getJson(ChatHttp.noSlash(base) + "/v1/models" + q, headers, "The Claude API");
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
}
