package com.rehearse.service;

import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.json.Json;
import com.rehearse.common.log.Log;

import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;

/**
 * One answer's mic stream (VOICE-12, VOICE-16): the audio goes in, the lines come out for the words endpoint. What
 * the audio goes to (a service's live connection, or the helper on local system) is the subclass's business; this
 * class keeps the lines, the end, and the first error. No audio and no words are written anywhere (PRIV-07).
 */
public abstract class MicStream implements Lines {

    private static final String END = "\u0000end";

    public final String id;
    private final String logName;
    private final Consumer<MicStream> onStop;
    private final BlockingQueue<String> lines = new LinkedBlockingQueue<>(2000);
    protected volatile long lastAudio = System.currentTimeMillis();
    protected volatile long lastSent = System.currentTimeMillis();
    protected volatile boolean closing;
    protected volatile long closingAt;
    private volatile boolean done;
    private volatile boolean failed; // only the first error goes to the page
    /** The end of the last audio the service answered for, in seconds. */
    protected volatile double heard;

    /**
     * @param logName the name in server.log's error lines (the service's id)
     * @param onStop  called once when the stream has ended, for any reason
     */
    protected MicStream(String id, String logName, Consumer<MicStream> onStop) {
        this.id = id;
        this.logName = logName;
        this.onStop = onStop;
    }

    /** The next part of the recording. */
    public abstract void sendAudio(byte[] part);

    /** The answer ended: the last words come, then the stream ends. */
    public abstract void finish();

    /** Ends at once, without the last words. */
    public abstract void abort();

    /** Keeps a quiet stream open, when the other side needs that. */
    public void keepAlive() {
    }

    /** False while the stream is still being opened. */
    public boolean connected() {
        return true;
    }

    /** Whether the seconds heard count against a service's credit (the mic on local system costs nothing). */
    public boolean counted() {
        return true;
    }

    public boolean closing() {
        return closing;
    }

    /** A line for the words endpoint. */
    protected void offer(String line) {
        lines.offer(line);
    }

    /** The error line, once: {"error": {"code", "message"}}. */
    protected void fail(String code, String message) {
        if (done || failed) {
            return;
        }
        failed = true;
        Log.code("/api/stt/streams", logName, code); // PRIV-07: the code only, never words
        ObjectNode e = Json.MAPPER.createObjectNode();
        ObjectNode err = e.putObject("error");
        err.put("code", code);
        err.put("message", message);
        lines.offer(e.toString());
    }

    protected boolean done() {
        return done;
    }

    /** The stream has ended: readers see the end, and the owner hears of it once. */
    protected void stop() {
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
}
