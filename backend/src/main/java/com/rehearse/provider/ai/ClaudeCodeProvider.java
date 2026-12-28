package com.rehearse.provider.ai;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.env.Env;
import com.rehearse.common.json.Json;
import com.rehearse.model.ChatRequest;
import com.rehearse.model.Provider;
import com.rehearse.service.AiError;
import com.rehearse.service.Call;
import com.rehearse.service.ChatOut;
import com.rehearse.service.ChatProvider;
import com.rehearse.service.ResetTime;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Clock;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.regex.Pattern;

/**
 * The "claude-code" provider (AI-02, PRIV-04): the user's Claude subscription through the Claude Code
 * command-line app.
 *
 * The prompt goes to the program's stdin as one stream-json message; its stdout is one JSON event per
 * line, and the text comes from the "stream_event" text deltas. Like exec.Command in Go with
 * StdinPipe and StdoutPipe.
 */
public final class ClaudeCodeProvider implements ChatProvider {

    /** The system prompt: the user message holds the whole task. */
    static final String SYSTEM = "You are the AI engine of a mock interview practice app. The user message holds the "
            + "whole task: "
            + "follow it exactly and reply only in the format it asks for, with no preamble.";

    /**
     * Removed from the program's environment so it stays on the subscription (an API key would switch it to
     * pay-per-use).
     */
    static final Set<String> DROP_ENV = Set.of("ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "CLAUDECODE",
            "CLAUDE_CODE_ENTRYPOINT", "CLAUDE_CODE_SSE_PORT");

