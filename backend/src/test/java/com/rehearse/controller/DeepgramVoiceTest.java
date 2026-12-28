package com.rehearse.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.rehearse.app.Ai;
import com.rehearse.app.Api;
import com.rehearse.app.ApiTestBase;
import com.rehearse.app.AppContext;
import com.rehearse.common.env.Env;
import com.rehearse.provider.voice.FakeDeepgram;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

import java.net.URI;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.time.Duration;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** Deepgram's voice in Your voices (VOICE-13), with the mic's key, against a local fake Deepgram. */
class DeepgramVoiceTest extends ApiTestBase {

    static final String KEY = "fake-deepgram-key-0123456789";

    FakeDeepgram fake;

    @Override
    protected Api api(AppContext app) {
        try {
            fake = new FakeDeepgram();
        } catch (java.io.IOException e) {
            throw new IllegalStateException(e);
        }
        Env env = new Env(Map.of("REHEARSE_STT_BASE_DEEPGRAM", fake.base(), "REHEARSE_TTS_BASE_DEEPGRAM", fake.base()),
                tmp.resolve("home"));
        return new Api(app, new Ai(env, app.dirs.configFile(), 8000));
    }

    @AfterEach
    void stopFake() {
        fake.close();
    }

    JsonNode row() throws Exception {
        for (JsonNode s : get("/api/tts/config").json().path("services")) {
            if (s.path("id").asText().equals("deepgram")) {
                return s;
            }
        }
        throw new AssertionError("no deepgram row");
    }

