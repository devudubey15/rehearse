package com.rehearse.controller;

import com.rehearse.app.Ai;
import com.rehearse.app.Api;
import com.rehearse.app.ApiTestBase;
import com.rehearse.app.AppContext;
import com.rehearse.model.Provider;
import com.rehearse.model.Providers;
import com.rehearse.provider.ai.TestChatProviders;
import com.rehearse.service.AiError;
import com.rehearse.service.Models;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.env.Env;
import com.rehearse.common.json.Json;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.PosixFilePermissions;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** GET/POST /api/config, GET /api/models and PUT /api/ai/chain (docs/api/06-settings-and-ai.md). */
class AiControllerTest extends ApiTestBase {

    static final String KEY = "sk-test-SECRET-1234567890";

    Path bin;
    Ai ai;
    Api api;
    HttpServer fake;
    /** Models the fake chat server answers "limit reached" for right now, and every model it was asked for. */
    final java.util.Set<String> busyNow = java.util.concurrent.ConcurrentHashMap.newKeySet();
    final List<String> asked = new java.util.concurrent.CopyOnWriteArrayList<>();
    /** What the fake provider received, by path: the headers it cares about. */
    final Map<String, Map<String, String>> seen = new ConcurrentHashMap<>();

    @Override
    protected Api api(AppContext app) {
        try {
            bin = Files.createDirectories(tmp.resolve("bin"));
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
        // A PATH with only our own folder and an empty home: no real claude or ant is found.
        Env env = new Env(Map.of("PATH", bin.toString()), tmp.resolve("home"));
        ai = new Ai(env, app.dirs.configFile());
        api = new Api(app, ai);
        return api;
    }

    @AfterEach
    void stopFake() {
        if (fake != null) {
            fake.stop(0);
        }
    }

    /** A provider on 127.0.0.1 that answers each path with a fixed status and body. */
    String fakeProvider(Map<String, Object[]> replies) throws IOException {
        fake = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        fake.createContext("/", ex -> {
            String path = ex.getRequestURI().getPath()
                    + (ex.getRequestURI().getRawQuery() == null ? "" : "?" + ex.getRequestURI().getRawQuery());
            Map<String, String> h = new ConcurrentHashMap<>();
            for (String name : List.of("Authorization", "X-api-key", "Anthropic-version", "X-goog-api-key")) {
                String v = ex.getRequestHeaders().getFirst(name);
                if (v != null) {
                    h.put(name.toLowerCase(), v);
                }
            }
            seen.put(path, h);
            Object[] r = replies.get(path);
            int status = r == null ? 404 : (int) r[0];
            byte[] body = (r == null ? "{\"error\":{\"message\":\"no such path\"}}" : (String) r[1])
                    .getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().set("Content-Type", "application/json");
            ex.sendResponseHeaders(status, body.length);
            try (OutputStream out = ex.getResponseBody()) {
                out.write(body);
            }
        });
        fake.start();
        return "http://127.0.0.1:" + fake.getAddress().getPort();
    }

    void script(String name, String body) throws IOException {
        Path p = bin.resolve(name);
        Files.writeString(p, "#!/bin/sh\n" + body + "\n");
        Files.setPosixFilePermissions(p, PosixFilePermissions.fromString("rwx------"));
    }

    JsonNode provider(JsonNode config, String id) {
        for (JsonNode p : config.path("providers")) {
            if (p.path("account").asText().equals(id)) {
                return p;
            }
        }
        throw new AssertionError("no provider " + id);
    }

    // ---------- GET /api/config ----------

    @Test
    void configListsEveryProviderWithTheNewFields() throws Exception {
        Reply r = get("/api/config");
        assertEquals(200, r.status());
        assertEquals(Providers.ALL.size(), r.json().path("providers").size());
        JsonNode gemini = provider(r.json(), "gemini");
        assertEquals("gemini", gemini.path("account").asText());
        assertFalse(gemini.path("hasKey").asBoolean());
        assertFalse(gemini.path("ready").asBoolean());
        assertEquals("no_key", gemini.path("notReady").asText());
        assertEquals("yes", gemini.path("free").asText());
        assertEquals("day", gemini.path("limitEvery").asText());
        assertEquals("month", provider(r.json(), "mistral").path("limitEvery").asText());
        assertEquals("once", provider(r.json(), "qwen").path("limitEvery").asText());
        assertEquals("none", provider(r.json(), "ollama").path("limitEvery").asText());
        for (Provider p : Providers.ALL) {
            assertTrue(p.id().equals("custom") || Providers.LIMIT_EVERY.containsKey(p.id()),
                    "AI-42: a tag for " + p.id());
        }
        assertTrue(gemini.path("keyUrl").asText().startsWith("https://"));
        assertTrue(gemini.has("training") && gemini.path("training").isNull());
        assertEquals("cli_missing", provider(r.json(), "claude-code").path("notReady").asText());
        assertTrue(r.json().path("chain").isArray() && r.json().path("chain").isEmpty());
        assertEquals("gemini", r.json().path("freeSetup").path("main").asText());
    }

    @Test
    void claudeCodeIsReadyWhenTheCliIsOnPath() throws Exception {
        script("claude", "exit 0");
        JsonNode cc = provider(get("/api/config").json(), "claude-code");
        assertTrue(cc.path("ready").asBoolean());
        assertTrue(cc.path("notReady").isNull());
        assertEquals("sonnet", cc.path("models").path("main").asText());
    }

    @Test
    void aDamagedConfigFileStillGivesTheList() throws Exception {
        Files.createDirectories(app.dirs.configDir());
        Files.writeString(app.dirs.configFile(), "{not json");
        Reply r = get("/api/config");
        assertEquals(200, r.status());
        assertEquals(Providers.ALL.size(), r.json().path("providers").size());
    }

    // ---------- POST /api/config ----------

    @Test
    void savingAKeyNeverSendsItBack() throws Exception {
        Reply saved = post("/api/config",
                j("{provider:'groq', models:{fast:'llama-small', main:'llama-big', best:''}, key:'" + KEY + "'}"));
        assertEquals(200, saved.status());
        assertTrue(saved.json().path("ok").asBoolean());

        Reply r = get("/api/config");
        assertFalse(r.text().contains(KEY), "the key must never reach the page");
        JsonNode groq = provider(r.json(), "groq");
        assertTrue(groq.path("hasKey").asBoolean());
        assertTrue(groq.path("ready").asBoolean());
        assertEquals("llama-big", groq.path("models").path("main").asText());
        assertFalse(groq.has("key"));

        // The file has the key, "v": 1, mode 600, in a folder with mode 700 (SEC-05).
        String file = Files.readString(app.dirs.configFile());
        assertTrue(file.contains(KEY));
        assertEquals(1, LOOSE.readTree(file).path("v").asInt());
        assertEquals("rw-------", PosixFilePermissions.toString(Files.getPosixFilePermissions(app.dirs.configFile())));
        assertEquals("rwx------", PosixFilePermissions.toString(Files.getPosixFilePermissions(app.dirs.configDir())));
    }

    @Test
    void anEmptyKeyKeepsTheSavedOne() throws Exception {
        post("/api/config", j("{provider:'openai', models:{main:'gpt-a'}, key:'" + KEY + "'}"));
        post("/api/config", j("{provider:'openai', models:{main:'gpt-b'}, key:''}"));
        post("/api/config", j("{provider:'openai', models:{main:'gpt-c'}}"));
        assertEquals(KEY, api.aiSettings().key("openai"));
        assertEquals("gpt-c", provider(get("/api/config").json(), "openai").path("models").path("main").asText());
    }

    @Test
    void baseIsSavedOnlyWhereItCanBeEdited() throws Exception {
        post("/api/config", j("{provider:'openai', base:'http://evil.example/v1', models:{main:'m'}}"));
        assertEquals("https://api.openai.com/v1", provider(get("/api/config").json(), "openai").path("base").asText());
        post("/api/config", j("{provider:'ollama', base:'http://127.0.0.1:9999/v1', models:{main:'m'}}"));
        assertEquals("http://127.0.0.1:9999/v1", provider(get("/api/config").json(), "ollama").path("base").asText());
    }

    @Test
    void badSettingsAre400() throws Exception {
        Reply unknown = post("/api/config", j("{provider:'nope', models:{}}"));
        assertEquals(400, unknown.status());
        assertEquals("bad_request", unknown.code());
        Reply badBase = post("/api/config", j("{provider:'custom', base:'file:///etc/passwd', models:{main:'m'}}"));
        assertEquals(400, badBase.status());
        assertFalse(Files.exists(app.dirs.configFile()), "nothing is saved after an error");
    }

    @Test
    void settingsNeedNoWriterRole() throws Exception {
        Reply r = call("POST", "/api/config", j("{provider:'gemini', models:{main:'g'}, key:'k'}"),
                "window-bbbbbbbbbbbb2");
        assertEquals(200, r.status());
        Reply chain = call("PUT", "/api/ai/chain", j("{order:['gemini']}"), null);
        assertEquals(200, chain.status());
    }

    // ---------- DELETE /api/config/{provider}/key and /api/config/{provider} ----------

    @Test
    void removingTheKeyKeepsBaseAndModels() throws Exception {
        post("/api/config",
                j("{provider:'ollama', base:'http://127.0.0.1:9999/v1', models:{main:'m'}, key:'" + KEY + "'}"));
        Reply r = delete("/api/config/ollama/key");
        assertEquals(200, r.status());
        assertTrue(r.json().path("ok").asBoolean());
        assertNull(api.aiSettings().key("ollama"));
        assertFalse(Files.readString(app.dirs.configFile()).contains(KEY), "the key is gone from the file");
        JsonNode ollama = provider(get("/api/config").json(), "ollama");
        assertFalse(ollama.path("hasKey").asBoolean());
        assertEquals("http://127.0.0.1:9999/v1", ollama.path("base").asText());
        assertEquals("m", ollama.path("models").path("main").asText());
        assertEquals("rw-------", PosixFilePermissions.toString(Files.getPosixFilePermissions(app.dirs.configFile())));
    }

    @Test
    void removingAKeyThatIsNotThereIsFine() throws Exception {
        assertEquals(200, delete("/api/config/groq/key").status());
        assertFalse(Files.exists(app.dirs.configFile()), "nothing to remove, nothing written");
    }

    @Test
    void aProviderWithoutItsKeyIsNotReady() throws Exception {
        post("/api/config", j("{provider:'groq', models:{main:'x'}, key:'k'}"));
        delete("/api/config/groq/key");
        assertEquals("no_key", provider(get("/api/config").json(), "groq").path("notReady").asText());
    }

    @Test
    void removingAProviderDropsItsSettingsAndItsPlaceInTheChain() throws Exception {
        post("/api/config", j("{provider:'groq', models:{main:'x'}, key:'" + KEY + "'}"));
        post("/api/config", j("{provider:'gemini', models:{main:'g'}, key:'k2'}"));
        put("/api/ai/chain", j("{order:['groq','gemini','ollama']}"));

        Reply r = delete("/api/config/groq");
        assertEquals(200, r.status());
        assertEquals("[\"gemini\",\"ollama\"]", r.json().path("chain").toString());
        assertFalse(r.text().contains(KEY));

        JsonNode conf = get("/api/config").json();
        assertEquals("[\"gemini\",\"ollama\"]", conf.path("chain").toString());
        JsonNode groq = provider(conf, "groq");
        assertFalse(groq.isMissingNode(), "still listed, so it can be added again");
        assertFalse(groq.path("hasKey").asBoolean());
        assertEquals("k2", api.aiSettings().key("gemini"), "other providers are untouched");
        assertFalse(Files.readString(app.dirs.configFile()).contains(KEY));
    }

    @Test
    void theLastProviderCanLeaveTheChain() throws Exception {
        put("/api/ai/chain", j("{order:['gemini']}"));
        Reply r = delete("/api/config/gemini");
        assertEquals(200, r.status());
        assertTrue(r.json().path("chain").isEmpty());
    }

    @Test
    void removingUnknownProvidersIs400Not403() throws Exception {
        for (String path : List.of("/api/config/nope", "/api/config/nope/key")) {
            Reply r = delete(path);
            assertEquals(400, r.status(), path);
            assertEquals("bad_request", r.code());
        }
    }

    @Test
    void removingNeedsNoWriterRoleButNeedsTheToken() throws Exception {
        assertEquals(200, call("DELETE", "/api/config/groq/key", null, "window-bbbbbbbbbbbb2").status());
        assertEquals(200, call("DELETE", "/api/config/groq", null, null).status());
        post("/api/config", j("{provider:'groq', models:{main:'x'}, key:'k'}"));
        java.net.http.HttpRequest noToken = java.net.http.HttpRequest.newBuilder(
                java.net.URI.create("http://127.0.0.1:" + server.port() + "/api/config/groq/key")).DELETE().build();
        assertEquals(403, http.send(noToken, java.net.http.HttpResponse.BodyHandlers.ofString()).statusCode());
        assertEquals("k", api.aiSettings().key("groq"), "without the token nothing is removed");
    }

    // ---------- several keys (AI-36) and your own AI (AI-37) ----------

    @Test
    void anotherKeyAddsANumberedAccountJustAfterItsProvider() throws Exception {
        post("/api/config", j("{provider:'gemini', models:{main:'g-main'}, key:'" + KEY + "'}"));
        put("/api/ai/chain", j("{order:['gemini','groq','ollama']}"));

        Reply r = post("/api/config/gemini/accounts", j("{}"));
        assertEquals(200, r.status());
        assertEquals("gemini.2", r.json().path("account").asText());
        assertEquals("[\"gemini\",\"gemini.2\",\"groq\",\"ollama\"]", r.json().path("chain").toString());

        JsonNode conf = get("/api/config").json();
        JsonNode two = provider(conf, "gemini.2");
        assertEquals("gemini", two.path("id").asText());
        assertEquals("Google Gemini 2", two.path("name").asText());
        assertTrue(two.path("extra").asBoolean());
        assertFalse(two.path("hasKey").asBoolean(), "a new account has no key");
        assertEquals("g-main", two.path("models").path("main").asText(), "models come from the first account");
        assertEquals("no_key", two.path("notReady").asText());
        assertEquals(Providers.ALL.size() + 1, conf.path("providers").size());

        // its own key: the first account's key stays
        post("/api/config", j("{provider:'gemini.2', models:{main:'g-main'}, key:'second-key-123456'}"));
        assertEquals("second-key-123456", api.aiSettings().account("gemini.2").key());
        assertEquals(KEY, api.aiSettings().key("gemini"));
        assertTrue(provider(get("/api/config").json(), "gemini.2").path("ready").asBoolean());

        // the next one is number 3, and usage lists every account
        assertEquals("gemini.3", post("/api/config/gemini.2/accounts", j("{}")).json().path("account").asText());
        JsonNode usage = get("/api/ai/usage").json().path("providers");
        assertEquals(Providers.ALL.size() + 2, usage.size());
        assertEquals(200, put("/api/ai/limits/gemini.2", j("{requestsPerDay: 50}")).status());
    }

    @Test
    void eachAccountUsesItsOwnKey() throws Exception {
        String base = fakeProvider(Map.of("/v1/models", new Object[] {200, "{\"data\":[{\"id\":\"m1\"}]}"}));
        post("/api/config", j("{provider:'custom', base:'" + base + "/v1', models:{main:'m1'}, key:'first-key-1234'}"));
        String id = post("/api/config/custom/accounts", j("{}")).json().path("account").asText();
        assertEquals("custom.2", id);
        assertEquals(base + "/v1", provider(get("/api/config").json(), id).path("base").asText(),
                "the address comes along");
        post("/api/config",
                j("{provider:'custom.2', base:'" + base + "/v1', models:{main:'m1'}, key:'second-key-1234'}"));
        assertEquals("[\"m1\"]", get("/api/models?provider=custom.2").json().path("models").toString());
        assertEquals("Bearer second-key-1234", seen.get("/v1/models").get("authorization"));
        get("/api/models?provider=custom");
        assertEquals("Bearer first-key-1234", seen.get("/v1/models").get("authorization"));
    }

    @Test
    void someAisHaveOnlyOneAccountAndAtMostNine() throws Exception {
        for (String id : List.of("claude-code", "ollama")) {
            Reply r = post("/api/config/" + id + "/accounts", j("{}"));
            assertEquals(400, r.status(), id);
            assertFalse(provider(get("/api/config").json(), id).path("canAddAccount").asBoolean());
        }
        assertEquals(400, post("/api/config/nope/accounts", j("{}")).status());
        for (int n = 2; n <= 9; n++) {
            assertEquals("groq." + n, post("/api/config/groq/accounts", j("{}")).json().path("account").asText());
        }
        assertEquals(400, post("/api/config/groq/accounts", j("{}")).status());
        assertFalse(provider(get("/api/config").json(), "groq").path("canAddAccount").asBoolean());
        assertEquals(400, post("/api/config", j("{provider:'groq.10', models:{}}")).status(),
                "only accounts that exist");
    }

    @Test
    void removingAnAddedAccountDeletesIt() throws Exception {
        post("/api/config/groq/accounts", j("{}"));
        post("/api/config", j("{provider:'groq.2', models:{main:'x'}, key:'" + KEY + "'}"));
        Reply r = delete("/api/config/groq.2");
        assertEquals(200, r.status());
        assertFalse(r.json().path("chain").toString().contains("groq.2"));
        assertEquals(Providers.ALL.size(), get("/api/config").json().path("providers").size());
        assertFalse(Files.readString(app.dirs.configFile()).contains(KEY));
        assertEquals("groq.2", post("/api/config/groq/accounts", j("{}")).json().path("account").asText(),
                "the number is free again");
    }

    @Test
    void yourOwnAiWorksLikeOther() throws Exception {
        String base = fakeProvider(Map.of("/v1/models", new Object[] {200, "{\"data\":[{\"id\":\"tiny\"}]}"}));
        put("/api/ai/chain", j("{order:['gemini','ollama']}"));
        Reply r = post("/api/config/providers", j("{name:'  Together  AI ', base:'" + base + "/v1'}"));
        assertEquals(200, r.status());
        assertEquals("my-together-ai", r.json().path("account").asText());
        assertEquals("[\"gemini\",\"my-together-ai\",\"ollama\"]", r.json().path("chain").toString());

        JsonNode mine = provider(get("/api/config").json(), "my-together-ai");
        assertEquals("Together AI", mine.path("name").asText());
        assertTrue(mine.path("userAdded").asBoolean());
        assertTrue(mine.path("editableBase").asBoolean());
        assertFalse(mine.path("vision").asBoolean());
        assertEquals(base + "/v1", mine.path("base").asText());
        assertEquals("no_model", mine.path("notReady").asText(), "a key is optional, a model is not");
        assertEquals("[\"tiny\"]", get("/api/models?provider=my-together-ai").json().path("models").toString());
        post("/api/config", j("{provider:'my-together-ai', base:'" + base + "/v1', models:{main:'tiny'}}"));
        assertTrue(provider(get("/api/config").json(), "my-together-ai").path("ready").asBoolean());

        // the same name again is refused; a second account is fine
        assertEquals(400, post("/api/config/providers", j("{name:'together ai', base:'" + base + "/v1'}")).status());
        assertEquals("my-together-ai.2",
                post("/api/config/my-together-ai/accounts", j("{}")).json().path("account").asText());

        // removing it deletes it with its accounts
        Reply gone = delete("/api/config/my-together-ai");
        assertEquals("[\"gemini\",\"ollama\"]", gone.json().path("chain").toString());
        assertEquals(Providers.ALL.size(), get("/api/config").json().path("providers").size());
        assertFalse(Files.readString(app.dirs.configFile()).contains("my-together"));
    }

    @Test
    void yourOwnAiNeedsANameAndAnAddress() throws Exception {
        assertEquals(400, post("/api/config/providers", j("{name:'', base:'https://x.example/v1'}")).status());
        assertEquals(400, post("/api/config/providers", j("{name:'X', base:'file:///etc/passwd'}")).status());
        assertEquals(400,
                post("/api/config/providers", j("{name:'Google Gemini', base:'https://x.example/v1'}")).status(),
                "a table name");
        assertEquals("my-ai",
                post("/api/config/providers", j("{name:'???', base:'https://x.example/v1'}")).json().path("account")
                .asText());
        assertEquals("my-ai-2",
                post("/api/config/providers", j("{name:'!!!', base:'https://x.example/v1'}")).json().path("account")
                .asText());
    }

    @Test
    void cloudflareNeedsItsAddress() throws Exception {
        JsonNode cf = provider(get("/api/config").json(), "cloudflare");
        assertTrue(cf.path("editableBase").asBoolean());
        assertTrue(cf.path("baseHint").asText().contains("<account ID>"));
        post("/api/config", j("{provider:'cloudflare', models:{main:'@cf/x'}, key:'" + KEY + "'}"));
        assertEquals("no_base", provider(get("/api/config").json(), "cloudflare").path("notReady").asText());
        assertEquals("Enter your Cloudflare Account ID first.",
                get("/api/models?provider=cloudflare").json().path("error").asText());
        // AI-40: only a Workers AI address with a 32-character account ID, never the token check address
        Reply bad = post("/api/config",
                j("{provider:'cloudflare', models:{main:'@cf/x'}, "
                        + "base:'https://api.cloudflare.com/client/v4/user/tokens/verify'}"));
        assertEquals(400, bad.status());
        assertTrue(bad.json().path("message").asText().contains("Account ID"));
        String good = "https://api.cloudflare.com/client/v4/accounts/0123456789abcdef0123456789abcdef/ai/v1";
        assertEquals(200,
                post("/api/config", j("{provider:'cloudflare', models:{main:'@cf/x'}, base:'" + good + "'}")).status());
        JsonNode after = provider(get("/api/config").json(), "cloudflare");
        assertEquals(good, after.path("base").asText());
        assertTrue(after.path("notReady").isNull() || after.path("notReady").asText().isEmpty()
                || !after.path("notReady").asText().equals("no_base"));
    }

    // ---------- testing a key (AI-38) ----------

    /** An OpenAI-style chat server: the model in the body decides the reply; any other key is refused. */
    String fakeChat(String goodKey) throws IOException {
        fake = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        fake.createContext("/", ex -> {
            String body = new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
            String auth = ex.getRequestHeaders().getFirst("Authorization");
            int status;
            String out;
            String type = "application/json";
            java.util.regex.Matcher mm = java.util.regex.Pattern.compile("\"model\"\\s*:\\s*\"([^\"]+)\"")
                    .matcher(body);
            String model = mm.find() ? mm.group(1) : "";
            asked.add(model);
            if (!("Bearer " + goodKey).equals(auth)) {
                status = 401;
                out = "{\"error\":{\"message\":\"bad key\"}}";
            } else if (busyNow.contains(model)) {
                status = 429;
                out = "{\"error\":{\"message\":\"Too many requests\"}}";
                ex.getResponseHeaders().set("retry-after", "300");
            } else if (body.contains("\"paid-model\"")) {
                status = 429;
                out = "{\"error\":{\"message\":\"Quota exceeded for metric: free_tier_requests, limit: 0, model: "
                        + "paid-model\"}}";
            } else if (body.contains("\"busy-model\"")) {
                status = 429;
                out = "{\"error\":{\"message\":\"Too many requests, limit: 15 per minute\"}}";
            } else if (body.contains("\"agent-model\"")) {
                status = 400;
                out = "{\"error\":{\"message\":\"This model only supports Interactions API.\"}}";
            } else if (body.contains("\"daily-model\"")) {
                status = 429;
                out = "{\"errors\":[{\"message\":\"You have used up your daily free allocation of 10,000 neurons.\"}]}";
            } else if (body.contains("\"plan-model\"")) {
                status = 402;
                out = "{\"message\":\"You need a subscription to access this API.\"}";
            } else if (body.contains("\"closed-model\"")) {
                status = 403;
                out = "{\"errors\":[{\"message\":\"Forbidden\",\"code\":10000}]}";
            } else if (body.contains("\"gone-model\"")) {
                status = 404;
                out = "{\"error\":{\"message\":\"no such model\"}}";
            } else {
                status = 200;
                type = "text/event-stream";
                out = "data: {\"choices\":[{\"delta\":{\"content\":\"OK\"}}]}\n\ndata: [DONE]\n\n";
                ex.getResponseHeaders().set("x-ratelimit-limit-requests", "1000");
                ex.getResponseHeaders().set("x-ratelimit-remaining-requests", "999");
            }
            byte[] b = out.getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().set("Content-Type", type);
            ex.sendResponseHeaders(status, b.length);
            try (OutputStream o = ex.getResponseBody()) {
                o.write(b);
            }
        });
        fake.start();
        return "http://127.0.0.1:" + fake.getAddress().getPort() + "/v1";
    }

    @Test
    void aKeyTestSaysWhichModelsWorkAndKeepsIt() throws Exception {
        String base = fakeChat("good-key-1234");
        post("/api/config",
                j("{provider:'custom', base:'" + base + "', models:{main:'ok-model'}, key:'good-key-1234'}"));
        assertEquals("not_checked", provider(get("/api/config").json(), "custom").path("check").asText(),
                "Ready only after a check (AI-10)");
        Reply r = post("/api/ai/test/custom",
                j("{models:['ok-model','paid-model','busy-model','gone-model','ok-model','agent-model']}"));
        assertEquals(200, r.status());
        assertEquals("ok", provider(get("/api/config").json(), "custom").path("check").asText());
        JsonNode res = r.json().path("results");
        assertEquals(5, res.size(), "duplicates count once");
        assertEquals("not_chat", res.get(4).path("code").asText());
        assertTrue(res.get(0).path("ok").asBoolean());
        assertTrue(res.get(0).has("ms"));
        assertEquals("not_free", res.get(1).path("code").asText());
        assertEquals("limited", res.get(2).path("code").asText());
        assertEquals("not_found", res.get(3).path("code").asText());
        assertFalse(r.text().contains("good-key-1234"), "never the key");

        // counted like any call, and the reported limit is kept (AI-32)
        JsonNode u = r.json().path("usage");
        assertTrue(u.path("requests").asInt() >= 1);
        assertEquals(1000, u.path("limit").path("requests").asInt());
        assertEquals("provider", u.path("limit").path("source").asText());

        JsonNode checked = provider(get("/api/config").json(), "custom").path("checked");
        assertTrue(checked.path("ok-model").path("ok").asBoolean());
        assertEquals("not_free", checked.path("paid-model").path("code").asText());
        assertTrue(checked.path("ok-model").path("at").asLong() > 0);
    }

    /** POST /api/chat, keeping the reply headers. */
    java.net.http.HttpResponse<String> chatRaw(String loose) throws Exception {
        return http.send(
                java.net.http.HttpRequest.newBuilder(
                java.net.URI.create("http://127.0.0.1:" + server.port() + "/api/chat"))
                .header("X-MI-Token", server.token())
                .POST(java.net.http.HttpRequest.BodyPublishers.ofString(j(loose).toString())).build(),
                java.net.http.HttpResponse.BodyHandlers.ofString());
    }

    @Test
    void theNextWorkingModelAnswersWhenTheChosenOneIsAtItsLimit() throws Exception {
        String base = fakeChat("good-key-1234");
        post("/api/config",
                j("{provider:'custom', base:'" + base
                + "', models:{fast:'big-model', main:'big-model', best:'big-model'}, key:'good-key-1234'}"));
        assertEquals(200,
                post("/api/ai/test/custom", j("{models:['big-model','quick-lite','other-model','paid-model']}"))
                .status());

        busyNow.add("big-model");
        asked.clear();
        var r = chatRaw("{provider:'custom', tier:'quick', prompt:'Hi'}");
        assertEquals(200, r.statusCode(), r.body());
        assertEquals("OK", r.body());
        assertEquals("other-model", r.headers().firstValue("X-Rehearse-Model").orElse(null),
                "AI-39: the same kind (full) first");
        assertEquals(List.of("big-model", "other-model"), asked);

        asked.clear();
        assertEquals(200, chatRaw("{provider:'custom', prompt:'Hi again'}").statusCode());
        assertEquals(List.of("other-model"), asked, "a model at its limit is skipped until it opens");

        busyNow.add("other-model");
        busyNow.add("quick-lite");
        asked.clear();
        r = chatRaw("{provider:'custom', prompt:'Third'}");
        assertEquals(429, r.statusCode());
        assertEquals("rate_limited", Json.MAPPER.readTree(r.body()).path("code").asText());
        assertEquals(List.of("other-model", "quick-lite"), asked, "never a model that did not work in the check");
        r = chatRaw("{provider:'custom', prompt:'Fourth'}");
        assertEquals(429, r.statusCode());
        assertTrue(Json.MAPPER.readTree(r.body()).path("retryAt").asLong() > System.currentTimeMillis(),
                "all limited: the soonest retryAt");
    }

    @Test
    void everyTierUsesTheOneModel() throws Exception {
        String base = fakeChat("good-key-1234");
        post("/api/config",
                j("{provider:'custom', base:'" + base
                + "', models:{fast:'small-x', main:'main-x', best:'best-x'}, key:'good-key-1234'}"));
        for (String tier : List.of("quick", "default", "complex")) {
            asked.clear();
            assertEquals(200, chatRaw("{provider:'custom', tier:'" + tier + "', prompt:'Hi'}").statusCode());
            assertEquals(List.of("main-x"), asked, "AI-06: " + tier);
        }
    }

    @Test
    void aBadKeyStopsTheTest() throws Exception {
        String base = fakeChat("good-key-1234");
        post("/api/config", j("{provider:'custom', base:'" + base + "', models:{main:'a'}, key:'wrong-key-1234'}"));
        JsonNode res = post("/api/ai/test/custom", j("{models:['a','b','c']}")).json().path("results");
        for (JsonNode one : res) {
            assertEquals("bad_key", one.path("code").asText());
        }
        assertEquals("bad_key", provider(get("/api/config").json(), "custom").path("check").asText());
        // a new key is not checked yet
        post("/api/config", j("{provider:'custom', base:'" + base + "', models:{main:'a'}, key:'good-key-1234'}"));
        assertEquals("not_checked", provider(get("/api/config").json(), "custom").path("check").asText());
        post("/api/ai/test/custom", j("{models:['a']}"));
        assertEquals("ok", provider(get("/api/config").json(), "custom").path("check").asText());
    }

    @Test
    void aModelClosedToTheKeyIsNotABadKey() throws Exception {
        String base = fakeChat("good-key-1234");
        post("/api/config", j("{provider:'custom', base:'" + base + "', models:{main:'a'}, key:'good-key-1234'}"));
        // the page checks one model per request; "worked" says an earlier one of this check answered
        assertTrue(post("/api/ai/test/custom", j("{models:['a']}")).json().path("results").get(0).path("ok")
                .asBoolean());
        JsonNode closed = post("/api/ai/test/custom", j("{models:['closed-model'], worked:true}")).json()
                .path("results").get(0);
        assertEquals("no_access", closed.path("code").asText());
        JsonNode p = provider(get("/api/config").json(), "custom");
        assertEquals("ok", p.path("check").asText());
        assertTrue(p.path("checked").path("a").path("ok").asBoolean(), "a refused model never marks the others bad");
        // in one request too: after a model worked, a 403 does not stop the check
        JsonNode res = post("/api/ai/test/custom", j("{models:['a','closed-model','b']}")).json().path("results");
        assertEquals("no_access", res.get(1).path("code").asText());
        assertTrue(res.get(2).path("ok").asBoolean());
        // without a working model first, a 403 is still a bad key
        assertEquals("bad_key",
                post("/api/ai/test/custom", j("{models:['closed-model']}")).json().path("results").get(0).path("code")
                .asText());
    }

    @Test
    void anAccountThatNeedsAPlanStopsTheTestAndSaysWhy() throws Exception {
        String base = fakeChat("good-key-1234");
        post("/api/config", j("{provider:'custom', base:'" + base + "', models:{main:'a'}, key:'good-key-1234'}"));
        asked.clear();
        JsonNode res = post("/api/ai/test/custom", j("{models:['plan-model','a','b']}")).json().path("results");
        assertEquals(List.of("plan-model"), asked, "402 is about the account: the other models are not tried");
        for (JsonNode one : res) {
            assertEquals("needs_plan", one.path("code").asText());
            assertEquals("You need a subscription to access this API.", one.path("message").asText());
        }
        assertTrue(res.get(1).path("notTried").asBoolean());
        JsonNode p = provider(get("/api/config").json(), "custom");
        assertEquals("needs_plan", p.path("check").asText());
        assertEquals("You need a subscription to access this API.",
                p.path("checked").path("plan-model").path("message").asText());
        // an account that worked before and now answers 402 (its credit ended) is not Ready any more
        post("/api/ai/test/custom", j("{models:['a']}"));
        assertEquals("ok", provider(get("/api/config").json(), "custom").path("check").asText());
        post("/api/ai/test/custom", j("{models:['plan-model']}"));
        JsonNode after = provider(get("/api/config").json(), "custom");
        assertEquals("needs_plan", after.path("check").asText());
        assertEquals("needs_plan", after.path("checked").path("a").path("code").asText());
    }

    @Test
    void aDailyLimitReachedInAChatIsLearned() throws Exception {
        String base = fakeChat("good-key-1234");
        post("/api/config", j("{provider:'custom', base:'" + base + "', models:{main:'a'}, key:'good-key-1234'}"));
        for (int i = 0; i < 3; i++) {
            assertEquals(200, chatRaw("{provider:'custom', prompt:'Hi'}").statusCode());
        }
        post("/api/config", j("{provider:'custom', base:'" + base + "', models:{main:'daily-model'}}"));
        chatRaw("{provider:'custom', prompt:'Hi'}");
        JsonNode mine = null;
        for (JsonNode u : get("/api/ai/usage").json().path("providers")) {
            if (u.path("account").asText().equals("custom")) {
                mine = u;
            }
        }
        // this fake also sends its limit in headers: the AI's own number comes first (AI-41)
        assertEquals("provider", mine.path("limit").path("source").asText(), mine.toString());
        JsonNode file = Json.MAPPER.readTree(tmp.resolve("share/rehearse/data/ai-usage/custom.json").toFile());
        JsonNode learned = file.path("learned");
        assertEquals(1, learned.size(), file.toString());
        assertEquals(3, learned.elements().next().path("requests").asInt(), "the 3 answered requests before the limit");
    }

    @Test
    void publishedLimitsShowUntilTheAiTellsItsOwn() throws Exception {
        JsonNode usage = get("/api/ai/usage").json().path("providers");
        JsonNode samba = null;
        for (JsonNode u : usage) {
            if (u.path("account").asText().equals("sambanova")) {
                samba = u;
            }
        }
        assertEquals(20, samba.path("limit").path("requests").asInt());
        assertEquals(200000, samba.path("limit").path("tokens").asInt());
        assertEquals("published", samba.path("limit").path("source").asText());
        JsonNode cfg = get("/api/config").json();
        assertTrue(provider(cfg, "gemini").path("limitNote").asText().contains("midnight Pacific"));
        assertTrue(provider(cfg, "cohere").path("limitNote").asText().contains("1,000 calls a month"));
    }

    @Test
    void aKeyTestNeedsSetupAndModels() throws Exception {
        assertEquals("not_ready",
                post("/api/ai/test/groq", j("{models:['x']}")).json().path("results").get(0).path("code").asText());
        assertEquals(400, post("/api/ai/test/groq", j("{models:[]}")).status());
        assertEquals(400, post("/api/ai/test/nope", j("{models:['x']}")).status());
        StringBuilder many = new StringBuilder("{models:[");
        for (int i = 0; i < 26; i++) {
            many.append(i == 0 ? "" : ",").append("'m").append(i).append("'");
        }
        assertEquals(400, post("/api/ai/test/groq", j(many + "]}")).status());
    }

    @Test
    void modelListsMarkFreeModels() throws Exception {
        String base = fakeProvider(Map.of("/v1/models", new Object[] {200,
                "{\"data\":[{\"id\":\"a:free\",\"pricing\":{\"prompt\":\"0\",\"completion\":\"0\"}},"
                        + "{\"id\":\"b\",\"pricing\":{\"prompt\":\"0.000001\",\"completion\":\"0.000002\"}}]}"}));
        post("/api/config", j("{provider:'custom', base:'" + base + "/v1', models:{main:'a'}}"));
        JsonNode info = get("/api/models?provider=custom").json().path("info");
        assertTrue(info.path("a:free").path("free").asBoolean());
        assertFalse(info.path("b").path("free").asBoolean());
        JsonNode gemini = provider(get("/api/config").json(), "gemini");
        assertTrue(gemini.path("limitsUrl").asText().startsWith("https://"));
        assertTrue(provider(get("/api/config").json(), "sambanova").path("limitsUrl").isNull());
    }

    // ---------- PUT /api/ai/chain ----------

    @Test
    void chainPutsOllamaLastAndIsSaved() throws Exception {
        Reply r = put("/api/ai/chain", j("{order:['ollama','gemini','groq','gemini']}"));
        assertEquals(200, r.status());
        assertEquals("[\"gemini\",\"groq\",\"ollama\"]", r.json().path("chain").toString());
        assertEquals("[\"gemini\",\"groq\",\"ollama\"]", get("/api/config").json().path("chain").toString());
    }

    @Test
    void chainRejectsUnknownIds() throws Exception {
        assertEquals(400, put("/api/ai/chain", j("{order:['gemini','nope']}")).status());
        assertEquals(400, put("/api/ai/chain", j("{order:'gemini'}")).status());
        assertTrue(get("/api/config").json().path("chain").isEmpty());
    }

    @Test
    void savingAProviderKeepsTheChain() throws Exception {
        put("/api/ai/chain", j("{order:['groq','gemini']}"));
        post("/api/config", j("{provider:'groq', models:{main:'x'}, key:'k'}"));
        assertEquals("[\"groq\",\"gemini\"]", get("/api/config").json().path("chain").toString());
    }

    // ---------- GET /api/models ----------

    @Test
    void modelsForUnknownProviderIs200WithError() throws Exception {
        Reply r = get("/api/models?provider=nope");
        assertEquals(200, r.status());
        assertEquals("Unknown AI provider.", r.json().path("error").asText());
    }

    @Test
    void claudeCodeModelsAreFixed() throws Exception {
        assertEquals("[\"haiku\",\"sonnet\",\"opus\"]",
                get("/api/models?provider=claude-code").json().path("models").toString());
    }

    @Test
    void openAiCompatibleListIsSortedWithInfo() throws Exception {
        String base = fakeProvider(Map.of("/v1/models", new Object[] {200,
                "{\"data\":[{\"id\":\"zeta\",\"context_window\":131072},{\"id\":\"alpha\"},"
                        + "{\"id\":\"vis\",\"context_length\":8192,\"architecture\":{\"input_modalities\":[\"text\","
                        + "\"image\"]}},{\"x\":1}]}"}));
        post("/api/config", j("{provider:'custom', base:'" + base + "/v1/', models:{main:'m'}, key:'" + KEY + "'}"));
        Reply r = get("/api/models?provider=custom");
        assertEquals(200, r.status());
        assertEquals("[\"alpha\",\"vis\",\"zeta\"]", r.json().path("models").toString());
        assertEquals(131072, r.json().path("info").path("zeta").path("context").asInt());
        assertTrue(r.json().path("info").path("vis").path("vision").asBoolean());
        assertFalse(r.json().path("info").has("alpha"), "fields the provider does not report are left out");
        assertEquals("Bearer " + KEY, seen.get("/v1/models").get("authorization"));
    }

    @Test
    void modelsWithoutBaseAskForOne() throws Exception {
        Reply r = get("/api/models?provider=custom");
        assertEquals(200, r.status());
        assertEquals("Enter the base URL first.", r.json().path("error").asText());
    }

    @Test
    void aRejectedKeyIsAnErrorWithoutTheKey() throws Exception {
        String base = fakeProvider(
                Map.of("/v1/models",
                new Object[] {401, "{\"error\":{\"message\":\"Incorrect API key " + KEY + "\"}}"}));
        post("/api/config", j("{provider:'custom', base:'" + base + "/v1', models:{main:'m'}, key:'" + KEY + "'}"));
        Reply r = get("/api/models?provider=custom");
        assertEquals(200, r.status());
        assertTrue(r.json().path("error").asText().contains("did not accept the API key"), r.text());
        assertFalse(r.text().contains(KEY));
    }

    @Test
    void anUnreachableProviderIsAnError() throws Exception {
        int port = freePort();
        post("/api/config", j("{provider:'ollama', base:'http://127.0.0.1:" + port + "/v1', models:{}}"));
        Reply r = get("/api/models?provider=ollama");
        assertEquals(200, r.status());
        assertTrue(r.json().path("error").asText().contains("Could not reach"), r.text());
    }

    @Test
    void geminiKeepsOnlyChatModels() throws Exception {
        String base = fakeProvider(Map.of("/v1beta/models?pageSize=1000", new Object[] {200,
                "{\"models\":[{\"name\":\"models/gemini-b\",\"inputTokenLimit\":1048576,"
                + "\"supportedGenerationMethods\":[\"generateContent\"]},"
                        + "{\"name\":\"models/embed\",\"supportedGenerationMethods\":[\"embedContent\"]},"
                        + "{\"name\":\"models/gemini-a\",\"supportedGenerationMethods\":[\"countTokens\","
                        + "\"generateContent\"]}]}"}));
        ObjectNode out = new Models(TestChatProviders.http(ai.upstream, ai.anthropic))
                .list(Providers.find("gemini"), base + "/v1beta", KEY);
        assertEquals("[\"gemini-a\",\"gemini-b\"]", out.path("models").toString());
        assertEquals(1048576, out.path("info").path("gemini-b").path("context").asInt());
        assertEquals(KEY, seen.get("/v1beta/models?pageSize=1000").get("x-goog-api-key"));
    }

    @Test
    void anthropicFollowsPagesWithTheKey() throws Exception {
        String base = fakeProvider(Map.of(
                "/v1/models?limit=1000",
                new Object[] {200, "{\"data\":[{\"id\":\"claude-b\"}],\"has_more\":true,\"last_id\":\"claude-b\"}"},
                "/v1/models?limit=1000&after_id=claude-b",
                new Object[] {200, "{\"data\":[{\"id\":\"claude-a\"}],\"has_more\":false}"}));
        ObjectNode out = new Models(TestChatProviders.http(ai.upstream, ai.anthropic))
                .list(Providers.find("anthropic"), base, KEY);
        assertEquals("[\"claude-b\",\"claude-a\"]", out.path("models").toString());
        Map<String, String> h = seen.get("/v1/models?limit=1000");
        assertEquals(KEY, h.get("x-api-key"));
        assertEquals("2026-10-21", h.get("anthropic-version"));
    }

    @Test
    void anthropicWithoutKeyUsesTheAntSignIn() throws Exception {
        Models m = new Models(TestChatProviders.http(ai.upstream, ai.anthropic));
        AiError none = assertThrows(AiError.class,
                () -> m.list(Providers.find("anthropic"), "http://127.0.0.1:1", null));
        assertEquals("no_key", none.code());

        script("ant", "[ \"$1 $2 $3\" = \"auth print-credentials --access-token\" ] && echo tok-from-ant");
        String base = fakeProvider(
                Map.of("/v1/models?limit=1000", new Object[] {200, "{\"data\":[{\"id\":\"claude-x\"}]}"}));
        assertEquals("[\"claude-x\"]", m.list(Providers.find("anthropic"), base, null).path("models").toString());
        assertEquals("Bearer tok-from-ant", seen.get("/v1/models?limit=1000").get("authorization"));
        assertNull(seen.get("/v1/models?limit=1000").get("x-api-key"));
        // With ant signed in, the Claude API counts as ready without a key.
        assertTrue(provider(get("/api/config").json(), "anthropic").path("ready").asBoolean());
    }

    @Test
    void noReplyEverHoldsAKey() throws Exception {
        for (String id : List.of("anthropic", "openai", "gemini", "groq", "openrouter", "custom")) {
            post("/api/config",
                    j("{provider:'" + id + "', base:'http://127.0.0.1:1/v1', models:{main:'m'}, key:'" + KEY + "-" + id
                    + "'}"));
        }
        List<String> texts = new ArrayList<>();
        texts.add(get("/api/config").text());
        // Only providers on this computer: the others would reach the real internet.
        post("/api/config", j("{provider:'ollama', base:'http://127.0.0.1:1/v1', models:{}}"));
        for (String id : List.of("claude-code", "custom", "ollama")) {
            texts.add(get("/api/models?provider=" + id).text());
        }
        for (String t : texts) {
            assertFalse(t.contains(KEY), t);
        }
    }
}
