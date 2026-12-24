package com.rehearse.ai;

import java.util.Map;

/**
 * One AI provider from the providers table (server.py's PROVIDERS,
 * docs/product/07-ai.md).
 *
 * @param kind        how the server talks to it: claude-code, anthropic, openai
 *                    (OpenAI-compatible), gemini, ollama
 * @param keyRequired without a key it cannot be ready (Ollama and Other work
 *                    without one)
 * @param models      the default fast, main and best models
 * @param free        yes, no, some, trial or depends (AI-33)
 * @param baseHint    an example address for an editable base, shown in the empty box, or null
 */
public record Provider(String id,
        String name,
        String kind,
        boolean needsKey,
        boolean keyRequired,
        String base,
        boolean editableBase,
        boolean vision,
        Map<String, String> models,
        String help,
        String free,
        String freeNote,
        String keyUrl,
        String baseHint) {

    /** The usual provider: no address hint. */
    public Provider(String id, String name, String kind, boolean needsKey, boolean keyRequired, String base,
            boolean editableBase, boolean vision, Map<String, String> models, String help, String free,
            String freeNote, String keyUrl) {
        this(id, name, kind, needsKey, keyRequired, base, editableBase, vision, models, help, free, freeNote, keyUrl, null);
    }

    /** Whether "Add another key" makes sense (AI-36): not for the Claude subscription and Ollama. */
    public boolean manyAccounts() {
        return !kind.equals("claude-code") && !kind.equals("ollama");
    }
}