    HttpResponse<byte[]> speak(String body) throws Exception {
        HttpRequest r = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + server.port() + "/api/tts"))
                .header("X-MI-Token", server.token()).timeout(Duration.ofSeconds(20))
                .POST(HttpRequest.BodyPublishers.ofString(body)).build();
        return http.send(r, HttpResponse.BodyHandlers.ofByteArray());
    }

    @Test
    void theMicsKeySpeaksTooButOnlyOnceMovedAboveTheBrowserVoice() throws Exception {
        assertFalse(row().path("hasKey").asBoolean());
        List<String> order = Json2.list(get("/api/tts/config").json().path("order"));
        assertTrue(order.indexOf("deepgram") > order.indexOf("browser"),
                "a new service starts below the browser voice: " + order);

        assertEquals(200, post("/api/stt/config", Map.of("key", KEY)).status());
        JsonNode r = row();
        assertTrue(r.path("hasKey").asBoolean(), "one key for the mic and the voice");
        assertEquals("aura-2-pandora-en", r.path("voice").asText());
        assertTrue(r.path("usage").path("free").isNull(), "no free amount is claimed");
        assertTrue(get("/api/tts/config").json().path("selected").isNull(),
                "below the browser voice it does not speak");

        HttpResponse<byte[]> a = speak("{\"text\":\"Tell me about yourself.\",\"service\":\"deepgram\",\"rate\":1.2}");
        assertEquals(200, a.statusCode());
        assertEquals("audio/mpeg", a.headers().firstValue("Content-Type").orElse(""));
        FakeDeepgram.Seen s = fake.last("/v1/speak");
        assertTrue(s.path().contains("model=aura-2-pandora-en") && s.path().contains("encoding=mp3")
                && s.path().contains("speed=1.2"), s.path());
        assertEquals("Token " + KEY, s.headers().get("authorization"));
        assertTrue(fake.spoken.get(0).contains("Tell me about yourself."));
        assertEquals(23, row().path("usage").path("chars").asLong(), "the characters are counted");
    }

    @Test
    void theVoicesCharactersCountIntoTheOneSharedCredit() throws Exception {
        post("/api/stt/config", Map.of("key", KEY));
        assertEquals(200, speak("{\"text\":\"Tell me about yourself.\",\"service\":\"deepgram\"}").statusCode());
        JsonNode u = micDeepgram().path("usage");
        assertEquals(23, u.path("voiceChars").asInt(), "the voice's characters show under Your mic too");
        assertEquals(0.030, u.path("voiceUsdPer1000").asDouble(), 1e-9);
        assertEquals(23, row().path("usage").path("spent").asInt());
        post("/api/stt/config", Map.of("key", KEY + "-new"));
        assertEquals(0,
                micDeepgram().path("usage").path("voiceChars").asInt(),
                "a new key starts a new credit");
    }

    @Test
    void theVoiceListIsEnglishWithAccentsBritishFirst() throws Exception {
        post("/api/stt/config", Map.of("key", KEY));
        JsonNode v = get("/api/tts/voices?service=deepgram").json().path("voices");
        assertEquals(41, v.size());
        assertEquals("aura-2-pandora-en", v.path(0).path("id").asText());
        assertEquals("en-GB", v.path(0).path("lang").asText());
        for (JsonNode x : v) {
            assertNotEquals("en-IN", x.path("lang").asText());
        }
        assertEquals(400, post("/api/tts/config", Map.of("service", "deepgram", "voice", "bad voice!")).status());
    }

    @Test
    void aKeySavedInYourVoicesIsTheMicsKeyAndNeverKeptUnderTts() throws Exception {
        assertEquals(200, post("/api/tts/config", Map.of("service", "deepgram", "key", KEY)).status());
        JsonNode mic = micDeepgram();
        assertTrue(mic.path("hasKey").asBoolean());
        String conf = Files.readString(app.dirs.configFile());
        JsonNode saved = com.rehearse.common.json.Json.MAPPER.readTree(conf);
        assertEquals(KEY, saved.path("stt").path("services").path("deepgram").path("key").asText());
        assertFalse(saved.path("tts").path("services").path("deepgram").has("key"));
        assertFalse(get("/api/tts/config").text().contains(KEY), "the key never goes back to the page");
    }

    @Test
    void aHindiLineGoesToTheNextVoiceAndNoCreditStopsBoth() throws Exception {
        post("/api/stt/config", Map.of("key", KEY));
        assertEquals(400, speak("{\"text\":\"Namaste.\",\"lang\":\"hi-IN\",\"service\":\"deepgram\"}").statusCode());
        assertTrue(fake.spoken.isEmpty(), "Deepgram is not asked for a Hindi line");

        fake.speakStatus = 402;
        assertEquals(429, speak("{\"text\":\"Hello.\",\"service\":\"deepgram\"}").statusCode());
        assertTrue(micDeepgram().path("usage").path("creditGone").asBoolean(),
                "the mic stops asking too");
        assertTrue(row().path("usage").path("creditGone").asBoolean(), "the voice row says the credit is used up");
        assertEquals("credit_gone", post("/api/stt/streams", Map.of("lang", "en-IN")).code(),
                "the mic does not ask Deepgram either");
    }

    @Test
    void aWrongKeyIsMarkedAndTheCheckSpeaksHello() throws Exception {
        post("/api/stt/config", Map.of("key", KEY));
        assertEquals("ok", post("/api/tts/check/deepgram", "{}").json().path("state").asText());
        assertEquals("ok", row().path("check").asText());
        fake.speakStatus = 401;
        assertEquals("bad_key", post("/api/tts/check/deepgram", "{}").json().path("state").asText());
        assertEquals("bad_key", row().path("check").asText());
        post("/api/stt/config", Map.of("key", KEY + "-new"));
        assertEquals("not_checked", row().path("check").asText(), "a new key is not checked yet");
    }

    /** Small helper: a JSON array of strings as a list. */
    static final class Json2 {
        static List<String> list(JsonNode a) {
            List<String> out = new java.util.ArrayList<>();
            a.forEach(n -> out.add(n.asText()));
            return out;
        }
    }

    /** Deepgram's row under Your mic (the mic on local system is listed first). */
    JsonNode micDeepgram() throws Exception {
        for (JsonNode s : get("/api/stt/config").json().path("services")) {
            if (s.path("id").asText().equals("deepgram")) {
                return s;
            }
        }
        throw new AssertionError("no deepgram row");
    }
}
