package com.rehearse.app.filter;

import com.sun.net.httpserver.HttpExchange;

/**
 * One check a request must pass before it reaches the page or an endpoint, like a middleware in Go.
 * A filter that refuses throws {@link com.rehearse.common.error.ApiException}; the server turns it into
 * the error reply.
 */
@FunctionalInterface
public interface RequestFilter {
    void check(HttpExchange ex);
}
