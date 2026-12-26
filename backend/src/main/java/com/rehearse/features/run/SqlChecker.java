package com.rehearse.features.run;

import com.fasterxml.jackson.databind.JsonNode;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.List;

/** Whether a query's result is the expected one (SQL-04), like {@link Checker} for a program's output. */
final class SqlChecker {

    private SqlChecker() {
    }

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
}
