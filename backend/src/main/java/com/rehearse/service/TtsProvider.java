package com.rehearse.service;

import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.model.Audio;

import java.io.IOException;
import java.util.List;
import java.util.Map;

/**
 * One voice service (VOICE-03, VOICE-13, VOICE-14): how it speaks, which voices it has, and how its free amount works.
 * {@link VoiceService} knows only this interface, so adding a service is one new class (in provider/) and one line in
 * the list the wiring makes. The default methods are the rules most services share; a service overrides the ones
 * where it differs.
 */
public interface TtsProvider {

    // ---------- who it is ----------

    /** The id in the settings and the order, such as "sarvam". */
    String id();

    String name();

    /** False for a voice that runs on local system (VOICE-15): it has no key and is ready when it is set up. */
    default boolean needsKey() {
        return true;
    }

    /** For a voice without a key: whether it can speak now (set up on local system). */
    default boolean available() {
        return true;
    }

    /** Azure needs a region next to the key. */
    default boolean needsRegion() {
        return false;
    }

    /** The voice used when none is saved; "" when the first voice of its list is used and saved. */
    String defaultVoice();

    /** Where the user makes a key. */
    String keyUrl();

    /** The service's address; tests (and only tests) replace it with REHEARSE_TTS_BASE_{ID}. */
    String base(ObjectNode sc);

    // ---------- speaking and voices ----------

    /** One line to audio. {@code call.base()} is the address to use. */
    Audio speak(SpeakCall call) throws IOException;

    /** The voices this key may use: id, name, lang and gender of each. */
    List<Map<String, String>> voices(String base, String key);

    /** False when a saved voice is not one of the service's (an old model's speaker): the default speaks instead. */
    default boolean knowsVoice(String voice) {
        return true;
    }

    /** The model a service speaks with, kept with each check so a model change shows as not checked. */
    default String engine() {
        return id();
    }

    /** One line to speak: where, with which key and voice, what, and how fast (0.8–1.3). */
    record SpeakCall(String base, ObjectNode sc, String key, String voice, String lang, String text, double rate) {
    }

    // ---------- the free amount ----------

    /** When the free amount comes back (AI-42): day, month, once, paid. */
    default String limitEvery() {
        return "once";
    }

    /** Its credit can run out until a check, a new key or its next month (VOICE-07, VOICE-14). */
    default boolean creditService() {
        return false;
    }

    /** Its credit never comes back by itself (paid, prepaid or once): only a check or a new key clears it. */
    default boolean onceCredit() {
        return false;
    }

    /** The voice type that sets the free amount. */
    default String type(String voice) {
        return "all";
    }

    /** Free characters a month for a voice type, or null when not known. */
    default Long free(String type) {
        return null;
    }

    /** Fills the "usage" of the settings view for this service. The default: a monthly free amount, or none. */
    default void usage(ObjectNode u, ObjectNode conf, ObjectNode sc, Long free, long now) {
        UsagePolicy.monthlyUsage(this, u, sc, free, now);
    }

    /** Checks made before the used-up credit check: throws when this line must not be spoken by this service. */
    default void checkFirst(ObjectNode sc, String lang, String text) {
    }

    /** The limit check after the credit check. The default: never past 90% of the month's free amount (VOICE-07). */
    default void checkLimit(ObjectNode conf, ObjectNode sc, String lang, String text, String type, Long free,
            long now) {
        UsagePolicy.checkMonthly(this, conf, text, type, free, now);
    }

    /**
     * Adds to the service's own counts after a line (called before the monthly count; {@code conf} is written after).
     */
    default void count(ObjectNode conf, long chars, long now) {
    }

    // ---------- settings ----------

    /** The settings as this service sees them (the Deepgram voice reads the mic's key, Gemini can use the AI's key). */
    default ObjectNode adjustSaved(ObjectNode conf, ObjectNode sc) {
        return sc;
    }

    /** What must not be kept under "tts" (the Deepgram key stays with the mic). */
    default void beforeKeep(ObjectNode sc) {
    }

    /** A new key was saved: another account, so its own counts start again. */
    default void onNewKey(ObjectNode sc) {
    }

    /** After the settings were changed, before they are kept (Deepgram gives a new key to the mic too). */
    default void afterSave(ObjectNode conf, ObjectNode sc) {
    }

    /** Extra fields of the settings view. */
    default void viewExtra(ObjectNode v, ObjectNode sc) {
    }

    /** Before a check speaks its test line. */
    default void onCheck() {
    }

    /** The service reports its exact balance, read after a line and after a check. */
    default boolean readsBalance() {
        return false;
    }

    default void readBalance(String base, String key) {
    }

    /** This service's own meaning of an error, or null for the shared handling. */
    default AiError ownError(AiError e) {
        return null;
    }
}
