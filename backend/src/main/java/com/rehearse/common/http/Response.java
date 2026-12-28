package com.rehearse.common.http;

import java.util.Map;

/** What an endpoint replies: a status and a body that becomes JSON (null for 204). */
public record Response(int status, Object body) {

    public static Response ok(Object body) {
        return new Response(200, body);
    }

    /** 200 with {"ok": true}: the change was made and there is nothing else to say. */
    public static Response done() {
        return ok(Map.of("ok", true));
    }

    /** 200 with the body, or 204 when there is none (an unset item). */
    public static Response okOrEmpty(Object body) {
        return body == null ? empty() : ok(body);
    }

    /** 200 with {"undo": id}: the item went to the trash, and Undo brings it back (REL-06). */
    public static Response undo(String undoId) {
        return ok(Map.of("undo", undoId));
    }

    public static Response created(Object body) {
        return new Response(201, body);
    }

    /** The endpoint has already sent its reply itself (a stream, such as /api/chat). */
    public static final Response SENT = new Response(-1, null);

    /** 204: nothing to send. The page reads it as null. */
    public static Response empty() {
        return new Response(204, null);
    }
}
