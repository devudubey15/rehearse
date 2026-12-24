package com.rehearse.run;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.ApiException;
import com.rehearse.Json;
import com.rehearse.store.SafeFiles;

import java.io.BufferedReader;
import java.io.IOException;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/**
 * {@code POST /api/run/sql} (docs/api/11-sql.md): the reference query and the user's query each run
 * on every data set, in the sandbox, each data set in a fresh H2 database; then the results are
 * compared (SQL-04). The two queries run in separate sandboxes, so the user's query cannot read the
 * reference. Nothing is stored.
 */
public final class SqlRuns {

    public static final int MAX_QUERY = 20_000;
    public static final int MAX_DATASETS = 20;
    public static final long MAX_DATA_CHARS = 4L << 20;
    public static final long MAX_BODY = 6L << 20;
    /** Rows shown per table (SQL-05). */
    static final int ROWS_SHOWN = 1000;
    /** Rows read for comparing. */
    static final int ROWS_COMPARED = 10_000;

    /** The limits (SQL-05 drafts). Tests use smaller ones. */
    public record Limits(Duration wholeRun, int heapMb) {
        public static Limits defaults() {
            return new Limits(Duration.ofSeconds(20), 256);
        }
    }

    record Dataset(String id, String sql) {
    }

    record Request(String mode, String schema, List<Dataset> datasets, String query, String reference, String check,
                   boolean ordered, int timeMs) {
    }

    private final Sandbox sandbox;
    private final Limits limits;

    public SqlRuns(Sandbox sandbox, Limits limits) {
        this.sandbox = sandbox;
        this.limits = limits;
    }

    public ObjectNode run(JsonNode body) throws IOException {
        Request req = parse(body);
        Sandbox.Status st = sandbox.status(false);
        if (!st.sqlReady()) {
            String why = !st.sandbox() || !st.java() ? st.reason() : "the H2 database is missing from this build";
            throw new ApiException(503, "sandbox_missing", "SQL cannot run on this computer: " + why + "."
                    + (st.install() == null ? "" : " To turn it on: " + st.install()));
        }
        try {
            sandbox.turn.acquire();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IOException("interrupted");
        }
        Path work = sandbox.root().resolve(UUID.randomUUID().toString());
        try {
            return run(req, work);
        } finally {
            sandbox.turn.release();
            SafeFiles.deleteTree(work);
        }
    }

    private ObjectNode run(Request req, Path work) throws IOException {
        int n = req.datasets.size();
        JsonNode[] expected = runAll(req, req.reference, work.resolve("reference"));
        JsonNode[] yours = req.mode.equals("reference") ? null : runAll(req, req.query, work.resolve("yours"));
        ObjectNode reply = Json.MAPPER.createObjectNode();
        ArrayNode results = reply.putArray("results");
        int passed = 0;
        for (int i = 0; i < n; i++) {
            ObjectNode r = results.addObject();
            r.put("id", req.datasets.get(i).id);
            JsonNode exp = expected[i];
            if (yours == null) {
                // Checking a reference query (SQL-06): it must run without error everywhere.
                r.put("status", status(exp));
                if (exp.path("kind").asText().equals("ok")) {
                    r.set("expected", shown(exp));
                    passed++;
                } else {
                    r.put("error", error(exp, req.timeMs));
                }
                continue;
            }
            JsonNode got = yours[i];
            if (!exp.path("kind").asText().equals("ok")) {
                r.put("status", "error");
                r.put("error", "The reference query failed on this data, so it cannot be checked: " + error(exp, req.timeMs));
                if (got.path("kind").asText().equals("ok")) {
                    r.set("yours", shown(got));
                }
                continue;
            }
            if (!got.path("kind").asText().equals("ok")) {
                r.put("status", status(got));
                r.put("error", error(got, req.timeMs));
                r.set("expected", shown(exp));
                continue;
            }
            boolean same = same(got, exp, req.ordered);
            r.put("status", same ? "pass" : "wrong");
            r.set("yours", shown(got));
            r.set("expected", shown(exp));
            passed += same ? 1 : 0;
        }
        reply.put("passed", passed);
        reply.put("total", n);
        return reply;
    }

