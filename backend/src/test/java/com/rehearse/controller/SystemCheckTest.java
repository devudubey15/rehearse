package com.rehearse.controller;

import com.rehearse.app.Api;
import com.rehearse.app.ApiTestBase;
import com.rehearse.app.AppContext;

import com.fasterxml.jackson.databind.JsonNode;
import com.rehearse.common.env.Env;
import com.rehearse.app.Ai;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.PosixFilePermissions;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * GET /api/system and POST /api/data-folder/open (docs/api/12-system.md), with a fake PATH: fake
 * google-chrome, xdg-open, claude and apt scripts, the real bwrap through a link, and a fake Ollama.
 * The real Chrome and file manager are never started.
 */
class SystemCheckTest extends ApiTestBase {

    Path bin;
    HttpServer ollama;

    @Override
    protected Api api(AppContext app) {
        bin = tmp.resolve("bin");
        try {
            Files.createDirectories(bin);
        } catch (java.io.IOException e) {
            throw new IllegalStateException(e);
        }
        return new Api(app,
                new Ai(new Env(Map.of("PATH", bin.toString()), tmp.resolve("home")), app.dirs.configFile()));
    }

    @AfterEach
    void stopOllama() {
        if (ollama != null) {
            ollama.stop(0);
        }
    }

    void script(String name, String body) throws Exception {
        Path f = bin.resolve(name);
        Files.writeString(f, "#!/bin/sh\n" + body + "\n");
        Files.setPosixFilePermissions(f, PosixFilePermissions.fromString("rwx------"));
    }

    /** A fake Ollama on a free port that answers GET /api/version. */
    String startOllama() throws Exception {
        ollama = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        ollama.createContext("/api/version", ex -> {
            byte[] b = "{\"version\":\"0.5.7\"}".getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().set("Content-Type", "application/json");
            ex.sendResponseHeaders(200, b.length);
            ex.getResponseBody().write(b);
            ex.close();
        });
        ollama.start();
        return "http://127.0.0.1:" + ollama.getAddress().getPort();
    }

    static JsonNode item(JsonNode system, String id) {
        for (JsonNode i : system.path("items")) {
            if (i.path("id").asText().equals(id)) {
                return i;
            }
        }
        throw new AssertionError("no item " + id);
    }

    /** Whether bwrap really makes a sandbox on this computer (it may not, such as inside a container). */
    boolean realSandboxWorks() {
        return new com.rehearse.sandbox.Sandbox(Env.system(), tmp.resolve("probe"), null).status(false).sandbox();
    }

    @Test
    void everythingThere() throws Exception {
        script("google-chrome", "echo 'Google Chrome 143.0.7499.40 '");
        Path ran = tmp.resolve("claude-ran");
        script("claude", "touch " + ran);
        Path realBwrap = Path.of("/usr/bin/bwrap");
        if (Files.isExecutable(realBwrap)) {
            Files.createSymbolicLink(bin.resolve("bwrap"), realBwrap);
        }
        String base = startOllama();
        post("/api/config", j("{provider:'ollama', base:'" + base + "/v1', models:{main:'m'}}"));

        Reply r = get("/api/system");
        assertEquals(200, r.status());
        List<String> ids = new ArrayList<>();
        r.json().path("items").forEach(i -> ids.add(i.path("id").asText()));
        assertEquals(List.of("chrome", "java", "bwrap", "claude", "ollama", "speech"), ids);

        // VOICE-17: not set up in a fresh data folder; the install line is the setup script.
        JsonNode speech = item(r.json(), "speech");
        assertFalse(speech.path("ok").asBoolean());
        assertFalse(speech.path("required").asBoolean());
        assertEquals("not set up", speech.path("detail").asText());
        assertTrue(speech.path("install").asText().matches("bash /.*/speech/setup\\.sh"), speech.toString());
        for (JsonNode i : r.json().path("items")) {
            for (String f : new String[] {"name", "ok", "required", "detail", "neededFor", "install"}) {
                assertTrue(i.has(f), i.path("id").asText() + " has " + f);
            }
        }

        JsonNode chrome = item(r.json(), "chrome");
        assertTrue(chrome.path("ok").asBoolean());
        assertTrue(chrome.path("required").asBoolean());
        assertEquals("Google Chrome 143.0.7499.40", chrome.path("detail").asText());

        JsonNode java = item(r.json(), "java");
        assertTrue(java.path("ok").asBoolean(), "the JDK that runs the tests has javac");
        assertEquals(System.getProperty("java.version"), java.path("detail").asText());

        JsonNode claude = item(r.json(), "claude");
        assertTrue(claude.path("ok").asBoolean());
        assertFalse(claude.path("required").asBoolean());
        assertFalse(Files.exists(ran), "the Claude CLI is only looked for, never run");

        JsonNode o = item(r.json(), "ollama");
        assertTrue(o.path("ok").asBoolean());
        assertEquals("running at " + base + " (version 0.5.7)", o.path("detail").asText());

        if (realSandboxWorks()) {
            JsonNode bwrap = item(r.json(), "bwrap");
            assertTrue(bwrap.path("ok").asBoolean());
            assertEquals("works", bwrap.path("detail").asText());
            assertTrue(bwrap.path("install").isNull());
            assertTrue(get("/api/run/status").json().path("sandbox").asBoolean());
        }
    }

