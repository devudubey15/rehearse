package com.rehearse.app;

import com.rehearse.common.env.Env;
import com.rehearse.common.http.Request;
import com.rehearse.common.http.Response;
import com.rehearse.common.http.Router;
import com.rehearse.features.ai.Ai;
import com.rehearse.features.ai.AiSettings;
import com.rehearse.features.legacy.LegacyStore;
import com.rehearse.features.pdf.PdfJobService;
import com.rehearse.features.run.JavaRunService;

import java.io.IOException;
import java.nio.file.Path;

/**
 * The front controller for /api. {@link AppServer} has already checked the Host, the token and the
 * Origin when a request gets here; this class finds the endpoint, checks the writer role for writes
 * (REL-08), and runs it. The objects are made in {@link Services} and the routes listed in {@link Routes}.
 */
public final class Api {

    private final Services services;
    private final Router router = new Router();
    private final LegacyStore legacy;

    /** The real server: the AI settings live in $XDG_CONFIG_HOME/rehearse/config.json. */
    public Api(AppContext app) {
        this(app, new Ai(Env.system(), app.dirs.configFile()));
    }

    public Api(AppContext app, Ai ai) {
        this(app, ai, PdfJobService.Settings.defaults());
    }

    public Api(AppContext app, Ai ai, PdfJobService.Settings pdfSettings) {
        this(app, ai, pdfSettings, app.dirs.root().resolve("app").resolve("problems"), JavaRunService.Limits.defaults());
    }

    public Api(AppContext app, Ai ai, PdfJobService.Settings pdfSettings, Path problemsDir, JavaRunService.Limits runLimits) {
        this.services = new Services(app, ai, pdfSettings, problemsDir, runLimits);
        Routes.register(router, services);
        this.legacy = new LegacyStore(app.store);
    }

    public AppContext app() {
        return services.app;
    }

    public Ai ai() {
        return services.ai;
    }

    /** The AI settings, for tests that look at what was saved. */
    public AiSettings aiSettings() {
        return services.aiSettings;
    }

    /** Stops background work when the server stops. */
    public void close() {
        services.close();
    }

    public Router router() {
        return router;
    }

    public Response handle(Request req) throws IOException {
        AppContext app = services.app;
        app.gate.seen(req.window());
        if (req.path().startsWith(LegacyStore.PREFIX)) {
            // Today's page sends no window id, so the old store needs no writer role (docs/api/14-migration.md).
            return legacy.handle(req);
        }
        Router.Match m = router.find(req.method(), req.segments());
        if (m.route().access() == Router.Access.WRITE) {
            app.gate.check(req.window());
        }
        req.params(m.params());
        return m.route().handler().handle(req);
    }
}
