package com.rehearse.service;

import com.rehearse.common.error.ApiException;

/**
 * An AI error the page understands (docs/api/07-chat.md, "Errors"): rate_limited, bad_key, no_key,
 * setup, prompt_too_large, refused, empty_completion, upstream_error, cancelled… Like server.py's ChatError.
 */
public class AiError extends ApiException {

    /** The provider's own HTTP status, or 0 when there was none. */
    private final int http;

    public AiError(String code, String message) {
        this(code, message, 502, 0, null);
    }

    public AiError(String code, String message, int status) {
        this(code, message, status, 0, null);
    }

    public AiError(String code, String message, int status, int http, String reason) {
        super(status, code, message, reason);
        this.http = http;
    }

    public int http() {
        return http;
    }

    /** The provider's own words (a 429's message, kept for learning limits, AI-41); never sent to the page. */
    private String said;

    public String said() {
        return said;
    }

    public AiError said(String text) {
        this.said = text;
        return this;
    }
}
