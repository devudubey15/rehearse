package com.rehearse.controller;

import com.rehearse.common.http.Request;
import com.rehearse.common.http.Response;
import com.rehearse.common.http.Router;
import com.rehearse.model.JavaRunRequest;
import com.rehearse.model.SqlRunRequest;
import com.rehearse.service.JavaRunService;
import com.rehearse.service.SqlRunService;

import static com.rehearse.common.http.Router.Access.OPEN;

import java.io.IOException;

/**
 * Code runs and SQL runs (docs/api/10-code-runs.md, 11-sql.md): the controller. Runs store nothing, so there is no
 * writer check. The rules are in {@link JavaRunService} and {@link SqlRunService}, which also reports whether the
 * sandbox works.
 */
public final class RunController {

    private final JavaRunService runs;
    private final SqlRunService sql;

    public RunController(JavaRunService runs, SqlRunService sql) {
        this.runs = runs;
        this.sql = sql;
    }

    public void register(Router r) {
        r.get("/api/run/status", this::status);
        r.post("/api/run/java", OPEN, this::runJava);
        r.post("/api/run/sql", OPEN, this::runSql);
    }

    /** Run, Submit or a reference check of Java code (CODE-05). */
    private Response runJava(Request req) throws IOException {
        return Response.ok(runs.run(req.json(JavaRunRequest.MAX_BODY)));
    }

    /** Run or Submit of an SQL query (SQL-04). */
    private Response runSql(Request req) throws IOException {
        return Response.ok(sql.run(req.json(SqlRunRequest.MAX_BODY)));
    }

    private Response status(Request req) {
        return Response.ok(runs.sandboxStatus("1".equals(req.query("recheck"))));
    }
}
