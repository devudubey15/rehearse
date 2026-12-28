package com.rehearse.sandbox;

import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.env.Env;
import com.rehearse.common.json.Json;

import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.stream.Stream;

/**
 * The bubblewrap sandbox (SEC-08, docs/api/10-code-runs.md). Every compile and every run is its own
 * {@code bwrap} call. Inside: no network (all namespaces are new), no home folder (only the system
 * libraries, the JDK's folder and one work folder are visible, read-only except the work folder while
 * compiling), a small private /tmp, at most 256 threads and processes, no core files, and a clean
 * environment. When time is up the whole sandbox is killed.
 *
 * Like running {@code exec.Command("bwrap", …)} in Go; the user's code never runs outside it.
 */
public final class Sandbox {

    /**
     * What {@code GET /api/run/status} says. Java code can run only when sandbox, java and javac are
     * true; SQL when sandbox, java and sql (the H2 jar was found) are.
     */
    public record Status(boolean sandbox, boolean java, boolean javac, boolean sql, String reason, String install,
            String detail) {
        public boolean ready() {
            return sandbox && java && javac;
        }

        public boolean sqlReady() {
            return sandbox && java && sql;
        }

        public ObjectNode json() {
            ObjectNode o = Json.MAPPER.createObjectNode();
            o.put("sandbox", sandbox).put("java", java).put("javac", javac).put("sql", sql);
            o.put("reason", reason);
            o.put("install", install);
            if (detail != null) {
                o.put("detail", detail);
            }
            return o;
        }
    }

    /** How one sandbox call ended. {@code stderr} is at most 64 KB. */
    public record Result(int exit, boolean timedOut, String stderr, long ms) {
    }

    /** Where the user's work folder is mounted inside. */
    public static final String WORK = "/work";
    /** Where the harness classes are mounted inside. */
    public static final String HARNESS = "/rh/harness";
    /** Where the H2 jar (or the jar that holds it) is mounted inside, for SQL runs. */
    public static final String H2 = "/rh/h2";

    /**
     * One run at a time, Java or SQL, and the next waits its turn (PERF-05): a run uses the
     * processor fully for a few seconds.
     */
    public final Semaphore turn = new Semaphore(1, true);

    static final int MAX_PROCESSES = 256;
    static final long TMP_BYTES = 64L << 20;
    private static final String LIMITS = "ulimit -p " + MAX_PROCESSES + " 2>/dev/null || ulimit -u " + MAX_PROCESSES
            + " || exit 97; ulimit -c 0; exec \"$@\"";

    private final Env env;
    private final Path root;
    private final Path jdkOverride;

    private Status status;
    private Path jdk;
    private List<String> base;
    private boolean harnessReady;

    /**
     * @param root a folder for work folders (tmp/run), emptied at start
     * @param jdk  the JDK whose java and javac run the code; null finds it (this server's JDK, else javac on PATH)
     */
    public Sandbox(Env env, Path root, Path jdk) {
        this.env = env;
        this.root = root;
        this.jdkOverride = jdk;
    }

    public Path root() {
        return root;
    }

    /**
     * The JDK folder as the sandbox sees it: a JDK under /usr keeps its path (its links to /etc keep
     * working); any other, such as one in the home folder, is mounted at /jdk, so no home path shows.
     */
    public synchronized Path jdkInside() {
        status(false);
        return inside(jdk);
    }

    static Path inside(Path jdk) {
        return jdk == null || jdk.startsWith("/usr") ? jdk : Path.of("/jdk");
    }

