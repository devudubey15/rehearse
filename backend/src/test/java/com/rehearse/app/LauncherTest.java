package com.rehearse.app;

import com.fasterxml.jackson.databind.JsonNode;
import com.rehearse.Main;
import com.rehearse.common.env.Env;
import com.rehearse.common.json.Json;
import com.rehearse.storage.DataDir;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.net.ServerSocket;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.PosixFilePermissions;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * java -jar rehearse.jar --launch (APP-01 to APP-03), with real background servers on a temp data
 * folder, and fake google-chrome, xdg-open and notify-send scripts that only write down how they
 * were called. The real Chrome is never started.
 */
class LauncherTest {

    @TempDir
    Path tmp;

    Path bin;
    Path front;
    DataDir dirs;
    Env env;
    int port;

    @BeforeEach
    void setUp() throws Exception {
        bin = tmp.resolve("bin");
        Files.createDirectories(bin);
        front = tmp.resolve("frontend");
        Files.createDirectories(front);
        Files.writeString(front.resolve("index.html"),
                "<!doctype html><html><head><title>t</title></head><body></body></html>");
        Files.writeString(front.resolve("icon.svg"), "<svg xmlns=\"http://www.w3.org/2000/svg\"/>");
        dirs = new DataDir(tmp.resolve("share/rehearse"), tmp.resolve("config/rehearse"));
        env = new Env(Map.of("PATH", bin.toString(), "HOME", tmp.resolve("home").toString(),
                "XDG_DATA_HOME", tmp.resolve("share").toString(), "XDG_CONFIG_HOME", tmp.resolve("config").toString()),
                tmp.resolve("home"));
        Path setsid = Path.of("/usr/bin/setsid");
        if (Files.isExecutable(setsid)) {
            Files.createSymbolicLink(bin.resolve("setsid"), setsid);
        }
        script("google-chrome",
                "printf '%s\\n' \"$@\" >> " + tmp.resolve("chrome-args") + "; echo --- >> "
                + tmp.resolve("chrome-args"));
        try (ServerSocket s = new ServerSocket(0)) {
            port = s.getLocalPort();
        }
    }

    /** Stops every server this test started (they run in their own session, so they would outlive it). */
    @AfterEach
    void stopServers() throws Exception {
        for (ProcessHandle h : servers()) {
            h.destroy();
            h.onExit().get(15, TimeUnit.SECONDS);
        }
    }

    void script(String name, String body) throws Exception {
        Path f = bin.resolve(name);
        Files.writeString(f, "#!/bin/sh\n" + body + "\n");
        Files.setPosixFilePermissions(f, PosixFilePermissions.fromString("rwx------"));
    }

    Launcher launcher(String... extra) {
        List<String> options = new ArrayList<>(
                List.of("--port", String.valueOf(port), "--frontend-dir", front.toString()));
        options.addAll(List.of(extra));
        return new Launcher(env, dirs, Launcher.serverCommand(dirs, options));
    }

    /** Server processes started for this test's data folder. */
    List<ProcessHandle> servers() {
        String mark = dirs.tmp().toString();
        return ProcessHandle.allProcesses()
                .filter(h -> h.info().commandLine().map(c -> c.contains(mark) && c.contains(Main.class.getName()))
                .orElse(false))
                .toList();
    }

    JsonNode runFile() throws Exception {
        return Json.MAPPER.readTree(dirs.serverJson().toFile());
    }

    String waitForFile(Path f, String text) throws Exception {
        long end = System.currentTimeMillis() + 10_000;
        while (System.currentTimeMillis() < end) {
            if (Files.exists(f) && Files.readString(f).contains(text)) {
                return Files.readString(f);
            }
            Thread.sleep(50);
        }
        return Files.exists(f) ? Files.readString(f) : "(no file)";
    }

