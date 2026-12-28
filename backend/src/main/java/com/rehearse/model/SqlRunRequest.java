package com.rehearse.model;

import com.fasterxml.jackson.databind.JsonNode;
import com.rehearse.common.error.ApiException;

import java.util.ArrayList;
import java.util.List;

/**
 * One checked POST /api/run/sql (docs/api/11-sql.md): the tables, the data sets, the user's query and the reference
 * query, plus an optional check query that reads the tables after a change.
 */
public record SqlRunRequest(String mode, String schema, List<Dataset> datasets, String query, String reference,
        String check,
                     boolean ordered, int timeMs) {

    public static final int MAX_QUERY = 20_000;
    public static final int MAX_DATASETS = 20;
    public static final long MAX_DATA_CHARS = 4L << 20;
    public static final long MAX_BODY = 6L << 20;

    /** One data set: the INSERT statements that fill the tables. */
    public record Dataset(String id, String sql) {
    }

    /** Checks the body of POST /api/run/sql; every problem is a 400 or 413 before anything runs. */
    public static SqlRunRequest from(JsonNode b) {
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
            chars += set.sql().length();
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
        return new SqlRunRequest(mode, schema, datasets, query, reference, check, b.path("ordered").asBoolean(false),
                timeMs);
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
    public static String oneStatement(String sql, String field) {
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
}