    /** Checks once, then remembers; {@code recheck} checks again (after the user installed something). */
    public synchronized Status status(boolean recheck) {
        if (status != null && !recheck) {
            return status;
        }
        jdk = findJdk();
        boolean java = jdk != null && Files.isExecutable(jdk.resolve("bin/java"));
        boolean javac = jdk != null && Files.isExecutable(jdk.resolve("bin/javac"));
        boolean sql = h2() != null;
        Path bwrap = env.which("bwrap");
        if (bwrap == null) {
            return status = new Status(false, java, javac, sql, "bubblewrap is not installed", install("bubblewrap"),
                    null);
        }
        if (!java) {
            return status = new Status(false, false, javac, sql, "Java was not found", install("jdk"), null);
        }
        base = null;
        String detail = null;
        for (boolean sizedTmp : new boolean[] {true, false}) {
            List<String> b = baseCommand(bwrap, sizedTmp);
            List<String> cmd = new ArrayList<>(b);
            cmd.addAll(withLimits(
                    List.of(inside(jdk).resolve("bin/java").toString(), "-XX:-UsePerfData", "-Xshare:auto",
                    "-version")));
            try {
                Result r = exec(cmd, null, Duration.ofSeconds(20));
                if (r.exit == 0) {
                    base = b;
                    break;
                }
                detail = firstLine(r.stderr);
            } catch (IOException e) {
                detail = e.getMessage();
            }
        }
        if (base == null) {
            return status = new Status(false, true, javac, sql, "bubblewrap cannot create a sandbox on this computer",
                    appArmorFix(restrictedUserns(), bwrap), detail);
        }
        if (!javac) {
            return status = new Status(true, true, false, sql, "The Java compiler (javac) was not found",
                    install("jdk"), null);
        }
        return status = new Status(true, true, true, sql, null, null, null);
    }

    /**
     * Runs a command inside the sandbox. The work folder is mounted at /work (writable only when
     * {@code writable}); standard output goes to {@code out}, a file outside the sandbox.
     */
    public Result run(Path work, boolean writable, List<String> command, Duration limit, Path out) throws IOException {
        return run(work, writable, false, command, limit, out);
    }

    /**
     * As {@link #run(Path, boolean, List, Duration, Path)}, with the H2 jar mounted at {@link #H2} when {@code sql}.
     */
    public Result run(Path work, boolean writable, boolean sql, List<String> command, Duration limit,
            Path out) throws IOException {
        List<String> cmd;
        synchronized (this) {
            if (!status(false).sandbox || base == null) {
                throw new IOException("no sandbox");
            }
            prepareHarness();
            cmd = new ArrayList<>(base);
        }
        cmd.add("--ro-bind");
        cmd.add(root.resolve("harness").toString());
        cmd.add(HARNESS);
        Path h2 = sql ? h2() : null;
        if (h2 != null) {
            cmd.addAll(List.of("--ro-bind", h2.toString(), H2));
        }
        if (work != null) {
            cmd.add(writable ? "--bind" : "--ro-bind");
            cmd.add(work.toString());
            cmd.add(WORK);
            cmd.add("--chdir");
            cmd.add(WORK);
        }
        cmd.addAll(withLimits(command));
        return exec(cmd, out, limit);
    }

    // ---------- the command ----------

    private List<String> baseCommand(Path bwrap, boolean sizedTmp) {
        List<String> c = new ArrayList<>(
                List.of(bwrap.toString(), "--unshare-all", "--die-with-parent", "--new-session",
                "--clearenv", "--cap-drop", "ALL"));
        // The system libraries only: /usr/lib and friends, not /usr/bin, /etc or /home.
        for (String d : new String[] {"/usr/lib", "/usr/lib64", "/usr/lib32", "/usr/libx32", "/lib", "/lib64",
                "/lib32", "/libx32"}) {
            Path p = Path.of(d);
            if (Files.isSymbolicLink(p)) {
                try {
                    c.addAll(List.of("--symlink", Files.readSymbolicLink(p).toString(), d));
                } catch (IOException e) {
                    // unreadable link: leave it out
                }
            } else if (Files.isDirectory(p)) {
                c.addAll(List.of("--ro-bind", d, d));
            }
        }
        c.addAll(List.of("--ro-bind", jdk.toString(), inside(jdk).toString()));
        for (Path p : outsideLinks(jdk)) {
            c.addAll(List.of("--ro-bind-try", p.toString(), p.toString()));
        }
        Path sh = shell();
        if (sh != null) {
            c.addAll(List.of("--ro-bind", sh.toString(), "/rh/sh"));
        }
        c.addAll(List.of("--proc", "/proc", "--dev", "/dev"));
        if (sizedTmp) {
            c.addAll(List.of("--size", Long.toString(TMP_BYTES)));
        }
        c.addAll(List.of("--tmpfs", "/tmp",
                "--setenv", "PATH", inside(jdk).resolve("bin").toString(),
                "--setenv", "LANG", "C.UTF-8",
                "--setenv", "HOME", "/tmp"));
        return c;
    }

