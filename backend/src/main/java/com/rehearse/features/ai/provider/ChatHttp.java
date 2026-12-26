package com.rehearse.features.ai.provider;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.json.Json;

import java.io.IOException;
import java.nio.charset.StandardCharsets;

/** Small helpers the HTTP providers share. */
public final class ChatHttp {

    private ChatHttp() {
    }

    public static byte[] bytes(ObjectNode body) {
        try {
            return Json.MAPPER.writeValueAsBytes(body);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    public static JsonNode parse(String s) {
        try {
            JsonNode n = Json.MAPPER.readTree(s);
            return n == null ? Json.MAPPER.createObjectNode() : n;
        } catch (IOException e) {
            return Json.MAPPER.createObjectNode();
        }
    }

    public static String trim(String base) {
        String b = base == null ? "" : base.strip();
        while (b.endsWith("/")) {
            b = b.substring(0, b.length() - 1);
        }
        return b;
    }

    /** Percent-encodes everything but letters, digits and "-._" (as server.py's quote(model, safe='-._')). */
    public static String pathPart(String s) {
        StringBuilder sb = new StringBuilder();
        for (byte b : s.getBytes(StandardCharsets.UTF_8)) {
            int c = b & 0xff;
            if (Character.isLetterOrDigit(c) && c < 128 || c == '-' || c == '.' || c == '_') {
                sb.append((char) c);
            } else {
                sb.append('%').append(String.format("%02X", c));
            }
        }
        return sb.toString();
    }

    /** The address without slashes at the end (as the model lists read it). */
    public static String noSlash(String base) {
        String b = base;
        while (b.endsWith("/")) {
            b = b.substring(0, b.length() - 1);
        }
        return b;
    }

    /** Notes what a model list says of one model: its context and whether it reads images. */
    public static void note(ObjectNode info, String id, JsonNode context, Boolean vision) {
        ObjectNode one = Json.MAPPER.createObjectNode();
        if (context.canConvertToLong() && context.asLong() > 0) {
            one.put("context", context.asLong());
        }
        if (vision != null) {
            one.put("vision", vision);
        }
        if (!one.isEmpty()) {
            info.set(id, one);
        }
    }
}
