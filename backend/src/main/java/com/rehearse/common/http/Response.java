package com.rehearse.common.http;

/** What an endpoint replies: a status and a body that becomes JSON (null for 204). */
public record Response(int status, Object body) {

    public static Response ok(Object body) {
        return new Response(200, body);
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
