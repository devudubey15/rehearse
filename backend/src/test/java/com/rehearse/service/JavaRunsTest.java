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

/**
 * Real runs in the real bubblewrap sandbox (skipped on a computer where bwrap cannot make one).
 * Each run compiles with javac, so each test takes about a second.
 */
class JavaRunsTest {

    @TempDir
    Path tmp;

    JavaRunService runs;

    @BeforeEach
    void setUp() {
        Sandbox sandbox = new Sandbox(Env.system(), tmp.resolve("run"), null);
        assumeTrue(sandbox.status(false).ready(), "bubblewrap cannot make a sandbox here: " + sandbox.status(false));
        runs = new JavaRunService(sandbox,
                new JavaRunService.Limits(Duration.ofSeconds(20), 256, Duration.ofSeconds(10)));
    }

    static ObjectNode request(String code, String... inputExpected) {
        ObjectNode r = Json.MAPPER.createObjectNode();
        r.put("mode", "run");
        r.put("code", code);
        ArrayNode tests = r.putArray("tests");
        for (int i = 0; i < inputExpected.length; i += 2) {
            tests.addObject().put("id", "t" + (i / 2 + 1)).put("input", inputExpected[i])
                    .put("expected", inputExpected[i + 1]);
        }
        return r;
    }

    static final String SUM = """
            import java.util.*;
            public class Main {
                public static void main(String[] args) {
                    Scanner in = new Scanner(System.in);
                    int n = in.nextInt();
                    long s = 0;
                    for (int i = 0; i < n; i++) s += in.nextInt();
                    System.out.println(s);
                }
            }
            """;

    @Test
    void passAndWrong() throws Exception {
        ObjectNode r = runs.run(request(SUM, "3\n1 2 3\n", "6\n", "2\n5 5\n", "11\n", "0\n", "0  \n\n"));
        assertTrue(r.path("compile").path("ok").asBoolean(), r.toString());
        JsonNode t = r.path("tests");
        assertEquals("pass", t.get(0).path("status").asText());
        assertEquals("6\n", t.get(0).path("output").asText());
        assertEquals("wrong", t.get(1).path("status").asText());
        assertEquals("10\n", t.get(1).path("output").asText());
        assertEquals("pass", t.get(2).path("status").asText(), "trailing spaces and empty lines do not count");
        assertEquals(2, r.path("passed").asInt());
        assertEquals(3, r.path("total").asInt());
        assertTrue(t.get(0).path("ms").asLong() < 1000, "ms is the time inside the program");
        assertTrue(r.path("complexity").isNull());
        try (Stream<Path> left = Files.list(tmp.resolve("run"))) {
            assertEquals(List.of("harness"), left.map(p -> p.getFileName().toString()).toList(),
                    "the work folder is deleted");
        }
    }

    @Test
    void compileErrorsGiveTheLine() throws Exception {
        String code = "public class Main {\n  public static void main(String[] a) {\n    int y = x + 1;\n    "
                + "System.out.println(y)\n  }\n}\n";
        ObjectNode r = runs.run(request(code, "", ""));
        assertFalse(r.path("compile").path("ok").asBoolean());
        JsonNode e = r.path("compile").path("errors");
        assertEquals(4, e.get(0).path("line").asInt(), e.toString());
        assertEquals("';' expected", e.get(0).path("message").asText());
        assertEquals(0, r.path("tests").size(), "no tests run");
    }

    @Test
    void unknownNamesSayWhichSymbol() throws Exception {
        String code = "public class Main {\n  public static void main(String[] a) {\n    int y = x + 1;\n  }\n}\n";
        JsonNode e = runs.run(request(code)).path("compile").path("errors");
        assertEquals(3, e.get(0).path("line").asInt());
        assertEquals("cannot find symbol (symbol: variable x)", e.get(0).path("message").asText());
    }

    @Test
    void runtimeErrorsGiveTheExceptionAndLine() throws Exception {
        String code = """
                public class Main {
                    public static void main(String[] args) {
                        int[] a = new int[0];
                        System.out.println("before");
                        System.out.println(a[0]);
                    }
                }
                """;
        JsonNode t = runs.run(request(code, "", "")).path("tests").get(0);
        assertEquals("runtime_error", t.path("status").asText());
        assertEquals("java.lang.ArrayIndexOutOfBoundsException: Index 0 out of bounds for length 0",
                t.path("error").asText());
        assertEquals(5, t.path("line").asInt());
        assertEquals("before\n", t.path("output").asText());
    }

