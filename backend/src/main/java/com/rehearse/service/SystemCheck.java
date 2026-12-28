package com.rehearse.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.env.Env;
import com.rehearse.common.json.Json;
import com.rehearse.model.Provider;
import com.rehearse.model.Providers;
import com.rehearse.sandbox.Sandbox;

import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.Map;
import java.util.concurrent.TimeUnit;

/**
 * The System check in Settings (APP-14, docs/api/12-system.md "GET /api/system"): Google Chrome,
 * Java and javac, bubblewrap, the Claude Code CLI, Ollama and the local voice and mic (VOICE-17), each with what it
 * is needed for and the
 * command that installs it.
 *
 * It only looks. It never installs anything and never runs sudo. It runs only three small things:
 * "google-chrome --version", a tiny sandbox (to be sure bubblewrap really works here), and a GET of
 * Ollama's /api/version. The Claude CLI is only looked for, never run.
 */
public final class SystemCheck {

    private final Env env;
    private final AiSettings config;
    private final Upstream upstream;
    private final Sandbox sandbox;
    private final SpeechService speech;
    private final Path tmp;

    /** {@code tmp}: a folder for the short output of "google-chrome --version". */
    public SystemCheck(Env env, AiSettings config, Upstream upstream, Sandbox sandbox, SpeechService speech,
            Path tmp) {
        this.env = env;
        this.config = config;
        this.upstream = upstream;
        this.sandbox = sandbox;
        this.speech = speech;
        this.tmp = tmp;
    }

    public ObjectNode run() {
        ObjectNode out = Json.MAPPER.createObjectNode();
        ArrayNode items = out.putArray("items");
        // Checked again each time: the user may have just installed something. This also turns Run on.
        Sandbox.Status s = sandbox.status(true);
        items.add(chrome());
        items.add(java(s));
        items.add(bwrap(s));
        items.add(claude());
        items.add(ollama());
        items.add(speech.systemItem());
        return out;
    }

    private static ObjectNode item(String id, String name, boolean ok, boolean required, String detail,
            String neededFor,
            String install) {
        ObjectNode o = Json.MAPPER.createObjectNode();
        o.put("id", id);
        o.put("name", name);
        o.put("ok", ok);
        o.put("required", required);
        o.put("detail", detail);
        o.put("neededFor", neededFor);
        o.put("install", install);
        return o;
    }

    private ObjectNode chrome() {
        Path chrome = first("google-chrome", "google-chrome-stable");
        String detail;
        if (chrome != null) {
            detail = version(chrome);
        } else if (first("chromium", "chromium-browser") != null) {
            detail = "not installed; Chromium was found, so answers are typed";
        } else {
            detail = "not installed";
        }
        return item("chrome", "Google Chrome", chrome != null, true, detail,
                "The app window, the interviewer's voice and mic answers", "Download it from google.com/chrome");
    }

    private ObjectNode java(Sandbox.Status s) {
        String version = System.getProperty("java.version");
        boolean ok = s.java() && s.javac();
        String detail = !s.java() ? "Java was not found" : s.javac() ? version : version + ", but javac is missing";
        return item("java", "Java and javac", ok, true, detail,
                "The app itself, and compiling code in the Coding round",
                sandbox.install("jdk"));
    }

    private ObjectNode bwrap(Sandbox.Status s) {
        boolean installed = env.which("bwrap") != null;
        String detail;
        if (s.sandbox()) {
            detail = "works";
        } else if (!installed) {
            detail = "not installed";
        } else {
            detail = s.reason() + (s.detail() == null ? "" : ": " + s.detail());
        }
        return item("bwrap", "bubblewrap", s.sandbox(), false, detail,
                "Needed for Run and Submit (Coding, hands-on tasks, SQL)",
                installed ? s.install() : sandbox.install("bubblewrap"));
    }

    private ObjectNode claude() {
        boolean found = env.claudeBin() != null;
        return item("claude", "Claude Code CLI", found, false, found ? "found" : "not found",
                "The Claude subscription provider",
                "Install Claude Code, then run claude once in a terminal to sign in");
    }

    private ObjectNode ollama() {
        Provider p = Providers.find("ollama");
        String base = AiSettings.base(p, config.saved(p.id())).replaceAll("/+$", "").replaceAll("/v1$", "");
        boolean ok = false;
        String detail;
        try {
            JsonNode v = upstream.getJson(base + "/api/version", Map.of(), "Ollama", Duration.ofSeconds(3));
            ok = true;
            String version = v.path("version").asText("").replaceAll("[^0-9A-Za-z.+-]", "");
            detail = "running at " + base + (version.isEmpty() ? "" : " (version " + version + ")");
        } catch (RuntimeException e) {
            detail = "not running at " + base;
        }
        return item("ollama", "Ollama", ok, false, detail, "A free AI on this computer",
                "Install it from ollama.com, then run: ollama pull <model>");
    }

    private Path first(String... names) {
        for (String n : names) {
            Path p = env.which(n);
            if (p != null) {
                return p;
            }
        }
        return null;
    }

    /**
     * The first line of "google-chrome --version" (such as "Google Chrome 143.0.7499.40"), or "found"
     * when it says nothing within 5 seconds. The output goes to a small file, so a process that keeps
     * the pipe open cannot hold this request.
     */
    private String version(Path program) {
        Path out = null;
        try {
            Files.createDirectories(tmp);
            out = Files.createTempFile(tmp, "version", ".txt");
            ProcessBuilder pb = new ProcessBuilder(program.toString(), "--version")
                    .redirectInput(ProcessBuilder.Redirect.from(new File("/dev/null")))
                    .redirectOutput(out.toFile())
                    .redirectError(ProcessBuilder.Redirect.DISCARD);
            pb.environment().clear();
            pb.environment().putAll(env.vars());
            Process proc = pb.start();
            if (!proc.waitFor(5, TimeUnit.SECONDS)) {
                proc.destroyForcibly();
                return "found";
            }
            String text = new String(Files.readAllBytes(out), StandardCharsets.UTF_8).strip();
            String line = text.lines().findFirst().orElse("").replaceAll("[^0-9A-Za-z .()-]", "").strip();
            return line.isEmpty() ? "found" : line.length() > 80 ? line.substring(0, 80) : line;
        } catch (IOException e) {
            return "found";
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return "found";
        } finally {
            if (out != null) {
                try {
                    Files.deleteIfExists(out);
                } catch (IOException ignored) {
                    // tmp/ is emptied at the next start
                }
            }
        }
    }
}