    /** The thread and process limit is set by a shell inside the sandbox, so it counts only the sandbox's processes. */
    private List<String> withLimits(List<String> command) {
        if (shell() == null) {
            return command;
        }
        List<String> c = new ArrayList<>(List.of("/rh/sh", "-c", LIMITS, "sh"));
        c.addAll(command);
        return c;
    }

    private static Path shell() {
        try {
            Path sh = Path.of("/bin/sh").toRealPath();
            return Files.isExecutable(sh) ? sh : null;
        } catch (IOException e) {
            return null;
        }
    }

    /** This server's JDK when it has javac, else the JDK of javac on PATH, else this server's Java. */
    private Path findJdk() {
        try {
            if (jdkOverride != null) {
                return jdkOverride.toRealPath();
            }
            Path home = Path.of(System.getProperty("java.home")).toRealPath();
            if (Files.isExecutable(home.resolve("bin/javac"))) {
                return home;
            }
            Path javac = env.which("javac");
            if (javac != null) {
                Path other = javac.toRealPath().getParent().getParent();
                if (Files.isExecutable(other.resolve("bin/java"))) {
                    return other;
                }
            }
            return home;
        } catch (IOException e) {
            return null;
        }
    }

    /**
     * Links inside the JDK that point outside it (Debian's JDK links its settings to /etc/java-17-openjdk):
     * their targets are mounted too, so the JDK works inside the sandbox.
     */
    static Set<Path> outsideLinks(Path jdk) {
        Set<Path> out = new LinkedHashSet<>();
        try (Stream<Path> files = Files.walk(jdk, 8)) {
            files.filter(Files::isSymbolicLink).limit(2000).forEach(p -> {
                try {
                    Path target = p.getParent().resolve(Files.readSymbolicLink(p)).normalize();
                    if (!target.startsWith(jdk) && Files.exists(target) && out.size() < 200) {
                        out.add(target);
                    }
                } catch (IOException e) {
                    // skip it
                }
            });
        } catch (IOException e) {
            // an unreadable JDK fails the check later
        }
        return out;
    }

    /** The value of Ubuntu's AppArmor switch that stops programs without a profile from making a sandbox, or null. */
    static String restrictedUserns() {
        try {
            return Files.readString(Path.of("/proc/sys/kernel/apparmor_restrict_unprivileged_userns")).strip();
        } catch (IOException | RuntimeException e) {
            return null;
        }
    }

    /**
     * When AppArmor stops bwrap (Ubuntu 23.10 and later), the one command that gives bwrap the same small
     * profile Ubuntu ships for Chrome and VS Code: it allows user namespaces and confines nothing else.
     * Null when AppArmor is not the reason. The app shows it; it never runs it (APP-14).
     */
    static String appArmorFix(String restrict, Path bwrap) {
        if (!"1".equals(restrict) || bwrap == null) {
            return null;
        }
        String path;
        try {
            path = bwrap.toRealPath().toString();
        } catch (IOException e) {
            path = bwrap.toString();
        }
        if (!path.matches("/[A-Za-z0-9/._-]+")) {
            return null;
        }
        return "printf 'abi <abi/4.0>,\\ninclude <tunables/global>\\n\\nprofile bwrap " + path
                + " flags=(unconfined) {\\n  userns,\\n  include if exists <local/bwrap>\\n}\\n'"
                + " | sudo tee /etc/apparmor.d/bwrap >/dev/null && sudo apparmor_parser -r /etc/apparmor.d/bwrap";
    }

