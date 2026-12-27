package com.rehearse.repository;

import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.storage.Store;

import java.io.IOException;

/** The AI usage counts (AI-32, AI-41): ai-usage/&lt;account&gt;.json, one file per AI account. */
public final class UsageRepository {

    private final Store store;

    public UsageRepository(Store store) {
        this.store = store;
    }

    static String file(String account) {
        return "ai-usage/" + account + ".json";
    }

    /** The saved counts of one account, or null. */
    public ObjectNode read(String account) {
        return store.read(file(account));
    }

    /** Saves one account's counts. Call inside {@link #writeVoid}. */
    public void put(String account, ObjectNode doc) throws IOException {
        store.put(file(account), doc);
    }

    /** One unit of work on the data folder (Store.writeVoid). */
    public void writeVoid(Store.IoWorkVoid work) {
        store.writeVoid(work);
    }
}