    private static final Pattern SIGNED_OUT = Pattern.compile(
            "/login|not logged in|log in|logged out|authenticat|oauth|invalid api key|credential",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern LIMIT = Pattern.compile(
            "usage limit|hit your (?:session |weekly )?limit|limit reached|out of (?:extra )?usage|session limit|"
            + "weekly limit|rate.?limit",
            Pattern.CASE_INSENSITIVE);

    /** One shared timer thread that stops calls running longer than the limit. */
    /** A short answer that is really a limit or sign-in message. */
    private static final Pattern SHORT_FAILURE = Pattern.compile(
            "usage limit|hit your (?:session |weekly )?limit|/login|not logged in", Pattern.CASE_INSENSITIVE);
    private static final ScheduledExecutorService TIMER = Executors.newSingleThreadScheduledExecutor(r -> {
        Thread t = new Thread(r, "claude-code-timer");
        t.setDaemon(true);
        return t;
    });

    private final Env env;
    private final Path workDir;
    private final Clock clock;
    private final long timeoutMillis;

    public ClaudeCodeProvider(Env env, Path workDir, Clock clock, long timeoutMillis) {
        this.env = env;
        this.workDir = workDir;
        this.clock = clock;
        this.timeoutMillis = timeoutMillis;
    }

    @Override
    public String kind() {
        return "claude-code";
    }

    @Override
    public String missingTool() {
        return env.claudeBin() == null ? "cli_missing" : null;
    }

    /** The subscription needs no key, address or model: the Claude Code app signs in by itself. */
    @Override
    public boolean needsSettings() {
        return false;
    }

    /** One subscription: no second account. */
    @Override
    public boolean manyAccounts() {
        return false;
    }

    /** The subscription's models are fixed: the Claude Code app takes these names. */
    @Override
    public void models(Provider p, String base, String key, List<String> ids, ObjectNode info) {
        ids.addAll(List.of("haiku", "sonnet", "opus"));
    }

    /** The command line. Never "--bare": it turns off the subscription login. */
    static List<String> command(Path exe, String model, String effort) {
        return List.of(exe.toString(), "-p", "--input-format", "stream-json", "--output-format", "stream-json",
                "--verbose",
                "--include-partial-messages", "--model", model, "--effort", effort, "--system-prompt", SYSTEM,
                "--tools", "", "--strict-mcp-config", "--no-session-persistence", "--setting-sources", "project",
                "--disable-slash-commands");
    }

    /** The one stream-json line on stdin: the images, then the prompt. */
    static byte[] message(ChatRequest req) throws IOException {
        ObjectNode line = Json.MAPPER.createObjectNode();
        line.put("type", "user");
        ObjectNode msg = line.putObject("message");
        msg.put("role", "user");
        ArrayNode content = msg.putArray("content");
        for (ChatRequest.Image img : req.images()) {
            ObjectNode block = content.addObject();
            block.put("type", "image");
            ObjectNode src = block.putObject("source");
            src.put("type", "base64");
            src.put("media_type", img.mediaType());
            src.put("data", img.base64());
        }
        ObjectNode text = content.addObject();
        text.put("type", "text");
        text.put("text", req.prompt());
        byte[] json = Json.MAPPER.writeValueAsBytes(line);
        byte[] out = new byte[json.length + 1];
        System.arraycopy(json, 0, out, 0, json.length);
        out[json.length] = '\n';
        return out;
    }

    @Override
    public void chat(ChatRequest req, Call call, ChatOut out) {
        Path exe = env.claudeBin();
        if (exe == null) {
            throw new AiError("setup",
                    "Claude Code was not found on this computer. Install it and sign in once by running claude in a "
                    + "terminal.", 400);
        }
        byte[] stdin;
        Process proc;
        try {
            stdin = message(req);
            proc = start(exe, req);
        } catch (IOException ex) {
            throw new AiError("setup", "Claude Code could not be started (" + ex.getClass().getSimpleName() + ").",
                    400);
        }
        call.markSent();
        call.onCancel(() -> stop(proc));
        AtomicBoolean timedOut = new AtomicBoolean();
        ScheduledFuture<?> timer = TIMER.schedule(() -> {
            timedOut.set(true);
            stop(proc);
        }, timeoutMillis, TimeUnit.MILLISECONDS);
        daemon("claude-code-stdin", () -> feed(proc, stdin)).start();
        Deque<String> errTail = new ArrayDeque<>();
        daemon("claude-code-stderr", () -> keepTail(proc, errTail)).start();

        Reply reply = new Reply(out);
        try {
            reply.readAll(proc.getInputStream());
            if (!proc.waitFor(15, TimeUnit.SECONDS)) {
                stop(proc);
            }
        } catch (IOException ex) {
            if (!call.cancelled()) {
                throw new AiError("upstream_error", "Claude Code stopped sending its answer.");
            }
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            throw Call.cancelledError();
        } finally {
            timer.cancel(false);
            stop(proc);
        }
        if (call.cancelled()) {
            throw Call.cancelledError();
        }
        if (timedOut.get()) {
            throw new AiError("upstream_error", "Claude Code took too long to answer.", 502, 0, "timeout");
        }
        finish(reply, call, out, proc, errTail);
    }

    /** Starts the program in its own folder, with the environment minus the keys that would bypass the login. */
    private Process start(Path exe, ChatRequest req) throws IOException {
        Files.createDirectories(workDir);
        ProcessBuilder pb = new ProcessBuilder(command(exe, req.model(), req.effort())).directory(workDir.toFile());
        Map<String, String> e = pb.environment();
        e.clear();
        env.vars().forEach((k, v) -> {
            if (!DROP_ENV.contains(k)) {
                e.put(k, v);
            }
        });
        return pb.start();
    }

    /** Writes the prompt to the program's stdin and closes it. */
    private static void feed(Process proc, byte[] stdin) {
        try (OutputStream in = proc.getOutputStream()) {
            in.write(stdin);
        } catch (IOException ignored) {
            // the program ended early; its stdout or exit code says why
        }
    }

    /** Keeps the last 20 lines of the program's stderr, for the error message when it gives no answer. */
    private static void keepTail(Process proc, Deque<String> errTail) {
        try (BufferedReader r = new BufferedReader(
                new InputStreamReader(proc.getErrorStream(), StandardCharsets.UTF_8))) {
            for (String line; (line = r.readLine()) != null;) {
                synchronized (errTail) {
                    errTail.addLast(line);
                    if (errTail.size() > 20) {
                        errTail.removeFirst();
                    }
                }
            }
        } catch (IOException ignored) {
            // closed when the program ends
        }
    }

    /** After the program ended: its usage, its error, or the answer it gave only at the end. */
    private void finish(Reply reply, Call call, ChatOut out, Process proc, Deque<String> errTail) {
        JsonNode result = reply.result;
        if (result != null) {
            call.tokens(tokens(result.path("usage")));
        }
        if (result != null && result.path("is_error").asBoolean(false)) {
            String text = result.path("result").asText("");
            throw error(text.isEmpty() ? result.path("subtype").asText("") : text, reply.limitResetAt);
        }
        if (reply.streamed) {
            return;
        }
        String text = String.join("", reply.finalText).strip();
        if (text.isEmpty() && result != null) {
            text = result.path("result").asText("").strip();
        }
        if (text.isEmpty()) {
            String err;
            synchronized (errTail) {
                err = String.join("\n", errTail);
            }
            throw error(err.isBlank() ? "it exited with code " + exitCode(proc) + "." : err, reply.limitResetAt);
        }
        if (text.length() < 300 && SHORT_FAILURE.matcher(text).find()) {
            throw error(text, reply.limitResetAt);
        }
        out.write(text);
    }

    /** What the program's stdout said: one JSON event per line. */
    private static final class Reply {
        private final ChatOut out;
        /** Whether any text was streamed to the page. */
        boolean streamed;
        /** The whole answer, for a program that did not stream it. */
        final List<String> finalText = new ArrayList<>();
        /** The last "result" event: usage, and whether it failed. */
        JsonNode result;
        /** When the limit window opens again (epoch ms), or 0. */
        long limitResetAt;

        Reply(ChatOut out) {
            this.out = out;
        }

        void readAll(InputStream stdout) throws IOException {
            try (stdout; BufferedReader r = new BufferedReader(new InputStreamReader(stdout, StandardCharsets.UTF_8))) {
                for (String raw; (raw = r.readLine()) != null;) {
                    read(parse(raw));
                }
            }
        }

        private void read(JsonNode ev) {
            switch (ev.path("type").asText("")) {
                case "stream_event" -> streamText(ev.path("event"));
                case "assistant" -> {
                    if (!streamed) {
                        wholeText(ev.path("message").path("content"));
                    }
                }
                case "rate_limit_event" -> limitWindow(ev.path("rate_limit_info"));
                case "result" -> result = ev;
                default -> {
                    // system messages and others: not needed
                }
            }
        }

        private void streamText(JsonNode e) {
            JsonNode d = e.path("delta");
            if (e.path("type").asText().equals("content_block_delta") && d.path("type").asText().equals("text_delta")) {
                String t = d.path("text").asText("");
                if (!t.isEmpty()) {
                    out.write(t);
                    streamed = true;
                }
            }
        }

        private void wholeText(JsonNode content) {
            finalText.clear();
            for (JsonNode b : content) {
                if (b.path("type").asText().equals("text")) {
                    finalText.add(b.path("text").asText(""));
                }
            }
        }

        /** When a limit window opens again (epoch seconds), sent before the reply. */
        private void limitWindow(JsonNode info) {
            long at = info.path("resetsAt").asLong(0);
            if (at > 0 && (limitResetAt == 0 || info.path("status").asText().equals("rejected"))) {
                limitResetAt = at * 1000;
            }
        }
    }

    /**
     * What Claude Code's error text means: sign-in words → signed_out, limit words → rate_limited
     * (usage_limit), anything else → upstream_error.
     */
    AiError error(String text, long resetAtHint) {
        String t = text.strip();
        if (SIGNED_OUT.matcher(t).find()) {
            return new AiError("signed_out",
                    "Claude Code is signed out. Open a terminal, run claude, sign in, then try again.");
        }
        if (LIMIT.matcher(t).find()) {
            AiError e = new AiError("rate_limited", "Claude usage limit: " + clip(t, 200), 429, 0, "usage_limit");
            long at = resetAtHint > 0 ? resetAtHint : ResetTime.parse(t, clock.millis(), clock.getZone());
            if (at > 0) {
                e.with("retryAt", at);
            }
            return e;
        }
        return new AiError("upstream_error",
                "Claude Code: " + (t.isEmpty() ? "it stopped without an answer." : clip(t, 300)));
    }

    /** Input (with cache reads and writes) plus output tokens, or -1 when the program did not say. */
    static long tokens(JsonNode usage) {
        if (!usage.isObject()) {
            return -1;
        }
        long n = 0;
        for (String f : List.of("input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens",
                "output_tokens")) {
            n += Math.max(0, usage.path(f).asLong(0));
        }
        return n;
    }

    /** Ends the program and anything it started: TERM first, then KILL after 5 seconds. */
    static void stop(Process proc) {
        if (!proc.isAlive()) {
            return;
        }
        List<ProcessHandle> kids = proc.descendants().toList();
        kids.forEach(ProcessHandle::destroy);
        proc.destroy();
        try {
            if (!proc.waitFor(5, TimeUnit.SECONDS)) {
                kids.forEach(ProcessHandle::destroyForcibly);
                proc.destroyForcibly();
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            proc.destroyForcibly();
        }
    }

    private static JsonNode parse(String line) {
        try {
            JsonNode n = Json.MAPPER.readTree(line.strip());
            return n == null ? Json.MAPPER.createObjectNode() : n;
        } catch (IOException e) {
            return Json.MAPPER.createObjectNode();
        }
    }

    private static String exitCode(Process proc) {
        try {
            return String.valueOf(proc.exitValue());
        } catch (IllegalThreadStateException e) {
            return "?";
        }
    }

    private static Thread daemon(String name, Runnable r) {
        Thread t = new Thread(r, name);
        t.setDaemon(true);
        return t;
    }

    private static String clip(String s, int n) {
        return s.length() > n ? s.substring(0, n) : s;
    }
}
