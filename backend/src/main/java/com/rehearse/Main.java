package com.rehearse;

import com.rehearse.app.Ai;
import com.rehearse.app.Api;
import com.rehearse.app.AppContext;
import com.rehearse.app.AppServer;
import com.rehearse.app.Launcher;
import com.rehearse.common.env.Env;
import com.rehearse.common.log.Log;
import com.rehearse.repository.EnglishV2;
import com.rehearse.service.JavaRunService;
import com.rehearse.service.PdfJobService;
import com.rehearse.storage.DataDir;
import com.rehearse.storage.Migration;
import com.rehearse.storage.ServerLock;
import com.rehearse.storage.Store;
import com.rehearse.storage.WriterGate;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Clock;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

/**
 * Starts the Rehearse backend.
 *
 * <pre>
 *   java -jar target/rehearse.jar [--launch] [--port N] [--frontend-dir DIR] [--problems-dir DIR] [--idle SECONDS]
 * </pre>
 *
 * --launch        open the app window, starting the server in the background if none is running
 *                 (what the menu entry runs, see {@link Launcher})
 * --port          port to listen on (default: the first free one from 41917)
 * --frontend-dir  folder holding index.html, src/, fonts/ and icon.svg (default: ~/rehearse/frontend)
 * --problems-dir  the problem bank (default: problems/ next to the frontend folder, else
 *                 ~/.local/share/rehearse/app/problems)
 * --idle          stop after this many seconds without requests (default 900, APP-03)
 *
 * The data folder is $XDG_DATA_HOME/rehearse (default ~/.local/share/rehearse), and the settings
 * folder $XDG_CONFIG_HOME/rehearse (default ~/.config/rehearse).
 */
public final class Main {

    /** The exit code when another server already uses the data folder: the launcher then waits for that one. */
    public static final int EXIT_ANOTHER_SERVER = 3;

    /** Kept for the whole run: the lock on server.lock lasts as long as this object (one server per data folder). */
    private static ServerLock lock;

    public static void main(String[] args) throws Exception {
        int port = 0;
        Path frontendDir = Path.of(System.getProperty("user.home"), "rehearse", "frontend");
        Path problemsDir = null;
        int idleSeconds = 900;
        boolean launch = false;
        List<String> serverOptions = new ArrayList<>();

        for (int i = 0; i < args.length; i++) {
            String option = args[i];
            if (option.equals("--launch")) {
                launch = true;
                continue;
            }
            if (i + 1 >= args.length) {
                fail("Missing value after " + option);
            }
            String value = args[++i];
            switch (option) {
                case "--port" -> port = number(option, value, 1, 65535);
                case "--frontend-dir" -> frontendDir = Path.of(value).toAbsolutePath();
                case "--problems-dir" -> problemsDir = Path.of(value).toAbsolutePath();
                case "--idle" -> idleSeconds = number(option, value, 1, 7 * 24 * 3600);
                default -> fail("Unknown option: " + option);
            }
            serverOptions.add(option);
            serverOptions.add(option.endsWith("-dir") ? Path.of(value).toAbsolutePath().toString() : value);
        }

        DataDir dirs = DataDir.fromEnv(System.getenv());
        if (launch) {
            System.exit(new Launcher(Env.system(), dirs, Launcher.serverCommand(dirs, serverOptions)).launch());
        }

        Log.catchUncaught();
        AppContext app = openData(dirs);
        Log.toFile(dirs.serverLog());
        try {
            start(app, port, frontendDir, problemsDir, Duration.ofSeconds(idleSeconds));
        } catch (Exception e) {
            // PRIV-07: only the error's type goes to the log; the launcher sees that /health never answers.
            Log.error("start", e);
            System.exit(1);
        }
    }

    private static int number(String option, String value, int min, int max) {
        try {
            int n = Integer.parseInt(value);
            if (n >= min && n <= max) {
                return n;
            }
        } catch (NumberFormatException e) {
            // falls through to the message
        }
        fail(option + " needs a whole number from " + min + " to " + max);
        return 0;
    }

    private static void start(AppContext app, int port, Path frontendDir, Path problemsDir,
            Duration idle) throws Exception {
        if (problemsDir == null) {
            // Next to the page in the project (~/rehearse/problems), else where install.sh puts it.
            Path inProject = frontendDir.toAbsolutePath().getParent().resolve("problems");
            problemsDir = Files.isDirectory(inProject) ? inProject : app.dirs.root().resolve("app").resolve("problems");
        }
        Api api = new Api(app, new Ai(Env.system(), app.dirs.configFile()), PdfJobService.Settings.defaults(),
                problemsDir,
                JavaRunService.Limits.defaults());
        AppServer server = AppServer.start(frontendDir, port, api);

        // server.json tells the launcher where this server is (APP-02); it goes away when the server stops.
        long pid = ProcessHandle.current().pid();
        Launcher.writeRunFile(app.dirs.serverJson(), server.port(), pid);
        Runtime.getRuntime().addShutdownHook(new Thread(() -> {
            server.stop();
            Launcher.removeRunFile(app.dirs.serverJson(), pid);
        }, "stop"));

        // Stops after `idle` without requests (APP-03). Checked every 10 seconds (more often for a short idle, in
        // tests).
        long every = Math.max(1, Math.min(10, idle.toSeconds() / 3));
        ScheduledExecutorService watch = Executors.newSingleThreadScheduledExecutor(r -> {
            Thread t = new Thread(r, "idle");
            t.setDaemon(true);
            return t;
        });
        watch.scheduleWithFixedDelay(() -> {
            if (server.idle.over(idle)) {
                Log.info("No requests for " + idle.toSeconds() + " s: stopping.");
                System.exit(0); // runs the shutdown hook above
            }
        }, every, every, TimeUnit.SECONDS);

        Log.info("Rehearse is running at http://127.0.0.1:" + server.port() + "/");
        System.out.println("Rehearse is running at http://127.0.0.1:" + server.port() + "/");
        // The server's threads keep the program running until it is stopped (Ctrl+C) or idle.
    }

    /**
     * Opens the data folder before any request is accepted: takes the one-server lock, cleans up after
     * a crash, converts old data (with a backup first), and starts emptying old trash every few minutes.
     */
    static AppContext openData(DataDir dirs) throws Exception {
        dirs.create();
        lock = ServerLock.tryLock(dirs.serverLock());
        if (lock == null) {
            System.err.println("Another Rehearse server is already using " + dirs.root());
            System.exit(EXIT_ANOTHER_SERVER);
        }
        Store store = new Store(dirs);
        store.startUp();
        Migration.Result migration = EnglishV2.migration(dirs).run(store);
        ScheduledExecutorService chores = Executors.newSingleThreadScheduledExecutor(r -> {
            Thread t = new Thread(r, "trash");
            t.setDaemon(true); // does not keep the program running on its own
            return t;
        });
        chores.scheduleWithFixedDelay(() -> store.purgeTrash(System.currentTimeMillis()), 2, 2, TimeUnit.MINUTES);
        return new AppContext(dirs, store, new WriterGate(), Clock.systemDefaultZone(), migration);
    }

    private static void fail(String message) {
        System.err.println(message);
        System.exit(2);
    }
}
