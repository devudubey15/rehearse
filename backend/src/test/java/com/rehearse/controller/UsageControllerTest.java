package com.rehearse.controller;

import com.rehearse.app.ApiTestBase;

import com.fasterxml.jackson.databind.JsonNode;
import com.rehearse.model.Providers;
import org.junit.jupiter.api.Test;

import java.nio.file.Files;
import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * GET /api/ai/usage and PUT /api/ai/limits/{provider} (docs/api/06-settings-and-ai.md, "Usage and
 * limits"). The test clock says 2026-12-21 15:30 in India, so the next local midnight is
 * 2026-12-21T18:30:00Z = 1797877800000.
 */
class UsageControllerTest extends ApiTestBase {

    static final long NOW = 1797847200000L; // 2026-12-21T10:00:00Z, the test clock
    static final long MIDNIGHT = 1797877800000L;

    void usageFile(String account, String json) throws Exception {
        Path f = app.dirs.data().resolve("ai-usage").resolve(account + ".json");
        Files.createDirectories(f.getParent());
        Files.writeString(f, j(json).toString());
    }

    /** Compares as JSON text: Jackson's IntNode(5) and LongNode(5) are not equal. */
    static void same(String loose, JsonNode actual) {
        assertEquals(j(loose).toString(), actual.toString());
    }

    static JsonNode entry(JsonNode usage, String account) {
        for (JsonNode e : usage.path("providers")) {
            if (e.path("account").asText().equals(account)) {
                return e;
            }
        }
        throw new AssertionError("no entry for " + account);
    }

    @Test
    void everyProviderIsListedEvenBeforeItsFirstCall() throws Exception {
        Reply r = get("/api/ai/usage");
        assertEquals(200, r.status());
        assertEquals("2026-12-21", r.json().path("today").asText());
        assertEquals(Providers.ALL.size(), r.json().path("providers").size());
        assertEquals("claude-code", r.json().path("providers").get(0).path("account").asText());
        JsonNode e = entry(r.json(), "gemini");
        assertEquals(0, e.path("requests").asInt());
        assertEquals(0, e.path("tokens").asInt());
        assertTrue(e.path("limit").isNull());
        assertTrue(e.path("remaining").isNull());
        assertTrue(e.path("resetAt").isNull());
        assertTrue(e.path("pausedUntil").isNull());
        Path dir = app.dirs.data().resolve("ai-usage");
        if (Files.exists(dir)) {
            try (var files = Files.list(dir)) {
                assertTrue(files.findAny().isEmpty(), "reading writes nothing");
            }
        }
    }

    @Test
    void theNumbersComeFromTheCountsTheReportsAndTheUsersLimit() throws Exception {
        // Groq said its limits a minute ago, and they refill in a minute: its own numbers are current
        // (lower than this app's count says, because the same key is used elsewhere too).
        usageFile("groq",
                "{v:1, account:'groq', provider:'groq', days:{'2026-12-21':{requests:12, tokens:30100, "
                + "estimatedTokens:0}},"
                + "pausedUntil:null, reported:{at:" + (NOW - 60000)
                + ", requestsLimit:1000, requestsRemaining:900, tokensLimit:100000,"
                + "tokensRemaining:50000, resetAt:" + (NOW + 60000)
                + "}, userLimit:{requestsPerDay:null, tokensPerDay:null}}");
        // OpenAI's report is old (its reset has passed): the limit stays, the rest is worked out from the count.
        usageFile("openai", "{v:1, account:'openai', provider:'openai', days:{'2026-12-20':{requests:50, tokens:9000},"
                + "'2026-12-21':{requests:3, tokens:500}}, reported:{at:" + (NOW - 7200000)
                + ", requestsLimit:10, requestsRemaining:1,"
                + "tokensLimit:null, tokensRemaining:null, resetAt:" + (NOW - 3600000) + "}}");
        // Gemini reports nothing; the user entered 250 requests a day.
        usageFile("gemini",
                "{v:1, account:'gemini', provider:'gemini', days:{'2026-12-21':{requests:31, tokens:84200}},"
                + "reported:null, userLimit:{requestsPerDay:250, tokensPerDay:null}}");
        // The subscription has no numbers, only a pause; OpenRouter's pause is over.
        usageFile("claude-code",
                "{v:1, account:'claude-code', provider:'claude-code', days:{'2026-12-21':{requests:40, tokens:118000}},"
                + "pausedUntil:" + (NOW + 600000) + "}");
        usageFile("openrouter",
                "{v:1, account:'openrouter', provider:'openrouter', days:{}, pausedUntil:" + (NOW - 1) + "}");

        JsonNode u = get("/api/ai/usage").json();

        JsonNode groq = entry(u, "groq");
        assertEquals(12, groq.path("requests").asInt());
        assertEquals(30100, groq.path("tokens").asInt());
        same("{requests:1000, tokens:100000, source:'provider'}", groq.path("limit"));
        same("{requests:900, tokens:50000, source:'provider'}", groq.path("remaining"));
        assertEquals(NOW + 60000, groq.path("resetAt").asLong());
        assertTrue(groq.path("pausedUntil").isNull());

        JsonNode openai = entry(u, "openai");
        assertEquals(3, openai.path("requests").asInt(), "only today counts");
        same("{requests:10, tokens:null, source:'provider'}", openai.path("limit"));
        same("{requests:7, tokens:null, source:'count'}", openai.path("remaining"));
        assertEquals(MIDNIGHT, openai.path("resetAt").asLong());

        JsonNode gemini = entry(u, "gemini");
        same("{requests:250, tokens:null, source:'user'}", gemini.path("limit"));
        same("{requests:219, tokens:null, source:'count'}", gemini.path("remaining"));
        assertEquals(MIDNIGHT, gemini.path("resetAt").asLong());

        JsonNode cc = entry(u, "claude-code");
        assertEquals(40, cc.path("requests").asInt());
        assertTrue(cc.path("limit").isNull());
        assertTrue(cc.path("remaining").isNull());
        assertTrue(cc.path("resetAt").isNull());
        assertEquals(NOW + 600000, cc.path("pausedUntil").asLong());

        assertTrue(entry(u, "openrouter").path("pausedUntil").isNull(), "a pause that is over is not shown");
    }

    @Test
    void theUserSetsAndClearsTheirOwnLimit() throws Exception {
        usageFile("gemini",
                "{v:1, account:'gemini', provider:'gemini', days:{'2026-12-21':{requests:31, tokens:84200}}}");
        Reply r = put("/api/ai/limits/gemini", "{\"requestsPerDay\": 100}");
        assertEquals(200, r.status());
        assertEquals("gemini", r.json().path("account").asText());
        same("{requests:100, tokens:null, source:'user'}", r.json().path("limit"));
        same("{requests:69, tokens:null, source:'count'}", r.json().path("remaining"));

        // A field left out stays as it was.
        r = put("/api/ai/limits/gemini", "{\"tokensPerDay\": 100000}");
        same("{requests:100, tokens:100000, source:'user'}", r.json().path("limit"));
        same("{requests:69, tokens:15800, source:'count'}", r.json().path("remaining"));
        JsonNode saved = LOOSE.readTree(file("ai-usage/gemini.json"));
        same("{requestsPerDay:100, tokensPerDay:100000}", saved.path("userLimit"));
        assertEquals(31, saved.path("days").path("2026-12-21").path("requests").asInt(), "the counts stay");
        assertEquals(2, saved.path("v").asInt());

        // null clears.
        r = put("/api/ai/limits/gemini", "{\"requestsPerDay\": null, \"tokensPerDay\": null}");
        assertTrue(r.json().path("limit").isNull());
        assertTrue(r.json().path("resetAt").isNull());

        // A provider without a file yet gets one.
        r = put("/api/ai/limits/groq", "{\"requestsPerDay\": 1000}");
        assertEquals(200, r.status());
        assertEquals(1000, LOOSE.readTree(file("ai-usage/groq.json")).path("userLimit").path("requestsPerDay").asInt());
    }

    @Test
    void badLimitsAreRefused() throws Exception {
        for (String bad : new String[] {"{\"requestsPerDay\": 0}", "{\"requestsPerDay\": -5}",
                "{\"requestsPerDay\": 1.5}",
                "{\"requestsPerDay\": \"100\"}", "{\"tokensPerDay\": 10000000000000}", "{\"tokensPerDay\": true}",
                "[1]", "nope"}) {
            Reply r = put("/api/ai/limits/gemini", bad);
            assertEquals(400, r.status(), bad);
        }
        assertTrue(!Files.exists(app.dirs.data().resolve("ai-usage/gemini.json")), "nothing saved");
        assertEquals(404, put("/api/ai/limits/nope", "{\"requestsPerDay\": 5}").status());
        assertEquals(404, put("/api/ai/limits/..", "{\"requestsPerDay\": 5}").status());
        Reply notWriter = call("PUT", "/api/ai/limits/gemini", "{\"requestsPerDay\": 5}", null);
        assertEquals(409, notWriter.status());
        assertEquals("not_writer", notWriter.code());
        assertEquals(200, call("GET", "/api/ai/usage", null, null).status(), "any window may read the usage");
    }
}
