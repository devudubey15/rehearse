package com.rehearse.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.env.Env;
import com.rehearse.common.json.Json;
import com.rehearse.sandbox.Sandbox;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.List;
import java.util.stream.Stream;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

/** Real SQL runs on H2 in the real bubblewrap sandbox (skipped where bwrap cannot make one). */
class SqlRunsTest {

    @TempDir
    Path tmp;

    SqlRunService runs;

    @BeforeEach
    void setUp() {
        Sandbox sandbox = new Sandbox(Env.system(), tmp.resolve("run"), null);
        assumeTrue(sandbox.status(false).sqlReady(), "no sandbox for SQL here: " + sandbox.status(false));
        runs = new SqlRunService(sandbox, new SqlRunService.Limits(Duration.ofSeconds(20), 256));
    }

    static final String EMPLOYEE = "CREATE TABLE employee (id INT PRIMARY KEY, name VARCHAR(50), salary "
            + "DECIMAL(10,2));";
    static final String SECOND = "SELECT (SELECT DISTINCT salary FROM employee ORDER BY salary DESC LIMIT 1 OFFSET 1) "
            + "AS second_highest";

    static ObjectNode request(String mode, String schema, String query, String reference, String... datasets) {
        ObjectNode r = Json.MAPPER.createObjectNode();
        r.put("mode", mode);
        r.put("schema", schema);
        ArrayNode ds = r.putArray("datasets");
        for (int i = 0; i < datasets.length; i += 2) {
            ds.addObject().put("id", datasets[i]).put("sql", datasets[i + 1]);
        }
        r.put("query", query);
        r.put("reference", reference);
        return r;
    }

    @Test
    void passAndWrong() throws Exception {
        ObjectNode req = request("submit", EMPLOYEE,
                "SELECT MAX(salary) FROM employee WHERE salary < (SELECT MAX(salary) FROM employee);", SECOND,
                "sample", "INSERT INTO employee VALUES (1,'Asha',50000),(2,'Ravi',60000);",
                "ties", "INSERT INTO employee VALUES (1,'Asha',60000),(2,'Ravi',60000),(3,'Meera',40000);",
                "empty", "",
                "nulls", "INSERT INTO employee VALUES (1,'Asha',NULL),(2,'Ravi',70000),(3,'Meera',NULL);");
        JsonNode r = runs.run(req);
        JsonNode res = r.path("results");
        assertEquals(4, res.size(), r.toString());
        for (JsonNode x : res) {
            assertEquals("pass", x.path("status").asText(), x.toString());
        }
        assertEquals("sample", res.get(0).path("id").asText());
        assertEquals("[\"second_highest\"]", res.get(0).path("expected").path("columns").toString(),
                "names in lower case, as in MySQL");
        assertEquals("[[\"50000.00\"]]", res.get(0).path("yours").path("rows").toString());
        assertEquals("[[\"40000.00\"]]", res.get(1).path("expected").path("rows").toString());
        assertEquals("[[null]]", res.get(2).path("yours").path("rows").toString(), "NULL is sent as null");
        assertEquals(4, r.path("passed").asInt());
        assertEquals(4, r.path("total").asInt());

        ObjectNode wrong = req.deepCopy();
        wrong.put("query", "SELECT DISTINCT salary FROM employee ORDER BY salary DESC LIMIT 1 OFFSET 1");
        JsonNode w = runs.run(wrong);
        assertEquals("pass", w.path("results").get(0).path("status").asText(), w.toString());
        assertEquals("pass", w.path("results").get(1).path("status").asText());
        assertEquals("wrong", w.path("results").get(2).path("status").asText(), "no row is not a NULL row");
        assertEquals("[]", w.path("results").get(2).path("yours").path("rows").toString());
        assertEquals("[[null]]", w.path("results").get(2).path("expected").path("rows").toString());
        assertEquals("pass", w.path("results").get(3).path("status").asText(), "NULL sorts last in DESC, as in MySQL");
        assertEquals(3, w.path("passed").asInt());
        try (Stream<Path> left = Files.list(tmp.resolve("run"))) {
            assertEquals(List.of("harness"), left.map(p -> p.getFileName().toString()).toList(),
                    "the work folder is deleted");
        }
    }

