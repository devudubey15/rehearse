package com.rehearse.provider.ai;

import com.fasterxml.jackson.databind.JsonNode;
import com.rehearse.common.env.Env;
import com.rehearse.model.Providers;
import com.rehearse.service.AnthropicAuth;
import com.rehearse.service.Models;
import com.rehearse.service.Upstream;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** Workers AI has no OpenAI model list (GET …/ai/v1/models answers 405), so its own model search is used (AI-40). */
class CloudflareModelsTest {

    static final String ACCOUNT = "/client/v4/accounts/0123456789abcdef0123456789abcdef";
    static final String SEARCH = ACCOUNT + "/ai/models/search?task=Text%20Generation&per_page=100&page=";

    @TempDir
    Path tmp;

    FakeProvider fake;
    Models models;

    @BeforeEach
    void setUp() throws Exception {
        fake = new FakeProvider();
        Env env = new Env(Map.of(), tmp);
        models = new Models(TestChatProviders.http(new Upstream(env), new AnthropicAuth(env)));
    }

    @AfterEach
    void tearDown() {
        fake.close();
    }

    static String model(String name, String context) {
        String props = context == null ? "[]" : "[{\"property_id\":\"context_window\",\"value\":\"" + context + "\"}]";
        return "{\"id\":\"9f1c\",\"name\":\"" + name + "\",\"task\":{\"name\":\"Text Generation\"},\"properties\":"
                + props + "}";
    }

    @Test
    void listsTheTextModelsFromTheModelSearch() {
        fake.ok(SEARCH + "1", "{\"success\":true,\"result\":[" + model("@cf/meta/llama-3.1-8b-instruct", "128000") + ","
                + model("@hf/mistral/mistral-7b-instruct", null) + "," + model("", null) + "]}");
        JsonNode out = models.list(Providers.find("cloudflare"), fake.base() + ACCOUNT + "/ai/v1", "tok");
        assertEquals("[\"@cf/meta/llama-3.1-8b-instruct\",\"@hf/mistral/mistral-7b-instruct\"]",
                out.path("models").toString());
        assertEquals(128000, out.path("info").path("@cf/meta/llama-3.1-8b-instruct").path("context").asLong());
        assertEquals("GET", fake.last().method());
        assertEquals("Bearer tok", fake.last().header("authorization"));
    }

    @Test
    void readsTheNextPageWhileAPageIsFull() {
        List<String> first = new ArrayList<>();
        for (int i = 0; i < 100; i++) {
            first.add(model("@cf/m/" + (1000 + i), null));
        }
        fake.ok(SEARCH + "1", "{\"result\":[" + String.join(",", first) + "]}");
        fake.ok(SEARCH + "2", "{\"result\":[" + model("@cf/m/last", null) + "]}");
        JsonNode out = models.list(Providers.find("cloudflare"), fake.base() + ACCOUNT + "/ai/v1/", "tok");
        assertEquals(101, out.path("models").size());
        assertTrue(out.path("models").toString().contains("@cf/m/last"));
        assertEquals(2, fake.seen.size());
    }
}
