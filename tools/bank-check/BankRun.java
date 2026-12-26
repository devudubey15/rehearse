import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.FileDescriptor;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.PrintStream;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.net.URL;
import java.net.URLClassLoader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.ResultSetMetaData;
import java.sql.SQLException;
import java.sql.Statement;
import java.sql.Types;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import javax.tools.JavaCompiler;
import javax.tools.ToolProvider;

/**
 * The Java side of tools/bank-check/bank-check.mjs: it checks the problem bank without the bwrap sandbox, so it
 * runs only the bank's own reference code, never a user's code. It copies what the sandbox harness
 * does (backend/src/main/java/com/rehearse/features/run/harness/Harness.java and SqlHarness.java): each run in a
 * fresh class loader, in a thread with a 64 MB stack, with a time limit; for sizes, the fastest of
 * several runs. One JSON line per result goes to standard output, starting with MARK.
 *
 * Modes:
 *   compile LIST_FILE                      each line: SOURCE_FILE \t CLASSES_DIR
 *   tests CLASSES DIR FROM COUNT TIME_MS   DIR holds 0.in, 1.in…; writes 0.out, 1.out…
 *   scale CLASSES GEN_CLASSES TIME_MS SIZES REPEAT   REPEAT: "fastest" (like the harness) or "once"
 *   sql DIR FROM COUNT TIME_MS             DIR holds schema.sql, data/<d>.sql, query/<q>.sql, jobs
 *                                          (one line per job: DATASET \t QUERY_FILE \t CHECK_FILE or -)
 */
public final class BankRun {

    static final String MARK = "@@BANK@@";
    static final long STACK = 64L << 20;
    static final int OUTPUT_CAP = 8 << 20;
    static final int GEN_CAP = 64 << 20;
    static final int ROWS_COMPARED = 10_000;
    /** The same database settings as SqlHarness.URL. */
    static final String URL = "jdbc:h2:mem:;MODE=MySQL;DATABASE_TO_LOWER=TRUE;NON_KEYWORDS=VALUE,YEAR,MONTH,DAY,USER";

    static PrintStream channel;

    public static void main(String[] a) throws Exception {
        channel = new PrintStream(new FileOutputStream(FileDescriptor.out), false, StandardCharsets.UTF_8);
        try {
            switch (a[0]) {
                case "compile" -> compile(Path.of(a[1]));
                case "tests" -> tests(a);
                case "scale" -> scale(a);
                case "sql" -> sql(a);
                default -> throw new IllegalArgumentException("mode " + a[0]);
            }
        } catch (Throwable t) {
            send("{\"kind\":\"helper\",\"error\":" + str(t.toString()) + "}");
        }
        channel.flush();
        Runtime.getRuntime().halt(0);
    }

    // ---------- compiling ----------

    static void compile(Path list) throws Exception {
        JavaCompiler javac = ToolProvider.getSystemJavaCompiler();
        int i = 0;
        for (String line : Files.readAllLines(list, StandardCharsets.UTF_8)) {
            if (line.isBlank()) {
                continue;
            }
            String[] p = line.split("\t");
            Files.createDirectories(Path.of(p[1]));
            ByteArrayOutputStream err = new ByteArrayOutputStream();
            // The same options as JavaRunService.compile.
            int code = javac.run(null, null, err, "-encoding", "UTF-8", "-proc:none", "-g", "-nowarn", "-Xlint:none",
                    "-Xmaxerrs", "50", "-d", p[1], p[0]);
            String text = err.toString(StandardCharsets.UTF_8);
            send("{\"i\":" + i + ",\"ok\":" + (code == 0) + ",\"error\":" + str(firstLines(text, 4)) + "}");
            i++;
        }
    }

    // ---------- running tests ----------

