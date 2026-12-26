package com.rehearse.features.legacy;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.error.ApiException;
import com.rehearse.common.json.Json;
import com.rehearse.common.http.Request;
import com.rehearse.common.http.Response;
import com.rehearse.common.validation.Ids;
import com.rehearse.storage.Store;

import java.io.IOException;
import java.math.BigDecimal;
import java.nio.file.DirectoryStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import java.util.Map;

/**
 * Today's generic store, /api/store/{list}/{id}, kept only until the page moves to the new API
 * (docs/api/14-migration.md). It behaves exactly like server.py, at the same file paths
 * (data/&lt;list&gt;/&lt;id&gt;.json, without "v"), so the two servers can replace each other.
 */
public final class LegacyStore {

    public static final String PREFIX = "/api/store/";
    static final long LIMIT = 8 * Request.ONE_MB;

    private final Store store;

    public LegacyStore(Store store) {
        this.store = store;
    }

    public Response handle(Request req) throws IOException {
        String[] raw = req.path().substring(PREFIX.length()).split("/", -1);
        List<String> parts = new ArrayList<>();
        for (String p : raw) {
            parts.add(Request.percentDecode(p));
        }
        String method = req.method();
        if (parts.size() == 1 && method.equals("GET")) {
            return Response.ok(list(parts.get(0), Request.queryPairs(req.rawQuery())));
        }
        if (parts.size() == 2) {
            String rel = file(parts.get(0), parts.get(1));
            switch (method) {
                case "GET" -> {
                    ObjectNode doc = store.read(rel);
                    if (doc == null) {
                        return Response.empty(); // "nothing saved yet": the page reads it as null
                    }
                    doc.put("id", parts.get(1));
                    return Response.ok(doc);
                }
                case "PUT" -> {
                    ObjectNode doc = req.json(LIMIT);
                    doc.remove("id");
                    byte[] bytes = Json.MAPPER.writeValueAsBytes(doc);
                    store.writeVoid(() -> store.putRaw(rel, bytes));
                    return Response.empty();
                }
                case "DELETE" -> {
                    store.writeVoid(() -> Files.deleteIfExists(store.path(rel)));
                    return Response.empty();
                }
                default -> {
                    // like server.py: any other method falls through to 404
                }
            }
        }
        throw ApiException.notFound();
    }

    /** The file of a doc; 404 for an unknown list, 400 for a bad id (server.py's store_path). */
    static String file(String list, String id) {
        checkList(list);
        if (!Ids.valid(id)) {
            throw ApiException.badRequest("Bad document id.");
        }
        return list + "/" + id + ".json";
    }

    static void checkList(String list) {
        if (!Store.LEGACY_LISTS.contains(list)) {
            throw ApiException.notFound("Unknown list.");
        }
    }

    /** Every doc in a list, sorted by file name, each with its id, kept when every filter matches. */
    ArrayNode list(String list, List<Map.Entry<String, String>> filters) throws IOException {
        checkList(list);
        ArrayNode out = Json.MAPPER.createArrayNode();
        Path dir = store.data().resolve(list);
        if (!Files.isDirectory(dir)) {
            return out;
        }
        List<Path> files = new ArrayList<>();
        try (DirectoryStream<Path> ds = Files.newDirectoryStream(dir, "*.json")) {
            ds.forEach(files::add);
        }
        files.sort((a, b) -> a.getFileName().toString().compareTo(b.getFileName().toString()));
        for (Path f : files) {
            JsonNode doc;
            try {
                doc = Json.MAPPER.readTree(Files.readAllBytes(f));
            } catch (IOException e) {
                continue; // unreadable or damaged: skipped, as in server.py
            }
            if (!(doc instanceof ObjectNode o)) {
                continue;
            }
            boolean match = true;
            for (Map.Entry<String, String> flt : filters) {
                match &= asQuery(o.get(flt.getKey())).equals(flt.getValue());
            }
            if (match) {
                String name = f.getFileName().toString();
                o.put("id", name.substring(0, name.length() - ".json".length()));
                out.add(o);
            }
        }
        return out;
    }

    /** server.py's as_query: a text as it is, anything else as Python's json.dumps writes it. */
    static String asQuery(JsonNode v) {
        if (v != null && v.isTextual()) {
            return v.asText();
        }
        StringBuilder sb = new StringBuilder();
        pyDumps(v, sb);
        return sb.toString();
    }

    /** Python's json.dumps with its defaults: ", " and ": " between items, \\uXXXX for anything not ASCII. */
    static void pyDumps(JsonNode v, StringBuilder sb) {
        if (v == null || v.isNull() || v.isMissingNode()) {
            sb.append("null");
        } else if (v.isBoolean()) {
            sb.append(v.asBoolean() ? "true" : "false");
        } else if (v.isIntegralNumber()) {
            sb.append(v.bigIntegerValue().toString());
        } else if (v.isNumber()) {
            sb.append(pyFloat(v.asDouble()));
        } else if (v.isTextual()) {
            pyString(v.asText(), sb);
        } else if (v.isArray()) {
            sb.append('[');
            for (int i = 0; i < v.size(); i++) {
                if (i > 0) {
                    sb.append(", ");
                }
                pyDumps(v.get(i), sb);
            }
            sb.append(']');
        } else {
            sb.append('{');
            Iterator<Map.Entry<String, JsonNode>> it = v.fields();
            boolean first = true;
            while (it.hasNext()) {
                Map.Entry<String, JsonNode> e = it.next();
                if (!first) {
                    sb.append(", ");
                }
                first = false;
                pyString(e.getKey(), sb);
                sb.append(": ");
                pyDumps(e.getValue(), sb);
            }
            sb.append('}');
        }
    }

    static void pyString(String s, StringBuilder sb) {
        sb.append('"');
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '"' -> sb.append("\\\"");
                case '\\' -> sb.append("\\\\");
                case '\n' -> sb.append("\\n");
                case '\r' -> sb.append("\\r");
                case '\t' -> sb.append("\\t");
                case '\b' -> sb.append("\\b");
                case '\f' -> sb.append("\\f");
                default -> {
                    if (c < 0x20 || c > 0x7e) {
                        sb.append(String.format("\\u%04x", (int) c));
                    } else {
                        sb.append(c);
                    }
                }
            }
        }
        sb.append('"');
    }

    /** Python's repr of a float: "3.0", "0.1", "1e+16", "1.5e-05", "inf". */
    static String pyFloat(double d) {
        if (Double.isNaN(d)) {
            return "NaN";
        }
        if (Double.isInfinite(d)) {
            return d > 0 ? "Infinity" : "-Infinity";
        }
        if (d == 0) {
            return (1 / d < 0) ? "-0.0" : "0.0";
        }
        BigDecimal bd = new BigDecimal(Double.toString(d)).stripTrailingZeros();
        String digits = bd.unscaledValue().abs().toString();
        int exp = digits.length() - 1 - bd.scale(); // the power of ten of the first digit
        String sign = d < 0 ? "-" : "";
        if (exp >= 16 || exp < -4) {
            String mant = digits.length() == 1 ? digits : digits.charAt(0) + "." + digits.substring(1);
            return sign + mant + "e" + (exp < 0 ? "-" : "+") + String.format("%02d", Math.abs(exp));
        }
        String plain = bd.abs().toPlainString();
        if (!plain.contains(".")) {
            plain += ".0";
        }
        return sign + plain;
    }
}