    @Test
    void theSandboxHasNoNetworkNoHomeAndNoFiles() throws Exception {
        String home = System.getProperty("user.home");
        String code = """
                import java.net.*;
                import java.nio.file.*;
                public class Main {
                    public static void main(String[] args) throws Exception {
                        System.out.println("home " + Files.exists(Path.of("HOME")));
                        System.out.println("etc " + Files.exists(Path.of("/etc/passwd")));
                        System.out.println("bin " + Files.exists(Path.of("/usr/bin")));
                        try { new Socket("1.1.1.1", 80).close(); System.out.println("net open"); }
                        catch (Exception e) { System.out.println("net closed"); }
                        try { new ServerSocket(0).close(); System.out.println("listen ok"); }
                        catch (Exception e) { System.out.println("listen no"); }
                        try { Files.writeString(Path.of("x.txt"), "x"); System.out.println("work writable"); }
                        catch (Exception e) { System.out.println("work read-only"); }
                        System.out.println("env " + System.getenv().keySet().stream().sorted().toList());
                    }
                }
                """.replace("HOME", home);
        ObjectNode r = runs.run(request(code, "", ""));
        String out = r.path("tests").get(0).path("output").asText();
        assertEquals(
                "home false\netc false\nbin false\nnet closed\nlisten ok\nwork read-only\nenv [HOME, LANG, PATH, "
                + "PWD]\n", out,
                "listening works only on the sandbox's own empty loopback");
    }

    /** One program, many ways to break the limits; each test after a broken one still runs. */
    @Test
    void limitsAreKeptAndTheRestStillRuns() throws Exception {
        String code = """
                import java.io.*;
                import java.util.*;
                public class Main {
                    public static void main(String[] args) throws Exception {
                        String w = new Scanner(System.in).next();
                        switch (w) {
                            case "loop" -> { while (true) { } }
                            case "mem" -> { List<long[]> l = new ArrayList<>(); while (true) l.add(new long[1 << 20]); }
                            case "out" -> { while (true) System.out.println("spam spam spam"); }
                            case "exit0" -> { System.out.println("ok"); System.exit(0); }
                            case "exit3" -> { System.out.println("ok"); System.exit(3); }
                            case "stray" -> {
                                new PrintStream(new FileOutputStream(FileDescriptor.out)).println("stray line");
                                System.out.println("ok");
                            }
                            case "threads" -> {
                                int n = 0;
                                try {
                                    for (; n < 5000; n++) {
                                        Thread t = new Thread(() -> {
                                            try { Thread.sleep(60000); } catch (Exception e) { }
                                        });
                                        t.setDaemon(true);
                                        t.start();
                                    }
                                } catch (Throwable e) { }
                                System.out.println(n < 5000 ? "ok" : "no limit");
                            }
                            case "deep" -> { System.out.println(depth(0) > 100000 ? "ok" : "shallow"); }
                            default -> System.out.println("ok");
                        }
                    }
                    static int depth(int d) { return d >= 200000 ? d : depth(d + 1); }
                }
                """;
        ObjectNode req = request(code, "loop", "", "a", "ok", "mem", "", "out", "", "exit0", "ok", "exit3", "ok",
                "stray", "ok",
                "threads", "ok", "deep", "ok", "b", "ok");
        req.put("timeMs", 1000);
        long start = System.nanoTime();
        ObjectNode r = runs.run(req);
        long ms = (System.nanoTime() - start) / 1_000_000;
        List<String> got = r.path("tests").findValuesAsText("status");
        assertEquals(
                List.of("time_limit", "pass", "memory_limit", "output_limit", "pass", "runtime_error", "pass", "pass",
                "pass", "pass"),
                got, r.toString());
        JsonNode t = r.path("tests");
        assertEquals("Time limit exceeded (1 s)", t.get(0).path("error").asText());
        assertEquals("Memory limit exceeded (256 MB)", t.get(2).path("error").asText());
        assertEquals("The program called System.exit(3).", t.get(5).path("error").asText());
        assertTrue(t.get(3).path("output").asText().length() <= 64 * 1024);
        assertTrue(ms < 20_000, "took " + ms + " ms");
    }

    @Test
    void staticFieldsStartFreshForEachTest() throws Exception {
        String code = """
                public class Main {
                    static int runs = 0;
                    public static void main(String[] args) { runs++; System.out.println(runs); }
                }
                """;
        ObjectNode r = runs.run(request(code, "", "1", "", "1", "", "1"));
        assertEquals(3, r.path("passed").asInt(), r.toString());
    }

    @Test
    void anyClassWithMainRuns() throws Exception {
        String code = """
                import java.util.*;
                class Helper { static int twice(int x) { return 2 * x; } }
                class Solution {
                    public static void main(String[] args) {
                        System.out.println(Helper.twice(new Scanner(System.in).nextInt()));
                    }
                }
                """;
        ObjectNode r = runs.run(request(code, "21", "42"));
        assertEquals("pass", r.path("tests").get(0).path("status").asText(), r.toString());
    }