    static void tests(String[] a) throws Exception {
        Path classes = Path.of(a[1]);
        Path dir = Path.of(a[2]);
        int from = Integer.parseInt(a[3]);
        int count = Integer.parseInt(a[4]);
        long timeMs = Long.parseLong(a[5]);
        for (int i = from; i < count; i++) {
            byte[] input = Files.readAllBytes(dir.resolve(i + ".in"));
            Result r = run(loader(classes), "Main", new String[0], input, OUTPUT_CAP, timeMs);
            Files.write(dir.resolve(i + ".out"), r.out);
            send("{\"i\":" + i + r.json() + "}");
            if (r.kind.equals("timeout")) {
                return; // the thread cannot be stopped; the checker starts a new JVM for the rest
            }
        }
    }

    // ---------- sizes ----------

    static void scale(String[] a) throws Exception {
        Path classes = Path.of(a[1]);
        Path gen = Path.of(a[2]);
        long timeMs = Long.parseLong(a[3]);
        int[] sizes = Arrays.stream(a[4].split(",")).mapToInt(Integer::parseInt).toArray();
        boolean fastest = a[5].equals("fastest");
        if (fastest) {
            // The fixed part of a run, as the harness measures it: the time on a tiny input.
            int tiny = Math.max(1, sizes[0] / 100);
            Result g0 = run(loader(gen), "Gen", new String[] {Integer.toString(tiny)}, new byte[0], GEN_CAP, timeMs);
            if (g0.kind.equals("ok")) {
                Result base = fastest(loader(classes), g0.out, timeMs);
                if (base.kind.equals("ok")) {
                    send("{\"base\":" + Math.round(base.ms * 1000) / 1000.0 + "}");
                }
            }
        }
        for (int n : sizes) {
            Result g = run(loader(gen), "Gen", new String[] {Integer.toString(n)}, new byte[0], GEN_CAP, timeMs);
            if (!g.kind.equals("ok")) {
                send("{\"n\":" + n + ",\"gen\":true" + g.json() + "}");
                return;
            }
            Result r = fastest ? fastest(loader(classes), g.out, timeMs) : run(loader(classes), "Main", new String[0], g.out, OUTPUT_CAP, timeMs);
            send("{\"n\":" + n + ",\"bytes\":" + g.out.length + r.json() + "}");
            if (!r.kind.equals("ok")) {
                return;
            }
        }
    }

    /** Like Harness.fastest: at least 3 runs, up to 10 while under 1.5 s in all; a slow run is not repeated. */
    static Result fastest(URLClassLoader loader, byte[] input, long timeMs) {
        Result best = run(loader, "Main", new String[0], input, OUTPUT_CAP, timeMs);
        double spent = best.ms;
        for (int runs = 1; runs < 10 && (runs < 3 || spent < 1500) && best.kind.equals("ok") && best.ms < timeMs / 3.0; runs++) {
            Result again = run(loader, "Main", new String[0], input, OUTPUT_CAP, timeMs);
            if (!again.kind.equals("ok")) {
                break;
            }
            spent += again.ms;
            if (again.ms < best.ms) {
                best = again;
            }
        }
        return best;
    }

    // ---------- one run ----------

    record Result(String kind, double ms, byte[] out, String error) {
        String json() {
            return ",\"kind\":\"" + kind + "\",\"ms\":" + Math.round(ms * 1000) / 1000.0
                    + (error == null ? "" : ",\"error\":" + str(error));
        }
    }

    static URLClassLoader loader(Path classes) throws Exception {
        return new URLClassLoader(new URL[] {classes.toUri().toURL()}, ClassLoader.getPlatformClassLoader());
    }

