package com.rehearse.storage;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.PosixFilePermissions;
import java.util.Map;

/**
 * Where everything lives on disk (docs/database/README.md, "Layout").
 *
 * <pre>
 * $XDG_DATA_HOME/rehearse/     root (mode 700)
 *   data/                      all user data
 *   backups/ trash/ tmp/ profile/ claude-code/
 *   server.json server.lock server.log
 * $XDG_CONFIG_HOME/rehearse/   config.json (mode 600)
 * </pre>
 */
public final class DataDir {

    private final Path root;
    private final Path configDir;

    public DataDir(Path root, Path configDir) {
        this.root = root;
        this.configDir = configDir;
    }

    /** The folders from XDG_DATA_HOME and XDG_CONFIG_HOME, or ~/.local/share and ~/.config when they are not set. */
    public static DataDir fromEnv(Map<String, String> env) {
        Path home = Path.of(System.getProperty("user.home"));
        String data = env.get("XDG_DATA_HOME");
        String conf = env.get("XDG_CONFIG_HOME");
        Path dataHome = data != null && !data.isBlank() ? Path.of(data) : home.resolve(".local/share");
        Path confHome = conf != null && !conf.isBlank() ? Path.of(conf) : home.resolve(".config");
        return new DataDir(dataHome.resolve("rehearse"), confHome.resolve("rehearse"));
    }

    public Path root() {
        return root;
    }

    public Path data() {
        return root.resolve("data");
    }

    public Path backups() {
        return root.resolve("backups");
    }

    public Path trash() {
        return root.resolve("trash");
    }

    public Path tmp() {
        return root.resolve("tmp");
    }

    public Path profile() {
        return root.resolve("profile");
    }

    public Path claudeCode() {
        return root.resolve("claude-code");
    }

    public Path serverJson() {
        return root.resolve("server.json");
    }

    public Path serverLock() {
        return root.resolve("server.lock");
    }

    public Path serverLog() {
        return root.resolve("server.log");
    }

    public Path configDir() {
        return configDir;
    }

    public Path configFile() {
        return configDir.resolve("config.json");
    }

    /** Creates the root, data, trash and tmp folders. The root gets mode 700: only the user can read the data. */
    public void create() throws IOException {
        Files.createDirectories(root);
        Files.setPosixFilePermissions(root, PosixFilePermissions.fromString("rwx------"));
        Files.createDirectories(data());
        Files.createDirectories(trash());
        Files.createDirectories(tmp());
    }
}
