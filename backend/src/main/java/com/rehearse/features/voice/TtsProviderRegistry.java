package com.rehearse.features.voice;

import com.rehearse.common.error.ApiException;

import java.util.List;

/** Every voice service, in the order the settings list them, found by id. */
public final class TtsProviderRegistry {

    private final List<TtsProvider> all;

    public TtsProviderRegistry(List<TtsProvider> all) {
        this.all = List.copyOf(all);
    }

    public List<TtsProvider> all() {
        return all;
    }

    /** The service with this id, or null. */
    public TtsProvider find(String id) {
        for (TtsProvider p : all) {
            if (p.id().equals(id)) {
                return p;
            }
        }
        return null;
    }

    /** The service with this id, or 400. */
    public TtsProvider known(String id) {
        TtsProvider p = find(id);
        if (p == null) {
            throw ApiException.badRequest("Unknown voice service.");
        }
        return p;
    }
}