    @Test
    void noMainIsAClearError() throws Exception {
        ObjectNode r = runs.run(request("public class Main { static int f() { return 1; } }", "", ""));
        assertFalse(r.path("compile").path("ok").asBoolean());
        assertTrue(r.path("compile").path("errors").get(0).path("message").asText().startsWith("No main method found"));
    }

    @Test
    void checkers() throws Exception {
        String code = "public class Main { public static void main(String[] a) { "
                + "System.out.println(\"b\\na  1.0000001\"); } }";
        ObjectNode r = request(code, "", "b\na 1.0000001");
        r.put("checker", "tokens");
        assertEquals("pass", runs.run(r).path("tests").get(0).path("status").asText());
        r = request(code, "", "b a 1.0");
        r.put("checker", "float");
        assertEquals("pass", runs.run(r).path("tests").get(0).path("status").asText());
        r = request(code, "", "a  1.0000001\nb\n");
        r.put("checker", "lines-unordered");
        assertEquals("pass", runs.run(r).path("tests").get(0).path("status").asText());
    }

    static final String GEN = """
            public class Gen {
                public static void main(String[] args) {
                    int n = Integer.parseInt(args[0]);
                    StringBuilder sb = new StringBuilder().append(n).append('\\n');
                    for (int i = 0; i < n; i++) sb.append(i % 1000).append(' ');
                    System.out.println(sb);
                }
            }
            """;

    static String reader(String body) {
        return """
                import java.io.*;
                import java.util.*;
                public class Main {
                    public static void main(String[] args) throws IOException {
                        BufferedReader in = new BufferedReader(new InputStreamReader(System.in));
                        int n = Integer.parseInt(in.readLine().trim());
                        StringTokenizer st = new StringTokenizer(in.readLine());
                        int[] a = new int[n];
                        for (int i = 0; i < n; i++) a[i] = Integer.parseInt(st.nextToken());
                        long s = 0;
                        BODY
                        System.out.println(s);
                    }
                }
                """.replace("BODY", body);
    }

    ObjectNode scaled(String code, int timeMs, int... sizes) throws Exception {
        ObjectNode r = request(code);
        r.put("mode", "submit");
        ObjectNode scale = r.putObject("scale");
        scale.put("generator", GEN);
        ArrayNode s = scale.putArray("sizes");
        for (int n : sizes) {
            s.add(n);
        }
        scale.put("timeMs", timeMs);
        return runs.run(r);
    }

    @Test
    void measuresLinearAndQuadraticTime() throws Exception {
        // The work is in its own method, as in an interview's solution, so it gets compiled and the time is the work's.
        String linear = reader("s = Work.run(a);") + """
                class Work {
                    static long run(int[] a) {
                        long s = 0;
                        for (int k = 0; k < 200; k++) for (int i = 0; i < a.length; i++) s += a[i] * (k + 1) ^ i;
                        return s;
                    }
                }
                """;
        JsonNode lin = scaled(linear, 10_000, 100_000, 200_000, 400_000).path("complexity");
        assertEquals(3, lin.path("points").size(), lin.toString());
        assertTrue(lin.path("slope").asDouble() < 1.5, lin.toString());
        assertTrue(List.of("O(n)", "O(n log n)").contains(lin.path("estimate").asText()), lin.toString());

        JsonNode quad = scaled(reader("for (int i = 0; i < n; i++) for (int j = 0; j < n; j++) s += a[i] ^ a[j];"),
                10_000, 4_000, 8_000, 16_000).path("complexity");
        assertTrue(quad.path("slope").asDouble() > 1.6, quad.toString());
        assertTrue(List.of("O(n²)", "O(n² log n)").contains(quad.path("estimate").asText()), quad.toString());
    }

    @Test
    void tooSlowStopsTheMeasuring() throws Exception {
        JsonNode c = scaled(reader("for (int i = 0; i < n; i++) for (int j = 0; j < n; j++) s += a[i] ^ a[j];"),
                500, 1_000, 1_000_000, 2_000_000).path("complexity");
        assertEquals("too slow at n = 1000000", c.path("estimate").asText(), c.toString());
        assertEquals(1, c.path("points").size());
    }

    @Test
    void aBrokenGeneratorIsSaid() throws Exception {
        ObjectNode r = request(SUM);
        r.put("mode", "submit");
        r.putObject("scale").put("generator", "public class Gen { oops }").putArray("sizes").add(10);
        JsonNode c = runs.run(r).path("complexity");
        assertEquals("The size generator did not compile.", c.path("error").asText());
    }
}
