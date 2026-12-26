package com.rehearse.features.ai;

import java.io.IOException;

/**
 * Where a provider writes the AI's text as it arrives. It drops a leading {@code <think>…</think>}
 * block (some open models write one before the answer), drops {@code \u0000} characters (they mark an
 * error in the stream), counts the characters, and passes the rest to the page.
 *
 * If the page has gone away (writing fails), the call is stopped, so it stops using limits.
 */
public final class ChatOut {

    /** The page end: {@code write} sends text right away. */
    public interface Sink {
        void write(String text) throws IOException;
    }

    private enum State { START, THINK, PASS }

    private final Sink sink;
    private final Call call;
    private State state = State.START;
    private final StringBuilder buf = new StringBuilder();
    private long chars;

    public ChatOut(Sink sink, Call call) {
        this.sink = sink;
        this.call = call;
    }

    /** How many characters reached the page. */
    public long chars() {
        return chars;
    }

    /** Text from the AI. Like server.py's ThinkStrip.write. */
    public void write(String t) {
        if (t == null || t.isEmpty()) {
            return;
        }
        if (state == State.PASS) {
            emit(t);
            return;
        }
        buf.append(t);
        if (state == State.START) {
            String s = buf.toString().stripLeading();
            if (s.length() < 7 && "<think>".startsWith(s)) {
                return; // could still become "<think>": wait for more
            }
            if (!s.startsWith("<think>")) {
                state = State.PASS;
                String all = buf.toString();
                buf.setLength(0);
                emit(all);
                return;
            }
            state = State.THINK;
        }
        int k = buf.indexOf("</think>");
        if (k >= 0) {
            String rest = buf.substring(k + 8).stripLeading();
            state = State.PASS;
            buf.setLength(0);
            emit(rest);
        }
    }

    /** The AI finished: a short text that only looked like the start of "<think>" is sent after all. */
    public void finish() {
        if (state == State.START && !buf.toString().isBlank()) {
            String all = buf.toString();
            buf.setLength(0);
            state = State.PASS;
            emit(all);
        }
    }

    private void emit(String t) {
        String clean = t.replace("\u0000", "");
        if (clean.isEmpty()) {
            return;
        }
        if (call.cancelled()) {
            throw Call.cancelledError();
        }
        try {
            sink.write(clean);
        } catch (IOException e) {
            call.cancel(); // the page closed the request: stop the AI too
            throw Call.cancelledError();
        }
        chars += clean.length();
    }
}
