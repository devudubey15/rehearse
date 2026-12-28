package com.rehearse.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.error.ApiException;
import com.rehearse.common.json.Json;
import com.rehearse.model.SqlRunRequest;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** The parts of SQL runs that need no sandbox: one statement, the request, and comparing (SQL-04). */
class SqlLogicTest {

    @Test
    void oneStatementOnly() {
        assertEquals("SELECT 1", SqlRunRequest.oneStatement("SELECT 1", "query"));
        assertEquals("SELECT 1", SqlRunRequest.oneStatement("  SELECT 1 ;  \n", "query"));
        assertEquals("SELECT 1", SqlRunRequest.oneStatement("SELECT 1;;\n-- done\n", "query"));
        assertEquals("SELECT ';' AS a", SqlRunRequest.oneStatement("SELECT ';' AS a;", "query"));
        assertEquals("SELECT 'it''s; fine'", SqlRunRequest.oneStatement("SELECT 'it''s; fine'", "query"));
        assertEquals("SELECT `a;b` FROM t", SqlRunRequest.oneStatement("SELECT `a;b` FROM t", "query"));
        assertEquals("SELECT \"x;y\" FROM t", SqlRunRequest.oneStatement("SELECT \"x;y\" FROM t", "query"));
        assertEquals("SELECT 1 -- a; b", SqlRunRequest.oneStatement("SELECT 1 -- a; b", "query"));
        assertEquals("SELECT 1 /* ; */ + 1", SqlRunRequest.oneStatement("SELECT 1 /* ; */ + 1", "query"));
        assertEquals("", SqlRunRequest.oneStatement("  ", "query"));

        for (String two : new String[] {"SELECT 1; SELECT 2", "DELETE FROM t; DROP TABLE t",
                "SELECT 1;\n/* x */ SELECT 2",
                "SELECT 'a\\'; SELECT 2", "SELECT 1 # ; SELECT 2"}) {
            ApiException e = assertThrows(ApiException.class, () -> SqlRunRequest.oneStatement(two, "query"), two);
            assertEquals(400, e.status());
        }
        ApiException big = assertThrows(ApiException.class,
                () -> SqlRunRequest.oneStatement("SELECT 1 " + " ".repeat(20_000), "query"));
        assertEquals(413, big.status());
    }

    static ObjectNode request() {
        ObjectNode r = Json.MAPPER.createObjectNode();
        r.put("mode", "submit");
        r.put("schema", "CREATE TABLE t (a INT);");
        r.putArray("datasets").addObject().put("sql", "INSERT INTO t VALUES (1);");
        r.put("query", "SELECT a FROM t;");
        r.put("reference", "SELECT a FROM t");
        return r;
    }

    @Test
    void theRequest() {
        SqlRunRequest req = SqlRunRequest.from(request());
        assertEquals("submit", req.mode());
        assertEquals("SELECT a FROM t", req.query());
        assertEquals("d1", req.datasets().get(0).id());
        assertEquals(2000, req.timeMs());
        assertFalse(req.ordered());
        assertNull(req.check());

        ObjectNode ref = request();
        ref.put("mode", "reference");
        ref.remove("query");
        assertEquals("", SqlRunRequest.from(ref).query(), "the reference mode needs no query");

        ObjectNode withCheck = request();
        withCheck.put("check", "SELECT * FROM t ORDER BY a;");
        withCheck.put("ordered", true);
        withCheck.put("timeMs", 500);
        SqlRunRequest c = SqlRunRequest.from(withCheck);
        assertEquals("SELECT * FROM t ORDER BY a", c.check());
        assertTrue(c.ordered());
        assertEquals(500, c.timeMs());
    }

