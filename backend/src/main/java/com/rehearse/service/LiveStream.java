package com.rehearse.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.rehearse.common.json.Json;

import java.net.http.WebSocket;
import java.nio.ByteBuffer;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;
import java.util.function.Supplier;

/**
 * One answer's live connection to a mic service: the audio goes up, the lines come back. The service's own
 * messages are read by its {@link SttProvider}; no audio and no words are written anywhere (PRIV-07).
 */
final class LiveStream extends MicStream implements WebSocket.Listener {

    private final SttProvider provider;
    private final StringBuilder text = new StringBuilder();
    volatile WebSocket ws;

    /** @param onStop called once when the stream has ended, for any reason */
    LiveStream(String id, SttProvider provider, Consumer<MicStream> onStop) {
        super(id, provider.id(), onStop);
        this.provider = provider;
    }

    @Override
    public void sendAudio(byte[] part) {
        lastAudio = System.currentTimeMillis();
        send(() -> ws.sendBinary(ByteBuffer.wrap(part), true));
    }

    @Override
    public void keepAlive() {
        send(() -> ws.sendText(provider.keepAlive(), true));
    }

    @Override
    public boolean connected() {
        return ws != null;
    }

    /** One send at a time, as the WebSocket asks; a send that fails ends the stream with an error line. */
    private synchronized void send(Supplier<CompletableFuture<WebSocket>> s) {
        if (done()) {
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
    @Override
    public void finish() {
        if (closing || done()) {
            return;
        }
        closing = true;
        closingAt = System.currentTimeMillis();
        send(() -> ws.sendText(provider.closeStream(), true));
    }

    @Override
    public void abort() {
        if (ws != null) {
            ws.abort();
        }
        stop();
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
            offer(h.line());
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
