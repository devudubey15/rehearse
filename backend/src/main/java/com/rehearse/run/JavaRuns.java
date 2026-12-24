package com.rehearse.run;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.ApiException;
import com.rehearse.Json;
import com.rehearse.store.SafeFiles;

import java.io.BufferedReader;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * {@code POST /api/run/java} (docs/api/10-code-runs.md): compile with javac, then run on the tests,
 * both inside the {@link Sandbox}; for Submit with {@code scale}, also measure the complexity
 * (CODE-13). One request runs at a time and the next waits (PERF-05). Nothing is stored.
 */
public final class JavaRuns {

    public static final int MAX_CODE = 200_000;
    public static final int MAX_TESTS = 100;
    public static final long MAX_TEST_CHARS = 4L << 20;
    public static final long MAX_BODY = 6L << 20;
    /** What the reply carries of one test's output. */
    static final int OUTPUT_SHOWN = 64 * 1024;
    /** The output limit (SEC-08 draft), raised for tests whose expected output is itself big. */
    static final int OUTPUT_LIMIT = 64 * 1024;
    static final int OUTPUT_CAP = 8 << 20;

    /** The sandbox limits (SEC-08 drafts). Tests use smaller ones. */
    public record Limits(Duration compile, int heapMb, Duration startup) {
        public static Limits defaults() {
            return new Limits(Duration.ofSeconds(20), 256, Duration.ofSeconds(10));
        }
    }

    record Test(String id, String input, String expected) {
    }

    record Scale(String generator, int[] sizes, int timeMs) {
    }

    record Request(String mode, String code, List<Test> tests, String checker, int timeMs, Scale scale) {
    }

    private final Sandbox sandbox;
    private final Limits limits;

    public JavaRuns(Sandbox sandbox, Limits limits) {
        this.sandbox = sandbox;
        this.limits = limits;
    }

    public Sandbox sandbox() {
        return sandbox;
    }

