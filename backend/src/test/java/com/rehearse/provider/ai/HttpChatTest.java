package com.rehearse.provider.ai;

import com.fasterxml.jackson.databind.JsonNode;
import com.rehearse.common.env.Env;
import com.rehearse.model.ChatRequest;
import com.rehearse.model.Providers;
import com.rehearse.service.AiError;
import com.rehearse.service.AnthropicAuth;
import com.rehearse.service.Call;
import com.rehearse.service.ChatOut;
import com.rehearse.service.ChatProviderRegistry;
import com.rehearse.service.Upstream;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.net.ServerSocket;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static com.rehearse.provider.ai.FakeProvider.sse;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** The HTTP providers against a pretend provider on 127.0.0.1 (docs/api/07-chat.md). No real AI. */
class HttpChatTest {

    @TempDir
    Path tmp;

    FakeProvider fake;
    ChatProviderRegistry chat;
    Call call;
    StringBuilder page;

    @BeforeEach
    void setUp() throws Exception {
        fake = new FakeProvider();
        Env env = new Env(Map.of(), tmp);
        chat = TestChatProviders.http(new Upstream(env, Duration.ofMillis(1500)), new AnthropicAuth(env));
        call = new Call(null);
        page = new StringBuilder();
    }

    @AfterEach
    void tearDown() {
        fake.close();
    }

    static List<ChatRequest.Part> prompt(String text) {
        return List.of(new ChatRequest.Part(text, false));
    }

    ChatRequest req(String provider, String base, String model, String key, List<ChatRequest.Part> parts,
            List<ChatRequest.Image> images) {
        return new ChatRequest(Providers.find(provider), provider, "default", model, "medium", parts, images, key,
                base);
    }

    ChatRequest req(String provider, String base, String model, String key) {
        return req(provider, base, model, key, prompt("Ask me about Java."), List.of());
    }

    /** Runs one provider call and returns the text the page got. */
    String run(ChatRequest r) {
        ChatOut out = new ChatOut(page::append, call);
        chat.find(r.provider()).chat(r, call, out);
        out.finish();
        return page.toString();
    }

    AiError fails(ChatRequest r) {
        return assertThrows(AiError.class, () -> run(r));
    }

    static void near(long expected, long actual) {
        assertTrue(Math.abs(expected - actual) < 5000, "expected about " + expected + " but was " + actual);
    }

    // ---------- Claude API ----------

    static String textDelta(String t) {
        return sse("{\"type\":\"content_block_delta\",\"index\":0,\"delta\":{\"type\":\"text_delta\",\"text\":\"" + t
                + "\"}}");
    }

    @Test
    void claudeApiStreamsAndSendsTheNewSettings() {
        fake.reply("/v1/messages", 200,
                Map.of("anthropic-ratelimit-requests-limit", "50", "anthropic-ratelimit-requests-remaining", "49",
                "anthropic-ratelimit-requests-reset", "2026-12-21T10:01:00Z", "anthropic-ratelimit-tokens-limit",
                "40000",
                "anthropic-ratelimit-tokens-remaining", "39000"),
                sse("{\"type\":\"message_start\",\"message\":{\"usage\":{\"input_tokens\":100,"
                        + "\"cache_creation_input_tokens\":10,\"cache_read_input_tokens\":5,\"output_tokens\":1}}}"),
                textDelta("Tell me "), 50, textDelta("about Java."),
                sse("{\"type\":\"message_delta\",\"delta\":{\"stop_reason\":\"end_turn\"},"
                        + "\"usage\":{\"output_tokens\":12}}"),
                sse("{\"type\":\"message_stop\"}"));
        String text = run(req("anthropic", fake.base(), "claude-opus-5-5", "sk-ant-KEY", prompt("Hi"),
                List.of(new ChatRequest.Image("image/png", "iVBORw0KGgo="))));
        assertEquals("Tell me about Java.", text);
        FakeProvider.Seen s = fake.last();
        assertEquals("POST", s.method());
        assertEquals("sk-ant-KEY", s.header("x-api-key"));
        assertEquals("2026-10-21", s.header("anthropic-version"));
        assertEquals("server-side-fallback-2026-07-01", s.header("anthropic-beta"));
        JsonNode body = s.json();
        assertEquals(32000, body.path("max_tokens").asInt());
        assertTrue(body.path("stream").asBoolean());
        assertEquals("medium", body.path("output_config").path("effort").asText());
        assertEquals("default", body.path("fallbacks").asText());
        JsonNode content = body.path("messages").get(0).path("content");
        assertEquals("image", content.get(0).path("type").asText());
        assertEquals("Hi", content.get(1).path("text").asText());
        assertEquals(127, call.tokens, "100 + 10 + 5 input, 12 output");
        assertEquals(50, call.reported.path("requestsLimit").asInt());
        assertEquals(49, call.reported.path("requestsRemaining").asInt());
        assertEquals(39000, call.reported.path("tokensRemaining").asInt());
        assertEquals(java.time.Instant.parse("2026-12-21T10:01:00Z").toEpochMilli(),
                call.reported.path("resetAt").asLong());
        assertTrue(call.sent);
    }