    /** Runs main once with this input, in its own thread with a big stack (like Harness.run). */
    static Result run(URLClassLoader loader, String main, String[] args, byte[] input, int cap, long timeMs) {
        Capture out = new Capture(cap);
        PrintStream ps = new PrintStream(out, false, StandardCharsets.UTF_8);
        InputStream in = new ByteArrayInputStream(input);
        System.setOut(ps);
        System.setIn(in);
        Throwable[] thrown = new Throwable[1];
        long[] end = new long[1];
        Thread t = new Thread(null, () -> {
            try {
                Class<?> c = Class.forName(main, true, loader);
                Method m = c.getMethod("main", String[].class);
                m.setAccessible(true);
                m.invoke(null, (Object) args);
            } catch (InvocationTargetException e) {
                thrown[0] = e.getCause();
            } catch (ExceptionInInitializerError e) {
                thrown[0] = e.getCause() != null ? e.getCause() : e;
            } catch (Throwable e) {
                thrown[0] = e;
            } finally {
                end[0] = System.nanoTime();
            }
        }, "main", STACK);
        t.setDaemon(true);
        t.setContextClassLoader(loader);
        System.gc();
        long start = System.nanoTime();
        t.start();
        try {
            t.join(timeMs);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
        try {
            ps.flush();
        } catch (Throwable ignored) {
            // over the cap
        }
        if (t.isAlive()) {
            return new Result(out.over ? "output_limit" : "timeout", (System.nanoTime() - start) / 1e6, out.bytes(), null);
        }
        double ms = (end[0] - start) / 1e6;
        if (out.over) {
            return new Result("output_limit", ms, out.bytes(), null);
        }
        Throwable e = thrown[0];
        if (e == null) {
            return new Result("ok", ms, out.bytes(), null);
        }
        String where = "";
        for (StackTraceElement s : e.getStackTrace()) {
            if (s.getFileName() != null && (s.getFileName().equals("Main.java") || s.getFileName().equals("Gen.java"))) {
                where = " (" + s.getFileName() + ":" + s.getLineNumber() + ")";
                break;
            }
        }
        return new Result(e instanceof OutOfMemoryError ? "oom" : "exception", ms, out.bytes(), firstLines(e.toString(), 1) + where);
    }

    /** Standard output with a size cap. */
    static final class Capture extends OutputStream {
        final ByteArrayOutputStream buf = new ByteArrayOutputStream();
        final int cap;
        volatile boolean over;

        Capture(int cap) {
            this.cap = cap;
        }

        @Override
        public synchronized void write(int b) {
            write(new byte[] {(byte) b}, 0, 1);
        }

        @Override
        public synchronized void write(byte[] b, int off, int len) {
            if (buf.size() + len > cap) {
                over = true;
                throw new Error("Output limit exceeded");
            }
            buf.write(b, off, len);
        }

        synchronized byte[] bytes() {
            return buf.toByteArray();
        }
    }

    // ---------- SQL ----------

    static void sql(String[] a) throws Exception {
        Path dir = Path.of(a[1]);
        int from = Integer.parseInt(a[2]);
        int count = Integer.parseInt(a[3]);
        long timeMs = Long.parseLong(a[4]);
        List<String> jobs = Files.readAllLines(dir.resolve("jobs"), StandardCharsets.UTF_8);
        for (int i = from; i < count; i++) {
            String[] j = jobs.get(i).split("\t");
            send(one(dir, i, j[0], Files.readString(dir.resolve(j[1]), StandardCharsets.UTF_8),
                    j[2].equals("-") ? null : Files.readString(dir.resolve(j[2]), StandardCharsets.UTF_8), timeMs));
        }
    }

    /** Like SqlHarness.one: a fresh database, the schema, the data, then the query (and the check). */
    static String one(Path dir, int i, String dataset, String query, String check, long timeMs) {
        String label = "\"i\":" + i;
        try (Connection c = DriverManager.getConnection(URL, "sa", "")) {
            try (Statement s = c.createStatement()) {
                script(s, dir.resolve("schema.sql"));
                script(s, dir.resolve("data").resolve(dataset + ".sql"));
            } catch (SQLException e) {
                return "{" + label + ",\"kind\":\"error\",\"where\":\"setup\",\"error\":" + str(firstLines(e.getMessage(), 2)) + "}";
            }
            String[] result = new String[1];
            Throwable[] failed = new Throwable[1];
            String[] where = {"query"};
            Thread t = new Thread(() -> {
                try (Statement s = c.createStatement()) {
                    s.setQueryTimeout((int) Math.max(1, (timeMs + 999) / 1000));
                    boolean rows = s.execute(query);
                    String out = rows ? table(s.getResultSet()) : "\"updated\":" + s.getUpdateCount();
                    if (check != null) {
                        where[0] = "check";
                        out = table(s.executeQuery(check));
                    }
                    result[0] = out;
                } catch (Throwable e) {
                    failed[0] = e;
                }
            }, "query");
            t.setDaemon(true);
            long start = System.nanoTime();
            t.start();
            t.join(timeMs);
            double ms = (System.nanoTime() - start) / 1e6;
            if (t.isAlive()) {
                send("{" + label + ",\"kind\":\"timeout\"}");
                channel.flush();
                Runtime.getRuntime().halt(0);
            }
            Throwable e = failed[0];
            if (e instanceof SQLException se && se.getSQLState() != null && se.getSQLState().startsWith("57014")) {
                return "{" + label + ",\"kind\":\"timeout\"}";
            }
            if (e != null) {
                String m = e.getMessage() == null ? e.toString() : e.getMessage();
                return "{" + label + ",\"kind\":\"error\",\"where\":\"" + where[0] + "\",\"error\":" + str(firstLines(m, 2)) + "}";
            }
            return "{" + label + ",\"kind\":\"ok\",\"ms\":" + Math.round(ms * 10) / 10.0 + "," + result[0] + "}";
        } catch (Throwable e) {
            return "{" + label + ",\"kind\":\"error\",\"where\":\"setup\",\"error\":" + str(firstLines(String.valueOf(e.getMessage()), 2)) + "}";
        }
    }

    static void script(Statement s, Path file) throws SQLException {
        if (!Files.exists(file)) {
            return;
        }
        s.execute("RUNSCRIPT FROM '" + file.toAbsolutePath().toString().replace("'", "''") + "' CHARSET 'UTF-8'");
    }

    /** Columns, their kinds (int, decimal or text, for --fill), rows as text (null for NULL), truncated. */
    static String table(ResultSet r) throws SQLException {
        ResultSetMetaData m = r.getMetaData();
        int cols = m.getColumnCount();
        StringBuilder b = new StringBuilder("\"columns\":[");
        StringBuilder kinds = new StringBuilder("\"kinds\":[");
        for (int k = 1; k <= cols; k++) {
            b.append(k > 1 ? "," : "").append(str(m.getColumnLabel(k)));
            int type = m.getColumnType(k);
            String kind = switch (type) {
                case Types.INTEGER, Types.BIGINT, Types.SMALLINT, Types.TINYINT -> "int";
                case Types.DECIMAL, Types.NUMERIC, Types.DOUBLE, Types.FLOAT, Types.REAL -> "decimal";
                default -> "text";
            };
            kinds.append(k > 1 ? "," : "").append('"').append(kind).append('"');
        }
        b.append("],").append(kinds).append("],\"rows\":[");
        int n = 0;
        boolean more = false;
        while (r.next()) {
            if (n == ROWS_COMPARED) {
                more = true;
                break;
            }
            b.append(n > 0 ? "," : "").append('[');
            for (int k = 1; k <= cols; k++) {
                String v = r.getString(k);
                b.append(k > 1 ? "," : "").append(v == null ? "null" : str(v));
            }
            b.append(']');
            n++;
        }
        return b.append("],\"truncated\":").append(more).toString();
    }

    // ---------- small helpers ----------

    static String firstLines(String s, int max) {
        String[] lines = s.strip().split("\n");
        return String.join("\n", Arrays.copyOf(lines, Math.min(max, lines.length))).strip();
    }

    static synchronized void send(String json) {
        channel.print(MARK);
        channel.print(json);
        channel.print('\n');
        channel.flush();
    }

    static String str(String s) {
        StringBuilder b = new StringBuilder("\"");
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '"' -> b.append("\\\"");
                case '\\' -> b.append("\\\\");
                case '\n' -> b.append("\\n");
                case '\r' -> b.append("\\r");
                case '\t' -> b.append("\\t");
                default -> {
                    if (c < 0x20 || c == 0x2028 || c == 0x2029) {
                        b.append(String.format("\\u%04x", (int) c));
                    } else {
                        b.append(c);
                    }
                }
            }
        }
        return b.append('"').toString();
    }

    private BankRun() {
    }
}
