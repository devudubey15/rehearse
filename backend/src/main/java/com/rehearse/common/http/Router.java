package com.rehearse.common.http;

import com.rehearse.common.error.ApiException;

import java.io.IOException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Finds the endpoint for a method and path, like Go 1.22's http.ServeMux patterns:
 * "/api/notes/{id}" matches "/api/notes/mj9x2k4qa7f3e" and gives id = "mj9x2k4qa7f3e".
 *
 * A path that exists with another method is 405; a path that does not exist is 404.
 */
public final class Router {

    /** Who may call a route: anyone with the token, or only the writing window (REL-08). */
    public enum Access {
        /** Reads, and requests that store nothing (chat, models, PDF reading). */
        OPEN,
        /** Changes data: only the window that holds the writer role. */
        WRITE
    }

    /** An endpoint. It may throw {@link ApiException} for an error reply. */
    @FunctionalInterface
    public interface Handler {
        Response handle(Request req) throws IOException;
    }

    public record Route(String method, String[] parts, Access access, Handler handler) {
    }

    /** A found route and the path parts it captured. */
    public record Match(Route route, Map<String, String> params) {
    }

    private final List<Route> routes = new ArrayList<>();

    public Router get(String pattern, Handler h) {
        return add("GET", pattern, Access.OPEN, h);
    }

    public Router post(String pattern, Handler h) {
        return add("POST", pattern, Access.WRITE, h);
    }

    public Router put(String pattern, Handler h) {
        return add("PUT", pattern, Access.WRITE, h);
    }

    public Router patch(String pattern, Handler h) {
        return add("PATCH", pattern, Access.WRITE, h);
    }

    public Router delete(String pattern, Handler h) {
        return add("DELETE", pattern, Access.WRITE, h);
    }

    /** The same, with who may call it given: {@code r.post("/api/config", OPEN, this::save)}. */
    public Router get(String pattern, Access access, Handler h) {
        return add("GET", pattern, access, h);
    }

    public Router post(String pattern, Access access, Handler h) {
        return add("POST", pattern, access, h);
    }

    public Router put(String pattern, Access access, Handler h) {
        return add("PUT", pattern, access, h);
    }

    public Router patch(String pattern, Access access, Handler h) {
        return add("PATCH", pattern, access, h);
    }

    public Router delete(String pattern, Access access, Handler h) {
        return add("DELETE", pattern, access, h);
    }

    public Router add(String method, String pattern, Access access, Handler h) {
        routes.add(new Route(method, pattern.substring(1).split("/", -1), access, h));
        return this;
    }

    /** The route for this request. Throws 404 not_found or 405 method_not_allowed. */
    public Match find(String method, List<String> segments) {
        boolean pathKnown = false;
        for (Route r : routes) {
            Map<String, String> params = match(r.parts, segments);
            if (params == null) {
                continue;
            }
            if (r.method.equals(method)) {
                return new Match(r, params);
            }
            pathKnown = true;
        }
        if (pathKnown) {
            throw new ApiException(405, "method_not_allowed", "This request is not allowed here.");
        }
        throw ApiException.notFound();
    }

    private static Map<String, String> match(String[] parts, List<String> segments) {
        if (parts.length != segments.size()) {
            return null;
        }
        Map<String, String> params = new HashMap<>();
        for (int i = 0; i < parts.length; i++) {
            String p = parts[i];
            String s = segments.get(i);
            if (p.startsWith("{") && p.endsWith("}")) {
                params.put(p.substring(1, p.length() - 1), s);
            } else if (!p.equals(s)) {
                return null;
            }
        }
        return params;
    }
}
