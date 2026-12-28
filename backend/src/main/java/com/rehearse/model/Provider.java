package com.rehearse.model;

import java.util.Map;

/**
 * One AI provider from the providers table (model/Providers, docs/product/07-ai.md).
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
}
