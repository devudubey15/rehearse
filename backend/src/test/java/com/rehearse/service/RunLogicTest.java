package com.rehearse.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.rehearse.common.env.Env;
import com.rehearse.common.error.ApiException;
import com.rehearse.common.json.Json;
import com.rehearse.model.JavaRunRequest;
import com.rehearse.sandbox.Sandbox;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** The parts of code runs that need no sandbox: checkers, the complexity guess, reading requests. */
class RunLogicTest {

    @TempDir
    Path tmp;

    @Test
    void exactIgnoresTrailingSpacesAndEmptyLines() {
        assertTrue(Checker.same("exact", "1 2\n3\n", "1 2   \r\n3\n\n\n"));
        assertFalse(Checker.same("exact", "1 2\n3\n", "1  2\n3\n"));
        assertFalse(Checker.same("exact", "1\n2\n", "1\n\n2\n"));
    }

    @Test
    void tokensFloatsAndUnorderedLines() {
        assertTrue(Checker.same("tokens", "1 2\n3", "  1\n2   3 \n"));
        assertFalse(Checker.same("tokens", "1 2 3", "1 2"));
        assertTrue(Checker.same("float", "0.3333333", "0.33333334"));
        assertTrue(Checker.same("float", "1e12", "1000000000000.5"));
        assertFalse(Checker.same("float", "0.5", "0.51"));
        assertFalse(Checker.same("float", "1.0", "NaN"));
        assertFalse(Checker.same("float", "yes", "no"));
        assertTrue(Checker.same("lines-unordered", "a\nb\nc\n", "c\na\nb"));
        assertFalse(Checker.same("lines-unordered", "a\nb\n", "a\na\n"));
    }

    static List<Complexity.Point> curve(java.util.function.DoubleUnaryOperator f, long... sizes) {
        return java.util.Arrays.stream(sizes).mapToObj(n -> new Complexity.Point(n, f.applyAsDouble(n))).toList();
    }

    @Test
    void complexityGuesses() {
        assertEquals("O(n)", Complexity.estimate(curve(n -> n / 1000.0 + 0.5, 10_000, 100_000, 1_000_000), 0).name());
        assertEquals("O(n log n)",
                Complexity.estimate(curve(n -> n * Math.log(n) / 2000.0, 10_000, 100_000, 1_000_000), 0).name());
        assertEquals("O(n²)", Complexity.estimate(curve(n -> n * n / 1e5, 1_000, 2_000, 4_000), 0).name());
        assertEquals("O(n³)", Complexity.estimate(curve(n -> n * n * n / 1e6, 200, 400, 800), 0).name());
        assertEquals("O(2ⁿ)", Complexity.estimate(curve(n -> Math.pow(2, n) / 1e3, 20, 22, 24), 0).name());
        assertEquals("O(1)", Complexity.estimate(curve(n -> 5.0, 1_000, 10_000, 100_000), 0).name());
        Complexity.Estimate e = Complexity.estimate(curve(n -> n * n / 1e5, 1_000, 2_000, 4_000), 0);
        assertEquals(2.0, e.slope());
        assertNull(Complexity.estimate(curve(n -> 0.3, 1_000, 10_000), 0), "too fast to tell");
    }

    /** Linear code whose runs all carry 25 ms of fixed work: taking the tiny input's time away shows the growth. */
    @Test
    void theFixedPartIsTakenAway() {
        List<Complexity.Point> pts = curve(n -> 25 + n / 50_000.0, 200_000, 400_000, 800_000);
        assertEquals("O(log n)", Complexity.estimate(pts, 0).name(), "without it the growth looks too slow");
        Complexity.Estimate e = Complexity.estimate(pts, 25.1);
        assertEquals("O(n)", e.name());
        assertEquals(1.0, e.slope(), 0.05);
        assertTrue(Complexity.estimate(pts, 500).slope() < 1.5, "at most 90% of the fastest size is taken away");
    }

    /** Times measured on this computer for linear code, with the noise of the GC and the JIT. */
    @Test
    void realNoisyLinearTimes() {
        List<Complexity.Point> pts = List.of(new Complexity.Point(100_000, 21.9), new Complexity.Point(200_000, 31.7),
                new Complexity.Point(400_000, 70.9));
        assertEquals("O(n)", Complexity.estimate(pts, 0.4).name());
    }

    @Test
    void theFileIsNamedAfterThePublicClass() {
        assertEquals(new JavaRunService.Source("Main.java", "Main"),
                JavaRunService.Source.of("public class Main { }", "Main"));
        assertEquals(new JavaRunService.Source("Solution.java", "Solution"),
                JavaRunService.Source.of(
                "import java.util.*;\n// public class Fake {\n/* public class Nope { */\nfinal public class Solution "
                + "{\n"
                        + "  public static class Inner { }\n  String s = \"public class Str {\";\n}\n", "Main"));
        assertEquals(new JavaRunService.Source("Main.java", "-"),
                JavaRunService.Source.of("class A { public static void main(String[] a) { } }", "Main"));
        assertEquals(new JavaRunService.Source("App.java", "my.pkg.App"),
                JavaRunService.Source.of("package my.pkg;\npublic class App { }", "Main"));
        assertEquals(new JavaRunService.Source("Gen.java", "-"), JavaRunService.Source.of("class G { }", "Gen"));
    }

