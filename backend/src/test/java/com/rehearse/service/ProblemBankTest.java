package com.rehearse.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.env.Env;
import com.rehearse.common.json.Json;
import com.rehearse.model.SqlRunRequest;
import com.rehearse.repository.ProblemRepository;
import com.rehearse.sandbox.Sandbox;
import org.junit.jupiter.api.DynamicTest;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestFactory;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

/**
 * Checks the project's problem bank (problems/ next to backend/), as CODE-03 and SQL-06 ask: every
 * problem has the fields of docs/database/01-items.md; for coding, its starter code compiles, both
 * reference solutions pass all its tests in the sandbox, and the optimal one is measured without
 * being too slow; for SQL, both reference queries give the same result on every data set.
 */
class ProblemBankTest {

    static final Path BANK = Path.of("..", "problems").toAbsolutePath().normalize();

    @TempDir
    Path tmp;

    static final List<String> CODING_FIELDS = List.of("v", "id", "kind", "title", "difficulty", "topics", "exp",
            "statement",
            "inputFormat", "outputFormat", "constraints", "examples", "starter", "tests", "checker", "complexity",
            "solveMinutes", "reference", "mistakes", "edgeCases", "followUp");

    static final List<String> SQL_FIELDS = List.of("v", "id", "kind", "title", "difficulty", "topics", "exp",
            "statement",
            "outputFormat", "schema", "tables", "datasets", "examples", "ordered", "check", "solveMinutes", "reference",
            "mistakes", "edgeCases", "followUp");

    static final List<String> COVERS = List.of("nulls", "ties", "duplicates", "empty");

    @Test
    void theBankIsThere() throws Exception {
        assertTrue(Files.isDirectory(BANK.resolve("coding")), BANK.toString());
        assertTrue(Files.isDirectory(BANK.resolve("sql")), BANK.toString());
        assertFalse(new ProblemRepository(BANK).all().isEmpty());
    }

    @TestFactory
    List<DynamicTest> everySqlProblem() throws Exception {
        List<DynamicTest> out = new ArrayList<>();
        for (JsonNode p : new ProblemRepository(BANK).all()) {
            if (p.path("kind").asText().equals("sql")) {
                out.add(DynamicTest.dynamicTest(p.path("id").asText(), () -> checkSql(p)));
            }
        }
        return out;
    }

    /**
     * SQL-06: the fields, sample and hidden data sets, and both reference queries run on every data
     * set with the same result. Each example is the reference's result on its data set.
     */
    void checkSql(JsonNode p) throws Exception {
        for (String f : SQL_FIELDS) {
            assertTrue(p.has(f), "missing " + f);
        }
        assertEquals(1, p.path("v").asInt());
        assertTrue(List.of("easy", "medium", "hard").contains(p.path("difficulty").asText()));
        String schema = p.path("schema").asText().toLowerCase();
        for (JsonNode t : p.path("tables")) {
            assertTrue(schema.contains(t.path("name").asText().toLowerCase()),
                    "table " + t.path("name") + " is in the schema");
            assertTrue(t.path("columns").size() > 0 && t.path("rows").size() > 0, "columns and sample rows to show");
            for (JsonNode row : t.path("rows")) {
                assertEquals(t.path("columns").size(), row.size(), "each sample row has every column");
            }
        }
        long samples = 0;
        List<String> ids = new ArrayList<>();
        for (JsonNode d : p.path("datasets")) {
            samples += d.path("hidden").asBoolean() ? 0 : 1;
            assertFalse(ids.contains(d.path("id").asText()), "data set ids are unique");
            ids.add(d.path("id").asText());
            for (JsonNode c : d.path("covers")) {
                assertTrue(COVERS.contains(c.asText()), "covers: " + c);
            }
        }
        assertTrue(samples >= 1 && ids.size() - samples >= 3, "sample and hidden data sets");
        assertTrue(ids.size() <= SqlRunRequest.MAX_DATASETS);

        Sandbox sandbox = new Sandbox(Env.system(), tmp.resolve("run"), null);
        assumeTrue(sandbox.status(false).sqlReady(), "no sandbox for SQL here");
        SqlRunService runs = new SqlRunService(sandbox, SqlRunService.Limits.defaults());

        ObjectNode ref = sqlRequest(p, "reference");
        JsonNode r = runs.run(ref);
        assertEquals(ids.size(), r.path("passed").asInt(), "the reference query runs on every data set: " + r);

        ObjectNode other = sqlRequest(p, "submit");
        other.put("query", p.path("reference").path("other").asText());
        JsonNode o = runs.run(other);
        assertEquals(ids.size(), o.path("passed").asInt(), "the other reference query gives the same results: " + o);

        for (JsonNode e : p.path("examples")) {
            int i = ids.indexOf(e.path("dataset").asText());
            assertTrue(i >= 0, "example data set " + e.path("dataset"));
            assertFalse(p.path("datasets").get(i).path("hidden").asBoolean(), "examples use sample data");
            JsonNode expected = r.path("results").get(i).path("expected");
            assertEquals(expected.path("columns"), e.path("columns"), "the example's columns");
            assertTrue(SqlChecker.same(e, expected, p.path("ordered").asBoolean()), "the example's rows: " + expected);
        }
    }

