package com.rehearse.features.run;

import com.rehearse.common.http.Request;
import com.rehearse.common.http.Response;
import com.rehearse.common.http.Router;
import com.rehearse.features.run.sandbox.Sandbox;

/**
 * Code runs and SQL runs (docs/api/10-code-runs.md, 11-sql.md): the controller. Runs store nothing, so there is no
 * writer check. The rules are in {@link JavaRunService} and {@link SqlRunService}; the sandbox in {@link Sandbox}.
 */
public final class RunApi {

    private final JavaRunService runs;
    private final SqlRunService sql;
    private final Sandbox sandbox;

    public RunApi(JavaRunService runs, SqlRunService sql, Sandbox sandbox) {
        this.runs = runs;
        this.sql = sql;
        this.sandbox = sandbox;
    }

    public void register(Router r) {
        r.get("/api/run/status", this::status);
        r.add("POST", "/api/run/java", Router.Access.OPEN, req -> Response.ok(runs.run(req.json(JavaRunRequest.MAX_BODY))));
        r.add("POST", "/api/run/sql", Router.Access.OPEN, req -> Response.ok(sql.run(req.json(SqlRunRequest.MAX_BODY))));
    }

    private Response status(Request req) {
        return Response.ok(sandbox.status("1".equals(req.query("recheck"))).json());
    }
}
