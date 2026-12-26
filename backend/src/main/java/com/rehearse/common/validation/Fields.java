package com.rehearse.common.validation;

import java.util.regex.Pattern;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.error.ApiException;
import com.rehearse.common.json.Json;

import java.util.Set;

/**
 * Checks for request fields. Each method returns the value or throws 400 bad_request with a sentence
 * that names the field. (Jackson's JsonNode is a parsed JSON value, like Go's any after json.Unmarshal.)
 */
public final class Fields {

    /** A short lowercase name id, such as a habit or competency (a draft list kept in the page). */
    public static final Pattern NAME = Pattern.compile("[a-z][a-z_]{0,39}");


    private Fields() {
    }

    public static ApiException bad(String field) {
        return ApiException.badRequest("The field \"" + field + "\" is missing or not valid.");
    }

    /** A text field. {@code required} false allows a missing field or null (then null is returned). */
    public static String str(JsonNode body, String field, int max, boolean required) {
        JsonNode v = body.get(field);
        if (v == null || v.isNull()) {
            if (required) {
                throw bad(field);
            }
            return null;
        }
        if (!v.isTextual() || v.asText().length() > max) {
            throw bad(field);
        }
        return v.asText();
    }

    /** One of a few fixed words. */
    public static String oneOf(JsonNode body, String field, Set<String> allowed, String fallback) {
        JsonNode v = body.get(field);
        if (v == null || v.isNull()) {
            if (fallback == null) {
                throw bad(field);
            }
            return fallback;
        }
        if (!v.isTextual() || !allowed.contains(v.asText())) {
            throw bad(field);
        }
        return v.asText();
    }

    public static boolean bool(JsonNode body, String field, Boolean fallback) {
        JsonNode v = body.get(field);
        if (v == null || v.isNull()) {
            if (fallback == null) {
                throw bad(field);
            }
            return fallback;
        }
        if (!v.isBoolean()) {
            throw bad(field);
        }
        return v.asBoolean();
    }

    /** A whole number from min to max, or null when allowed. */
    public static Long integer(JsonNode body, String field, long min, long max, boolean required) {
        JsonNode v = body.get(field);
        if (v == null || v.isNull()) {
            if (required) {
                throw bad(field);
            }
            return null;
        }
        if (!v.isIntegralNumber() && !(v.isNumber() && v.asDouble() == Math.rint(v.asDouble()))) {
            throw bad(field);
        }
        long n = v.asLong();
        if (n < min || n > max) {
            throw bad(field);
        }
        return n;
    }

    /** Any number from min to max, or null when allowed. */
    public static Double number(JsonNode body, String field, double min, double max, boolean required) {
        JsonNode v = body.get(field);
        if (v == null || v.isNull()) {
            if (required) {
                throw bad(field);
            }
            return null;
        }
        if (!v.isNumber() || v.asDouble() < min || v.asDouble() > max) {
            throw bad(field);
        }
        return v.asDouble();
    }

    public static ArrayNode array(JsonNode body, String field, int maxItems, boolean required) {
        JsonNode v = body.get(field);
        if (v == null || v.isNull()) {
            if (required) {
                throw bad(field);
            }
            return Json.MAPPER.createArrayNode();
        }
        if (!(v instanceof ArrayNode a) || a.size() > maxItems) {
            throw bad(field);
        }
        return a;
    }

    /** An object field, or null when missing and allowed. */
    public static ObjectNode object(JsonNode body, String field, boolean required) {
        JsonNode v = body.get(field);
        if (v == null || v.isNull()) {
            if (required) {
                throw bad(field);
            }
            return null;
        }
        if (!(v instanceof ObjectNode o)) {
            throw bad(field);
        }
        return o;
    }

    /** A list of texts, each at most {@code max} characters. */
    public static ArrayNode texts(JsonNode body, String field, int maxItems, int max) {
        ArrayNode a = array(body, field, maxItems, false);
        for (JsonNode t : a) {
            if (!t.isTextual() || t.asText().length() > max) {
                throw bad(field);
            }
        }
        return a;
    }

    /** 400 when the body has a field that is not in {@code allowed}. */
    public static void only(ObjectNode body, String... allowed) {
        Set<String> ok = Set.of(allowed);
        body.fieldNames().forEachRemaining(f -> {
            if (!ok.contains(f)) {
                throw ApiException.badRequest("The field \"" + f + "\" cannot be changed here.");
            }
        });
    }

    /** A copy of a saved file for a reply: without "v" and the named fields. */
    public static ObjectNode view(ObjectNode doc, String... drop) {
        ObjectNode out = doc.deepCopy();
        out.remove("v");
        for (String f : drop) {
            out.remove(f);
        }
        return out;
    }

    /** The text of a field, or "" when it is missing or not text. */
    public static String text(JsonNode node, String field) {
        JsonNode v = node == null ? null : node.get(field);
        return v != null && v.isTextual() ? v.asText() : "";
    }
}
