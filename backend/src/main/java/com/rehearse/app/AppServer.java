package com.rehearse.app;

import com.rehearse.app.filter.HostFilter;
import com.rehearse.app.filter.OriginFilter;
import com.rehearse.app.filter.RequestFilter;
import com.rehearse.app.filter.TokenFilter;
import com.rehearse.common.error.ApiException;
import com.rehearse.common.http.Replies;
import com.rehearse.common.http.Request;
import com.rehearse.common.log.Log;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import java.io.IOException;
import java.net.BindException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.nio.file.Path;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Executors;

/**
 * The local web server behind the app window.
 *
 * It listens on 127.0.0.1 only, so nothing outside this computer can reach it, and it writes a fresh
 * secret token into the page it serves. Each request passes the filters first (Host for every request;
 * token and Origin for /api), then goes to the page's files or to the {@link Api}.
 */
public final class AppServer {

    /** A fixed port keeps the window's address the same, so Chrome remembers the microphone permission. */
    public static final int BASE_PORT = 41917;

    private final HttpServer http;
    private final Api api;
    private final StaticFiles files;
    private final List<RequestFilter> everyRequest;
    private final List<RequestFilter> apiRequests;
    /** When the last request ended, for stopping after 15 minutes without requests (APP-03). */
    public final Idle idle = new Idle(System::nanoTime);
    private final String token = newToken();

    private AppServer(HttpServer http, Path frontendDir, Api api) {
        this.http = http;
        this.api = api;
        int port = http.getAddress().getPort();
        this.files = new StaticFiles(frontendDir, token);
        this.everyRequest = List.of(new HostFilter(port));
        this.apiRequests = List.of(new TokenFilter(token), new OriginFilter(port));
    }

    /** Opens the server on {@code port}, or on the first free port from {@link #BASE_PORT} when port is 0. */
    public static AppServer start(Path frontendDir, int port, Api api) throws IOException {
        InetAddress loopback = InetAddress.getByName("127.0.0.1");
        int first = port > 0 ? port : BASE_PORT;
        int tries = port > 0 ? 1 : 10;
        IOException lastError = null;
        for (int p = first; p < first + tries; p++) {
            try {
                HttpServer http = HttpServer.create(new InetSocketAddress(loopback, p), 0);
                AppServer server = new AppServer(http, frontendDir, api);
                http.createContext("/", server::handle);
                // A thread per request, so one long AI answer does not hold up the others.
                http.setExecutor(Executors.newCachedThreadPool());
                http.start();
                return server;
            } catch (BindException e) {
                lastError = e; // port in use: try the next one
            }
        }
        throw new IOException("No free port from " + first, lastError);
    }

    public int port() {
        return http.getAddress().getPort();
    }

    /** The token written into the page (tests use it to call the API). */
    public String token() {
        return token;
    }

    /** Stops listening. Requests still running get a moment to finish. */
    public void stop() {
        http.stop(0);
        api.close();
    }

    /** Every request comes here first. */
    private void handle(HttpExchange ex) {
        idle.begin();
        try {
            everyRequest.forEach(f -> f.check(ex));
            String method = ex.getRequestMethod();
            // The raw path keeps %-escapes as they came; the store step decodes each part itself.
            String path = ex.getRequestURI().getRawPath();
            if (files.serve(ex, method, path)) {
                return;
            }
            if (!path.startsWith("/api/")) {
                Replies.error(ex, 404, Map.of("code", "not_found", "message", "Not found."));
                return;
            }
            apiRequests.forEach(f -> f.check(ex));
            Replies.send(ex, api.handle(new Request(ex)));
        } catch (ApiException e) {
            if (e.status() >= 500) {
                Log.code(ex.getRequestURI().getPath(), null, e.code());
            }
            Replies.errorIfNothingSent(ex, e.status(), e.body());
        } catch (Exception e) {
            // PRIV-07: only the path and the error's type go to the log, never its message.
            Log.error(ex.getRequestURI().getPath(), e);
            Replies.errorIfNothingSent(ex, 500,
                    Map.of("code", "server_error", "message", "The local server hit an error."));
        } finally {
            ex.close();
            idle.end();
        }
    }

    /** 24 random bytes as URL-safe text: a new secret every time the server starts. */
    private static String newToken() {
        byte[] bytes = new byte[24];
        new SecureRandom().nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }
}
