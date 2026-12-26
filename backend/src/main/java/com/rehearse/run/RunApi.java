package com.rehearse.run;

import com.rehearse.http.Req;
import com.rehearse.http.Res;
import com.rehearse.http.Router;
import com.rehearse.run.JavaRuns;
import com.rehearse.run.Problems;
import com.rehearse.run.SqlRuns;

import java.io.IOException;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;

/**
 * Code runs, SQL runs and the problem bank (docs/api/10-code-runs.md, 11-sql.md). Runs store
 * nothing, so there is no writer check. The work is in {@link JavaRuns}, {@link SqlRuns} and
 * {@link com.rehearse.run.Sandbox}.
 */
public final class RunApi {

    private final JavaRuns runs;
    private final SqlRuns sql;
    private final Problems problems;

    public RunApi(JavaRuns runs, SqlRuns sql, Problems problems) {
        this.runs = runs;
        this.sql = sql;
        this.problems = problems;
    }

    public void register(Router r) {
        r.get("/api/run/status", this::status);
        r.add("POST", "/api/run/java", Router.Access.OPEN, req -> Res.ok(runs.run(req.json(JavaRuns.MAX_BODY))));
        r.add("POST", "/api/run/sql", Router.Access.OPEN, req -> Res.ok(sql.run(req.json(SqlRuns.MAX_BODY))));
        r.get("/api/problems", this::list);
        r.get("/api/problems/{id}", req -> Res.ok(problems.get(req.param("id"))));
    }

    private Res status(Req req) {
        return Res.ok(runs.sandbox().status("1".equals(req.query("recheck"))).json());
    }

    private Res list(Req req) throws IOException {
        Set<String> exclude = new HashSet<>();
        String ex = req.query("exclude");
        if (ex != null && !ex.isBlank()) {
            exclude.addAll(Arrays.asList(ex.split(",")));
        }
        return Res.ok(problems.list(empty(req.query("kind")), empty(req.query("topic")), empty(req.query("exp")),
                empty(req.query("difficulty")), exclude));
    }

    private static String empty(String s) {
        return s == null || s.isBlank() ? null : s;
    }
}
