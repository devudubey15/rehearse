package com.rehearse.features.run;

import com.rehearse.common.http.Request;
import com.rehearse.common.http.Response;
import com.rehearse.common.http.Router;

import java.io.IOException;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;

/** The problem bank (CODE-11, SQL-07): the controller for /api/problems. The files are read by {@link ProblemRepository}. */
public final class ProblemsApi {

    private final ProblemRepository problems;

    public ProblemsApi(ProblemRepository problems) {
        this.problems = problems;
    }

    public void register(Router r) {
        r.get("/api/problems", this::list);
        r.get("/api/problems/{id}", req -> Response.ok(problems.get(req.param("id"))));
    }

    private Response list(Request req) throws IOException {
        Set<String> exclude = new HashSet<>();
        String ex = req.query("exclude");
        if (ex != null && !ex.isBlank()) {
            exclude.addAll(Arrays.asList(ex.split(",")));
        }
        return Response.ok(problems.list(empty(req.query("kind")), empty(req.query("topic")), empty(req.query("exp")),
                empty(req.query("difficulty")), exclude));
    }

    private static String empty(String s) {
        return s == null || s.isBlank() ? null : s;
    }
}