    @Test
    void claudeHaikuGetsNoFallbacks() {
        fake.ok("/v1/messages", textDelta("ok"));
        run(req("anthropic", fake.base(), "claude-haiku-5-5", "k"));
        assertNull(fake.last().header("anthropic-beta"));
        assertFalse(fake.last().json().has("fallbacks"));
    }

    @Test
    void stablePartsAreMarkedForThePromptCache() {
        fake.ok("/v1/messages", textDelta("ok"));
        run(req("anthropic", fake.base(), "claude-haiku-5-5", "k", List.of(new ChatRequest.Part("Rules. ", true),
                new ChatRequest.Part("Plan. ", true), new ChatRequest.Part("Turn 3.", false)), List.of()));
        JsonNode content = fake.last().json().path("messages").get(0).path("content");
        assertEquals(3, content.size());
        assertFalse(content.get(0).has("cache_control"));
        assertEquals("ephemeral", content.get(1).path("cache_control").path("type").asText());
        assertFalse(content.get(2).has("cache_control"));
    }

    @Test
    void anOlderModelIsTriedOnceWithoutTheNewerSettings() {
        fake.reply("/v1/messages", 400, Map.of(),
                "{\"type\":\"error\",\"error\":{\"type\":\"invalid_request_error\",\"message\":\"output_config: Extra "
                + "inputs are not permitted\"}}")
                .ok("/v1/messages", textDelta("fine"));
        assertEquals("fine", run(req("anthropic", fake.base(), "claude-opus-5-5", "k")));
        assertEquals(2, fake.seen.size());
        JsonNode second = fake.last().json();
        assertFalse(second.has("output_config"));
        assertFalse(second.has("fallbacks"));
        assertEquals(8192, second.path("max_tokens").asInt());
        assertNull(fake.last().header("anthropic-beta"));
    }

    @Test
    void aRefusalIsRefused() {
        fake.ok("/v1/messages", textDelta("I "),
                sse("{\"type\":\"message_delta\",\"delta\":{\"stop_reason\":\"refusal\"}}"));
        assertEquals("refused", fails(req("anthropic", fake.base(), "claude-haiku-5-5", "k")).code());
    }

    @Test
    void anOverloadedStreamIsAServerError() {
        fake.ok("/v1/messages",
                sse("{\"type\":\"error\",\"error\":{\"type\":\"overloaded_error\",\"message\":\"Overloaded\"}}"));
        AiError e = fails(req("anthropic", fake.base(), "claude-haiku-5-5", "k"));
        assertEquals("upstream_error", e.code());
        assertEquals("server", e.reason());
    }

    @Test
    void claudeApiWithoutKeyOrSignInIsNoKey() {
        assertEquals("no_key", fails(req("anthropic", fake.base(), "claude-haiku-5-5", null)).code());
        assertTrue(fake.seen.isEmpty());
    }

    @Test
    void aLimitSaysWhenItOpensAgain() {
        fake.reply("/v1/messages", 429, Map.of("retry-after", "30", "anthropic-ratelimit-requests-remaining", "0"),
                "{\"type\":\"error\",\"error\":{\"type\":\"rate_limit_error\",\"message\":\"Number of requests has "
                + "exceeded your rate limit\"}}");
        AiError e = fails(req("anthropic", fake.base(), "claude-haiku-5-5", "k"));
        assertEquals("rate_limited", e.code());
        assertEquals(429, e.status());
        assertEquals("requests", e.reason());
        near(System.currentTimeMillis() + 30_000, (Long) e.body().get("retryAt"));
        assertFalse(call.sent, "a refused request is not counted as one");
    }

    // ---------- OpenAI-compatible ----------

