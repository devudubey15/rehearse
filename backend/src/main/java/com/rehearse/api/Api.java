package com.rehearse.api;

import com.rehearse.ai.AiApi;
import com.rehearse.ai.ChatApi;
import com.rehearse.daily.DailyApi;
import com.rehearse.english.EnglishApi;
import com.rehearse.english.ExplainApi;
import com.rehearse.interview.InterviewApi;
import com.rehearse.legacy.LegacyImport;
import com.rehearse.legacy.LegacyStore;
import com.rehearse.notes.NotesApi;
import com.rehearse.notes.PdfApi;
import com.rehearse.progress.ProgressApi;
import com.rehearse.run.RunApi;
import com.rehearse.reports.ScorecardsApi;
import com.rehearse.study.StudyApi;
import com.rehearse.system.SystemApi;
import com.rehearse.ai.SttApi;
import com.rehearse.ai.TtsApi;

import com.rehearse.Env;
import com.rehearse.ai.Ai;
import com.rehearse.ai.Chat;
import com.rehearse.ai.ClaudeCode;
import com.rehearse.ai.HttpChat;
import com.rehearse.ai.Usage;
import com.rehearse.http.Req;
import com.rehearse.http.Res;
import com.rehearse.http.Router;
import com.rehearse.pdf.PdfJobs;
import com.rehearse.run.JavaRuns;
import com.rehearse.run.Problems;
import com.rehearse.run.Sandbox;
import com.rehearse.run.SqlRuns;

import java.io.IOException;
import java.nio.file.Path;

/**
 * All /api endpoints in one place. {@link com.rehearse.AppServer} has already checked the Host, the
 * token and the Origin when a request gets here; this class finds the endpoint, checks the writer
 * role for writes (REL-08), and runs it.
 */
public final class Api {

    private final App app;
    private final Ai ai;
    private final PdfJobs pdf;
    private final Router router = new Router();
    private final LegacyStore legacy;

    /** The real server: the AI settings live in $XDG_CONFIG_HOME/rehearse/config.json. */
    public Api(App app) {
        this(app, new Ai(Env.system(), app.dirs.configFile()));
    }

    public Api(App app, Ai ai) {
        this(app, ai, PdfJobs.Settings.defaults());
    }

    public Api(App app, Ai ai, PdfJobs.Settings pdfSettings) {
        this(app, ai, pdfSettings, app.dirs.root().resolve("app").resolve("problems"), JavaRuns.Limits.defaults());
    }

    /**
     * @param problemsDir the problem bank: the project's problems/ folder, or app/problems/ after install
     * @param runLimits   the sandbox's limits for code runs (tests use smaller ones)
     */
    public Api(App app, Ai ai, PdfJobs.Settings pdfSettings, Path problemsDir, JavaRuns.Limits runLimits) {
        this.app = app;
        this.ai = ai;
        this.pdf = new PdfJobs(app.dirs.tmp().resolve("pdf"), app.dirs.root().resolve("cache").resolve("pdfbox"), pdfSettings);
        Sandbox sandbox = new Sandbox(ai.env, app.dirs.tmp().resolve("run"), null);
        Usage usage = new Usage(app.store, app.clock);
        new SystemApi(app, ai, sandbox).register(router);
        new NotesApi(app).register(router);
        new InterviewApi(app).register(router);
        new ScorecardsApi(app).register(router);
        new DailyApi(app).register(router);
        new EnglishApi(app).register(router);
        new ExplainApi(app).register(router);
        new ProgressApi(app).register(router);
        new StudyApi(app).register(router);
        ClaudeCode claudeCode = new ClaudeCode(ai.env, app.dirs.claudeCode(), app.clock, ai.chatTimeoutMillis);
        HttpChat httpChat = new HttpChat(ai.upstream, ai.anthropic);
        Chat chat = new Chat(ai, claudeCode, httpChat, usage);
        new AiApi(ai, usage, chat).register(router);
        new TtsApi(ai.tts).register(router);
        new SttApi(ai.stt).register(router);
        new ChatApi(chat).register(router);
        new PdfApi(pdf).register(router);
        new RunApi(new JavaRuns(sandbox, runLimits), new SqlRuns(sandbox, SqlRuns.Limits.defaults()), new Problems(problemsDir))
                .register(router);
        router.post("/api/legacy/import", new LegacyImport(app)::run);
        legacy = new LegacyStore(app);
    }

    public App app() {
        return app;
    }

    public Ai ai() {
        return ai;
    }

    /** Stops background work (PDF reading) when the server stops. */
    public void close() {
        pdf.close();
        ai.stt.close();
    }

    /** Later steps (config, chat, PDF, code runs) add their endpoints here. */
    public Router router() {
        return router;
    }

    public Res handle(Req req) throws IOException {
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
