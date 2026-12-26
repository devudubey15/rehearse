package com.rehearse.features.mic;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;

import java.net.URI;
import java.util.List;
import java.util.Map;

/**
 * A speech-to-text service for the mic (VOICE-12): its address, its sign-in, and its live protocol. {@link MicService}
 * keeps the app's rules (settings, one live stream, the idle end, the count) and knows only this interface.
 */
public interface SttProvider {

    /** The id in the settings and in "use", such as "deepgram". */
    String id();

    String name();

    /** Where the user makes a key. */
    String keyUrl();

    /** The service's address; tests (and only tests) replace it with REHEARSE_STT_BASE_{ID}. */
    String base();

    /** The headers that sign a request in. */
    Map<String, String> auth(String key);

    /** Fills the "usage" of the settings view: the credit and what has been used. */
    void usage(ObjectNode u, ObjectNode conf, ObjectNode sc);

    /** A new key was saved: what else shares the key starts again too (Deepgram's voice, VOICE-13). */
    default void onNewKey(ObjectNode conf) {
    }

    /** Asks something small that proves the key works, using no credit. Throws AiError when it does not. */
    JsonNode check(String base, String key);

    /** The credit left in US dollars, when this key may read it; null otherwise. */
    Double balanceUsd(String base, String key, JsonNode checked);

    /** The service's code for the page's language (en-IN or hi-IN), or null when it has none. */
    String language(String lang);

    /** The WebSocket address of one live stream. {@code base} is the http(s) address. */
    URI streamUri(String base, String language, List<String> terms);

    /** The message that keeps a quiet stream open. */
    String keepAlive();

    /** The message that asks for the last words and the end. */
    String closeStream();

    /** What one message of the stream says: a line for the page, an error, and how far the audio was heard. */
    Heard read(JsonNode message);

    /**
     * @param line  the JSON line for the page ({text, final, words}), or null
     * @param error the service's error in the user's words, or null
     * @param until the end of the audio this message answers for, in seconds (0 when it does not say)
     */
    record Heard(String line, String error, double until) {
        public static final Heard NOTHING = new Heard(null, null, 0);
    }
}
