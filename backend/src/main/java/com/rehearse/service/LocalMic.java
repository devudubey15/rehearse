package com.rehearse.service;

import java.util.function.Consumer;

/**
 * A mic that runs on local system (VOICE-16): no key, no account, no credit. {@link MicService} knows it only through
 * this interface, as it knows a mic service only through {@link SttProvider}.
 */
public interface LocalMic {

    /** The id in the settings' "use". */
    String id();

    String name();

    /** Set up on local system (the models and the helper are there). */
    boolean ready();

    /** The command that sets it up, shown while it is not ready. */
    String setupCommand();

    /** Opens one answer's stream. Throws {@link AiError} when it cannot. */
    MicStream open(String id, Consumer<MicStream> onStop);
}
