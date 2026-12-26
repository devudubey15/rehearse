package com.rehearse.features.ai;

import com.rehearse.common.env.Env;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.TimeUnit;

/**
 * The headers for the Claude API: the saved API key, or else a short-lived token from the "ant"
 * command-line tool when the user signed in with "ant auth login" (as server.py's ant_token).
 * The token is kept for 4 minutes so each call does not start a process.
 */
public final class AnthropicAuth {

    public static final String VERSION = "2026-10-21";

    private final Env env;
    private String token;
    private long tokenAt;

    public AnthropicAuth(Env env) {
        this.env = env;
    }

    /** Whether the "ant" command is here, so the user can be signed in without a key. */
    public boolean canSignIn() {
        return env.which("ant") != null;
    }

    /** The request headers. Throws no_key when there is neither a key nor a signed-in "ant". */
    public Map<String, String> headers(String key) {
        Map<String, String> h = new LinkedHashMap<>();
        h.put("content-type", "application/json");
        h.put("anthropic-version", VERSION);
        if (key != null && !key.isEmpty()) {
            h.put("x-api-key", key);
            return h;
        }
        String tok = token();
        if (tok == null) {
            throw new AiError("no_key", "Add a Claude API key in AI settings, or sign in in a terminal with: ant auth login", 400);
        }
        h.put("authorization", "Bearer " + tok);
        return h;
    }

    /** A token from "ant auth print-credentials --access-token", or null when ant is missing or signed out. */
    synchronized String token() {
        Path exe = env.which("ant");
        if (exe == null) {
            return null;
        }
        long now = System.nanoTime();
        if (token != null && now - tokenAt < TimeUnit.MINUTES.toNanos(4)) {
            return token;
        }
        String out;
        try {
            Process p = new ProcessBuilder(exe.toString(), "auth", "print-credentials", "--access-token")
                    .redirectError(ProcessBuilder.Redirect.DISCARD).start();
            p.getOutputStream().close();
            try (InputStream in = p.getInputStream()) {
                if (!p.waitFor(20, TimeUnit.SECONDS)) {
                    p.destroyForcibly();
                    return null;
                }
                out = new String(in.readNBytes(16 * 1024), StandardCharsets.UTF_8).strip();
            }
            if (p.exitValue() != 0) {
                return null;
            }
        } catch (IOException e) {
            return null;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return null;
        }
        if (out.isEmpty() || out.chars().anyMatch(Character::isWhitespace)) {
            return null;
        }
        token = out;
        tokenAt = now;
        return token;
    }
}
