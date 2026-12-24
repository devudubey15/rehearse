package com.rehearse.http;

/** What an endpoint replies: a status and a body that becomes JSON (null for 204). */
public record Res(int status, Object body) {

    public static Res ok(Object body) {
        return new Res(200, body);
    }

    public static Res created(Object body) {
        return new Res(201, body);
    }

    /** The endpoint has already sent its reply itself (a stream, such as /api/chat). */
    public static final Res SENT = new Res(-1, null);

    /** 204: nothing to send. The page reads it as null. */
    public static Res empty() {
        return new Res(204, null);
    }
}
