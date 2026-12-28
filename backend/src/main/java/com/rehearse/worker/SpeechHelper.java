package com.rehearse.worker;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.json.Json;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.util.function.LongSupplier;

/**
 * Talks to the local voice and mic helper, speech/helper.py (VOICE-17, docs/api/08-voice.md "Rehearse voice and mic
 * on local system"). The helper is a separate Python program (under the GPL, speech/LICENSE); this class only starts
 * it, writes requests to its standard input and reads replies from its standard output.
 *
 * <ul>
 *   <li>It starts the helper on the first request and keeps it, so the models stay loaded.</li>
 *   <li>One request at a time: the mic and the voice never run at the same moment.</li>
 *   <li>A request that takes longer than its time limit kills the helper; the next request starts a new one.</li>
 *   <li>After {@code idle} without requests the helper is stopped, and with it its memory (about 2 GB).</li>
 *   <li>Its standard error is thrown away: the helper writes only error types there, and nothing it heard or said
 *       may reach server.log (PRIV-07).</li>
 * </ul>
 */
public final class SpeechHelper implements AutoCloseable {

    /** What one request returned: the reply line and, for speak, the audio bytes. */
    public record Reply(JsonNode json, byte[] data) {
    }

    /** The helper is not set up, did not start, failed, or took too long. {@code code} is a fixed word. */
    public static final class Failed extends RuntimeException {
        private final String code;

        public Failed(String code, String message) {
            super(message);
            this.code = code;
        }

        public String code() {
            return code;
        }
    }

    /**
     * Where everything is: the environment's Python, the helper script, and the models folder. {@code models.txt}
     * next to the script lists the files the models folder must hold.
     */
    public record Setup(Path python, Path script, Path models, int threads) {

        /** The usual places: speech/ next to the problem bank for the script, the data folder for the rest. */
        public static Setup of(Path code, Path data) {
            return new Setup(data.resolve("venv").resolve("bin").resolve("python"), code.resolve("helper.py"),
                    data.resolve("models"), 4);
        }

        /** "ready", or what is missing first: "not_set_up" (no environment or no script) or "models_missing". */
        public String state() {
            if (!Files.isExecutable(python) || !Files.isRegularFile(script)) {
                return "not_set_up";
            }
            return missingModels().isEmpty() ? "ready" : "models_missing";
        }

        /** The model files of models.txt that are missing or have the wrong size. */
        public List<String> missingModels() {
            List<String> missing = new ArrayList<>();
            Path list = script.resolveSibling("models.txt");
            List<String> lines;
            try {
                lines = Files.readAllLines(list, StandardCharsets.UTF_8);
            } catch (IOException e) {
                return List.of("models.txt");
            }
            for (String line : lines) {
                String[] f = line.trim().split("\\s+");
                if (f.length < 2 || f[0].startsWith("#") || f[0].contains("..")) {
                    continue;
                }
                Path file = models.resolve(f[0]);
                try {
                    if (!Files.isRegularFile(file) || Files.size(file) != Long.parseLong(f[1])) {
                        missing.add(f[0]);
                    }
                } catch (IOException | NumberFormatException e) {
                    missing.add(f[0]);
                }
            }
            return missing;
        }
    }

    private static final int MAX_LINE = 4 * 1024 * 1024;
    private static final int MAX_DATA = 64 * 1024 * 1024;

    private final Setup setup;
    private final Map<String, String> baseEnv;
    private final Duration idle;
    private final LongSupplier nanos;
    private final ScheduledExecutorService timer;

    private Process process;
    private OutputStream in;
    private InputStream out;
    private long lastUsed;
    private boolean busy;

    /**
     * @param env  the server's environment; the helper gets only PATH, HOME and the language from it
     * @param idle how long the helper may sit unused before it is stopped (5 minutes, draft)
     */
    public SpeechHelper(Setup setup, Map<String, String> env, Duration idle) {
        this(setup, env, idle, System::nanoTime);
    }

    SpeechHelper(Setup setup, Map<String, String> env, Duration idle, LongSupplier nanos) {
        this.setup = setup;
        this.baseEnv = env;
        this.idle = idle;
        this.nanos = nanos;
        this.timer = Executors.newSingleThreadScheduledExecutor(r -> {
            Thread t = new Thread(r, "speech-helper");
            t.setDaemon(true);
            return t;
        });
        long every = Math.max(1, Math.min(30, idle.toSeconds() / 2));
        timer.scheduleWithFixedDelay(this::stopIfIdle, every, every, TimeUnit.SECONDS);
    }

    public Setup setup() {
        return setup;
    }

    /** Whether the helper program is running now. */
    public synchronized boolean running() {
        return process != null && process.isAlive();
    }