    private static String status(JsonNode r) {
        return switch (r.path("kind").asText()) {
            case "ok" -> "pass";
            case "timeout" -> "time_limit";
            default -> "error";
        };
    }

    private static String error(JsonNode r, int timeMs) {
        if (r.path("kind").asText().equals("timeout")) {
            return "Time limit exceeded (" + (timeMs % 1000 == 0 ? (timeMs / 1000) + " s" : (timeMs / 1000.0) + " s") + ")";
        }
        String e = r.path("error").asText("The query failed.");
        return switch (r.path("where").asText()) {
            case "setup" -> "The problem's tables or data could not be made: " + e;
            case "check" -> "The check after your query failed: " + e;
            default -> e;
        };
    }

    /** What the reply shows of a result: at most 1,000 rows. */
    private static ObjectNode shown(JsonNode r) {
        ObjectNode o = Json.MAPPER.createObjectNode();
        if (r.has("updated") && !r.has("columns")) {
            o.putArray("columns");
            o.putArray("rows");
            o.put("truncated", false);
            o.put("updated", r.path("updated").asInt());
            return o;
        }
        o.set("columns", r.path("columns"));
        ArrayNode rows = o.putArray("rows");
        for (JsonNode row : r.path("rows")) {
            if (rows.size() == ROWS_SHOWN) {
                break;
            }
            rows.add(row);
        }
        o.put("truncated", r.path("truncated").asBoolean() || r.path("rows").size() > ROWS_SHOWN);
        return o;
    }

    // ---------- running ----------

    /** Runs one query on every data set, restarting after a time limit. One result per data set. */
    private JsonNode[] runAll(Request req, String query, Path dir) throws IOException {
        int n = req.datasets.size();
        Files.createDirectories(dir.resolve("data"));
        Files.writeString(dir.resolve("schema.sql"), req.schema, StandardCharsets.UTF_8);
        for (int i = 0; i < n; i++) {
            Files.writeString(dir.resolve("data").resolve(i + ".sql"), req.datasets.get(i).sql, StandardCharsets.UTF_8);
        }
        Files.writeString(dir.resolve("query.sql"), query, StandardCharsets.UTF_8);
        if (req.check != null) {
            Files.writeString(dir.resolve("check.sql"), req.check, StandardCharsets.UTF_8);
        }
        JsonNode[] out = new JsonNode[n];
        Path file = Path.of(dir + ".out");
        int next = 0;
        boolean first = true;
        while (next < n) {
            Sandbox.Result r = sandbox.run(dir, false, true, java(next, n, req.timeMs), limits.wholeRun, file);
            List<JsonNode> lines = lines(file);
            if (first && lines.isEmpty() && !r.timedOut() && (r.exit() == 97 || r.stderr().startsWith("bwrap"))) {
                throw new ApiException(500, "sandbox_failed", "The sandbox could not start: " + firstLine(r.stderr()));
            }
            first = false;
            for (JsonNode l : lines) {
                if (l.path("kind").asText().equals("harness")) {
                    throw new ApiException(500, "sandbox_failed", "The SQL runner failed: " + l.path("error").asText());
                }
                int i = l.path("i").asInt(-1);
                if (i >= next && i < n) {
                    out[i] = l;
                }
            }
            int k = next;
            while (k < n && out[k] != null) {
                k++;
            }
            if (k >= n) {
                break;
            }
            if (k > next && out[k - 1].path("kind").asText().equals("timeout")) {
                next = k; // the runner stopped after a time limit, on purpose
                continue;
            }
            // Killed at the whole-run limit, or it crashed.
            ObjectNode miss = Json.MAPPER.createObjectNode();
            miss.put("i", k);
            if (r.timedOut()) {
                miss.put("kind", "timeout");
            } else {
                miss.put("kind", "error").put("where", "query").put("error", "The database stopped unexpectedly.");
            }
            out[k] = miss;
            next = k + 1;
        }
        return out;
    }

