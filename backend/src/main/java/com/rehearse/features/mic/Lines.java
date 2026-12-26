package com.rehearse.features.mic;

/** What the words endpoint reads from one mic stream. */
public interface Lines {
    /** The next line, {@code null} when the stream has ended, or "" when nothing came within a second. */
    String next() throws InterruptedException;
}