    static ObjectNode sqlRequest(JsonNode p, String mode) {
        ObjectNode r = Json.MAPPER.createObjectNode();
        r.put("mode", mode);
        r.put("schema", p.path("schema").asText());
        r.set("datasets", p.path("datasets").deepCopy());
        r.put("reference", p.path("reference").path("query").asText());
        r.put("ordered", p.path("ordered").asBoolean());
        if (p.path("check").isTextual()) {
            r.put("check", p.path("check").asText());
        }
        return r;
    }

    @TestFactory
    List<DynamicTest> everyCodingProblem() throws Exception {
        List<DynamicTest> out = new ArrayList<>();
        for (JsonNode p : new ProblemRepository(BANK).all()) {
            if (p.path("kind").asText().equals("coding")) {
                out.add(DynamicTest.dynamicTest(p.path("id").asText(), () -> check(p)));
            }
        }
        return out;
    }

    void check(JsonNode p) throws Exception {
        for (String f : CODING_FIELDS) {
            assertTrue(p.has(f), "missing " + f);
        }
        assertEquals(1, p.path("v").asInt());
        assertTrue(List.of("easy", "medium", "hard").contains(p.path("difficulty").asText()));
        assertTrue(Checker.NAMES.contains(p.path("checker").asText()));
        long samples = 0;
        for (JsonNode t : p.path("tests")) {
            samples += t.path("hidden").asBoolean() ? 0 : 1;
        }
        assertTrue(samples >= 1 && p.path("tests").size() - samples >= 3, "sample and hidden tests");
        for (JsonNode e : p.path("examples")) {
            boolean shown = false;
            for (JsonNode t : p.path("tests")) {
                shown |= !t.path("hidden").asBoolean() && t.path("input").asText().equals(e.path("input").asText())
                        && Checker.same(p.path("checker").asText(), t.path("expected").asText(),
                        e.path("output").asText());
            }
            assertTrue(shown, "each example is also a sample test");
        }

        Sandbox sandbox = new Sandbox(Env.system(), tmp.resolve("run"), null);
        assumeTrue(sandbox.status(false).ready(), "no sandbox here");
        JavaRunService runs = new JavaRunService(sandbox,
                new JavaRunService.Limits(Duration.ofSeconds(20), 256, Duration.ofSeconds(10)));

        ObjectNode starter = request(p, "run", p.path("starter").asText());
        assertTrue(runs.run(starter).path("compile").path("ok").asBoolean(), "the starter code compiles");

        for (String which : new String[] {"brute", "optimal"}) {
            ObjectNode r = runs.run(request(p, "reference", p.path("reference").path(which).asText()));
            assertTrue(r.path("compile").path("ok").asBoolean(), which + " compiles: " + r.path("compile"));
            assertEquals(r.path("total").asInt(), r.path("passed").asInt(),
                    which + " passes every test: " + r.path("tests"));
        }

        if (p.has("scale")) {
            ObjectNode r = request(p, "submit", p.path("reference").path("optimal").asText());
            r.set("scale", p.path("scale").deepCopy());
            JsonNode c = runs.run(r).path("complexity");
            assertFalse(c.has("error"), c.toString());
            assertEquals(p.path("scale").path("sizes").size(), c.path("points").size(),
                    "the optimal solution is never too slow: " + c);
        }
    }

    static ObjectNode request(JsonNode p, String mode, String code) {
        ObjectNode r = Json.MAPPER.createObjectNode();
        r.put("mode", mode);
        r.put("code", code);
        r.put("checker", p.path("checker").asText());
        ArrayNode tests = r.putArray("tests");
        for (JsonNode t : p.path("tests")) {
            tests.add(t.deepCopy());
        }
        return r;
    }
}