    static String chunk(String content) {
        return sse("{\"choices\":[{\"index\":0,\"delta\":{\"content\":\"" + content + "\"}}]}");
    }

    @Test
    void openAiStyleStreamsUntilDone() {
        fake.reply("/v1/chat/completions", 200,
                Map.of("x-ratelimit-limit-requests", "1000", "x-ratelimit-remaining-requests", "988",
                "x-ratelimit-reset-requests", "2m59.56s", "x-ratelimit-limit-tokens", "6000",
                "x-ratelimit-remaining-tokens", "5800"),
                sse("{\"choices\":[{\"index\":0,\"delta\":{\"role\":\"assistant\"}}]}"), chunk("Hello"), 30,
                chunk(" there"),
                sse("{\"choices\":[{\"index\":0,\"delta\":{},\"finish_reason\":\"stop\"}]}"),
                sse("{\"choices\":[],\"usage\":{\"prompt_tokens\":40,\"completion_tokens\":2,\"total_tokens\":42}}"),
                sse("[DONE]"));
        long before = System.currentTimeMillis();
        assertEquals("Hello there", run(req("groq", fake.base() + "/v1/", "llama-x", "gsk-KEY")));
        FakeProvider.Seen s = fake.last();
        assertEquals("Bearer gsk-KEY", s.header("authorization"));
        assertTrue(s.json().path("stream_options").path("include_usage").asBoolean());
        assertEquals("Ask me about Java.", s.json().path("messages").get(0).path("content").asText());
        assertEquals(42, call.tokens);
        assertEquals(988, call.reported.path("requestsRemaining").asInt());
        assertEquals(6000, call.reported.path("tokensLimit").asInt());
        near(before + 179_560, call.reported.path("resetAt").asLong());
    }

    @Test
    void groqUsageInsideXGroqIsRead() {
        fake.ok("/v1/chat/completions", chunk("ok"),
                sse("{\"choices\":[],\"x_groq\":{\"usage\":{\"prompt_tokens\":7,\"completion_tokens\":3}}}"),
                sse("[DONE]"));
        run(req("groq", fake.base() + "/v1", "m", "k"));
        assertEquals(10, call.tokens);
    }

    @Test
    void imagesGoAsImageUrlParts() {
        fake.ok("/v1/chat/completions", chunk("ok"), sse("[DONE]"));
        run(req("openai", fake.base() + "/v1", "gpt-x", "k", prompt("Read this"),
                List.of(new ChatRequest.Image("image/jpeg", "/9j/4AAQ"))));
        JsonNode content = fake.last().json().path("messages").get(0).path("content");
        assertEquals("Read this", content.get(0).path("text").asText());
        assertEquals("data:image/jpeg;base64,/9j/4AAQ", content.get(1).path("image_url").path("url").asText());
    }

    @Test
    void noKeyMeansNoAuthorizationHeader() {
        fake.ok("/v1/chat/completions", chunk("ok"), sse("[DONE]"));
        run(req("custom", fake.base() + "/v1", "local-model", null));
        assertNull(fake.last().header("authorization"));
    }

    @Test
    void aContentFilterIsRefused() {
        fake.ok("/v1/chat/completions",
                sse("{\"choices\":[{\"index\":0,\"delta\":{},\"finish_reason\":\"content_filter\"}]}"));
        AiError e = fails(req("openai", fake.base() + "/v1", "m", "k"));
        assertEquals("refused", e.code());
        assertEquals("OpenAI blocked this request.", e.getMessage());
    }

    @Test
    void anErrorInTheStreamIsUpstreamError() {
        fake.ok("/v1/chat/completions", chunk("par"), sse("{\"error\":{\"message\":\"model crashed\"}}"));
        AiError e = fails(req("openrouter", fake.base() + "/v1", "m", "k"));
        assertEquals("upstream_error", e.code());
        assertEquals("OpenRouter: model crashed", e.getMessage());
        assertEquals("par", page.toString());
    }

    @Test
    void aTokenLimitSaysTokensAndWhen() {
        fake.reply("/v1/chat/completions", 429,
                Map.of("x-ratelimit-remaining-tokens", "0", "x-ratelimit-reset-tokens", "7.66s",
                "x-ratelimit-remaining-requests", "900", "x-ratelimit-reset-requests", "1h"),
                "{\"error\":{\"message\":\"Rate limit reached for tokens per minute\"}}");
        long before = System.currentTimeMillis();
        AiError e = fails(req("groq", fake.base() + "/v1", "m", "k"));
        assertEquals("rate_limited", e.code());
        assertEquals("tokens", e.reason());
        near(before + 7660, (Long) e.body().get("retryAt"));
    }

