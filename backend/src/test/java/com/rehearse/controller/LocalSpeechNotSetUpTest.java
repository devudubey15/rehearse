package com.rehearse.controller;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;

import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.util.Map;

import org.junit.jupiter.api.Test;

/** Without the setup nothing moves, and the rows say what to run. */
class LocalSpeechNotSetUpTest extends LocalSpeechTest {
    LocalSpeechNotSetUpTest() {
        setUp = false;
    }

    @Override
    @Test
    void onceSetUpTheVoiceAndTheMicOnThisLaptopComeFirstOnce() throws Exception {
        JsonNode voice = get("/api/tts/config").json();
        assertEquals("browser", voice.path("order").get(0).asText());
        JsonNode local = service(voice, "local");
        assertEquals("not_set_up", local.path("check").asText());
        assertTrue(local.path("setupCommand").asText().endsWith("speech/setup.sh"));
        JsonNode mic = get("/api/stt/config").json();
        assertEquals("chrome", mic.path("use").asText());
        assertEquals("not_set_up", service(mic, "local").path("check").asText());
        assertEquals(400, post("/api/stt/config", j("{use:'local'}")).status());
        assertFalse(Files.exists(app.dirs.configFile())
                && Files.readString(app.dirs.configFile()).contains("\"placed\""));
    }

    @Override
    @Test
    void theVoiceSpeaksEnglishLinesAndPassesHindiOn() throws Exception {
        HttpResponse<byte[]> r = tts(Map.of("text", "Hello.", "lang", "en-IN", "service", "local"));
        assertEquals(400, r.statusCode());
    }

    @Override
    @Test
    void theMicWritesEachPieceAsAFinalLine() throws Exception {
        // the mic stays on Chrome: there is no stream to open for "local"
        assertEquals("chrome", get("/api/stt/config").json().path("use").asText());
    }

    @Override
    @Test
    void theMicListensInEnglishOnly() throws Exception {
        // not set up, so the mic stays on Chrome and a stream is not opened for "local"
        assertEquals(400, post("/api/stt/streams", j("{lang:'en-IN'}")).status());
    }

    @Override
    @Test
    void theSecondListenGivesTheWordsOfARecording() throws Exception {
        // not set up: the second listen of ENG-07 answers "setup", so the page shows no section
        Reply r = post("/api/speech/listen", j("{scorecard:'sc7', n:2}"));
        assertEquals(400, r.status());
        assertEquals("setup", r.json().path("code").asText());
    }
}
