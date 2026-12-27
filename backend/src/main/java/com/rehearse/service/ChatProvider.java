package com.rehearse.service;

import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.model.ChatRequest;
import com.rehearse.model.Provider;

import java.util.List;

/**
 * One way of talking to an AI (docs/api/07-chat.md, "How each provider is called"): the Claude Code app, the Claude
 * API, the OpenAI-compatible ones, Ollama, Gemini. {@link ChatService} and {@link Models} keep the app's rules and
 * know only this interface; each provider class in {@code provider/} holds its own request and reply format.
 */
public interface ChatProvider {

    /** The providers table's "kind" this class talks to, such as "openai". */
    String kind();

    /** Whether this class talks to {@code p}: by default every provider of its kind. */
    default boolean serves(Provider p) {
        return p.kind().equals(kind());
    }

    /**
     * Sends the prompt and writes the reply's text to {@code out} as the pieces arrive. Notes the provider's own
     * token count in the {@link Call}. Throws {@link AiError} on failure.
     */
    void chat(ChatRequest req, Call call, ChatOut out);

    /**
     * Fills the model ids the provider offers, and in {@code info} what is known of each: {context, vision, free}.
     * {@code base} is the address in use and {@code key} the saved key or null.
     */
    void models(Provider p, String base, String key, List<String> ids, ObjectNode info);

    // ---------- setup rules (AI-10, AI-12, AI-20, AI-36); the defaults fit most AIs ----------

    /** The program this AI needs that is not on this computer ("cli_missing"), or null. */
    default String missingTool() {
        return null;
    }

    /** False when the AI needs no key, address or model in the settings (the Claude Code app). */
    default boolean needsSettings() {
        return true;
    }

    /** True when the AI can be used without a saved key because the user signed in another way. */
    default boolean signedIn() {
        return false;
    }

    /** What is wrong with this address, in the user's words, or null when the AI can use it. */
    default String badBase(String base) {
        return null;
    }

    /** Whether one AI may have several accounts, each with its own key (AI-36). */
    default boolean manyAccounts() {
        return true;
    }

    /** Whether the AI goes at the end of the backup list (Ollama: the last resort, AI-20). */
    default boolean lastResort() {
        return false;
    }

    /** Whether {@link #readLimits} asks the AI for what is left of its limits (AI-32). */
    default boolean readsLimits() {
        return false;
    }

    /** Asks the AI for what is left of its limits, as Limits.reported gives them, or null. Throws AiError. */
    default ObjectNode readLimits(String base, String key, long now) {
        return null;
    }
}
