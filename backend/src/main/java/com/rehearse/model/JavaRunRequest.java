package com.rehearse.model;

import com.fasterxml.jackson.databind.JsonNode;
import com.rehearse.common.error.ApiException;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/**
 * One checked POST /api/run/java (docs/api/10-code-runs.md): the code, its tests, how output is compared and, for
 * Submit, the inputs that measure its complexity (CODE-13).
 *
 * @param mode run, submit or reference
 */
public record JavaRunRequest(String mode, String code, List<Test> tests, String checker, int timeMs, Scale scale) {

    public static final int MAX_CODE = 200_000;
    public static final int MAX_TESTS = 100;
    public static final long MAX_TEST_CHARS = 4L << 20;
    public static final long MAX_BODY = 6L << 20;

    /** One test: its input and the output it expects. */
    /** How an output is compared with the expected one (Checker in the service layer). */
    public static final List<String> CHECKERS = List.of("exact", "tokens", "float", "lines-unordered");

    public record Test(String id, String input, String expected) {
    }

    /** Submit's complexity check: the generator, the input sizes and the time for all of them. */
    public record Scale(String generator, int[] sizes, int timeMs) {
    }

    /** Checks the body of POST /api/run/java; every problem is a 400 or 413 before anything runs. */
    public static JavaRunRequest from(JsonNode b) {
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
            Test test = new Test(text(x, "id", "t" + (tests.size() + 1)), text(x, "input", ""),
                    text(x, "expected", ""));
            chars += test.input().length() + test.expected().length();
            tests.add(test);
        }
        if (chars > MAX_TEST_CHARS) {
            throw new ApiException(413, "too_large", "The tests are larger than 4 MB.");
        }
        String checker = text(b, "checker", "exact");
        if (!CHECKERS.contains(checker)) {
            throw ApiException.badRequest("checker must be one of " + String.join(", ", CHECKERS) + ".");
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
        return new JavaRunRequest(mode, code, tests, checker, timeMs, scale);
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
}