    /**
     * The command that installs a missing tool ("jdk" or "bubblewrap"), for the package manager this
     * computer has (CODE-10, APP-14).
     */
    public String install(String what) {
        boolean jdk = what.equals("jdk");
        if (env.which("apt") != null) {
            return jdk ? "sudo apt install openjdk-17-jdk-headless" : "sudo apt install bubblewrap";
        }
        if (env.which("dnf") != null) {
            return jdk ? "sudo dnf install java-17-openjdk-devel" : "sudo dnf install bubblewrap";
        }
        if (env.which("pacman") != null) {
            return jdk ? "sudo pacman -S jdk17-openjdk" : "sudo pacman -S bubblewrap";
        }
        if (env.which("zypper") != null) {
            return jdk ? "sudo zypper install java-17-openjdk-devel" : "sudo zypper install bubblewrap";
        }
        return jdk ? "Install a Java 17 JDK" : "Install the bubblewrap package";
    }

    /**
     * The jar with H2's classes (in the built app, rehearse.jar itself), or the folder of its classes;
     * null when H2 is not on this server's class path. The server only finds it; it never opens H2.
     */
    static Path h2() {
        URL u = Sandbox.class.getClassLoader().getResource("org/h2/Driver.class");
        if (u == null) {
            return null;
        }
        try {
            if (u.getProtocol().equals("jar")) {
                String s = u.getPath();
                return Path.of(URI.create(s.substring(0, s.indexOf("!/"))));
            }
            if (u.getProtocol().equals("file")) {
                return Path.of(u.toURI()).getParent().getParent().getParent();
            }
        } catch (RuntimeException | java.net.URISyntaxException e) {
            // an unusual class path: no SQL
        }
        return null;
    }

    /** Copies the harness classes where the sandbox can see them, once per server start. */
    private void prepareHarness() throws IOException {
        if (harnessReady) {
            return;
        }
        Path dir = root.resolve("harness");
        List<Class<?>> classes = new ArrayList<>(List.of(Harness.class.getNestMembers()));
        classes.addAll(List.of(SqlHarness.class.getNestMembers()));
        for (Class<?> c : classes) {
            String name = c.getName().replace('.', '/') + ".class";
            try (InputStream in = Harness.class.getClassLoader().getResourceAsStream(name)) {
                if (in == null) {
                    throw new IOException("missing " + name);
                }
                Path p = dir.resolve(name);
                Files.createDirectories(p.getParent());
                Files.write(p, in.readAllBytes());
            }
        }
        harnessReady = true;
    }

    // ---------- running ----------

    private Result exec(List<String> cmd, Path out, Duration limit) throws IOException {
        Files.createDirectories(root);
        Path err = root.resolve(UUID.randomUUID() + ".err");
        ProcessBuilder pb = new ProcessBuilder(cmd)
                .redirectInput(ProcessBuilder.Redirect.from(new File("/dev/null")))
                .redirectError(err.toFile());
        pb.redirectOutput(out != null ? ProcessBuilder.Redirect.to(out.toFile()) : ProcessBuilder.Redirect.DISCARD);
        pb.environment().clear();
        long start = System.nanoTime();
        Process proc = pb.start();
        boolean timedOut = false;
        try {
            if (!proc.waitFor(limit.toMillis(), TimeUnit.MILLISECONDS)) {
                timedOut = true;
                kill(proc);
            }
        } catch (InterruptedException e) {
            kill(proc);
            Thread.currentThread().interrupt();
            throw new IOException("interrupted");
        } finally {
            if (!timedOut && proc.isAlive()) {
                kill(proc);
            }
        }
        long ms = (System.nanoTime() - start) / 1_000_000;
        String stderr;
        try (InputStream in = Files.newInputStream(err)) {
            stderr = new String(in.readNBytes(64 * 1024), StandardCharsets.UTF_8);
        } finally {
            Files.deleteIfExists(err);
        }
        return new Result(timedOut ? -1 : proc.exitValue(), timedOut, stderr, ms);
    }

    /** Kills the sandbox and everything in it: bwrap's own processes, then wait for them to go. */
    static void kill(Process proc) {
        List<ProcessHandle> kids = proc.descendants().toList();
        proc.destroyForcibly();
        kids.forEach(ProcessHandle::destroyForcibly);
        try {
            proc.waitFor(5, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    private static String firstLine(String s) {
        if (s == null) {
            return null;
        }
        String t = s.strip();
        int nl = t.indexOf('\n');
        return nl < 0 ? t : t.substring(0, nl);
    }
}