    /**
     * Sends one request and waits for its reply. {@code data} goes after the request line as its "bytes"; the reply's
     * "bytes" are read into {@link Reply#data()}. A reply with "ok": false comes back as it is, for the caller to
     * read; a helper that cannot start, dies or takes longer than {@code limit} throws {@link Failed}.
     */
    public synchronized Reply call(ObjectNode request, byte[] data, Duration limit) {
        String state = setup.state();
        if (!state.equals("ready")) {
            throw new Failed(state, "Rehearse voice and mic are not set up on local system.");
        }
        ensureStarted();
        busy = true;
        Process running = process;
        ScheduledFuture<?> kill = timer.schedule(running::destroyForcibly, limit.toMillis(), TimeUnit.MILLISECONDS);
        try {
            ObjectNode req = request.deepCopy();
            if (data != null && data.length > 0) {
                req.put("bytes", data.length);
            }
            in.write((Json.MAPPER.writeValueAsString(req) + "\n").getBytes(StandardCharsets.UTF_8));
            if (data != null && data.length > 0) {
                in.write(data);
            }
            in.flush();
            JsonNode reply = Json.MAPPER.readTree(readLine());
            int n = reply.path("ok").asBoolean() ? reply.path("bytes").asInt(0) : 0;
            if (n < 0 || n > MAX_DATA) {
                throw new IOException("reply too large");
            }
            byte[] body = n > 0 ? out.readNBytes(n) : null;
            if (body != null && body.length != n) {
                throw new IOException("reply cut short");
            }
            return new Reply(reply, body);
        } catch (IOException | RuntimeException e) {
            boolean timedOut = kill.isDone() && !kill.isCancelled();
            stop();
            if (e instanceof Failed f) {
                throw f;
            }
            throw timedOut ? new Failed("timeout", "The speech helper took too long.")
                    : new Failed("failed", "The speech helper stopped.");
        } finally {
            kill.cancel(false);
            busy = false;
            lastUsed = nanos.getAsLong();
        }
    }

    /** A request without audio. */
    public Reply call(ObjectNode request, Duration limit) {
        return call(request, null, limit);
    }

    private void ensureStarted() {
        if (process != null && process.isAlive()) {
            return;
        }
        stop();
        ProcessBuilder pb = new ProcessBuilder(setup.python().toString(), "-I", "-B", setup.script().toString())
                .redirectError(ProcessBuilder.Redirect.DISCARD);
        pb.environment().clear();
        pb.environment().putAll(helperEnv());
        try {
            process = pb.start();
        } catch (IOException e) {
            process = null;
            throw new Failed("not_started", "The speech helper did not start.");
        }
        in = process.getOutputStream();
        out = new BufferedInputStream(process.getInputStream());
        lastUsed = nanos.getAsLong();
    }

    /** The helper's environment: no keys, no tokens, nothing of the server's own settings. */
    Map<String, String> helperEnv() {
        Map<String, String> e = new HashMap<>();
        for (String k : List.of("PATH", "HOME", "LANG", "LC_ALL")) {
            String v = baseEnv.get(k);
            if (v != null) {
                e.put(k, v);
            }
        }
        e.putIfAbsent("PATH", "/usr/bin:/bin");
        e.putIfAbsent("LANG", "C.UTF-8");
        String threads = Integer.toString(setup.threads());
        e.put("REHEARSE_SPEECH_MODELS", setup.models().toString());
        e.put("REHEARSE_SPEECH_THREADS", threads);
        e.put("OMP_NUM_THREADS", threads);
        return e;
    }

    private String readLine() throws IOException {
        ByteArrayOutputStream line = new ByteArrayOutputStream();
        while (true) {
            int b = out.read();
            if (b < 0) {
                throw new IOException("the helper ended");
            }
            if (b == '\n') {
                return line.toString(StandardCharsets.UTF_8);
            }
            if (line.size() >= MAX_LINE) {
                throw new IOException("reply line too long");
            }
            line.write(b);
        }
    }

    private synchronized void stopIfIdle() {
        if (process != null && !busy && nanos.getAsLong() - lastUsed >= idle.toNanos()) {
            stop();
        }
    }

    /** Ends the helper: asks it to quit, and kills it if it does not end within 2 seconds. */
    public synchronized void stop() {
        Process p = process;
        process = null;
        if (p == null) {
            return;
        }
        try {
            if (p.isAlive()) {
                in.write("{\"op\": \"quit\"}\n".getBytes(StandardCharsets.UTF_8));
                in.flush();
            }
        } catch (IOException e) {
            // already gone
        }
        try {
            if (!p.waitFor(2, TimeUnit.SECONDS)) {
                p.destroyForcibly();
            }
        } catch (InterruptedException e) {
            p.destroyForcibly();
            Thread.currentThread().interrupt();
        }
    }

    @Override
    public void close() {
        stop();
        timer.shutdownNow();
    }
}