    private List<String> java(int from, int count, int timeMs) {
        return List.of(sandbox.jdkInside().resolve("bin/java").toString(), "-Xmx" + limits.heapMb + "m", "-XX:+UseSerialGC",
                "-XX:-UsePerfData", "-XX:TieredStopAtLevel=1", "-XX:ErrorFile=/tmp/hs_err.log", "-Djava.io.tmpdir=/tmp",
                "-Duser.home=/tmp", "-Duser.language=en", "-Dfile.encoding=UTF-8",
                "-cp", Sandbox.HARNESS + ":" + Sandbox.H2, SqlHarness.class.getName(),
                Sandbox.WORK, Integer.toString(from), Integer.toString(count), Integer.toString(timeMs),
                Integer.toString(ROWS_COMPARED));
    }

    private static List<JsonNode> lines(Path out) throws IOException {
        List<JsonNode> list = new ArrayList<>();
        if (!Files.exists(out)) {
            return list;
        }
        try (BufferedReader r = Files.newBufferedReader(out, StandardCharsets.UTF_8)) {
            String line;
            while ((line = r.readLine()) != null) {
                int at = line.indexOf(Harness.MARK);
                if (at >= 0) {
                    try {
                        list.add(Json.MAPPER.readTree(line.substring(at + Harness.MARK.length())));
                    } catch (IOException e) {
                        // a line cut when the process was killed
                    }
                }
            }
        }
        Files.delete(out);
        return list;
    }

    // ---------- comparing (SQL-04) ----------

    /**
     * Column names and aliases do not count; row order counts only when ordered; numbers compare by
     * value (50000 and 50000.00 are the same, to 6 decimal places); NULL equals NULL.
     */
    static boolean same(JsonNode yours, JsonNode expected, boolean ordered) {
        boolean yourTable = yours.has("columns");
        boolean expTable = expected.has("columns");
        if (!yourTable || !expTable) {
            return !yourTable && !expTable && yours.path("updated").asInt() == expected.path("updated").asInt();
        }
        if (yours.path("columns").size() != expected.path("columns").size()) {
            return false;
        }
        List<String> a = keys(yours.path("rows"));
        List<String> b = keys(expected.path("rows"));
        if (!ordered) {
            a.sort(null);
            b.sort(null);
        }
        return a.equals(b);
    }

    private static List<String> keys(JsonNode rows) {
        List<String> out = new ArrayList<>();
        for (JsonNode row : rows) {
            StringBuilder b = new StringBuilder();
            for (JsonNode v : row) {
                b.append(v.isNull() ? "\u0000NULL" : canonical(v.asText())).append('\u0001');
            }
            out.add(b.toString());
        }
        return out;
    }

    /** A number as its value (rounded to 6 decimal places, no trailing zeros); other text as it is. */
    static String canonical(String v) {
        String t = v.strip();
        if (t.isEmpty() || !(Character.isDigit(t.charAt(t.length() - 1)) || t.charAt(t.length() - 1) == '.')) {
            return v;
        }
        try {
            BigDecimal d = new BigDecimal(t).setScale(6, RoundingMode.HALF_UP).stripTrailingZeros();
            return d.signum() == 0 ? "0" : d.toPlainString();
        } catch (NumberFormatException | ArithmeticException e) {
            return v;
        }
    }

    // ---------- the request ----------

