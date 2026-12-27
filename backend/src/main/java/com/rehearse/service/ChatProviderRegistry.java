package com.rehearse.service;

import com.rehearse.model.Provider;
import java.util.List;

/** The ways of talking to an AI, in the order they are asked; the first that serves a provider is used. */
public final class ChatProviderRegistry {

    private final List<ChatProvider> all;

    public ChatProviderRegistry(List<ChatProvider> all) {
        this.all = List.copyOf(all);
    }

    /** The class that talks to {@code p}. */
    public ChatProvider find(Provider p) {
        for (ChatProvider c : all) {
            if (c.serves(p)) {
                return c;
            }
        }
        throw new AiError("setup", "Unknown kind of AI provider.", 400);
    }
}
