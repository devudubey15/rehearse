package com.rehearse.common.error;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * An error the page understands: an HTTP status, a fixed code word and a sentence for the user.
 *
 * Throw it anywhere while handling a request; {@link AppServer} turns it into the JSON reply
 * {@code {"code": …, "message": …, "reason": …}} (docs/api/README.md, "Errors"). Like an error value
 * in Go, but it travels up the call stack by itself instead of being returned.
 */
public class ApiException extends RuntimeException {

    private final int status;
    private final String code;
    private final String reason;
    private final Map<String, Object> extra = new LinkedHashMap<>();

    public ApiException(int status, String code, String message) {
        this(status, code, message, null);
    }

    public ApiException(int status, String code, String message, String reason) {
        super(message);
        this.status = status;
        this.code = code;
        this.reason = reason;
    }

    /** Adds one more field to the error JSON, such as {@code retryAt}. Returns this, so calls can be chained. */
    public ApiException with(String key, Object value) {
        extra.put(key, value);
        return this;
    }

    public int status() {
        return status;
    }

    public String code() {
        return code;
    }

    public String reason() {
        return reason;
    }

    /** The JSON body of the error reply. */
    public Map<String, Object> body() {
        Map<String, Object> b = new LinkedHashMap<>();
        b.put("code", code);
        b.put("message", getMessage());
        if (reason != null) {
            b.put("reason", reason);
        }
        b.putAll(extra);
        return b;
    }

    // Shortcuts for the common errors.

    public static ApiException badRequest(String message) {
        return new ApiException(400, "bad_request", message);
    }

    public static ApiException notFound() {
        return new ApiException(404, "not_found", "Not found.");
    }

    public static ApiException notFound(String message) {
        return new ApiException(404, "not_found", message);
    }

    public static ApiException conflict(String message) {
        return new ApiException(409, "conflict", message);
    }

    public static ApiException tooLarge() {
        return new ApiException(413, "too_large", "The request is too large.");
    }

    /** A write failed: disk full, no permission. The page keeps its data and tries again (REL-09). */
    public static ApiException saveFailed() {
        return new ApiException(507, "save_failed", "Could not save. Your disk may be full.");
    }
}
