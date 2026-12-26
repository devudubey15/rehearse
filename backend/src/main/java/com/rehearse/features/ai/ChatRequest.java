package com.rehearse.features.ai;

import java.util.List;

/**
 * One checked POST /api/chat request (docs/api/07-chat.md): which provider and model, how hard to
 * think, the prompt and any page images. Built by {@link ChatService#prepare}, so every field is valid.
 *
 * @param tier   quick, default or complex
 * @param model  the model for this tier (fast, main or best)
 * @param effort low, medium or high, from the tier
 * @param parts  the prompt in parts; {@link #prompt()} joins them
 */
public record ChatRequest(Provider provider, String account, String tier, String model, String effort,
        List<Part> parts, List<Image> images, String key, String base) {

    /** A piece of the prompt. Stable parts are the same on every turn, so a provider may cache them (AI-27). */
    public record Part(String text, boolean stable) {
    }

    /** A page image: "image/jpeg", "image/png" or "image/webp", and its base64 data. */
    public record Image(String mediaType, String base64) {
    }

    /** The whole prompt as one text. */
    public String prompt() {
        StringBuilder sb = new StringBuilder();
        for (Part p : parts) {
            sb.append(p.text());
        }
        return sb.toString();
    }

    /** Never print the key: this replaces the record's default toString, which would show every field. */
    @Override
    public String toString() {
        return "ChatRequest[" + account + ", " + tier + ", " + model + "]";
    }
}
