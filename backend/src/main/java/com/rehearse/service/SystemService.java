package com.rehearse.service;

import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.env.Env;
import com.rehearse.common.error.ApiException;
import com.rehearse.common.json.Json;
import com.rehearse.common.validation.Fields;
import com.rehearse.repository.NoteRepository;
import com.rehearse.repository.SystemRepository;

import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.concurrent.TimeUnit;

/**
 * Status, the writing window, Undo, opening a folder, the interview settings and the app's small
 * memories (docs/api/12-system.md, docs/api/06-settings-and-ai.md "Interview settings" and "App state").
 */
public final class SystemService {

    private final SystemRepository repo;
    private final String version;
    private final Env env;
    private final NoteRepository notes;

    public SystemService(SystemRepository repo, String version, Env env, NoteRepository notes) {
        this.repo = repo;
        this.version = version;
        this.env = env;
        this.notes = notes;
    }

    // ---------- status and the window ----------

    public ObjectNode status() {
        SystemRepository.MigrationInfo m = repo.migration();
        ObjectNode out = Json.MAPPER.createObjectNode();
        out.put("app", "rehearse");
        out.put("version", version);
        out.put("dataVersion", repo.dataVersion());
        out.put("dataDir", repo.dataDir().toString());
        out.put("readOnly", repo.readOnly());
        ObjectNode mig = out.putObject("migration");
        mig.put("state", m == null ? "none" : m.state());
        if (m == null || m.from() == null) {
            mig.putNull("from");
        } else {
            mig.put("from", m.from());
        }
        mig.put("to", repo.dataVersion());
        mig.put("backup", m == null ? null : m.backup());
        mig.put("message", repo.readOnly() ? repo.readOnlyMessage() : m == null ? null : m.message());
        return out;
    }

    public boolean isWriter(String window) {
        return repo.isWriter(window);
    }

    /** Makes this window the one that writes (REL-08); another live window keeps it unless taken over. */
    public void claimWindow(String window, boolean takeOver) {
        if (!repo.claim(window, takeOver)) {
            throw new ApiException(409, "not_writer", "Rehearse is already open in another window.");
        }
    }

    /** Brings a deleted item back (REL-06). A resume cannot come back over a new one. */
    public ObjectNode undo(String undoId) {
        return repo.write(() -> {
            ObjectNode m = repo.undoManifest(undoId);
            if (m != null && "resume".equals(m.path("kind").asText()) && notes.findResume() != null) {
                throw ApiException.conflict("A new resume has taken its place, so the old one cannot be brought back.");
            }
            return repo.undo(undoId);
        });
    }

    /**
     * Opens one of the app's own folders in the file manager with xdg-open (APP-12): "data", "config" (the
     * API keys' folder), "logs" (the folder of server.log), "profile" (the app window's Chrome profile) or
     * "backups". Only these: never a path from the page. xdg-open usually returns at once; if it is still
     * running after 10 seconds (some desktops keep it open), the folder is open.
     */
    public void openFolder(String which) {
        Path dir = repo.folder(which);
        if (dir == null) {
            throw ApiException.badRequest("which must be data, config, logs, profile or backups.");
        }
        if (!Files.isDirectory(dir)) {
            throw new ApiException(404, "not_found", "That folder does not exist yet: " + dir);
        }
        ApiException failed = new ApiException(500, "server_error",
                "Could not open the file manager. The folder is: " + dir);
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
    }

    // ---------- settings and app state ----------

    /** The interview settings as the page saved them, or null. */
    public ObjectNode settings() {
        ObjectNode s = repo.settings();
        return s == null ? null : Fields.view(s);
    }

    public void saveSettings(ObjectNode settings) {
        repo.writeVoid(() -> repo.putSettings(settings));
    }

    /** The app's small memories, with their defaults. */
    public ObjectNode appState() {
        ObjectNode out = Json.MAPPER.createObjectNode();
        out.put("firstRunDone", false);
        out.put("micNoticeShown", false);
        out.putNull("theme");
        out.putNull("lastType");
        out.putNull("autoStyle");
        ObjectNode saved = repo.appState();
        if (saved != null) {
            out.setAll(Fields.view(saved));
        }
        return out;
    }

    /** Changes only the fields sent. */
    public ObjectNode changeAppState(ObjectNode changes) {
        return repo.write(() -> {
            ObjectNode saved = repo.appState();
            ObjectNode next = saved == null ? Json.MAPPER.createObjectNode() : saved;
            next.setAll(changes);
            repo.putAppState(next);
            return appState();
        });
    }
}
