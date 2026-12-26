package com.rehearse.system;

import com.rehearse.api.App;
import com.rehearse.api.Fields;
import com.rehearse.notes.NotesApi;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.ApiException;
import com.rehearse.Env;
import com.rehearse.Json;
import com.rehearse.ai.Ai;
import com.rehearse.http.Req;
import com.rehearse.http.Res;
import com.rehearse.http.Router;
import com.rehearse.run.Sandbox;
import com.rehearse.store.Migration;
import com.rehearse.store.Store;

import java.io.File;
import java.io.IOException;
import java.nio.file.DirectoryStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.TimeUnit;

/**
 * Status, the writing window, Undo, the System check, opening the data folder, the interview settings
 * and the app's small memories (docs/api/12-system.md, docs/api/06-settings-and-ai.md "Interview
 * settings" and "App state").
 */
public final class SystemApi {

    public static final String SETTINGS = "settings.json";
    static final String APP_STATE = "app-state.json";

    private final App app;
    private final Store store;
    private final Env env;
    private final SystemCheck check;

    public SystemApi(App app, Ai ai, Sandbox sandbox) {
        this.app = app;
        this.store = app.store;
        this.env = ai.env;
        this.check = new SystemCheck(ai.env, ai, sandbox, app.dirs.tmp().resolve("check"));
    }

    public void register(Router r) {
        r.get("/api/ping", req -> Res.ok(Map.of("ok", true, "writer", app.gate.isWriter(req.window()))));
        r.get("/api/status", this::status);
        r.add("POST", "/api/window", Router.Access.OPEN, this::window);
        r.post("/api/undo/{undoId}", this::undo);
        r.get("/api/system", req -> Res.ok(check.run()));
        // Opening a folder changes no data, so any window may ask for it.
        r.add("POST", "/api/data-folder/open", Router.Access.OPEN, this::openFolder);
        r.get("/api/settings", req -> {
            ObjectNode s = store.read(SETTINGS);
            return s == null ? Res.empty() : Res.ok(Fields.view(s));
        });
        r.put("/api/settings", req -> {
            ObjectNode body = req.json(64 * 1024);
            store.writeVoid(() -> store.put(SETTINGS, body));
            return Res.empty();
        });
        r.get("/api/app-state", req -> Res.ok(appState()));
        r.patch("/api/app-state", this::changeAppState);
    }

    private Res status(Req req) {
        Migration.Result m = app.migration();
        ObjectNode out = Json.MAPPER.createObjectNode();
        out.put("app", "rehearse");
        out.put("version", App.VERSION);
        out.put("dataVersion", Store.DATA_VERSION);
        out.put("dataDir", app.dirs.data().toString());
        out.put("readOnly", store.readOnly());
        ObjectNode mig = out.putObject("migration");
        mig.put("state", m == null ? "none" : m.state());
        if (m == null || m.from() == null) {
            mig.putNull("from");
        } else {
            mig.put("from", m.from());
        }
        mig.put("to", Store.DATA_VERSION);
        mig.put("backup", m == null ? null : m.backup());
        mig.put("message", store.readOnly() ? store.readOnlyMessage() : m == null ? null : m.message());
        out.put("legacyStore", legacyWaiting(app.dirs.data()));
        return Res.ok(out);
    }

    /** True while the old /api/store folders still hold files to import. */
    public static boolean legacyWaiting(Path data) {
        for (String list : Store.LEGACY_LISTS) {
            Path dir = data.resolve(list);
            if (!Files.isDirectory(dir)) {
                continue;
            }
            try (DirectoryStream<Path> ds = Files.newDirectoryStream(dir, "*.json")) {
                if (ds.iterator().hasNext()) {
                    return true;
                }
            } catch (IOException e) {
                return true;
            }
        }
        return false;
    }

