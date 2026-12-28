package com.rehearse.sandbox;

import java.io.FileDescriptor;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.ResultSetMetaData;
import java.sql.SQLException;
import java.sql.Statement;

/**
 * Runs inside the sandbox, never in the server: one query on each data set, each in a fresh H2
 * in-memory database in MySQL mode (docs/api/11-sql.md). Only JDBC is used here; the H2 jar is on
 * the class path inside the sandbox.
 *
 * The folder holds schema.sql, data/0.sql, data/1.sql…, query.sql and maybe check.sql. One line
 * per data set goes to standard output, starting with {@link Harness#MARK}:
 * {@code {"i":0,"kind":"ok","columns":["salary"],"rows":[["50000.00"]],"truncated":false}}.
 * Kinds: ok, error (with error and where: setup, query or check), timeout. After a timeout it stops,
 * and the server starts a new sandbox for the data sets left.
 *
 * Usage: SqlHarness DIR FROM COUNT TIME_MS MAX_ROWS
 */
public final class SqlHarness {

    /**
     * MySQL mode. Names in lower case as MySQL shows them, and value, year, month, day and user may
     * be column names, as in MySQL (they are keywords in H2).
     */
    public static final String URL = "jdbc:h2:mem:;MODE=MySQL;DATABASE_TO_LOWER=TRUE;"
            + "NON_KEYWORDS=VALUE,YEAR,MONTH,DAY,USER";

    private static PrintStream channel;

    private SqlHarness() {
    }

    public static void main(String[] args) {
        channel = new PrintStream(new FileOutputStream(FileDescriptor.out), false, StandardCharsets.UTF_8);
        System.setOut(new PrintStream(OutputStream.nullOutputStream()));
        System.setErr(new PrintStream(OutputStream.nullOutputStream()));
        try {
            Path dir = Path.of(args[0]);
            int from = Integer.parseInt(args[1]);
            int count = Integer.parseInt(args[2]);
            long timeMs = Long.parseLong(args[3]);
            int maxRows = Integer.parseInt(args[4]);
            String query = Files.readString(dir.resolve("query.sql"), StandardCharsets.UTF_8);
            Path checkFile = dir.resolve("check.sql");
            String check = Files.exists(checkFile) ? Files.readString(checkFile, StandardCharsets.UTF_8) : null;
            for (int i = from; i < count; i++) {
                send(one(dir, i, query, check, timeMs, maxRows));
            }
        } catch (Throwable t) {
            send("{\"kind\":\"harness\",\"error\":" + Harness.str(t.toString()) + "}");
        }
        channel.flush();
        Runtime.getRuntime().halt(0); // a cancelled query may leave a thread running
    }

    /** One data set: a fresh database, the schema, the data, then the query (and the check). */
    private static String one(Path dir, int i, String query, String check, long timeMs, int maxRows) {
        String label = "\"i\":" + i;
        try (Connection c = DriverManager.getConnection(URL, "sa", "")) {
            try (Statement s = c.createStatement()) {
                script(s, dir.resolve("schema.sql"));
                script(s, dir.resolve("data").resolve(i + ".sql"));
            } catch (SQLException e) {
                return "{" + label + ",\"kind\":\"error\",\"where\":\"setup\",\"error\":" + Harness.str(message(e))
                        + "}";
            }
            String[] result = new String[1];
            Throwable[] failed = new Throwable[1];
            String[] where = {"query"};
            Statement[] running = new Statement[1];
            Thread t = new Thread(() -> {
                try (Statement s = c.createStatement()) {
                    running[0] = s;
                    s.setQueryTimeout((int) Math.max(1, (timeMs + 999) / 1000));
                    boolean rows = s.execute(query);
                    String out = rows ? table(s.getResultSet(), maxRows) : "\"updated\":" + s.getUpdateCount();
                    if (check != null) {
                        where[0] = "check";
                        out = table(s.executeQuery(check), maxRows);
                    }
                    result[0] = out;
                } catch (Throwable e) {
                    failed[0] = e;
                }
            }, "query");
            t.setDaemon(true);
            t.start();
            t.join(timeMs);
            if (t.isAlive()) {
                try {
                    if (running[0] != null) {
                        running[0].cancel();
                    }
                } catch (SQLException ignored) {
                    // it is stopped below anyway
                }
                // Closing the connection could wait for the query, so stop here; the server goes on
                // with the next data set in a new sandbox.
                send("{" + label + ",\"kind\":\"timeout\"}");
                Runtime.getRuntime().halt(0);
            }
            Throwable e = failed[0];
            if (e instanceof SQLException se && se.getSQLState() != null && se.getSQLState().startsWith("57014")) {
                return "{" + label + ",\"kind\":\"timeout\"}"; // H2's own query timeout
            }
            if (e != null) {
                String text = e instanceof OutOfMemoryError ? "Out of memory: the result is too big." : message(e);
                return "{" + label + ",\"kind\":\"error\",\"where\":\"" + where[0] + "\",\"error\":"
                        + Harness.str(text) + "}";
            }
            return "{" + label + ",\"kind\":\"ok\"," + result[0] + "}";
        } catch (Throwable e) {
            return "{" + label + ",\"kind\":\"error\",\"where\":\"setup\",\"error\":" + Harness.str(message(e)) + "}";
        }
    }

    /** Runs a file of statements (schema or data) with H2's own script reader. */
    private static void script(Statement s, Path file) throws SQLException {
        if (!Files.exists(file)) {
            return;
        }
        s.execute("RUNSCRIPT FROM '" + file.toAbsolutePath().toString().replace("'", "''") + "' CHARSET 'UTF-8'");
    }

    /** The result as JSON fields: columns, rows (values as text, null for NULL) and truncated. */
    private static String table(ResultSet r, int maxRows) throws SQLException {
        ResultSetMetaData m = r.getMetaData();
        int cols = m.getColumnCount();
        StringBuilder b = new StringBuilder("\"columns\":[");
        for (int k = 1; k <= cols; k++) {
            b.append(k > 1 ? "," : "").append(Harness.str(m.getColumnLabel(k)));
        }
        b.append("],\"rows\":[");
        int n = 0;
        boolean more = false;
        while (r.next()) {
            if (n == maxRows) {
                more = true;
                break;
            }
            b.append(n > 0 ? "," : "").append('[');
            for (int k = 1; k <= cols; k++) {
                String v = r.getString(k);
                b.append(k > 1 ? "," : "").append(v == null ? "null" : Harness.str(v));
            }
            b.append(']');
            n++;
        }
        return b.append("],\"truncated\":").append(more).toString();
    }

    /** The database's own message, as it is (SQL-04), cut if very long. */
    private static String message(Throwable e) {
        String m = e.getMessage() == null ? e.toString() : e.getMessage();
        return m.length() > 2000 ? m.substring(0, 2000) + "…" : m;
    }

    private static synchronized void send(String json) {
        channel.print(Harness.MARK);
        channel.print(json);
        channel.print('\n');
        channel.flush();
    }
}
