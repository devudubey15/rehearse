package com.rehearse.repository;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.error.ApiException;
import com.rehearse.common.io.SafeFiles;
import com.rehearse.common.json.Json;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.NoSuchFileException;
import java.nio.file.Path;
import java.nio.file.attribute.PosixFilePermissions;

/**
 * ~/.config/rehearse/config.json (mode 600, folder mode 700, SEC-05): the AI, voice and mic settings with their keys.
 * Apart from the data folder, so a backup of the data never holds a key.
 *
 * Whoever changes it reads, edits and writes inside {@code synchronized (configFile)}, so the AI, voice and mic
 * settings never write over each other's change.
 */
public final class ConfigFile {

    private final Path file;

    public ConfigFile(Path file) {
        this.file = file;
    }

    /** The saved settings, or {} when there are none or the file is damaged. */
    public synchronized ObjectNode read() {
        try {
            JsonNode n = Json.MAPPER.readTree(Files.readAllBytes(file));
            return n instanceof ObjectNode o ? o : Json.MAPPER.createObjectNode();
        } catch (NoSuchFileException e) {
            return Json.MAPPER.createObjectNode();
        } catch (IOException e) {
            return Json.MAPPER.createObjectNode();
        }
    }

    public synchronized void write(ObjectNode conf) {
        ObjectNode out = Json.MAPPER.createObjectNode();
        out.put("v", 1);
        conf.properties().forEach(e -> {
            if (!e.getKey().equals("v")) {
                out.set(e.getKey(), e.getValue());
            }
        });
        try {
            Path dir = file.getParent();
            Files.createDirectories(dir);
            Files.setPosixFilePermissions(dir, PosixFilePermissions.fromString("rwx------"));
            SafeFiles.write(file, Json.MAPPER.writerWithDefaultPrettyPrinter().writeValueAsBytes(out), true);
            Files.setPosixFilePermissions(file, PosixFilePermissions.fromString("rw-------"));
        } catch (IOException e) {
            throw ApiException.saveFailed();
        }
    }
}