    @Test
    void streamOptionsAreDroppedWhenAServerDoesNotKnowThem() {
        fake.reply("/v1/chat/completions", 400, Map.of(),
                "{\"error\":{\"message\":\"Unrecognized request argument supplied: stream_options\"}}")
                .ok("/v1/chat/completions", chunk("ok"), sse("[DONE]"));
        assertEquals("ok", run(req("custom", fake.base() + "/v1", "m", null)));
        assertFalse(fake.last().json().has("stream_options"));
    }

    @Test
    void httpErrorsMapToCodes() {
        fake.reply("/a/chat/completions", 401, Map.of(), "{\"error\":{\"message\":\"Invalid API key\"}}");
        fake.reply("/b/chat/completions", 413, Map.of(), "{\"error\":{\"message\":\"Request too large\"}}");
        fake.reply("/c/chat/completions", 400, Map.of(),
                "{\"error\":{\"message\":\"This model's maximum context length is 8192 tokens\"}}");
        fake.reply("/d/chat/completions", 503, Map.of(), "upstream connect error");
        assertEquals("bad_key", fails(req("openai", fake.base() + "/a", "m", "k")).code());
        assertEquals("prompt_too_large", fails(req("openai", fake.base() + "/b", "m", "k")).code());
        assertEquals("prompt_too_large", fails(req("openai", fake.base() + "/c", "m", "k")).code());
        AiError down = fails(req("openai", fake.base() + "/d", "m", "k"));
        assertEquals("upstream_error", down.code());
        assertEquals("server", down.reason());
    }

    // ---------- Ollama ----------

    @Test
    void ollamaUsesItsOwnApiWithAContextSize() {
        fake.ok("/api/chat", "{\"message\":{\"role\":\"assistant\",\"content\":\"Hel\"},\"done\":false}\n", 30,
                "{\"message\":{\"role\":\"assistant\",\"content\":\"lo\"},\"done\":false}\n",
                "{\"message\":{\"role\":\"assistant\",\"content\":\"\"},\"done\":true,\"prompt_eval_count\":30,"
                + "\"eval_count\":2}\n");
        String longPrompt = "x".repeat(60_000);
        assertEquals("Hello", run(req("ollama", fake.base() + "/v1", "llama3.2", null, prompt(longPrompt), List.of())));
        JsonNode body = fake.last().json();
        assertEquals("/api/chat", fake.last().path());
        assertTrue(body.path("stream").asBoolean());
        assertEquals(24576, body.path("options").path("num_ctx").asInt());
        assertEquals(32, call.tokens);
    }

    @Test
    void contextSizeRule() {
        assertEquals(8192, com.rehearse.provider.ai.OllamaProvider.numCtx(100));
        assertEquals(24576, com.rehearse.provider.ai.OllamaProvider.numCtx(60_000));
        assertEquals(131072, com.rehearse.provider.ai.OllamaProvider.numCtx(10_000_000));
    }

    @Test
    void ollamaErrorsAreReadable() {
        fake.reply("/api/chat", 404, Map.of(), "{\"error\":\"model \\\"nope\\\" not found, try pulling it first\"}");
        AiError e = fails(req("ollama", fake.base() + "/v1", "nope", null));
        assertEquals("not_found", e.reason());
        assertTrue(e.getMessage().contains("not found, try pulling it first"), e.getMessage());

        fake.ok("/x/api/chat", "{\"error\":\"out of memory\"}\n");
        AiError mid = fails(req("ollama", fake.base() + "/x", "m", null));
        assertEquals("Ollama: out of memory", mid.getMessage());
    }

    // ---------- Gemini ----------

    static String gem(String json) {
        return sse(json);
    }