    @Test
    void javacErrorsAreRead() {
        String stderr = """
                src/Main.java:4: error: ';' expected
                    System.out.println(y)
                                         ^
                src/Main.java:3: error: cannot find symbol
                    int y = x + 1;
                            ^
                  symbol:   variable x
                  location: class Main
                Note: Some messages have been simplified
                2 errors
                """;
        JsonNode e = JavaRunService.compileErrors(stderr);
        assertEquals(
                "[{\"line\":4,\"message\":\"';' expected\"},{\"line\":3,\"message\":\"cannot find symbol (symbol: "
                + "variable x)\"}]",
                e.toString());
    }

    static JsonNode json(String s) throws Exception {
        return Json.MAPPER.readTree(s);
    }

    @Test
    void badRequestsAreRefused() throws Exception {
        assertEquals(400,
                assertThrows(ApiException.class, () -> JavaRunRequest.from(json("{\"code\":\"  \"}"))).status());
        assertEquals(400,
                assertThrows(ApiException.class, () -> JavaRunRequest.from(json("{\"code\":\"x\",\"mode\":\"debug\"}")))
                .status());
        assertEquals(400,
                assertThrows(ApiException.class,
                () -> JavaRunRequest.from(json("{\"code\":\"x\",\"checker\":\"fuzzy\"}"))).status());
        assertEquals(400,
                assertThrows(ApiException.class, () -> JavaRunRequest.from(json("{\"code\":\"x\",\"timeMs\":50}")))
                .status());
        assertEquals(400,
                assertThrows(ApiException.class, () -> JavaRunRequest.from(json("{\"code\":\"x\",\"tests\":{}}")))
                .status());
        assertEquals(400, assertThrows(ApiException.class, () -> JavaRunRequest.from(json("{\"code\":7}"))).status());
        StringBuilder many = new StringBuilder("{\"code\":\"x\",\"tests\":[");
        for (int i = 0; i < 101; i++) {
            many.append(i == 0 ? "" : ",").append("{}");
        }
        assertEquals(400, assertThrows(ApiException.class, () -> JavaRunRequest.from(json(many + "]}"))).status());
        String big = "x".repeat(200_001);
        assertEquals(413,
                assertThrows(ApiException.class, () -> JavaRunRequest.from(json("{\"code\":\"" + big + "\"}")))
                .status());
        String input = "1".repeat(2_100_000);
        assertEquals(413,
                assertThrows(ApiException.class,
                () -> JavaRunRequest.from(json("{\"code\":\"x\",\"tests\":[{\"input\":\"" + input
                + "\",\"expected\":\"" + input + "\"}]}"))).status());
        assertEquals(400, assertThrows(ApiException.class,
                () -> JavaRunRequest.from(
                json("{\"code\":\"x\",\"mode\":\"submit\",\"scale\":{\"generator\":\"g\",\"sizes\":[0]}}"))).status());
    }

    @Test
    void defaultsAndScaleOnlyOnSubmit() throws Exception {
        JavaRunRequest r = JavaRunRequest.from(
                json("{\"code\":\"x\",\"tests\":[{\"input\":\"1\"}],\"scale\":{\"generator\":\"g\",\"sizes\":[5]}}"));
        assertEquals("run", r.mode());
        assertEquals("exact", r.checker());
        assertEquals(2000, r.timeMs());
        assertEquals("t1", r.tests().get(0).id());
        assertNull(r.scale(), "scale is only for submit");
        r = JavaRunRequest.from(
                json("{\"code\":\"x\",\"mode\":\"submit\",\"scale\":{\"generator\":\"g\",\"sizes\":[300,100,200]}}"));
        assertEquals("[100, 200, 300]", java.util.Arrays.toString(r.scale().sizes()));
        assertEquals(10_000, r.scale().timeMs());
    }

    @Test
    void withoutBubblewrapNothingRunsAndTheInstallCommandIsGiven() throws Exception {
        Path bin = Files.createDirectories(tmp.resolve("bin"));
        Path apt = Files.writeString(bin.resolve("apt"), "#!/bin/sh\n");
        apt.toFile().setExecutable(true);
        Sandbox s = new Sandbox(new Env(Map.of("PATH", bin.toString()), tmp), tmp.resolve("run"), null);
        Sandbox.Status st = s.status(false);
        assertFalse(st.sandbox());
        assertFalse(st.ready());
        assertEquals("bubblewrap is not installed", st.reason());
        assertEquals("sudo apt install bubblewrap", st.install());
        JavaRunService runs = new JavaRunService(s, JavaRunService.Limits.defaults());
        ApiException e = assertThrows(ApiException.class, () -> runs.run(json("{\"code\":\"class A {}\"}")));
        assertEquals(503, e.status());
        assertEquals("sandbox_missing", e.code());
        assertTrue(e.getMessage().contains("sudo apt install bubblewrap"));
    }

    @Test
    void aBrokenBubblewrapIsSaid() throws Exception {
        Path bin = Files.createDirectories(tmp.resolve("bin"));
        Path bwrap = Files.writeString(bin.resolve("bwrap"),
                "#!/bin/sh\necho 'bwrap: setting up uid map: Permission denied' >&2\nexit 1\n");
        bwrap.toFile().setExecutable(true);
        Sandbox.Status st = new Sandbox(new Env(Map.of("PATH", bin.toString()), tmp), tmp.resolve("run"), null)
                .status(false);
        assertFalse(st.sandbox());
        assertEquals("bubblewrap cannot create a sandbox on this computer", st.reason());
        assertEquals("bwrap: setting up uid map: Permission denied", st.detail());
    }
}
