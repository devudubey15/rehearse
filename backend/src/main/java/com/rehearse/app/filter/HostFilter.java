package com.rehearse.app.filter;

import com.rehearse.common.error.ApiException;
import com.sun.net.httpserver.HttpExchange;

import java.util.Set;

/**
 * Host must be 127.0.0.1:port or localhost:port. Any other Host means a web page elsewhere is trying
 * to reach this server through a DNS trick (DNS rebinding), so it gets 421.
 */
public final class HostFilter implements RequestFilter {

    private final Set<String> allowed;

    public HostFilter(int port) {
        this.allowed = Set.of("127.0.0.1:" + port, "localhost:" + port);
    }

    @Override
    public void check(HttpExchange ex) {
        String host = ex.getRequestHeaders().getFirst("Host");
        if (host == null || !allowed.contains(host)) {
            throw new ApiException(421, "bad_host", "Wrong host.");
        }
    }
}