    public ObjectNode run(JsonNode body) throws IOException {
        Request req = parse(body);
        Sandbox.Status st = sandbox.status(false);
        if (!st.ready()) {
            throw new ApiException(503, "sandbox_missing", "Code cannot run on this computer: " + st.reason() + "."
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
            Files.createDirectories(work.resolve("src"));
            return run(req, work);
        } finally {
            sandbox.turn.release();
            SafeFiles.deleteTree(work);
            Files.deleteIfExists(Path.of(work + ".out"));
        }
    }

    private ObjectNode run(Request req, Path work) throws IOException {
        ObjectNode reply = Json.MAPPER.createObjectNode();
        Source src = Source.of(req.code, "Main");
        ObjectNode compile = compile(work, "src", "classes", src, req.code);
        reply.set("compile", compile);
        ArrayNode tests = reply.putArray("tests");
        reply.put("passed", 0);
        reply.put("total", req.tests.size());
        reply.putNull("complexity");
        if (!compile.path("ok").asBoolean()) {
            return reply;
        }
        List<ObjectNode> results = runTests(req, work, src);
        if (results == null) {
            compile.put("ok", false);
            compile.putArray("errors").addObject().put("line", 0)
                    .put("message", "No main method found. Add: public static void main(String[] args)");
            return reply;
        }
        int passed = 0;
        for (ObjectNode r : results) {
            tests.add(r);
            if (r.path("status").asText().equals("pass")) {
                passed++;
            }
        }
        reply.put("passed", passed);
        if (req.mode.equals("submit") && req.scale != null) {
            reply.set("complexity", complexity(req, work, src));
        }
        return reply;
    }

    // ---------- the request ----------

    static Request parse(JsonNode b) {
        String mode = text(b, "mode", "run");
        if (!List.of("run", "submit", "reference").contains(mode)) {
            throw ApiException.badRequest("mode must be run, submit or reference.");
        }
        String code = text(b, "code", "");
        if (code.isBlank()) {
            throw ApiException.badRequest("There is no code to run.");
        }
        if (code.length() > MAX_CODE) {
            throw new ApiException(413, "too_large", "The code is longer than 200,000 characters.");
        }
        JsonNode t = b.path("tests");
        if (!t.isMissingNode() && !t.isNull() && !t.isArray()) {
            throw ApiException.badRequest("tests must be a list.");
        }
        if (t.size() > MAX_TESTS) {
            throw ApiException.badRequest("At most 100 tests.");
        }
        List<Test> tests = new ArrayList<>();
        long chars = 0;
        for (JsonNode x : t) {
            if (!x.isObject()) {
                throw ApiException.badRequest("Each test must be an object.");
            }
            Test test = new Test(text(x, "id", "t" + (tests.size() + 1)), text(x, "input", ""), text(x, "expected", ""));
            chars += test.input.length() + test.expected.length();
            tests.add(test);
        }
        if (chars > MAX_TEST_CHARS) {
            throw new ApiException(413, "too_large", "The tests are larger than 4 MB.");
        }
        String checker = text(b, "checker", "exact");
        if (!Checker.NAMES.contains(checker)) {
            throw ApiException.badRequest("checker must be one of " + String.join(", ", Checker.NAMES) + ".");
        }
        int timeMs = number(b, "timeMs", 2000, 100, 10_000);
        Scale scale = null;
        JsonNode s = b.path("scale");
        if (s.isObject() && mode.equals("submit")) {
            String gen = text(s, "generator", "");
            if (gen.isBlank() || gen.length() > MAX_CODE) {
                throw ApiException.badRequest("scale.generator must be Java code.");
            }
            JsonNode sz = s.path("sizes");
            if (!sz.isArray() || sz.isEmpty() || sz.size() > 8) {
                throw ApiException.badRequest("scale.sizes must list 1 to 8 sizes.");
            }
            int[] sizes = new int[sz.size()];
            for (int i = 0; i < sizes.length; i++) {
                if (!sz.get(i).canConvertToInt() || sz.get(i).asInt() < 1 || sz.get(i).asInt() > 10_000_000) {
                    throw ApiException.badRequest("Each size must be between 1 and 10,000,000.");
                }
                sizes[i] = sz.get(i).asInt();
            }
            Arrays.sort(sizes);
            scale = new Scale(gen, sizes, number(s, "timeMs", 10_000, 100, 30_000));
        }
        return new Request(mode, code, tests, checker, timeMs, scale);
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

    private static int number(JsonNode o, String field, int dflt, int min, int max) {
        JsonNode v = o.path(field);
        if (v.isMissingNode() || v.isNull()) {
            return dflt;
        }
        if (!v.canConvertToInt() || v.asInt() < min || v.asInt() > max) {
            throw ApiException.badRequest(field + " must be a number from " + min + " to " + max + ".");
        }
        return v.asInt();
    }

    // ---------- compiling ----------

    /** The file name and the class to run, found from the code (the public class names the file). */
    record Source(String file, String main) {
        private static final Pattern PUBLIC = Pattern.compile(
                "\\bpublic\\s+(?:(?:final|abstract|sealed|non-sealed|strictfp|static)\\s+)*(?:class|interface|enum|record)\\s+([A-Za-z_$][\\w$]*)");
        private static final Pattern PACKAGE = Pattern.compile("^\\s*package\\s+([\\w.]+)\\s*;", Pattern.MULTILINE);

        static Source of(String code, String fallback) {
            String bare = blankOut(code);
            String pkg = "";
            Matcher p = PACKAGE.matcher(bare);
            if (p.find()) {
                pkg = p.group(1) + ".";
            }
            Matcher m = PUBLIC.matcher(bare);
            while (m.find()) {
                if (depth(bare, m.start()) == 0) {
                    return new Source(m.group(1) + ".java", pkg + m.group(1));
                }
            }
            return new Source(fallback + ".java", "-");
        }

        /** The code with comments, strings and characters turned into spaces, so braces in them do not count. */
        static String blankOut(String s) {
            StringBuilder b = new StringBuilder(s);
            int i = 0;
            int n = s.length();
            while (i < n) {
                char c = s.charAt(i);
                int end;
                if (s.startsWith("//", i)) {
                    end = s.indexOf('\n', i);
                    end = end < 0 ? n : end;
                } else if (s.startsWith("/*", i)) {
                    end = s.indexOf("*/", i + 2);
                    end = end < 0 ? n : end + 2;
                } else if (s.startsWith("\"\"\"", i)) {
                    end = s.indexOf("\"\"\"", i + 3);
                    end = end < 0 ? n : end + 3;
                } else if (c == '"' || c == '\'') {
                    end = i + 1;
                    while (end < n && s.charAt(end) != c && s.charAt(end) != '\n') {
                        end += s.charAt(end) == '\\' ? 2 : 1;
                    }
                    end = Math.min(n, end + 1);
                } else {
                    i++;
                    continue;
                }
                for (int k = i; k < end; k++) {
                    if (b.charAt(k) != '\n') {
                        b.setCharAt(k, ' ');
                    }
                }
                i = end;
            }
            return b.toString();
        }

        private static int depth(String bare, int upTo) {
            int d = 0;
            for (int i = 0; i < upTo; i++) {
                char c = bare.charAt(i);
                if (c == '{') {
                    d++;
                } else if (c == '}') {
                    d--;
                }
            }
            return d;
        }
    }

    private static final Pattern ERROR = Pattern.compile("^(?:.*/)?([^/:]+\\.java):(\\d+): error: (.*)$");
    private static final Pattern DETAIL = Pattern.compile("^\\s+(symbol|location|required|found|reason):\\s+(.*)$");

    /** Compiles {@code srcDir/<file>} into {@code classesDir} inside the sandbox (work folder writable). */
    private ObjectNode compile(Path work, String srcDir, String classesDir, Source src, String code) throws IOException {
        Files.createDirectories(work.resolve(srcDir));
        Files.createDirectories(work.resolve(classesDir));
        Files.writeString(work.resolve(srcDir).resolve(src.file), code, StandardCharsets.UTF_8);
        String javac = sandbox.jdkInside().resolve("bin/javac").toString();
        List<String> cmd = List.of(javac, "-J-Xmx512m", "-J-XX:+UseSerialGC", "-J-XX:-UsePerfData",
                "-J-XX:TieredStopAtLevel=1", "-J-Duser.language=en", "-J-Duser.home=/tmp", "-J-Djava.io.tmpdir=/tmp",
                "-encoding", "UTF-8", "-proc:none", "-g", "-nowarn", "-Xlint:none", "-Xmaxerrs", "50",
                "-d", classesDir, srcDir + "/" + src.file);
        Sandbox.Result r = sandbox.run(work, true, cmd, limits.compile, null);
        ObjectNode o = Json.MAPPER.createObjectNode();
        o.put("ok", r.exit() == 0);
        o.put("ms", r.ms());
        ArrayNode errors = o.putArray("errors");
        if (r.timedOut()) {
            o.put("ok", false);
            errors.addObject().put("line", 0).put("message", "Compiling took longer than " + limits.compile.toSeconds() + " seconds.");
        } else if (r.exit() != 0) {
            errors.addAll(compileErrors(r.stderr()));
            if (errors.isEmpty()) {
                String text = r.stderr().strip();
                errors.addObject().put("line", 0).put("message", text.isEmpty() ? "The code did not compile." : firstLine(text));
            }
        }
        return o;
    }

    /** javac's errors: "Main.java:12: error: ';' expected", with "symbol: variable x" added when given. */
    static ArrayNode compileErrors(String stderr) {
        ArrayNode out = Json.MAPPER.createArrayNode();
        ObjectNode last = null;
        for (String line : stderr.split("\n")) {
            Matcher m = ERROR.matcher(line);
            if (m.matches()) {
                last = out.addObject().put("line", Integer.parseInt(m.group(2))).put("message", m.group(3).strip());
                continue;
            }
            Matcher d = DETAIL.matcher(line);
            if (last != null && d.matches() && !d.group(1).equals("location")) {
                last.put("message", last.path("message").asText() + " (" + d.group(1) + ": " + d.group(2).strip() + ")");
            }
        }
        return out;
    }

    // ---------- running the tests ----------

    private List<String> java(String... args) {
        List<String> cmd = new ArrayList<>(List.of(sandbox.jdkInside().resolve("bin/java").toString(),
                "-Xmx" + limits.heapMb + "m", "-XX:+UseSerialGC", "-XX:-UsePerfData", "-XX:MaxMetaspaceSize=128m",
                "-XX:MaxDirectMemorySize=64m", "-XX:ErrorFile=/tmp/hs_err.log", "-Djava.io.tmpdir=/tmp", "-Duser.home=/tmp",
                "-Duser.language=en", "-Dfile.encoding=UTF-8", "-cp", Sandbox.HARNESS, Harness.class.getName()));
        cmd.addAll(List.of(args));
        return cmd;
    }

    /** Null when the code has no main method. */
    private List<ObjectNode> runTests(Request req, Path work, Source src) throws IOException {
        int n = req.tests.size();
        Path in = work.resolve("in");
        Files.createDirectories(in);
        StringBuilder outLimits = new StringBuilder();
        for (int i = 0; i < n; i++) {
            Test t = req.tests.get(i);
            Files.writeString(in.resolve(Integer.toString(i)), t.input, StandardCharsets.UTF_8);
            long want = t.expected.getBytes(StandardCharsets.UTF_8).length;
            outLimits.append(i == 0 ? "" : ",").append(Math.min(OUTPUT_CAP, Math.max(OUTPUT_LIMIT, 2 * want + 1024)));
        }
        if (n == 0) {
            outLimits.append("0");
        }
        ObjectNode[] results = new ObjectNode[n];
        String[] kinds = new String[n];
        Path out = Path.of(work + ".out");
        int next = 0;
        boolean first = true;
        while (next < n) {
            long budget = limits.startup.toMillis() + (long) (n - next) * (req.timeMs + 500L);
            Sandbox.Result r = sandbox.run(work, false, java("tests", "classes", src.main, src.file, "in", Integer.toString(next),
                    Integer.toString(n), Integer.toString(req.timeMs), outLimits.toString()), Duration.ofMillis(budget), out);
            List<JsonNode> lines = lines(out);
            if (first && lines.isEmpty() && !r.timedOut() && (r.exit() == 97 || r.stderr().startsWith("bwrap"))) {
                throw new ApiException(500, "sandbox_failed", "The sandbox could not start: " + firstLine(r.stderr()));
            }
            first = false;
            for (JsonNode l : lines) {
                String kind = l.path("kind").asText();
                if (kind.equals("nomain")) {
                    return null;
                }
                int i = l.path("i").asInt(-1);
                if (i >= next && i < n) {
                    results[i] = result(req, req.tests.get(i), l, r.exit());
                    kinds[i] = kind;
                }
            }
            int k = next;
            while (k < n && results[k] != null) {
                k++;
            }
            if (k >= n) {
                break;
            }
            if (k > next && List.of("timeout", "oom", "exit").contains(kinds[k - 1])) {
                next = k; // the harness stopped after this one, on purpose: go on in a new sandbox
                continue;
            }
            // The JVM ended without a word (killed at the time limit, crashed, or Runtime.halt).
            results[k] = test(req.tests.get(k), r.timedOut() ? "time_limit" : "runtime_error", "", r.timedOut() ? req.timeMs : 0);
            if (r.timedOut()) {
                results[k].put("error", "Time limit exceeded (" + seconds(req.timeMs) + ")");
            } else {
                results[k].put("error", "The program stopped unexpectedly (exit code " + r.exit() + ").");
            }
            next = k + 1;
        }
        return List.of(results);
    }

    private ObjectNode result(Request req, Test t, JsonNode l, int exit) {
        String kind = l.path("kind").asText();
        String out = l.path("out").asText("");
        long ms = Math.round(l.path("ms").asDouble());
        ObjectNode o;
        switch (kind) {
            case "ok" -> o = test(t, Checker.same(req.checker, t.expected, out) ? "pass" : "wrong", out, ms);
            case "exit" -> {
                if (exit == 0) {
                    o = test(t, Checker.same(req.checker, t.expected, out) ? "pass" : "wrong", out, ms);
                } else {
                    o = test(t, "runtime_error", out, ms);
                    o.put("error", "The program called System.exit(" + exit + ").");
                }
            }
            case "timeout" -> {
                o = test(t, "time_limit", out, req.timeMs);
                o.put("error", "Time limit exceeded (" + seconds(req.timeMs) + ")");
            }
            case "oom" -> {
                o = test(t, "memory_limit", out, ms);
                o.put("error", "Memory limit exceeded (" + limits.heapMb + " MB)");
            }
            case "output_limit" -> {
                o = test(t, "output_limit", out, ms);
                o.put("error", "Output limit exceeded (" + (out.length() / 1024) + " KB printed)");
            }
            default -> {
                o = test(t, "runtime_error", out, ms);
                o.put("error", l.path("error").asText("The program failed."));
                if (l.path("line").asInt() > 0) {
                    o.put("line", l.path("line").asInt());
                }
            }
        }
        return o;
    }

    private static ObjectNode test(Test t, String status, String out, long ms) {
        ObjectNode o = Json.MAPPER.createObjectNode();
        o.put("id", t.id);
        o.put("status", status);
        o.put("output", out.length() > OUTPUT_SHOWN ? out.substring(0, OUTPUT_SHOWN) : out);
        o.put("ms", ms);
        return o;
    }

    private static String seconds(int ms) {
        return ms % 1000 == 0 ? (ms / 1000) + " s" : (ms / 1000.0) + " s";
    }

    // ---------- complexity ----------

    private ObjectNode complexity(Request req, Path work, Source src) throws IOException {
        ObjectNode o = Json.MAPPER.createObjectNode();
        ArrayNode points = o.putArray("points");
        o.putNull("estimate");
        o.putNull("slope");
        Source gen = Source.of(req.scale.generator, "Gen");
        ObjectNode compiled = compile(work, "gensrc", "gen", gen, req.scale.generator);
        if (!compiled.path("ok").asBoolean()) {
            o.put("error", "The size generator did not compile.");
            return o;
        }
        int[] sizes = req.scale.sizes;
        int timeMs = req.scale.timeMs;
        List<Complexity.Point> measured = new ArrayList<>();
        Path out = Path.of(work + ".out");
        int next = 0;
        String stop = null;
        double fixedMs = 0;
        while (next < sizes.length && stop == null) {
            int[] rest = Arrays.copyOfRange(sizes, next, sizes.length);
            long budget = limits.startup.toMillis() + (long) (rest.length * 4 + 2) * timeMs;
            StringBuilder csv = new StringBuilder();
            for (int s : rest) {
                csv.append(csv.length() == 0 ? "" : ",").append(s);
            }
            Sandbox.Result r = sandbox.run(work, false, java("scale", "classes", src.main, src.file, "gen", gen.main,
                    Integer.toString(timeMs), csv.toString()), Duration.ofMillis(budget), out);
            int before = next;
            for (JsonNode l : lines(out)) {
                if (l.has("base")) {
                    fixedMs = l.path("base").asDouble();
                    continue;
                }
                String kind = l.path("kind").asText();
                long n = l.path("n").asLong();
                if (kind.equals("ok") || (kind.equals("exit") && r.exit() == 0)) {
                    measured.add(new Complexity.Point(n, l.path("ms").asDouble()));
                    points.addObject().put("n", n).put("ms", Math.round(l.path("ms").asDouble() * 10) / 10.0);
                    next++;
                } else if (kind.equals("timeout")) {
                    stop = "too slow at n = " + n;
                } else if (kind.startsWith("gen_")) {
                    o.put("error", "The size generator failed at n = " + n + ".");
                    stop = "";
                } else {
                    String why = switch (kind) {
                        case "exit" -> "System.exit(" + r.exit() + ")";
                        case "oom" -> "Memory limit exceeded";
                        case "output_limit" -> "Output limit exceeded";
                        default -> l.path("error").asText("it stopped");
                    };
                    o.put("error", "Your code failed at n = " + n + ": " + why);
                    stop = "";
                }
            }
            if (stop == null && next == before) {
                stop = r.timedOut() ? "too slow at n = " + sizes[next] : "";
                if (!r.timedOut()) {
                    o.put("error", "The measurement stopped unexpectedly at n = " + sizes[next] + ".");
                }
            }
        }
        if (stop != null && !stop.isEmpty()) {
            o.put("estimate", stop);
        } else if (stop == null) {
            Complexity.Estimate e = Complexity.estimate(measured, fixedMs);
            if (e == null) {
                o.put("estimate", "too fast to measure");
            } else {
                o.put("estimate", e.name());
                o.put("slope", e.slope());
            }
        }
        return o;
    }

    /** The harness's lines (those starting with its mark), as JSON. */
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
                        // a broken line (the JVM was killed while writing it)
                    }
                }
            }
        }
        Files.delete(out);
        return list;
    }

    private static String firstLine(String s) {
        String t = s.strip();
        int nl = t.indexOf('\n');
        return nl < 0 ? t : t.substring(0, nl);
    }
}