    static Request parse(JsonNode b) {
        String mode = text(b, "mode", "run");
        if (!List.of("run", "submit", "reference").contains(mode)) {
            throw ApiException.badRequest("mode must be run, submit or reference.");
        }
        String schema = text(b, "schema", "");
        if (schema.isBlank()) {
            throw ApiException.badRequest("There is no schema (the CREATE TABLE statements).");
        }
        String reference = oneStatement(text(b, "reference", ""), "reference");
        if (reference.isEmpty()) {
            throw ApiException.badRequest("There is no reference query.");
        }
        String query = mode.equals("reference") ? "" : oneStatement(text(b, "query", ""), "query");
        if (!mode.equals("reference") && query.isEmpty()) {
            throw ApiException.badRequest("There is no query to run.");
        }
        String check = b.path("check").isTextual() && !b.path("check").asText().isBlank()
                ? oneStatement(b.path("check").asText(), "check") : null;
        JsonNode ds = b.path("datasets");
        if (!ds.isArray() || ds.isEmpty()) {
            throw ApiException.badRequest("datasets must list at least one data set.");
        }
        if (ds.size() > MAX_DATASETS) {
            throw ApiException.badRequest("At most 20 data sets.");
        }
        List<Dataset> datasets = new ArrayList<>();
        long chars = schema.length();
        for (JsonNode d : ds) {
            if (!d.isObject()) {
                throw ApiException.badRequest("Each data set must be an object.");
            }
            Dataset set = new Dataset(text(d, "id", "d" + (datasets.size() + 1)), text(d, "sql", ""));
            chars += set.sql.length();
            datasets.add(set);
        }
        if (chars > MAX_DATA_CHARS) {
            throw new ApiException(413, "too_large", "The tables and data are larger than 4 MB.");
        }
        JsonNode t = b.path("timeMs");
        int timeMs = 2000;
        if (!t.isMissingNode() && !t.isNull()) {
            if (!t.canConvertToInt() || t.asInt() < 100 || t.asInt() > 10_000) {
                throw ApiException.badRequest("timeMs must be a number from 100 to 10000.");
            }
            timeMs = t.asInt();
        }
        return new Request(mode, schema, datasets, query, reference, check, b.path("ordered").asBoolean(false), timeMs);
    }

    private static String text(JsonNode o, String field, String dflt) {
        JsonNode v = o.path(field);
        if (v.isMissingNode() || v.isNull()) {
            return dflt;
        }
        if (!v.isTextual()) {
            throw ApiException.badRequest(field + " must be text.");
        }
        return v.asText();
    }

    /**
     * The statement without its closing semicolon. More than one statement is refused: a semicolon
     * outside strings, quoted names and comments, followed by more SQL. The rules are H2's (H2 would
     * run every statement): '' inside a string, no backslash escapes, comments with -- and /* *\/ only.
     */
    static String oneStatement(String sql, String field) {
        if (sql.length() > MAX_QUERY) {
            throw new ApiException(413, "too_large", "The " + field + " is longer than 20,000 characters.");
        }
        int n = sql.length();
        int i = 0;
        int end = -1;
        while (i < n) {
            char c = sql.charAt(i);
            if (c == '\'' || c == '"' || c == '`') {
                int j = i + 1;
                while (j < n) {
                    if (sql.charAt(j) == c) {
                        if (j + 1 < n && sql.charAt(j + 1) == c) {
                            j += 2; // '' inside a string
                            continue;
                        }
                        break;
                    }
                    j++;
                }
                i = j + 1;
            } else if (sql.startsWith("--", i)) {
                int j = sql.indexOf('\n', i);
                i = j < 0 ? n : j + 1;
            } else if (sql.startsWith("/*", i)) {
                int j = sql.indexOf("*/", i + 2);
                i = j < 0 ? n : j + 2;
            } else if (c == ';') {
                if (end < 0) {
                    end = i;
                }
                i++;
            } else {
                if (end >= 0 && !Character.isWhitespace(c)) {
                    throw ApiException.badRequest("Write one SQL statement in the " + field + ".");
                }
                i++;
            }
        }
        return (end < 0 ? sql : sql.substring(0, end)).strip();
    }

    private static String firstLine(String s) {
        String t = s.strip();
        int nl = t.indexOf('\n');
        return nl < 0 ? t : t.substring(0, nl);
    }
}
