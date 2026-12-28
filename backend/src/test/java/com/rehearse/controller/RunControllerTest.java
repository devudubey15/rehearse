package com.rehearse.controller;

import com.rehearse.app.Api;
import com.rehearse.app.ApiTestBase;
import com.rehearse.app.AppContext;
import com.rehearse.service.JavaRunService;

import com.fasterxml.jackson.databind.JsonNode;
import com.rehearse.common.env.Env;
import com.rehearse.app.Ai;
import com.rehearse.service.PdfJobService;
import com.rehearse.sandbox.Sandbox;
import org.junit.jupiter.api.Test;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

/** Code runs, SQL runs and the problem bank through the server (docs/api/10-code-runs.md, 11-sql.md). */
class RunControllerTest extends ApiTestBase {

    @Override
    protected Api api(AppContext app) {
        try {
            Path bank = tmp.resolve("problems");
            Files.createDirectories(bank.resolve("coding"));
            Files.createDirectories(bank.resolve("sql"));
            Files.writeString(bank.resolve("coding/two-lists.json"), """
                    {"v":1,"id":"two-lists","kind":"coding","title":"Merge two lists","difficulty":"easy",
                     "topics":["arrays","two pointers"],"exp":["fresher"],"solveMinutes":15,
                     "tests":[{"id":"h1","input":"1","expected":"1","hidden":true}],"reference":{"optimal":"…"}}
                    """);
            Files.writeString(bank.resolve("coding/graph-paths.json"), """
                    {"v":1,"id":"graph-paths","kind":"coding","title":"Count paths","difficulty":"medium",
                     "topics":["graphs"],"exp":["1-3","3-6"],"solveMinutes":30}
                    """);
            Files.writeString(bank.resolve("sql/top-salaries.json"), """
                    {"v":1,"id":"top-salaries","kind":"sql","title":"Top salaries","difficulty":"easy",
                     "topics":["sql"],"exp":["fresher"],"solveMinutes":10}
                    """);
            Files.writeString(bank.resolve("coding/broken.json"), "{not json");
            Files.writeString(bank.resolve("coding/wrong-name.json"), "{\"id\":\"other\",\"kind\":\"coding\"}");
            return new Api(app, new Ai(Env.system(), app.dirs.configFile()), PdfJobService.Settings.defaults(), bank,
                    JavaRunService.Limits.defaults());
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    @Test
    void theProblemList() throws Exception {
        Reply all = get("/api/problems");
        assertEquals(200, all.status());
        assertEquals(List.of("graph-paths", "two-lists", "top-salaries"),
                all.json().path("problems").findValuesAsText("id"),
                "broken files are left out");
        JsonNode first = all.json().path("problems").get(1);
        assertEquals("{\"id\":\"two-lists\",\"kind\":\"coding\",\"title\":\"Merge two lists\",\"difficulty\":\"easy\","
                + "\"topics\":[\"arrays\",\"two pointers\"],\"exp\":[\"fresher\"],\"solveMinutes\":15}",
                first.toString(),
                "the list has no tests or solutions");
        assertEquals(List.of("top-salaries"),
                get("/api/problems?kind=sql").json().path("problems").findValuesAsText("id"));
        assertEquals(List.of("two-lists"),
                get("/api/problems?topic=two%20pointers").json().path("problems").findValuesAsText("id"));
        assertEquals(List.of("graph-paths"),
                get("/api/problems?exp=3-6").json().path("problems").findValuesAsText("id"));
        assertEquals(List.of("graph-paths"),
                get("/api/problems?kind=coding&difficulty=medium").json().path("problems").findValuesAsText("id"));
        assertEquals(List.of("top-salaries"),
                get("/api/problems?exp=fresher&exclude=two-lists,x").json().path("problems").findValuesAsText("id"));
        assertEquals(400, get("/api/problems?kind=puzzle").status());
    }

    @Test
    void oneWholeProblem() throws Exception {
        Reply r = get("/api/problems/two-lists");
        assertEquals(200, r.status());
        assertTrue(r.json().path("tests").get(0).path("hidden").asBoolean(),
                "hidden tests come with the whole problem");
        assertEquals("…", r.json().path("reference").path("optimal").asText());
        assertEquals(404, get("/api/problems/nope").status());
        assertEquals(404, get("/api/problems/..%2Fsecret").status());
        assertEquals(404, get("/api/problems/Two-Lists").status());
    }

    @Test
    void statusSaysWhetherCodeCanRun() throws Exception {
        Reply r = get("/api/run/status");
        assertEquals(200, r.status());
        JsonNode s = r.json();
        for (String f : new String[] {"sandbox", "java", "javac", "sql", "reason", "install"}) {
            assertTrue(s.has(f), f);
        }
        if (s.path("sandbox").asBoolean()) {
            assertTrue(s.path("reason").isNull());
            assertEquals(s.path("java").asBoolean(), s.path("sql").asBoolean(),
                    "H2 comes with the server, so SQL runs wherever Java does");
        }
        assertEquals(200, get("/api/run/status?recheck=1").status());
    }

    @Test
    void aRunThroughTheServer() throws Exception {
        assumeTrue(new Sandbox(Env.system(), tmp.resolve("check"), null).status(false).ready());
        Reply r = post("/api/run/java", j("{mode:'run', code:'public class Main { public static void main(String[] a) "
                + "{ System.out.println(new java.util.Scanner(System.in).nextInt() * 2); } }', "
                + "tests:[{id:'s1', input:'21', expected:'42'}, {id:'s2', input:'1', expected:'3'}]}"));
        assertEquals(200, r.status(), r.text());
        assertEquals("[pass, wrong]", r.json().path("tests").findValuesAsText("status").toString());
        assertEquals(1, r.json().path("passed").asInt());
    }

    @Test
    void anSqlRunThroughTheServer() throws Exception {
        assumeTrue(new Sandbox(Env.system(), tmp.resolve("check"), null).status(false).sqlReady());
        Reply r = post("/api/run/sql", j("{mode:'submit', schema:'CREATE TABLE t (a INT, b VARCHAR(5));',"
                + " datasets:[{id:'sample', sql:\"INSERT INTO t VALUES (1,'x'),(2,'y');\"}, {id:'empty', sql:'', "
                + "hidden:true}],"
                + " query:'SELECT COUNT(*) AS n FROM t;', reference:'SELECT COUNT(a) FROM t'}"));
        assertEquals(200, r.status(), r.text());
        assertEquals("[pass, pass]", r.json().path("results").findValuesAsText("status").toString());
        assertEquals("[\"n\"]", r.json().path("results").get(0).path("yours").path("columns").toString());
        assertEquals("[[\"2\"]]", r.json().path("results").get(0).path("yours").path("rows").toString());
        assertEquals(2, r.json().path("total").asInt());
    }

    @Test
    void badSqlRunsAreRefused() throws Exception {
        String ok = "schema:'CREATE TABLE t (a INT);', datasets:[{sql:''}], reference:'SELECT 1'";
        assertEquals(400, post("/api/run/sql", j("{" + ok + ", query:'SELECT 1; DROP TABLE t'}")).status(),
                "one statement");
        assertEquals(400,
                post("/api/run/sql", j("{datasets:[{sql:''}], reference:'SELECT 1', query:'SELECT 1'}")).status(),
                "no schema");
        assertEquals(400, post("/api/run/sql", j("{" + ok + "}")).status(), "no query");
        assertEquals(413, post("/api/run/sql", j("{" + ok + ", query:'SELECT 1" + " ".repeat(20_001) + "'}")).status());
        assertEquals(400, post("/api/run/sql", "not json").status());
    }

    @Test
    void badRunsAreRefused() throws Exception {
        assertEquals(400, post("/api/run/java", j("{code:''}")).status());
        assertEquals(400, post("/api/run/java", "not json").status());
        Reply noWindow = call("POST", "/api/run/java", "{\"code\":\"\"}", null);
        assertEquals(400, noWindow.status(), "runs need no writer window: the error is about the code");
    }

    /** A server without bubblewrap: the status says what to install, and runs are 503. */
    static class WithoutSandboxTest extends ApiTestBase {
        @Override
        protected Api api(AppContext app) {
            return new Api(app, new Ai(new Env(Map.of("PATH", ""), tmp.resolve("home")), app.dirs.configFile()),
                    PdfJobService.Settings.defaults(), tmp.resolve("problems"), JavaRunService.Limits.defaults());
        }

        @Test
        void statusAndRun() throws Exception {
            JsonNode s = get("/api/run/status").json();
            assertFalse(s.path("sandbox").asBoolean());
            assertEquals("bubblewrap is not installed", s.path("reason").asText());
            assertEquals("Install the bubblewrap package", s.path("install").asText(),
                    "no package manager on this PATH");
            Reply r = post("/api/run/java", j("{code:'class A {}'}"));
            assertEquals(503, r.status());
            assertEquals("sandbox_missing", r.code());
            assertFalse(s.path("sql").asBoolean());
            Reply q = post("/api/run/sql",
                    j("{schema:'CREATE TABLE t (a INT);', datasets:[{sql:''}], "
                            + "reference:'SELECT 1', query:'SELECT 1'}"));
            assertEquals(503, q.status());
            assertEquals("sandbox_missing", q.code());
            assertEquals(List.of(), get("/api/problems").json().path("problems").findValuesAsText("id"),
                    "no bank folder: an empty list");
        }
    }
}
