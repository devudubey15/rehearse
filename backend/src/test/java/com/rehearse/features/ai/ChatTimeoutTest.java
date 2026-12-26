package com.rehearse.features.ai;

import com.rehearse.app.Api;
import com.rehearse.app.ApiTestBase;
import com.rehearse.app.AppContext;

import com.fasterxml.jackson.databind.JsonNode;
import com.rehearse.common.env.Env;
import com.rehearse.common.json.Json;
import com.rehearse.features.ai.Ai;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.PosixFilePermissions;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;

/** A call that runs too long is stopped (10 minutes in the app; 1.5 seconds here). */
class ChatTimeoutTest extends ApiTestBase {

    @Override
    protected Api api(AppContext app) {
        try {
            Path bin = Files.createDirectories(tmp.resolve("bin"));
            Path claude = bin.resolve("claude");
            Files.writeString(claude, "#!/bin/sh\nsleep 30\n");
            Files.setPosixFilePermissions(claude, PosixFilePermissions.fromString("rwx------"));
            Env env = new Env(Map.of("PATH", bin + ":/usr/bin:/bin"), tmp.resolve("home"));
            return new Api(app, new Ai(env, app.dirs.configFile(), 1500));
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    @Test
    void aSlowCallIsStoppedWithReasonTimeout() throws Exception {
        long start = System.currentTimeMillis();
        Reply r = post("/api/chat", j("{provider:'claude-code', prompt:'Hi'}"));
        assertEquals(502, r.status());
        JsonNode err = Json.MAPPER.readTree(r.text());
        assertEquals("upstream_error", err.path("code").asText());
        assertEquals("timeout", err.path("reason").asText());
        long took = System.currentTimeMillis() - start;
        assertEquals(true, took < 10_000, "took " + took + " ms");
    }
}
