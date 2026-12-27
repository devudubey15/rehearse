package com.rehearse.app;

import com.rehearse.common.env.Env;
import com.rehearse.repository.ConfigFile;
import com.rehearse.service.AnthropicAuth;
import com.rehearse.service.Upstream;

import java.nio.file.Path;

/**
 * The AI side's long-lived parts: config.json, the HTTP client for providers, the Claude API
 * sign-in. Made once by the wiring (app/Services), which hands each endpoint
 * only the parts it uses; no endpoint gets this whole object.
 */
public final class Ai {

    public final Env env;
    public final ConfigFile configFile;
    public final Upstream upstream;
    public final AnthropicAuth anthropic;
    /** How long one AI call may run before it is stopped (10 minutes; tests use less). */
    public final long chatTimeoutMillis;

    public Ai(Env env, Path configFile) {
        this(env, configFile, 10 * 60 * 1000L);
    }

    public Ai(Env env, Path configFile, long chatTimeoutMillis) {
        this.env = env;
        this.chatTimeoutMillis = chatTimeoutMillis;
        this.configFile = new ConfigFile(configFile);
        // A reply may stay silent for 120 seconds (less in tests, which use a short call limit).
        this.upstream = new Upstream(env, java.time.Duration.ofMillis(Math.min(120_000L, chatTimeoutMillis)));
        this.anthropic = new AnthropicAuth(env);
    }
}
