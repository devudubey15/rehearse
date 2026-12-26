package com.rehearse.app.filter;

import com.rehearse.common.error.ApiException;
import com.sun.net.httpserver.HttpExchange;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;

/**
 * Every /api request must send the page's token in the X-MI-Token header: only our own page knows it,
 * so other web pages open in the browser cannot use the API.
 */
public final class TokenFilter implements RequestFilter {

    private final byte[] token;

    public TokenFilter(String token) {
        this.token = token.getBytes(StandardCharsets.UTF_8);
    }

    @Override
    public void check(HttpExchange ex) {
        String sent = ex.getRequestHeaders().getFirst("X-MI-Token");
        // MessageDigest.isEqual takes the same time however many characters match, so the time a
        // wrong guess takes tells an attacker nothing about the token. (String.equals stops at the first
        // difference.)
        if (sent == null || !MessageDigest.isEqual(sent.getBytes(StandardCharsets.UTF_8), token)) {
            throw refused();
        }
    }

    /** The page reloads itself on a 403 to fetch a fresh token, so 403 must mean only this. */
    static ApiException refused() {
        return new ApiException(403, "bad_token", "Reload the app window.");
    }
}
