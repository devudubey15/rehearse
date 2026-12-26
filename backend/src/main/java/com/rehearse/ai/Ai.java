package com.rehearse.ai;

import com.rehearse.Env;

import java.nio.file.Path;

/**
 * What every AI endpoint shares: the settings file, the HTTP client for providers and the Claude API
 * sign-in. One per running server, passed around like {@link com.rehearse.api.App}.
 */
public final class Ai {

    public final Env env;
    public final Config config;
    public final Upstream upstream;
    public final AnthropicAuth anthropic;
    public final Tts tts;
    public final Stt stt;
    /** How long one AI call may run before it is stopped (10 minutes; tests use less). */
    public final long chatTimeoutMillis;

    public Ai(Env env, Path configFile) {
        this(env, configFile, 10 * 60 * 1000L);
    }

    public Ai(Env env, Path configFile, long chatTimeoutMillis) {
        this.env = env;
        this.chatTimeoutMillis = chatTimeoutMillis;
        this.config = new Config(configFile, env);
        // A reply may stay silent for 120 seconds (less in tests, which use a short call limit).
        this.upstream = new Upstream(env, java.time.Duration.ofMillis(Math.min(120_000L, chatTimeoutMillis)));
        this.anthropic = new AnthropicAuth(env);
        this.tts = new Tts(config, upstream, env);
        this.stt = new Stt(config, upstream, env);
    }
}