    @Test
    void badRequests() {
        String[][] cases = {
                {"mode", "\"walk\""}, {"schema", "\"  \""}, {"schema", "null"}, {"query", "\"\""},
                        {"query", "\"SELECT 1; SELECT 2\""},
                {"reference", "null"}, {"datasets", "[]"}, {"datasets", "{}"}, {"datasets", "[1]"}, {"timeMs", "50"},
                {"timeMs", "20000"}, {"timeMs", "\"fast\""}, {"check", "\"SELECT 1; SELECT 2\""}, {"query", "5"},
        };
        for (String[] c : cases) {
            ObjectNode r = request();
            try {
                r.set(c[0], Json.MAPPER.readTree(c[1]));
            } catch (Exception e) {
                throw new AssertionError(e);
            }
            ApiException e = assertThrows(ApiException.class, () -> SqlRunRequest.from(r), c[0] + "=" + c[1]);
            assertEquals(400, e.status(), c[0] + "=" + c[1]);
        }
        ObjectNode many = request();
        for (int i = 0; i < 20; i++) {
            many.withArray("datasets").addObject().put("sql", "");
        }
        assertEquals(400, assertThrows(ApiException.class, () -> SqlRunRequest.from(many)).status());

        ObjectNode big = request();
        big.withArray("datasets").addObject().put("sql", "x".repeat((int) SqlRunRequest.MAX_DATA_CHARS));
        assertEquals(413, assertThrows(ApiException.class, () -> SqlRunRequest.from(big)).status());
    }

    static JsonNode table(String rows) {
        try {
            return Json.MAPPER.readTree("{\"kind\":\"ok\",\"columns\":[\"a\",\"b\"],\"rows\":" + rows
                    + ",\"truncated\":false}");
        } catch (Exception e) {
            throw new AssertionError(e);
        }
    }

    @Test
    void comparing() throws Exception {
        assertTrue(SqlChecker.same(table("[[\"1\",\"x\"],[\"2\",\"y\"]]"), table("[[\"2\",\"y\"],[\"1\",\"x\"]]"),
                false),
                "row order does not count");
        assertFalse(SqlChecker.same(table("[[\"1\",\"x\"],[\"2\",\"y\"]]"), table("[[\"2\",\"y\"],[\"1\",\"x\"]]"),
                true),
                "unless the problem asks for an order");
        assertTrue(SqlChecker.same(table("[[\"50000\",null]]"), table("[[\"50000.00\",null]]"), true),
                "numbers by value, NULL = NULL");
        assertFalse(SqlChecker.same(table("[[\"1\",null]]"), table("[[\"1\",\"\"]]"), true), "NULL is not empty text");
        assertFalse(SqlChecker.same(table("[[\"1\",\"x\"],[\"1\",\"x\"]]"), table("[[\"1\",\"x\"]]"), false),
                "duplicates count");
        assertFalse(SqlChecker.same(table("[[\"1\",\"x\"]]"), table("[[\"1\",\"X\"]]"), false),
                "text is compared exactly");
        assertTrue(SqlChecker.same(table("[]"), table("[]"), false));
        assertFalse(SqlChecker.same(table("[]"), table("[[\"1\",\"x\"]]"), false));

        JsonNode oneColumn = Json.MAPPER.readTree(
                "{\"kind\":\"ok\",\"columns\":[\"a\"],\"rows\":[],\"truncated\":false}");
        assertFalse(SqlChecker.same(oneColumn, table("[]"), false), "the number of columns counts");
        JsonNode renamed = Json.MAPPER.readTree("{\"kind\":\"ok\",\"columns\":[\"p\",\"q\"],\"rows\":[[\"1\",\"x\"]]}");
        assertTrue(SqlChecker.same(renamed, table("[[\"1\",\"x\"]]"), false), "column names do not count");

        JsonNode updated2 = Json.MAPPER.readTree("{\"kind\":\"ok\",\"updated\":2}");
        JsonNode updated3 = Json.MAPPER.readTree("{\"kind\":\"ok\",\"updated\":3}");
        assertTrue(SqlChecker.same(updated2, updated2, false));
        assertFalse(SqlChecker.same(updated2, updated3, false));
        assertFalse(SqlChecker.same(updated2, table("[]"), false), "rows and a row count are not the same");
    }

    @Test
    void numbersByValue() {
        assertEquals("50000", SqlChecker.canonical("50000.00"));
        assertEquals("0.333333", SqlChecker.canonical("0.3333333333333333333333"));
        assertEquals("1.666667", SqlChecker.canonical("1.6666666666666667"));
        assertEquals("0", SqlChecker.canonical("-0.0000001"));
        assertEquals("100000", SqlChecker.canonical("1E+5"));
        assertEquals("-2.5", SqlChecker.canonical("-2.50"));
        assertEquals("2024-01-05", SqlChecker.canonical("2024-01-05"));
        assertEquals("Asha", SqlChecker.canonical("Asha"));
        assertEquals(" ", SqlChecker.canonical(" "));
    }
}