    @Test
    void whatIsMissingSaysWhyAndHowToInstall() throws Exception {
        script("chromium", "exit 0");
        script("apt", "exit 1"); // only looked for, to pick the install command
        post("/api/config", j("{provider:'ollama', base:'http://127.0.0.1:" + freePort() + "/v1', models:{main:'m'}}"));

        JsonNode s = get("/api/system").json();
        JsonNode chrome = item(s, "chrome");
        assertFalse(chrome.path("ok").asBoolean());
        assertEquals("not installed; Chromium was found, so answers are typed", chrome.path("detail").asText());
        assertEquals("Download it from google.com/chrome", chrome.path("install").asText());

        JsonNode bwrap = item(s, "bwrap");
        assertFalse(bwrap.path("ok").asBoolean());
        assertFalse(bwrap.path("required").asBoolean(), "red is only information");
        assertEquals("not installed", bwrap.path("detail").asText());
        assertEquals("sudo apt install bubblewrap", bwrap.path("install").asText());
        assertEquals("Needed for Run and Submit (Coding, hands-on tasks, SQL)", bwrap.path("neededFor").asText());

        assertFalse(item(s, "claude").path("ok").asBoolean());
        assertEquals("not found", item(s, "claude").path("detail").asText());

        JsonNode o = item(s, "ollama");
        assertFalse(o.path("ok").asBoolean());
        assertTrue(o.path("detail").asText().startsWith("not running at http://127.0.0.1:"), o.path("detail").asText());

        Files.delete(bin.resolve("chromium"));
        assertEquals("not installed", item(get("/api/system").json(), "chrome").path("detail").asText());
    }

    @Test
    void aChromeThatHangsDoesNotHoldTheCheck() throws Exception {
        script("google-chrome", "exec sleep 30");
        long t0 = System.nanoTime();
        JsonNode chrome = item(get("/api/system").json(), "chrome");
        assertTrue(chrome.path("ok").asBoolean());
        assertEquals("found", chrome.path("detail").asText());
        assertTrue((System.nanoTime() - t0) / 1_000_000 < 15_000, "the version check stops after 5 seconds");
    }

    @Test
    void openTheDataFolder() throws Exception {
        Path args = tmp.resolve("xdg-open-args");
        script("xdg-open", "printf '%s\\n' \"$@\" > " + args);
        Reply r = call("POST", "/api/data-folder/open", null, null); // any window, not only the writer
        assertEquals(204, r.status());
        assertEquals(app.dirs.data().toString(), Files.readString(args).strip());
    }

    @Test
    void openEachOfTheAppsOwnFoldersAndNoOther() throws Exception {
        Path args = tmp.resolve("xdg-open-args");
        script("xdg-open", "printf '%s\\n' \"$@\" > " + args);
        Files.createDirectories(app.dirs.configDir());
        Files.createDirectories(app.dirs.profile());
        Map<String, Path> dirs = Map.of("data", app.dirs.data(), "config", app.dirs.configDir(), "logs",
                app.dirs.root(),
                "profile", app.dirs.profile());
        for (Map.Entry<String, Path> e : dirs.entrySet()) {
            Reply r = post("/api/data-folder/open", j("{which:'" + e.getKey() + "'}"));
            assertEquals(204, r.status(), e.getKey());
            assertEquals(e.getValue().toString(), Files.readString(args).strip(), e.getKey());
        }
        assertEquals(400, post("/api/data-folder/open", j("{which:'/etc'}")).status(), "never a path from the page");
        Files.deleteIfExists(app.dirs.backups());
        if (!Files.isDirectory(app.dirs.backups())) {
            assertEquals(404, post("/api/data-folder/open", j("{which:'backups'}")).status(), "no copies yet");
        }
    }

    @Test
    void whenTheFolderCannotBeOpenedTheMessageGivesThePath() throws Exception {
        Reply r = post("/api/data-folder/open", null);
        assertEquals(500, r.status());
        assertEquals("server_error", r.code());
        assertEquals("Could not open the file manager. The folder is: " + app.dirs.data(),
                r.json().path("message").asText());

        script("xdg-open", "exit 4");
        r = post("/api/data-folder/open", null);
        assertEquals(500, r.status());
        assertEquals("server_error", r.code());
    }
}
