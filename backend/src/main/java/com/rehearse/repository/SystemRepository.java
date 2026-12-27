package com.rehearse.repository;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.json.Json;
import com.rehearse.storage.DataDir;
import com.rehearse.storage.Migration;
import com.rehearse.storage.Store;
import com.rehearse.storage.WriterGate;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.function.Supplier;

import static com.rehearse.storage.DataLayout.SETTINGS;

/**
 * The data folder as a whole (docs/api/12-system.md): its version and state, the one writing window,
 * Undo from the trash, the app's own folders, and two small files: settings.json (the interview
 * settings) and app-state.json (the app's small memories).
 */
public final class SystemRepository {

    static final String APP_STATE = "app-state.json";

    /** The data migration at start-up, as the status shows it. */
    public record MigrationInfo(String state, Integer from, String backup, String message) {
    }

    private final Store store;
    private final DataDir dirs;
    private final WriterGate gate;
    private final Supplier<Migration.Result> migration;

    public SystemRepository(Store store, DataDir dirs, WriterGate gate, Supplier<Migration.Result> migration) {
        this.store = store;
        this.dirs = dirs;
        this.gate = gate;
        this.migration = migration;
    }

    // ---------- the data folder ----------

    public int dataVersion() {
        return Store.DATA_VERSION;
    }

    public Path dataDir() {
        return dirs.data();
    }

    public boolean readOnly() {
        return store.readOnly();
    }

    public String readOnlyMessage() {
        return store.readOnlyMessage();
    }

    /** The migration at start-up, or null when none ran. */
    public MigrationInfo migration() {
        Migration.Result m = migration.get();
        return m == null ? null : new MigrationInfo(m.state(), m.from(), m.backup(), m.message());
    }

    /** One of the app's own folders by name, or null for another name. */
    public Path folder(String which) {
        return switch (which) {
            case "data" -> dirs.data();
            case "config" -> dirs.configDir();
            case "logs" -> dirs.root();
            case "profile" -> dirs.profile();
            case "backups" -> dirs.backups();
            default -> null;
        };
    }

    // ---------- the writing window (REL-08) ----------

    public boolean isWriter(String window) {
        return gate.isWriter(window);
    }

    public boolean claim(String window, boolean takeOver) {
        return gate.claim(window, takeOver);
    }

    // ---------- Undo (REL-06) ----------

    /** What an Undo id would bring back (its manifest), or null. */
    public ObjectNode undoManifest(String undoId) {
        Path mf = dirs.trash().resolve(undoId).resolve("manifest.json");
        try {
            JsonNode n = Json.MAPPER.readTree(Files.readAllBytes(mf));
            return n instanceof ObjectNode o ? o : null;
        } catch (IOException e) {
            return null;
        }
    }

    /** Brings the item back from the trash; returns its manifest. Inside write. */
    public ObjectNode undo(String undoId) {
        return store.undo(undoId);
    }

    // ---------- settings and app state ----------

    public ObjectNode settings() {
        return store.read(SETTINGS);
    }

    public ObjectNode appState() {
        return store.read(APP_STATE);
    }

    public <T> T write(Store.IoWork<T> work) {
        return store.write(work);
    }

    public void writeVoid(Store.IoWorkVoid work) {
        store.writeVoid(work);
    }

    public void putSettings(ObjectNode settings) throws IOException {
        store.put(SETTINGS, settings);
    }

    public void putAppState(ObjectNode state) throws IOException {
        store.put(APP_STATE, state);
    }
}