    /**
     * Opens one of the app's own folders in the file manager with xdg-open (APP-12): {"which": "data"} (the
     * default, also for an empty body), "config" (the API keys' folder), "logs" (the folder of server.log),
     * "profile" (the app window's Chrome profile) or "backups". Only these: never a path from the page.
     * xdg-open usually returns at once; if it is still running after 10 seconds (some desktops keep it open),
     * the folder is open.
     */
    private Res openFolder(Req req) throws IOException {
        byte[] raw = req.body(Req.ONE_MB);
        String which = "data";
        if (raw.length > 0) {
            JsonNode b;
            try {
                b = Json.MAPPER.readTree(raw);
            } catch (IOException e) {
                throw ApiException.badRequest("The request is not valid JSON.");
            }
            which = b.path("which").asText("data");
        }
        Path dir = switch (which) {
            case "data" -> app.dirs.data();
            case "config" -> app.dirs.configDir();
            case "logs" -> app.dirs.root();
            case "profile" -> app.dirs.profile();
            case "backups" -> app.dirs.backups();
            default -> throw ApiException.badRequest("which must be data, config, logs, profile or backups.");
        };
        if (!Files.isDirectory(dir)) {
            throw new ApiException(404, "not_found", "That folder does not exist yet: " + dir);
        }
        ApiException failed = new ApiException(500, "server_error", "Could not open the file manager. The folder is: " + dir);
        Path opener = env.which("xdg-open");
        if (opener == null) {
            throw failed;
        }
        try {
            ProcessBuilder pb = new ProcessBuilder(opener.toString(), dir.toString())
                    .redirectInput(ProcessBuilder.Redirect.from(new File("/dev/null")))
                    .redirectOutput(ProcessBuilder.Redirect.DISCARD)
                    .redirectError(ProcessBuilder.Redirect.DISCARD);
            pb.environment().clear();
            pb.environment().putAll(env.vars());
            Process p = pb.start();
            if (p.waitFor(10, TimeUnit.SECONDS) && p.exitValue() != 0) {
                throw failed;
            }
        } catch (IOException e) {
            throw failed;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw failed;
        }
        return Res.empty();
    }

    private Res window(Req req) throws IOException {
        String w = req.window();
        if (w == null || w.length() < 16) {
            throw ApiException.badRequest("Send a window id of 16 or more characters in X-MI-Window.");
        }
        ObjectNode body = req.json(Req.ONE_MB);
        boolean takeOver = Fields.bool(body, "takeOver", false);
        if (!app.gate.claim(w, takeOver)) {
            throw new ApiException(409, "not_writer", "Rehearse is already open in another window.");
        }
        return Res.ok(Map.of("writer", true));
    }

    private Res undo(Req req) {
        String undoId = req.id("undoId");
        ObjectNode manifest = store.write(() -> {
            ObjectNode m = readManifest(undoId);
            if (m != null && "resume".equals(m.path("kind").asText()) && new NotesApi(app).findResume() != null) {
                throw ApiException.conflict("A new resume has taken its place, so the old one cannot be brought back.");
            }
            return store.undo(undoId);
        });
        return Res.ok(Map.of("restored", manifest.path("kind").asText(), "id", manifest.path("id").asText()));
    }

    private ObjectNode readManifest(String undoId) {
        Path mf = app.dirs.trash().resolve(undoId).resolve("manifest.json");
        try {
            JsonNode n = Json.MAPPER.readTree(Files.readAllBytes(mf));
            return n instanceof ObjectNode o ? o : null;
        } catch (IOException e) {
            return null;
        }
    }

    // ---------- the app's small memories ----------

    private ObjectNode appState() {
        ObjectNode out = Json.MAPPER.createObjectNode();
        out.put("firstRunDone", false);
        out.put("micNoticeShown", false);
        out.putNull("theme");
        out.putNull("lastType");
        out.putNull("autoStyle");
        ObjectNode saved = store.read(APP_STATE);
        if (saved != null) {
            out.setAll(Fields.view(saved));
        }
        return out;
    }

    private Res changeAppState(Req req) throws IOException {
        ObjectNode body = req.json(64 * 1024);
        if (body.has("firstRunDone")) {
            Fields.bool(body, "firstRunDone", null);
        }
        if (body.has("micNoticeShown")) {
            Fields.bool(body, "micNoticeShown", null);
        }
        if (body.has("theme") && !body.get("theme").isNull()) {
            Fields.oneOf(body, "theme", Set.of("light", "dark"), null);
        }
        ObjectNode state = store.write(() -> {
            ObjectNode saved = store.read(APP_STATE);
            ObjectNode next = saved == null ? Json.MAPPER.createObjectNode() : saved;
            next.setAll(body);
            store.put(APP_STATE, next);
            return appState();
        });
        return Res.ok(state);
    }
}
