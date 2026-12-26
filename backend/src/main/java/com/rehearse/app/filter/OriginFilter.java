package com.rehearse.app.filter;

import com.sun.net.httpserver.HttpExchange;

import java.util.Set;

/**
 * No Origin header, or our own address. Browsers add Origin to requests that pages make; a page from
 * any other site would show its own origin here. Refused like a wrong token (403, the page reloads).
 */
public final class OriginFilter implements RequestFilter {

    private final Set<String> allowed;

    public OriginFilter(int port) {
        this.allowed = Set.of("http://127.0.0.1:" + port, "http://localhost:" + port);
    }

    @Override
    public void check(HttpExchange ex) {
        String origin = ex.getRequestHeaders().getFirst("Origin");
        if (origin != null && !allowed.contains(origin)) {
            throw TokenFilter.refused();
        }
    }
}
