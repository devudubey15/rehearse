package com.rehearse.app;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.Main;
import com.rehearse.common.env.Env;
import com.rehearse.common.json.Json;
import com.rehearse.storage.DataDir;

import java.io.File;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.attribute.PosixFilePermissions;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.TimeUnit;

/**
 * What the menu entry runs: {@code java -jar rehearse.jar --launch} (APP-01, APP-02).
 *
 * <ol>
 * <li>If a Rehearse server is already running (its port in server.json, and /health answers), it is reused.</li>
 * <li>Otherwise a new server starts in the background, in its own session, with standard output and
 * error thrown away (the server writes server.log itself, PRIV-07). Clicking twice cannot make two
 * servers: the second one cannot take server.lock and stops, and its launcher finds the first.</li>
 * <li>Then the app window opens: Chrome with --app, its own profile and --class=Rehearse, so the
 * taskbar shows it apart from Chrome. Without Chrome or Chromium, the default browser opens the page.</li>
 * </ol>
 *
 * The launcher itself then ends; the server stops by itself after 15 minutes without requests (APP-03).
 */
public final class Launcher {

    /** How long a new server may take to answer /health (a data migration copies the folder first). */
    static final Duration START_WAIT = Duration.ofSeconds(20);

    private final Env env;
    private final DataDir dirs;
    private final List<String> serverCommand;

    /**
     * {@code serverCommand}: the command that starts the server ({@link #serverCommand(DataDir, List)} outside tests).
     */
    public Launcher(Env env, DataDir dirs, List<String> serverCommand) {
        this.env = env;
        this.dirs = dirs;
        this.serverCommand = serverCommand;
    }

    /**
     * The command for a background server: this same Java and class path, and the options given to
     * the launcher (--port, --frontend-dir, --problems-dir, --idle). A Java crash report would go to
     * tmp/ in the data folder (emptied at the next start), never to the home folder.
     */
    public static List<String> serverCommand(DataDir dirs, List<String> options) {
        List<String> cmd = new ArrayList<>();
        cmd.add(Path.of(System.getProperty("java.home"), "bin", "java").toString());
        cmd.add("-XX:ErrorFile=" + dirs.tmp().resolve("hs_err_pid%p.log"));
        cmd.add("-XX:-UsePerfData");
        cmd.add("-cp");
        cmd.add(System.getProperty("java.class.path"));
        cmd.add(Main.class.getName());
        cmd.addAll(options);
        return cmd;
    }

    /** Opens the app. Returns the exit code: 0, or 1 when the server could not start. */
    public int launch() throws IOException, InterruptedException {
        dirs.create();
        int port = runningPort(dirs.serverJson());
        if (port == 0) {
            port = startServer();
            if (port == 0) {
                notify("Rehearse could not start its local server. Details are in " + dirs.serverLog());
                return 1;
            }
        }
        openWindow(port);
        return 0;
    }

    private int startServer() throws IOException, InterruptedException {
        Process p = detached(serverCommand, dirs.root());
        long deadline = System.nanoTime() + START_WAIT.toNanos();
        while (System.nanoTime() < deadline) {
            Thread.sleep(100);
            int port = runningPort(dirs.serverJson());
            if (port != 0) {
                return port;
            }
            // Exit code 3: another server holds server.lock (a second click); keep waiting for it.
            if (!p.isAlive() && p.exitValue() != Main.EXIT_ANOTHER_SERVER) {
                Thread.sleep(500);
                return runningPort(dirs.serverJson());
            }
        }
        return 0;
    }

    /** The app window: Chrome or Chromium with --app and its own profile, else the default browser. */
    private void openWindow(int port) throws IOException, InterruptedException {
        String url = "http://127.0.0.1:" + port + "/";
        Path chrome = null;
        for (String name : new String[] {"google-chrome", "google-chrome-stable", "chromium", "chromium-browser"}) {
            chrome = env.which(name);
            if (chrome != null) {
                break;
            }
        }
        if (chrome == null) {
            Path opener = env.which("xdg-open");
            if (opener == null) {
                notify("Open " + url + " in a browser.");
                return;
            }
            detached(List.of(opener.toString(), url), dirs.root());
            return;
        }
        Files.createDirectories(dirs.profile());
        detached(List.of(chrome.toString(), "--app=" + url, "--user-data-dir=" + dirs.profile(), "--class=Rehearse",
                "--no-first-run", "--no-default-browser-check", "--autoplay-policy=no-user-gesture-required",
                "--disable-background-timer-throttling", "--disable-renderer-backgrounding",
                "--disable-backgrounding-occluded-windows", "--window-size=1280,860"), dirs.root());
    }

