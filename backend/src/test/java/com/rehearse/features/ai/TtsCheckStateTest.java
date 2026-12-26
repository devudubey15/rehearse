package com.rehearse.features.ai;

import com.rehearse.features.voice.VoiceService;
import com.rehearse.features.voice.provider.SarvamTts;

import static org.junit.jupiter.api.Assertions.assertEquals;

import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.json.Json;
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
        assertEquals("not_checked", VoiceService.checkState(SarvamTts.MODEL, checked("failed", null)));
        assertEquals("not_checked", VoiceService.checkState(SarvamTts.MODEL, checked("failed", "bulbul:v2")));
        assertEquals("failed", VoiceService.checkState(SarvamTts.MODEL, checked("failed", SarvamTts.MODEL)));
        assertEquals("bad_key", VoiceService.checkState(SarvamTts.MODEL, checked("bad_key", null)));
        assertEquals("ok", VoiceService.checkState("google", checked("ok", null)));
        assertEquals("not_checked", VoiceService.checkState("google", Json.MAPPER.createObjectNode()));
    }
}