    @Test
    void orderCountsOnlyWhenAsked() throws Exception {
        ObjectNode req = request("run", EMPLOYEE, "SELECT name FROM employee ORDER BY salary",
                "SELECT name FROM employee ORDER BY salary DESC",
                "d", "INSERT INTO employee VALUES (1,'Asha',50000),(2,'Ravi',60000);");
        assertEquals("pass", runs.run(req).path("results").get(0).path("status").asText());
        req.put("ordered", true);
        assertEquals("wrong", runs.run(req).path("results").get(0).path("status").asText());
    }

    @Test
    void theDatabaseErrorShowsAsItIs() throws Exception {
        JsonNode r = runs.run(request("run", EMPLOYEE, "SELECT salry FROM employee", "SELECT salary FROM employee",
                "d", "INSERT INTO employee VALUES (1,'Asha',50000);"));
        JsonNode x = r.path("results").get(0);
        assertEquals("error", x.path("status").asText(), r.toString());
        assertTrue(x.path("error").asText().contains("salry"), x.toString());
        assertEquals("[[\"50000.00\"]]", x.path("expected").path("rows").toString(), "the expected result still shows");

        JsonNode badData = runs.run(
                request("run", EMPLOYEE, "SELECT 1", "SELECT 1", "d", "INSERT INTO nowhere VALUES (1);"));
        JsonNode y = badData.path("results").get(0);
        assertEquals("error", y.path("status").asText());
        assertTrue(y.path("error").asText().startsWith("The reference query failed on this data"), y.toString());
        assertTrue(y.path("error").asText().contains("tables or data could not be made"), y.toString());
    }

    @Test
    void aSlowQueryStopsAtTheTimeLimitAndTheRestStillRuns() throws Exception {
        String slow = "SELECT CASE WHEN (SELECT COUNT(*) FROM employee) = 2"
                + " THEN (WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM n WHERE x < 100000)"
                + " SELECT SUM(a.x + b.x) FROM n a, n b) ELSE 0 END AS v";
        ObjectNode req = request("submit", EMPLOYEE, slow, "SELECT 0 AS v",
                "one", "INSERT INTO employee VALUES (1,'Asha',50000);",
                "two", "INSERT INTO employee VALUES (1,'Asha',50000),(2,'Ravi',60000);",
                "three", "INSERT INTO employee VALUES (1,'Asha',50000),(2,'Ravi',60000),(3,'Meera',40000);");
        req.put("timeMs", 700);
        long start = System.nanoTime();
        JsonNode r = runs.run(req);
        long ms = (System.nanoTime() - start) / 1_000_000;
        JsonNode res = r.path("results");
        assertEquals("pass", res.get(0).path("status").asText(), r.toString());
        assertEquals("time_limit", res.get(1).path("status").asText());
        assertEquals("Time limit exceeded (0.7 s)", res.get(1).path("error").asText());
        assertEquals("pass", res.get(2).path("status").asText(), "a new sandbox runs the data sets after the slow one");
        assertTrue(ms < 10_000, "took " + ms + " ms");
    }

    @Test
    void aQueryThatChangesDataIsComparedWithTheCheck() throws Exception {
        String schema = "CREATE TABLE person (id INT PRIMARY KEY, email VARCHAR(50));";
        String data = "INSERT INTO person VALUES (1,'a@x.in'),(2,'b@x.in'),(3,'a@x.in'),(4,'a@x.in');";
        ObjectNode req = request("submit", schema,
                "DELETE FROM person WHERE id NOT IN (SELECT m FROM (SELECT MIN(id) AS m FROM person GROUP BY email) k)",
                "DELETE FROM person p1 WHERE EXISTS (SELECT 1 FROM person p2 WHERE p2.email = p1.email AND p2.id < "
                + "p1.id)",
                "d", data);
        req.put("check", "SELECT id, email FROM person ORDER BY id");
        req.put("ordered", true);
        JsonNode r = runs.run(req);
        JsonNode x = r.path("results").get(0);
        assertEquals("pass", x.path("status").asText(), r.toString());
        assertEquals("[[\"1\",\"a@x.in\"],[\"2\",\"b@x.in\"]]", x.path("yours").path("rows").toString());

        ObjectNode all = req.deepCopy();
        all.put("query", "DELETE FROM person WHERE id > 1");
        assertEquals("wrong", runs.run(all).path("results").get(0).path("status").asText());

        ObjectNode noCheck = req.deepCopy();
        noCheck.remove("check");
        JsonNode n = runs.run(noCheck).path("results").get(0);
        assertEquals("pass", n.path("status").asText(), "without a check the changed row counts are compared: " + n);
        assertEquals(2, n.path("yours").path("updated").asInt());
    }