    @Test
    void geminiDropsThoughtsAndCountsTokens() {
        String path = "/v1beta/models/gemini-x:streamGenerateContent?alt=sse";
        fake.ok(path, gem("{\"candidates\":[{\"content\":{\"parts\":[{\"text\":\"thinking...\",\"thought\":true}]}}]}"),
                gem("{\"candidates\":[{\"content\":{\"parts\":[{\"text\":\"Tell me\"}]}}]}"),
                gem("{\"candidates\":[{\"content\":{\"parts\":[{\"text\":\" "
                        + "more.\"}]},\"finishReason\":\"STOP\"}],\"usageMetadata\":{\"totalTokenCount\":77}}"));
        String text = run(req("gemini", fake.base() + "/v1beta", "models/gemini-x", "AIza-KEY", prompt("Hi"),
                List.of(new ChatRequest.Image("image/webp", "UklGR"))));
        assertEquals("Tell me more.", text);
        assertEquals("AIza-KEY", fake.last().header("x-goog-api-key"));
        JsonNode parts = fake.last().json().path("contents").get(0).path("parts");
        assertEquals("image/webp", parts.get(0).path("inline_data").path("mime_type").asText());
        assertEquals("Hi", parts.get(1).path("text").asText());
        assertEquals(77, call.tokens);
    }

    @Test
    void geminiBlocksAreRefused() {
        fake.ok("/v1beta/models/a:streamGenerateContent?alt=sse",
                gem("{\"promptFeedback\":{\"blockReason\":\"SAFETY\"}}"));
        fake.ok("/v1beta/models/b:streamGenerateContent?alt=sse",
                gem("{\"candidates\":[{\"finishReason\":\"PROHIBITED_CONTENT\"}]}"));
        assertEquals("refused", fails(req("gemini", fake.base() + "/v1beta", "a", "k")).code());
        assertEquals("refused", fails(req("gemini", fake.base() + "/v1beta", "b", "k")).code());
    }

    @Test
    void geminiRetryInfoGivesRetryAt() {
        fake.reply("/v1beta/models/g:streamGenerateContent?alt=sse", 429, Map.of(),
                "{\"error\":{\"code\":429,\"message\":\"You exceeded your current quota. Quota exceeded for metric: "
                + "generate_content_free_tier_requests\","
                        + "\"details\":[{\"@type\":\"type.googleapis.com/google.rpc.RetryInfo\","
                        + "\"retryDelay\":\"37s\"}]}}");
        long before = System.currentTimeMillis();
        AiError e = fails(req("gemini", fake.base() + "/v1beta", "g", "k"));
        assertEquals("rate_limited", e.code());
        assertEquals("requests", e.reason());
        near(before + 37_000, (Long) e.body().get("retryAt"));
    }

    @Test
    void modelNamesAreSafeInThePath() {
        assertEquals("gemini-2.5_pro", com.rehearse.provider.ai.ChatHttp.pathPart("gemini-2.5_pro"));
        assertEquals("a%2F..%2Fb%3Fx", com.rehearse.provider.ai.ChatHttp.pathPart("a/../b?x"));
    }

    // ---------- network rules ----------

    @Test
    void aSilentProviderTimesOut() {
        fake.ok("/v1/chat/completions", chunk("first"), 4000, chunk("late"));
        long start = System.currentTimeMillis();
        AiError e = fails(req("custom", fake.base() + "/v1", "m", null));
        assertEquals("upstream_error", e.code());
        assertEquals("timeout", e.reason());
        assertEquals("first", page.toString());
        assertTrue(System.currentTimeMillis() - start < 3500);
    }

    @Test
    void anUnreachableProviderIsNetwork() throws Exception {
        int port;
        try (ServerSocket s = new ServerSocket(0)) {
            port = s.getLocalPort();
        }
        AiError e = fails(req("custom", "http://127.0.0.1:" + port + "/v1", "m", null));
        assertEquals("upstream_error", e.code());
        assertEquals("network", e.reason());
    }

    @Test
    void stoppingClosesTheConnection() throws Exception {
        List<Object> pieces = new ArrayList<>();
        for (int i = 0; i < 30; i++) {
            pieces.add(chunk("tick "));
            pieces.add(200);
        }
        fake.ok("/v1/chat/completions", pieces.toArray());
        Thread stopper = new Thread(() -> {
            try {
                Thread.sleep(500);
            } catch (InterruptedException ignored) {
                return;
            }
            call.cancel();
        });
        stopper.start();
        long start = System.currentTimeMillis();
        AiError e = fails(req("custom", fake.base() + "/v1", "m", null));
        assertEquals("cancelled", e.code());
        assertTrue(System.currentTimeMillis() - start < 2000);
        assertTrue(page.toString().startsWith("tick "));
        long end = System.currentTimeMillis() + 3000;
        while (!fake.clientLeft && System.currentTimeMillis() < end) {
            Thread.sleep(50);
        }
        assertTrue(fake.clientLeft, "the provider should see the connection close");
    }
}