    @Test
    void startsTheServerOnceAndOpensTheWindow() throws Exception {
        assertEquals(0, launcher().launch());
        JsonNode run = runFile();
        assertEquals(port, run.path("port").asInt());
        long pid = run.path("pid").asLong();
        assertTrue(ProcessHandle.of(pid).map(ProcessHandle::isAlive).orElse(false));
        assertEquals("rw-------", PosixFilePermissions.toString(Files.getPosixFilePermissions(dirs.serverJson())));
        assertEquals(port, Launcher.runningPort(dirs.serverJson()));

        String args = waitForFile(tmp.resolve("chrome-args"), "---");
        List<String> lines = args.lines().toList();
        assertTrue(lines.contains("--app=http://127.0.0.1:" + port + "/"), args);
        assertTrue(lines.contains("--user-data-dir=" + dirs.profile()), args);
        assertTrue(lines.contains("--class=Rehearse"), args);
        // The study timer's bells and clock keep going in a hidden window, without a click first (STUDY-13, STUDY-17).
        for (String flag : List.of("--autoplay-policy=no-user-gesture-required",
                "--disable-background-timer-throttling",
                "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows")) {
            assertTrue(lines.contains(flag), flag + ": " + args);
        }
        assertFalse(lines.contains("--enable-speech-dispatcher"),
                "no robotic computer voices and no Chrome warning bar (VOICE-10, dropped): " + args);
        assertTrue(Files.isDirectory(dirs.profile()));

        // A second click reuses the server and opens another window.
        assertEquals(0, launcher().launch());
        assertEquals(pid, runFile().path("pid").asLong());
        long windows = 0;
        for (long end = System.currentTimeMillis() + 10_000; System.currentTimeMillis() < end; Thread.sleep(50)) {
            windows = Files.readString(tmp.resolve("chrome-args")).lines().filter("---"::equals).count();
            if (windows == 2) {
                break;
            }
        }
        assertEquals(2, windows);
        assertEquals(1, servers().size());

        // Stopping the server removes server.json.
        ProcessHandle h = ProcessHandle.of(pid).orElseThrow();
        h.destroy();
        h.onExit().get(15, TimeUnit.SECONDS);
        assertFalse(Files.exists(dirs.serverJson()));
        assertEquals(0, Launcher.runningPort(dirs.serverJson()));
    }

    @Test
    void twoClicksAtOnceMakeOneServer() throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(2);
        Callable<Integer> click = () -> launcher().launch();
        List<Future<Integer>> results = pool.invokeAll(List.of(click, click));
        pool.shutdown();
        for (Future<Integer> f : results) {
            assertEquals(0, f.get());
        }
        Thread.sleep(500);
        assertEquals(1, servers().size(), "the second server could not take server.lock and stopped");
        assertEquals(port, Launcher.runningPort(dirs.serverJson()));
    }

    @Test
    void anOldServerJsonIsNotTrusted() throws Exception {
        int closed;
        try (ServerSocket s = new ServerSocket(0)) {
            closed = s.getLocalPort();
        }
        Files.createDirectories(dirs.root());
        Launcher.writeRunFile(dirs.serverJson(), closed, 1);
        assertEquals(0, Launcher.runningPort(dirs.serverJson()));
        assertEquals(0, launcher().launch());
        assertEquals(port, runFile().path("port").asInt());
        assertNotEquals(1, runFile().path("pid").asLong());
    }

    @Test
    void theServerStopsAfterItsIdleTime() throws Exception {
        assertEquals(0, launcher("--idle", "2").launch());
        long pid = runFile().path("pid").asLong();
        ProcessHandle h = ProcessHandle.of(pid).orElseThrow();
        h.onExit().get(20, TimeUnit.SECONDS);
        assertFalse(h.isAlive());
        assertFalse(Files.exists(dirs.serverJson()), "server.json goes with it");
        String log = Files.readString(dirs.serverLog());
        assertTrue(log.contains("No requests for 2 s: stopping."), log);
    }

    @Test
    void withoutChromeTheDefaultBrowserOpensThePage() throws Exception {
        Files.delete(bin.resolve("google-chrome"));
        script("xdg-open", "printf '%s\\n' \"$@\" > " + tmp.resolve("opened"));
        assertEquals(0, launcher().launch());
        assertEquals("http://127.0.0.1:" + port + "/", waitForFile(tmp.resolve("opened"), "http").strip());
    }

    @Test
    void aServerThatCannotStartIsReported() throws Exception {
        script("broken-server", "exit 1");
        script("notify-send", "printf '%s\\n' \"$@\" > " + tmp.resolve("notice"));
        long t0 = System.nanoTime();
        int code = new Launcher(env, dirs, List.of(bin.resolve("broken-server").toString())).launch();
        assertEquals(1, code);
        assertTrue((System.nanoTime() - t0) / 1_000_000 < 5000, "it does not wait the whole 20 seconds");
        String notice = Files.readString(tmp.resolve("notice"));
        assertEquals("Rehearse\nRehearse could not start its local server. Details are in " + dirs.serverLog() + "\n",
                notice);
        assertFalse(Files.exists(tmp.resolve("chrome-args")), "no window without a server");
    }
}
