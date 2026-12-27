package com.rehearse.service;

import com.fasterxml.jackson.databind.node.ObjectNode;

/**
 * One running AI call. It can be stopped from another thread (DELETE /api/chat/{id}, or the page
 * closing the request), and it collects what the provider said about tokens and limits.
 *
 * The provider registers how to stop it with {@link #onCancel}: end the Claude Code process, or close
 * the connection to an HTTP provider. Like a context.Context with a cancel func in Go.
 */
public final class Call {

    private final String id;
    private boolean cancelled;
    private Runnable stopper;

    /** True once the request went out to the provider: only then is it counted in the usage. */
    public volatile boolean sent;
    /** The provider's own token count for this call, or -1 when it did not say. */
    public volatile long tokens = -1;
    /** What the provider's reply headers said about its limits (Limits.reported), or null. */
    public volatile ObjectNode reported;
    /** The model this call is using right now (AI-39), or null before the first try. */
    volatile String model;
    /** A key check (AI-38) records its own results, so a refused model does not mark the whole key bad. */
    volatile boolean keyCheck;

    public Call(String id) {
        this.id = id;
    }

    /** The page's id for this call, or null. */
    public String id() {
        return id;
    }

    /** Sets how to stop the call. If it was already stopped, stops it right away. */
    public void onCancel(Runnable r) {
        boolean now;
        synchronized (this) {
            stopper = r;
            now = cancelled;
        }
        if (now) {
            r.run();
        }
    }

    /** Stops the call. Safe to call more than once and from any thread. */
    public void cancel() {
        Runnable r;
        synchronized (this) {
            if (cancelled) {
                return;
            }
            cancelled = true;
            r = stopper;
        }
        if (r != null) {
            r.run();
        }
    }

    /** The request went out to the provider: from now on the call is counted in the usage. */
    public void markSent() {
        sent = true;
    }

    /** The provider's own token count for this call. */
    public void tokens(long n) {
        tokens = n;
    }

    /** The model this call is using right now (AI-39), or null. */
    public String model() {
        return model;
    }

    public synchronized boolean cancelled() {
        return cancelled;
    }

    /** The error for a stopped call (499, docs/api/07-chat.md). */
    public static AiError cancelledError() {
        return new AiError("cancelled", "Stopped.", 499);
    }
}
