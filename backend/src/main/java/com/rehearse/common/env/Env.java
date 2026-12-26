package com.rehearse.common.env;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;

/**
 * The environment the server runs in: its environment variables and the home folder. Passed around
 * (instead of reading System.getenv everywhere) so tests can use a fake PATH and a fake home.
 */
public record Env(Map<String, String> vars, Path home) {

    public static Env system() {
        return new Env(System.getenv(), Path.of(System.getProperty("user.home")));
    }

    public String get(String name) {
        return vars.get(name);
    }

    /** Finds a program on PATH, like the shell's "which". Only looks; never runs it. Null when missing. */
    public Path which(String name) {
        String path = vars.getOrDefault("PATH", "");
        for (String dir : path.split(":")) {
            if (dir.isEmpty()) {
                continue;
            }
            Path p = Path.of(dir).resolve(name);
            if (Files.isRegularFile(p) && Files.isExecutable(p)) {
                return p;
            }
        }
        return null;
    }

    /** The Claude Code CLI: on PATH, or where its installer puts it (as server.py looks). Never run here. */
    public Path claudeBin() {
        Path found = which("claude");
        if (found != null) {
            return found;
        }
        for (Path p : new Path[] {home.resolve(".local/bin/claude"), home.resolve(".claude/local/claude")}) {
            if (Files.isRegularFile(p) && Files.isExecutable(p)) {
                return p;
            }
        }
        return null;
    }
}
