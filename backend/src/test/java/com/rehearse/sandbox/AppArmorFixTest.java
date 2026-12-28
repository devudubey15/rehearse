package com.rehearse.sandbox;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;

class AppArmorFixTest {
    @Test
    void onlyWhenAppArmorRestrictsSandboxes() {
        assertNull(Sandbox.appArmorFix("0", Path.of("/usr/bin/bwrap")));
        assertNull(Sandbox.appArmorFix(null, Path.of("/usr/bin/bwrap")));
        assertNull(Sandbox.appArmorFix("1", null));
        assertNull(Sandbox.appArmorFix("1", Path.of("/opt/my bwrap")),
                "a path that needs quoting is never put in a command");
    }

    @Test
    void theCommandWritesUbuntusSmallProfile() throws Exception {
        String cmd = Sandbox.appArmorFix("1", Path.of("/no/such/bwrap"));
        assertTrue(cmd.startsWith("printf '"));
        assertTrue(cmd.endsWith(
                "| sudo tee /etc/apparmor.d/bwrap >/dev/null && sudo apparmor_parser -r /etc/apparmor.d/bwrap"));
        // run only the printf part, to see the file it writes
        String printf = cmd.substring(0, cmd.indexOf(" | sudo"));
        Process p = new ProcessBuilder("bash", "-c", printf).redirectErrorStream(true).start();
        String out = new String(p.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
        assertEquals(0, p.waitFor());
        assertEquals("abi <abi/4.0>,\ninclude <tunables/global>\n\nprofile bwrap /no/such/bwrap flags=(unconfined) {\n"
                + "  userns,\n  include if exists <local/bwrap>\n}\n", out);
    }
}
