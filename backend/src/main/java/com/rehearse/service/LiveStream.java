package com.rehearse.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.json.Json;
import com.rehearse.common.log.Log;

import java.net.http.WebSocket;
import java.nio.ByteBuffer;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;
import java.util.function.Supplier;

/**
 * One answer's live connection to the mic service: the audio goes up, the lines come back. The service's own
 * messages are read by its {@link SttProvider}; no audio and no words are written anywhere (PRIV-07).
 */
final class LiveStream implements WebSocket.Listener, Lines {

    private static final String END = "\u0000end";

    final String id;
    private final SttProvider provider;
    private final Consumer<LiveStream> onStop;
    private final BlockingQueue<String> lines = new LinkedBlockingQueue<>(2000);
    private final StringBuilder text = new StringBuilder();
    volatile WebSocket ws;
    volatile long lastAudio = System.currentTimeMillis();
    volatile long lastSent = System.currentTimeMillis();
    volatile boolean closing;
    volatile long closingAt;
    private volatile boolean done;
    private volatile boolean failed; // only the first error goes to the page
    /** The end of the last audio the service answered for, in seconds. */
    double heard;

    /** @param onStop called once when the stream has ended, for any reason */
    LiveStream(String id, SttProvider provider, Consumer<LiveStream> onStop) {
        this.id = id;
        this.provider = provider;
        this.onStop = onStop;
    }

    void sendAudio(byte[] part) {
        lastAudio = System.currentTimeMillis();
        send(() -> ws.sendBinary(ByteBuffer.wrap(part), true));
    }

    void keepAlive() {
        send(() -> ws.sendText(provider.keepAlive(), true));
    }

    /** One send at a time, as the WebSocket asks; a send that fails ends the stream with an error line. */
    private synchronized void send(Supplier<CompletableFuture<WebSocket>> s) {
        if (done) {
            return;
        }
        try {
            s.get().get(10, TimeUnit.SECONDS);
            lastSent = System.currentTimeMillis();
        } catch (Exception e) {
            if (e instanceof InterruptedException) {
                Thread.currentThread().interrupt();
            }
            fail("upstream_error", "The connection to " + provider.name() + " broke.");
            ws.abort();
        }
    }

    /** The answer ended: the service sends its last words, then closes. */
    void finish() {
        if (closing || done) {
            return;
        }
        closing = true;
        closingAt = System.currentTimeMillis();
        send(() -> ws.sendText(provider.closeStream(), true));
    }

    void abort() {
        if (ws != null) {
            ws.abort();
        }
        stop();
    }

    private void fail(String code, String message) {
        if (done || failed) {
            return;
        }
        failed = true;
        Log.code("/api/stt/streams", provider.id(), code); // PRIV-07: the code only, never words
        ObjectNode e = Json.MAPPER.createObjectNode();
        ObjectNode err = e.putObject("error");
        err.put("code", code);
        err.put("message", message);
        lines.offer(e.toString());
    }

    private void stop() {
        synchronized (this) {
            if (done) {
                return;
            }
            done = true;
        }
        lines.offer(END);
        onStop.accept(this);
    }

    @Override
    public String next() throws InterruptedException {
        String s = lines.poll(1, TimeUnit.SECONDS);
        if (s == null) {
            return "";
        }
        if (s.equals(END)) {
            lines.offer(END); // a second reader also sees the end
            return null;
        }
        return s;
    }

    @Override
    public void onOpen(WebSocket webSocket) {
        webSocket.request(1);
    }

    @Override
    public CompletionStage<?> onText(WebSocket webSocket, CharSequence data, boolean last) {
        text.append(data);
        if (last) {
            String msg = text.toString();
            text.setLength(0);
            read(msg);
        }
        webSocket.request(1);
        return null;
    }

    private void read(String msg) {
        JsonNode m;
        try {
            m = Json.MAPPER.readTree(msg);
        } catch (Exception e) {
            return;
        }
        SttProvider.Heard h = provider.read(m);
        if (h.error() != null) {
            fail("upstream_error", h.error());
            return;
        }
        if (h.until() > heard) {
            heard = h.until();
        }
        if (h.line() != null) {
            lines.offer(h.line());
        }
    }

    @Override
    public CompletionStage<?> onBinary(WebSocket webSocket, ByteBuffer data, boolean last) {
        webSocket.request(1);
        return null;
    }

    @Override
    public CompletionStage<?> onClose(WebSocket webSocket, int statusCode, String reason) {
        if (statusCode != WebSocket.NORMAL_CLOSURE && !closing) {
            fail(statusCode == 1008 ? "bad_key" : "upstream_error",
                    provider.name() + " closed the connection (" + statusCode + ").");
        }
        stop();
        return null;
    }

    @Override
    public void onError(WebSocket webSocket, Throwable error) {
        fail("upstream_error", "The connection to " + provider.name() + " broke.");
        stop();
    }
}
