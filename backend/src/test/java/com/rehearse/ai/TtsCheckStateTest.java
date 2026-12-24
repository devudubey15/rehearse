package com.rehearse.ai;

import static org.junit.jupiter.api.Assertions.assertEquals;

import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.Json;
import org.junit.jupiter.api.Test;

class TtsCheckStateTest {
    static ObjectNode checked(String state, String engine) {
        ObjectNode sc = Json.MAPPER.createObjectNode();
        ObjectNode c = sc.putObject("checked");
        c.put("state", state);
        if (engine != null) {
            c.put("engine", engine);
        }
        return sc;
    }

    @Test
    void aFailedCheckWithAnOlderModelCountsAsNotChecked() {
        assertEquals("not_checked", Tts.checkState("sarvam", checked("failed", null)));
        assertEquals("not_checked", Tts.checkState("sarvam", checked("failed", "bulbul:v2")));
        assertEquals("failed", Tts.checkState("sarvam", checked("failed", Tts.SARVAM_MODEL)));
        assertEquals("bad_key", Tts.checkState("sarvam", checked("bad_key", null)));
        assertEquals("ok", Tts.checkState("google", checked("ok", null)));
        assertEquals("not_checked", Tts.checkState("google", Json.MAPPER.createObjectNode()));
    }
}