    /**
     * Starts a program that lives on after the launcher: in its own session (setsid, when there is
     * one), so closing a terminal does not stop it, with nothing to read from and its output thrown away.
     */
    private Process detached(List<String> cmd, Path dir) throws IOException {
        List<String> full = new ArrayList<>();
        Path setsid = env.which("setsid");
        if (setsid != null) {
            full.add(setsid.toString());
        }
        full.addAll(cmd);
        ProcessBuilder pb = new ProcessBuilder(full).directory(dir.toFile())
                .redirectInput(ProcessBuilder.Redirect.from(new File("/dev/null")))
                .redirectOutput(ProcessBuilder.Redirect.DISCARD)
                .redirectError(ProcessBuilder.Redirect.DISCARD);
        pb.environment().clear();
        pb.environment().putAll(env.vars());
        return pb.start();
    }

    /** A desktop notice (notify-send), and the same line on standard error. */
    private void notify(String message) throws InterruptedException {
        System.err.println(message);
        Path send = env.which("notify-send");
        if (send == null) {
            return;
        }
        try {
            ProcessBuilder pb = new ProcessBuilder(send.toString(), "Rehearse", message)
                    .redirectInput(ProcessBuilder.Redirect.from(new File("/dev/null")))
                    .redirectOutput(ProcessBuilder.Redirect.DISCARD)
                    .redirectError(ProcessBuilder.Redirect.DISCARD);
            pb.environment().clear();
            pb.environment().putAll(env.vars());
            pb.start().waitFor(5, TimeUnit.SECONDS);
        } catch (IOException e) {
            // no notice then; standard error has it
        }
    }

    // ---------- server.json: {"port": 41917, "pid": 12345} (APP-02, docs/database/01-items.md) ----------

    /** The port of a Rehearse server that is running now, or 0. Only trusts server.json when /health answers. */
    public static int runningPort(Path runFile) {
        int port;
        try {
            port = Json.MAPPER.readTree(runFile.toFile()).path("port").asInt(0);
        } catch (IOException e) {
            return 0;
        }
        if (port <= 0 || port > 65535) {
            return 0;
        }
        try {
            HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2))
                    .proxy(HttpClient.Builder.NO_PROXY).build();
            HttpResponse<String> r = client.send(
                    HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/health"))
                    .timeout(Duration.ofSeconds(2)).build(), HttpResponse.BodyHandlers.ofString());
            JsonNode health = Json.MAPPER.readTree(r.body());
            return r.statusCode() == 200 && "rehearse".equals(health.path("app").asText()) ? port : 0;
        } catch (IOException e) {
            return 0;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return 0;
        }
    }

    /** Written by the server once it listens: a temp file, then renamed, readable only by the user. */
    public static void writeRunFile(Path runFile, int port, long pid) throws IOException {
        ObjectNode o = Json.MAPPER.createObjectNode();
        o.put("port", port);
        o.put("pid", pid);
        Path tmp = runFile.resolveSibling("." + runFile.getFileName() + ".tmp");
        Files.deleteIfExists(tmp);
        Files.createFile(tmp, PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rw-------")));
        Files.writeString(tmp, o.toString());
        Files.move(tmp, runFile, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
    }

    /** Removed by the server as it stops, but only while it is still its own: a newer server may have written it. */
    public static void removeRunFile(Path runFile, long pid) {
        try {
            if (Json.MAPPER.readTree(runFile.toFile()).path("pid").asLong(-1) == pid) {
                Files.deleteIfExists(runFile);
            }
        } catch (IOException e) {
            // already gone, or not readable: nothing to do
        }
    }
}
