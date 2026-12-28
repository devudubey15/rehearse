package com.rehearse.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.error.ApiException;
import com.rehearse.common.http.Request;
import com.rehearse.common.http.Response;
import com.rehearse.common.http.Router;
import com.rehearse.common.json.Json;
import com.rehearse.common.validation.Fields;
import com.rehearse.service.SystemCheck;
import com.rehearse.service.SystemService;

import java.io.IOException;
import java.util.Map;
import java.util.Set;

import static com.rehearse.common.http.Router.Access.OPEN;

/**
 * The system endpoints (docs/api/12-system.md, docs/api/06-settings-and-ai.md "Interview settings" and
 * "App state"): checks each request, then calls {@link SystemService} or {@link SystemCheck}.
 */
public final class SystemController {

    private final SystemService system;
    private final SystemCheck check;

    public SystemController(SystemService system, SystemCheck check) {
        this.system = system;
        this.check = check;
    }

    public void register(Router r) {
        r.get("/api/ping", this::ping);
        r.get("/api/status", this::status);
        r.post("/api/window", OPEN, this::window);
        r.post("/api/undo/{undoId}", this::undo);
        r.get("/api/system", this::systemCheck);
        r.post("/api/data-folder/open", OPEN, this::openFolder);
        r.get("/api/settings", this::settings);
        r.put("/api/settings", this::saveSettings);
        r.get("/api/app-state", this::appState);
        r.patch("/api/app-state", this::changeAppState);
    }

    /** The server is there, and whether this window writes (REL-08). */
    private Response ping(Request req) throws IOException {
        return Response.ok(Map.of("ok", true, "writer", system.isWriter(req.window())));
    }

    /** The data folder, its version and the app's version. */
    private Response status(Request req) throws IOException {
        return Response.ok(system.status());
    }

    /** Which tools are there and what each is needed for (APP-14). */
    private Response systemCheck(Request req) throws IOException {
        return Response.ok(check.run());
    }

    /** The page's settings, or 204 before the first save. */
    private Response settings(Request req) throws IOException {
        return Response.okOrEmpty(system.settings());
    }

    /** Saves the page's settings. */
    private Response saveSettings(Request req) throws IOException {
        system.saveSettings(req.json(Request.SETTINGS_BODY));
        return Response.empty();
    }

    /** Small things the page remembers, such as the last screen. */
    private Response appState(Request req) throws IOException {
        return Response.ok(system.appState());
    }

    /** {"which": "data"} is the default, also for an empty body. */
    private Response openFolder(Request req) throws IOException {
        byte[] raw = req.body(Request.ONE_MB);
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
        system.openFolder(which);
        return Response.empty();
    }

    private Response window(Request req) throws IOException {
        String w = req.window();
        if (w == null || w.length() < 16) {
            throw ApiException.badRequest("Send a window id of 16 or more characters in X-MI-Window.");
        }
        ObjectNode body = req.json(Request.ONE_MB);
        boolean takeOver = Fields.bool(body, "takeOver", false);
        system.claimWindow(w, takeOver);
        return Response.ok(Map.of("writer", true));
    }

    private Response undo(Request req) {
        ObjectNode manifest = system.undo(req.id("undoId"));
        return Response.ok(Map.of("restored", manifest.path("kind").asText(), "id", manifest.path("id").asText()));
    }

    private Response changeAppState(Request req) throws IOException {
        ObjectNode body = req.json(Request.SETTINGS_BODY);
        if (body.has("firstRunDone")) {
            Fields.bool(body, "firstRunDone", null);
        }
        if (body.has("micNoticeShown")) {
            Fields.bool(body, "micNoticeShown", null);
        }
        if (body.has("theme") && !body.get("theme").isNull()) {
            Fields.oneOf(body, "theme", Set.of("light", "dark"), null);
        }
        return Response.ok(system.changeAppState(body));
    }
}