    @Test
    void everyDataSetGetsAFreshDatabase() throws Exception {
        String schema = "CREATE TABLE t (a INT);";
        ObjectNode req = request("submit", schema, "INSERT INTO t VALUES (9)", "INSERT INTO t VALUES (7)",
                "one", "INSERT INTO t VALUES (1);", "two", "INSERT INTO t VALUES (1),(2);", "none", "");
        req.put("check", "SELECT COUNT(*) FROM t");
        JsonNode r = runs.run(req);
        JsonNode res = r.path("results");
        assertEquals(3, r.path("passed").asInt(), r.toString());
        assertEquals("[[\"2\"]]", res.get(0).path("yours").path("rows").toString());
        assertEquals("[[\"3\"]]", res.get(1).path("yours").path("rows").toString());
        assertEquals("[[\"1\"]]", res.get(2).path("yours").path("rows").toString());
    }

    /** The numbers 1 to n as table n(x), in plain MySQL. */
    static String upTo(int n) {
        return "WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM n WHERE x < " + n + ")";
    }

    @Test
    void atMost1000RowsAreShown() throws Exception {
        JsonNode r = runs.run(request("run", "CREATE TABLE t (a INT);", upTo(1500) + " SELECT x FROM n",
                upTo(1500) + " SELECT x FROM n ORDER BY x DESC", "d", ""));
        JsonNode x = r.path("results").get(0);
        assertEquals("pass", x.path("status").asText(), "all 1500 rows are compared");
        assertEquals(1000, x.path("yours").path("rows").size());
        assertTrue(x.path("yours").path("truncated").asBoolean());
        assertEquals(1000, x.path("expected").path("rows").size());

        JsonNode diff = runs.run(request("run", "CREATE TABLE t (a INT);", upTo(1500) + " SELECT x FROM n",
                upTo(1501) + " SELECT x FROM n", "d", ""));
        assertEquals("wrong", diff.path("results").get(0).path("status").asText(),
                "a difference after row 1000 counts too");
    }

    @Test
    void referenceModeChecksOnlyTheReference() throws Exception {
        ObjectNode req = request("reference", EMPLOYEE, null, SECOND,
                "sample", "INSERT INTO employee VALUES (1,'Asha',50000),(2,'Ravi',60000);", "empty", "");
        req.remove("query");
        JsonNode r = runs.run(req);
        JsonNode res = r.path("results");
        assertEquals("pass", res.get(0).path("status").asText(), r.toString());
        assertEquals("[[\"50000.00\"]]", res.get(0).path("expected").path("rows").toString());
        assertFalse(res.get(0).has("yours"));
        assertEquals(2, r.path("passed").asInt());

        req.put("reference", "SELECT DATE_FORMAT(NOW(), '%Y') AS y");
        JsonNode bad = runs.run(req);
        assertEquals("error", bad.path("results").get(0).path("status").asText(), bad.toString());
        assertFalse(bad.path("results").get(0).path("error").asText().isEmpty());
        assertEquals(0, bad.path("passed").asInt());
    }

    @Test
    void theQueryCannotReadOrWriteFiles() throws Exception {
        Path secret = tmp.resolve("secret.txt");
        Files.writeString(secret, "secret");
        for (String q : new String[] {
                "SELECT FILE_READ('/etc/passwd') AS f",
                "SELECT FILE_READ('" + secret + "') AS f",
                "SELECT FILE_READ('" + System.getProperty("user.home") + "/.profile') AS f",
                "CALL CSVWRITE('/work/out.csv', 'SELECT 1')",
        }) {
            JsonNode r = runs.run(request("run", "CREATE TABLE t (a INT);", q, "SELECT 1 AS f", "d", ""));
            JsonNode x = r.path("results").get(0);
            assertEquals("error", x.path("status").asText(), q + " -> " + r);
        }
    }
}
