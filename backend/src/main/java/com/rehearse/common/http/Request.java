package com.rehearse.common.http;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.error.ApiException;
import com.rehearse.common.json.Json;
import com.rehearse.common.validation.Ids;
import com.sun.net.httpserver.HttpExchange;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * One HTTP request, with the small helpers every endpoint needs: path parts, query values, and the
 * body read as JSON with a size limit. Like Go's *http.Request plus a few helper functions.
 */
public final class Request {

    /** The default body limit (docs/api/README.md, "Body size limits"). */
    public static final long ONE_MB = 1024 * 1024;
    /** Body limits for small JSON requests: a few fields (4 KB), a short list or form (16 KB), settings (64 KB). */
    public static final long TINY_BODY = 4 * 1024;
    public static final long SMALL_BODY = 16 * 1024;
    public static final long SETTINGS_BODY = 64 * 1024;

    private final HttpExchange ex;
    private final String method;
    private final String rawPath;
    private final List<String> segments;
    private Map<String, String> params = Map.of();
    private Map<String, List<String>> query;

    public Request(HttpExchange ex) {
        this.ex = ex;
        this.method = ex.getRequestMethod();
        this.rawPath = ex.getRequestURI().getRawPath();
        this.segments = splitPath(rawPath);
    }

    public HttpExchange exchange() {
        return ex;
    }

    public String method() {
        return method;
    }

    /** The path as it came, with %-escapes. */
    public String path() {
        return rawPath;
    }

    /** The path's parts, each %-decoded: "/api/notes/a%20b" gives ["api", "notes", "a b"]. */
    public List<String> segments() {
        return segments;
    }

    public void params(Map<String, String> params) {
        this.params = params;
    }

    /** A named part of the path, such as {id} in "/api/notes/{id}". */
    public String param(String name) {
        return params.get(name);
    }

    /** A path part that must be a valid id (SEC-06); anything else is 400 before any file is touched. */
    public String id(String name) {
        return Ids.check(params.get(name));
    }

    /** A path part that must be a whole number from 0 to max. */
    public int number(String name, int max) {
        String s = params.get(name);
        if (s == null || !s.matches("[0-9]{1,9}") || Integer.parseInt(s) > max) {
            throw ApiException.badRequest("Bad number in the path.");
        }
        return Integer.parseInt(s);
    }

    public String rawQuery() {
        return ex.getRequestURI().getRawQuery();
    }

    /** The first value of a query parameter, or null. */
    public String query(String name) {
        if (query == null) {
            query = parseQuery(rawQuery());
        }
        List<String> v = query.get(name);
        return v == null || v.isEmpty() ? null : v.get(0);
    }

    /** True when the query parameter is "1" or "true", such as ?text=1. */
    public boolean flag(String name) {
        String v = query(name);
        return "1".equals(v) || "true".equals(v);
    }

    public String header(String name) {
        return ex.getRequestHeaders().getFirst(name);
    }

    /** The X-MI-Window header when it is a valid id, else null (REL-08). */
    public String window() {
        String w = header("X-MI-Window");
        return w != null && Ids.valid(w) ? w : null;
    }

    /** The body as bytes. More than {@code limit} bytes is 413 too_large. */
    public byte[] body(long limit) throws IOException {
        String len = header("Content-Length");
        if (len != null) {
            try {
                if (Long.parseLong(len.trim()) > limit) {
                    throw ApiException.tooLarge();
                }
            } catch (NumberFormatException e) {
                throw ApiException.badRequest("Bad Content-Length.");
            }
        }
        InputStream in = ex.getRequestBody();
        byte[] bytes = in.readNBytes((int) Math.min(Integer.MAX_VALUE - 16, limit + 1));
        if (bytes.length > limit) {
            throw ApiException.tooLarge();
        }
        return bytes;
    }

    /** The body as a JSON object. Not JSON, or not an object, is 400 bad_request. */
    public ObjectNode json(long limit) throws IOException {
        byte[] bytes = body(limit);
        JsonNode node;
        try {
            node = bytes.length == 0 ? null : Json.MAPPER.readTree(bytes);
        } catch (IOException e) {
            throw ApiException.badRequest("The request is not valid JSON.");
        }
        if (!(node instanceof ObjectNode o)) {
            throw ApiException.badRequest("Expected a JSON object.");
        }
        return o;
    }

    // ---------- decoding ----------

    static List<String> splitPath(String raw) {
        List<String> out = new ArrayList<>();
        if (raw == null || raw.isEmpty() || raw.equals("/")) {
            return out;
        }
        String s = raw.startsWith("/") ? raw.substring(1) : raw;
        for (String part : s.split("/", -1)) {
            out.add(percentDecode(part));
        }
        return out;
    }

    /**
     * Decodes %XX escapes as UTF-8: a '+' stays a '+',
     * and a broken escape is kept as it is.
     */
    public static String percentDecode(String s) {
        if (s.indexOf('%') < 0) {
            return s;
        }
        StringBuilder out = new StringBuilder();
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '%' && i + 2 < s.length() && hex(s.charAt(i + 1)) >= 0 && hex(s.charAt(i + 2)) >= 0) {
                bytes.write(hex(s.charAt(i + 1)) * 16 + hex(s.charAt(i + 2)));
                i += 2;
            } else {
                flush(bytes, out);
                out.append(c);
            }
        }
        flush(bytes, out);
        return out.toString();
    }

    private static void flush(ByteArrayOutputStream bytes, StringBuilder out) {
        if (bytes.size() > 0) {
            out.append(bytes.toString(StandardCharsets.UTF_8));
            bytes.reset();
        }
    }

    private static int hex(char c) {
        return Character.digit(c, 16);
    }

    /**
     * Splits a query like Python's urllib.parse.parse_qsl(keep_blank_values=True): pairs split on '&',
     * '+' means a space, "name" without '=' has the value "". The order of the pairs is kept.
     */
    public static List<Map.Entry<String, String>> queryPairs(String raw) {
        List<Map.Entry<String, String>> out = new ArrayList<>();
        if (raw == null || raw.isEmpty()) {
            return out;
        }
        for (String piece : raw.split("&")) {
            if (piece.isEmpty()) {
                continue;
            }
            int eq = piece.indexOf('=');
            String name = eq < 0 ? piece : piece.substring(0, eq);
            String value = eq < 0 ? "" : piece.substring(eq + 1);
            out.add(Map.entry(percentDecode(name.replace('+', ' ')), percentDecode(value.replace('+', ' '))));
        }
        return out;
    }

    static Map<String, List<String>> parseQuery(String raw) {
        Map<String, List<String>> map = new LinkedHashMap<>();
        for (Map.Entry<String, String> e : queryPairs(raw)) {
            map.computeIfAbsent(e.getKey(), k -> new ArrayList<>()).add(e.getValue());
        }
        return map;
    }
}
