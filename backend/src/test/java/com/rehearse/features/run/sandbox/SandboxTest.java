package com.rehearse.features.run.sandbox;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Files;
import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.assertEquals;

/** The sandbox's own helpers, without running bwrap. */
class SandboxTest {

    @TempDir
    Path tmp;

    @Test
    void linksOutOfTheJdkAreFound() throws Exception {
        Path jdk = Files.createDirectories(tmp.resolve("jdk/lib"));
        Path etc = Files.createDirectories(tmp.resolve("etc/java"));
        Files.writeString(etc.resolve("jvm.cfg"), "-server KNOWN\n");
        Files.createSymbolicLink(jdk.resolve("jvm.cfg"), etc.resolve("jvm.cfg"));
        Files.createSymbolicLink(jdk.resolve("self"), jdk.resolve("jvm.cfg"));
        Files.createSymbolicLink(jdk.resolve("gone"), tmp.resolve("missing"));
        assertEquals(java.util.Set.of(etc.resolve("jvm.cfg")), Sandbox.outsideLinks(tmp.resolve("jdk")));
    }
}
