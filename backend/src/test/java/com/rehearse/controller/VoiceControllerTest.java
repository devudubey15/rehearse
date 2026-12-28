package com.rehearse.controller;

import com.rehearse.app.Api;
import com.rehearse.app.ApiTestBase;
import com.rehearse.app.AppContext;

import com.fasterxml.jackson.databind.JsonNode;
import com.rehearse.common.env.Env;
import com.rehearse.app.Ai;
import com.rehearse.provider.ai.FakeProvider;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

import java.net.URI;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.attribute.PosixFilePermission;
import java.time.Duration;
import java.util.Base64;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** The voice service endpoints against a pretend service on 127.0.0.1 (never a real one). */
class VoiceControllerTest extends ApiTestBase {

    FakeProvider fake;

    @Override
    protected Api api(AppContext app) {
        try {
            fake = new FakeProvider();
        } catch (java.io.IOException e) {
            throw new IllegalStateException(e);
        }
        Env env = new Env(Map.of("REHEARSE_TTS_BASE_GOOGLE", fake.base(), "REHEARSE_TTS_BASE_AZURE", fake.base(),
                "REHEARSE_TTS_BASE_SARVAM", fake.base()), tmp.resolve("home"));
        return new Api(app, new Ai(env, app.dirs.configFile(), 8000));
    }

    @AfterEach
    void stopFake() {
        fake.close();
    }

    HttpResponse<byte[]> speak(String loose) throws Exception {
        HttpRequest r = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + server.port() + "/api/tts"))
                .header("X-MI-Token", server.token()).timeout(Duration.ofSeconds(20))
                .POST(HttpRequest.BodyPublishers.ofString(j(loose).toString())).build();
        return http.send(r, HttpResponse.BodyHandlers.ofByteArray());
    }

    static JsonNode service(JsonNode config, String id) {
        for (JsonNode s : config.path("services")) {
            if (s.path("id").asText().equals(id)) {
                return s;
            }
        }
        return null;
    }

    @Test
    void settingsAreSavedWithoutEverShowingTheKey() throws Exception {
        JsonNode first = get("/api/tts/config").json();
        assertEquals(12, first.path("services").size(),
                "Rehearse voice (VOICE-15), Google, Azure, Sarvam AI, Deepgram (VOICE-13), Cartesia, ElevenLabs, "
                + "Smallest.ai, Speechmatics, Gemini, Gnani and Vartaloop (VOICE-14)");
        assertTrue(first.path("selected").isNull());
        assertFalse(service(first, "google").path("hasKey").asBoolean());

        assertEquals(200, post("/api/tts/config", j("{service:'google', key:'SECRET-KEY-1', select:true}")).status());
        Reply r = get("/api/tts/config");
        assertEquals("google", r.json().path("selected").asText());
        assertTrue(service(r.json(), "google").path("ready").asBoolean());
        assertEquals("en-IN-Neural2-A", service(r.json(), "google").path("voice").asText());
        assertFalse(r.text().contains("SECRET-KEY-1"));

        // An empty key keeps the saved one; a voice can change on its own.
        post("/api/tts/config", j("{service:'google', key:'', voice:'en-IN-Neural2-B'}"));
        assertTrue(service(get("/api/tts/config").json(), "google").path("hasKey").asBoolean());
        assertEquals("en-IN-Neural2-B", service(get("/api/tts/config").json(), "google").path("voice").asText());

        // The key sits in config.json, mode 600, next to the AI keys.
        var conf = app.dirs.configFile();
        assertTrue(Files.readString(conf).contains("SECRET-KEY-1"));
        assertEquals(java.util.Set.of(PosixFilePermission.OWNER_READ, PosixFilePermission.OWNER_WRITE),
                Files.getPosixFilePermissions(conf));

        post("/api/tts/config", j("{service:'google', select:false}"));
        assertTrue(get("/api/tts/config").json().path("selected").isNull());
    }

    @Test
    void badSettingsAre400() throws Exception {
        assertEquals(400, post("/api/tts/config", j("{service:'nope', key:'x'}")).status());
        assertEquals(400, post("/api/tts/config", j("{service:'azure', key:'k', select:true}")).status()); // no region
        assertEquals(400, post("/api/tts/config", j("{service:'azure', key:'k', region:'a/b'}")).status());
        assertEquals(400, post("/api/tts/config", j("{service:'sarvam', select:true}")).status()); // no key
        assertEquals(400, post("/api/tts/config", j("{service:'google', key:'k', voice:'a b;c'}")).status());
    }

    @Test
    void googleAudioComesBackAsMp3() throws Exception {
        String audio = Base64.getEncoder().encodeToString("MP3DATA".getBytes(StandardCharsets.UTF_8));
        fake.ok("/v1/text:synthesize", "{\"audioContent\":\"" + audio + "\"}");
        post("/api/tts/config", j("{service:'google', key:'g-key', select:true}"));
        HttpResponse<byte[]> r = speak("{text:'Can you explain polymorphism?', lang:'en-IN', rate:2.5}");
        assertEquals(200, r.statusCode());
        assertEquals("audio/mpeg", r.headers().firstValue("Content-Type").orElse(null));
        assertEquals("MP3DATA", new String(r.body(), StandardCharsets.UTF_8));
        FakeProvider.Seen seen = fake.last();
        assertEquals("g-key", seen.header("x-goog-api-key"));
        assertEquals("en-IN", seen.json().path("voice").path("languageCode").asText());
        assertEquals("en-IN-Neural2-A", seen.json().path("voice").path("name").asText());
        assertEquals(1.3, seen.json().path("audioConfig").path("speakingRate").asDouble(), 0.0001); // clamped
    }

    @Test
    void theMonthIsCountedAndStopsBeforeTheFreeAmount() throws Exception {
        String audio = Base64.getEncoder().encodeToString("MP3".getBytes(StandardCharsets.UTF_8));
        fake.ok("/v1/text:synthesize", "{\"audioContent\":\"" + audio + "\"}");
        post("/api/tts/config", j("{service:'google', key:'g-key', voice:'en-IN-Wavenet-A', select:true}"));
        assertEquals(200, speak("{text:'Hello there.'}").statusCode());
        JsonNode u = service(get("/api/tts/config").json(), "google").path("usage");
        assertEquals("wavenet", u.path("type").asText());
        assertEquals(12, u.path("chars").asLong(), "VOICE-07: every character, spaces too");
        assertEquals(4_000_000, u.path("free").asLong());
        assertEquals(3_600_000, u.path("stopAt").asLong());

        // near 90%: the line is not sent, and the page hears free_limit with the next month
        var conf = app.dirs.configFile();
        String month = u.path("month").asText();
        com.fasterxml.jackson.databind.node.ObjectNode c = (
                com.fasterxml.jackson.databind.node.ObjectNode) com.rehearse.common.json.Json.MAPPER.readTree(
                Files.readString(conf));
        ((com.fasterxml.jackson.databind.node.ObjectNode) c.path("tts").path("used").path("google")).putObject(month)
                .put("wavenet", 3_599_995L);
        Files.writeString(conf, com.rehearse.common.json.Json.MAPPER.writeValueAsString(c));
        int before = fake.seen.size();
        Reply r = post("/api/tts", j("{text:'Hello there.'}"));
        assertEquals(429, r.status());
        assertEquals("rate_limited", r.code());
        assertEquals("free_limit", r.json().path("reason").asText());
        assertTrue(r.json().path("retryAt").asLong() > System.currentTimeMillis());
        assertEquals(before, fake.seen.size(), "nothing went to Google");

        // another type has its own count; a type with no free amount never speaks
        post("/api/tts/config", j("{service:'google', voice:'en-IN-Neural2-A'}"));
        assertEquals(200, speak("{text:'Hi.'}").statusCode());
        post("/api/tts/config", j("{service:'google', voice:'en-IN-Gemini-Kore'}"));
        assertEquals("free_limit", post("/api/tts", j("{text:'Hi.'}")).json().path("reason").asText());
    }

    @Test
    void azureSendsSsmlAndGetsAudioBytes() throws Exception {
        fake.ok("/cognitiveservices/v1", "AUDIOBYTES");
        post("/api/tts/config", j("{service:'azure', key:'a-key', region:'centralindia', select:true}"));
        HttpResponse<byte[]> r = speak("{text:'Tom & Jerry <b>', rate:0.9}");
        assertEquals(200, r.statusCode());
        assertEquals("AUDIOBYTES", new String(r.body(), StandardCharsets.UTF_8));
        FakeProvider.Seen seen = fake.last();
        assertEquals("a-key", seen.header("ocp-apim-subscription-key"));
        assertTrue(seen.body().contains("Tom &amp; Jerry &lt;b&gt;"));
        assertTrue(seen.body().contains("en-IN-NeerjaNeural"));
        assertTrue(seen.body().contains("rate='-10%'"));
    }

    @Test
    void sarvamGivesWav() throws Exception {
        String audio = Base64.getEncoder().encodeToString("WAVDATA".getBytes(StandardCharsets.UTF_8));
        fake.ok("/text-to-speech", "{\"audios\":[\"" + audio + "\"]}");
        post("/api/tts/config", j("{service:'sarvam', key:'s-key', select:true}"));
        HttpResponse<byte[]> r = speak("{text:'Hello', lang:'hi-IN'}");
        assertEquals("audio/wav", r.headers().firstValue("Content-Type").orElse(null));
        assertEquals("WAVDATA", new String(r.body(), StandardCharsets.UTF_8));
        assertEquals("s-key", fake.last().header("api-subscription-key"));
        assertEquals("hi-IN", fake.last().json().path("language_code").asText());
        assertEquals("bulbul:v3", fake.last().json().path("model").asText());
        assertEquals("shubh", fake.last().json().path("speaker").asText());
    }

    @Test
    void sarvamCountsItsOneTimeCreditAndStopsWhenItIsGone() throws Exception {
        String audio = Base64.getEncoder().encodeToString("WAVDATA".getBytes(StandardCharsets.UTF_8));
        fake.ok("/text-to-speech", "{\"audios\":[\"" + audio + "\"]}");
        fake.reply("/text-to-speech", 402, Map.of(), "{\"error\":{\"message\":\"Insufficient credits\"}}");
        fake.ok("/text-to-speech", "{\"audios\":[\"" + audio + "\"]}");
        post("/api/tts/config", j("{service:'sarvam', key:'s-key', select:true}"));
        assertEquals(200, speak("{text:'Hello'}").statusCode());
        JsonNode u = service(get("/api/tts/config").json(), "sarvam").path("usage");
        assertEquals("once", u.path("period").asText(), "₹100 once, not every month");
        assertEquals(5, u.path("chars").asLong());
        assertEquals(33_333, u.path("free").asLong());
        assertEquals(29_999, u.path("stopAt").asLong());
        assertEquals(100, u.path("creditInr").asLong());
        assertFalse(u.path("creditGone").asBoolean());

        // 402: the credit is empty; Sarvam is not asked again until Check
        assertNotEquals(200, speak("{text:'Hello'}").statusCode());
        assertTrue(service(get("/api/tts/config").json(), "sarvam").path("usage").path("creditGone").asBoolean());
        int asked = fake.seen.size();
        speak("{text:'Hello'}");
        assertEquals(asked, fake.seen.size(), "a used-up credit is not asked again");

        // Check tries again (the user may have added credit)
        assertEquals("ok", post("/api/tts/check/sarvam", j("{}")).json().path("state").asText());
        u = service(get("/api/tts/config").json(), "sarvam").path("usage");
        assertFalse(u.path("creditGone").asBoolean());
        assertEquals(11, u.path("chars").asLong(), "5 + the check's 6");

        // another account's key starts from zero
        post("/api/tts/config", j("{service:'sarvam', key:'s-key-2'}"));
        assertEquals(0, service(get("/api/tts/config").json(), "sarvam").path("usage").path("chars").asLong());
        // Google keeps a monthly free amount
        assertEquals("month", service(get("/api/tts/config").json(), "google").path("usage").path("period").asText());
    }

    @Test
    void aSarvamVoiceFromTheOldModelFallsBackToTheDefault() throws Exception {
        String audio = Base64.getEncoder().encodeToString("WAVDATA".getBytes(StandardCharsets.UTF_8));
        fake.ok("/text-to-speech", "{\"audios\":[\"" + audio + "\"]}");
        post("/api/tts/config", j("{service:'sarvam', key:'s-key', voice:'karun', select:true}"));
        assertEquals("shubh", service(get("/api/tts/config").json(), "sarvam").path("voice").asText());
        assertEquals(200, speak("{text:'Hello'}").statusCode());
        assertEquals("shubh", fake.last().json().path("speaker").asText());
        post("/api/tts/config", j("{service:'sarvam', voice:'ishita'}"));
        assertEquals(200, speak("{text:'Hello'}").statusCode());
        assertEquals("ishita", fake.last().json().path("speaker").asText());
    }

    @Test
    void speakErrorsFollowTheDocs() throws Exception {
        Reply none = post("/api/tts", j("{text:'Hi'}"));
        assertEquals(400, none.status());
        assertEquals("setup", none.code());

        post("/api/tts/config", j("{service:'google', key:'k', select:true}"));
        assertEquals(400, post("/api/tts", j("{text:''}")).status());
        assertEquals(400, post("/api/tts", j("{text:'" + "a".repeat(1001) + "'}")).status());
        assertEquals(400, post("/api/tts", j("{text:'Hi', lang:'fr-FR'}")).status());

        // The pretend service answers in this order: 403, 429, 500.
        fake.reply("/v1/text:synthesize", 403, Map.of(), "{\"error\":{\"message\":\"API key not valid\"}}");
        fake.reply("/v1/text:synthesize", 429, Map.of(), "{\"error\":{\"message\":\"quota\"}}");
        fake.reply("/v1/text:synthesize", 500, Map.of(), "oops");
        Reply bad = post("/api/tts", j("{text:'Hi'}"));
        assertEquals(502, bad.status());
        assertEquals("bad_key", bad.code());
        assertFalse(bad.text().contains("\"k\""));
        // a key that does not work is left out of the order until a new key is saved
        assertEquals("bad_key", service(get("/api/tts/config").json(), "google").path("check").asText());
        assertEquals("setup", post("/api/tts", j("{text:'Hi'}")).code());
        post("/api/tts/config", j("{service:'google', key:'k2'}"));
        assertEquals("not_checked", service(get("/api/tts/config").json(), "google").path("check").asText());

        assertEquals("rate_limited", post("/api/tts", j("{text:'Hi'}")).code());
        // VOICE-08: after a 429 the service is left alone (an hour, as Google gave no time), so nothing above the
        // browser voice is left
        assertTrue(service(get("/api/tts/config").json(), "google").path("limitedUntil")
                .asLong() > System.currentTimeMillis() + 3_500_000L);
        assertEquals("setup", post("/api/tts", j("{text:'Hi'}")).code());
        // Check asks again: the 500 comes back
        assertEquals("failed", post("/api/tts/check/google", j("{}")).json().path("state").asText());
    }

    @Test
    void voiceLists() throws Exception {
        // Not ready: 200 with an error text, like /api/models.
        assertFalse(get("/api/tts/voices?service=google").json().path("error").asText().isEmpty());

        post("/api/tts/config", j("{service:'google', key:'k'}"));
        fake.ok("/v1/voices?languageCode=en-IN",
                "{\"voices\":[{\"name\":\"en-IN-Neural2-A\",\"ssmlGender\":\"FEMALE\"},{\"name\":\"Kore\","
                + "\"ssmlGender\":\"FEMALE\"}]}");
        fake.ok("/v1/voices?languageCode=hi-IN",
                "{\"voices\":[{\"name\":\"hi-IN-Neural2-B\",\"ssmlGender\":\"MALE\"}]}");
        JsonNode g = get("/api/tts/voices?service=google").json().path("voices");
        assertEquals(2, g.size());
        assertEquals("Neural2-A", g.get(0).path("name").asText());
        assertEquals("female", g.get(0).path("gender").asText());
        assertEquals("hi-IN", g.get(1).path("lang").asText());
        assertEquals("neural2", g.get(0).path("type").asText());
        assertEquals(1_000_000, g.get(0).path("free").asLong(), "VOICE-07; a voice with no free amount is left out");

        post("/api/tts/config", j("{service:'azure', key:'k', region:'centralindia'}"));
        fake.ok("/cognitiveservices/voices/list",
                "[{\"ShortName\":\"en-IN-NeerjaNeural\",\"LocalName\":\"Neerja\",\"Locale\":\"en-IN\","
                + "\"Gender\":\"Female\"},"
                + "{\"ShortName\":\"en-US-JennyNeural\",\"LocalName\":\"Jenny\",\"Locale\":\"en-US\","
                + "\"Gender\":\"Female\"}]");
        JsonNode a = get("/api/tts/voices?service=azure").json().path("voices");
        assertEquals(1, a.size());
        assertEquals("Neerja", a.get(0).path("name").asText());

        post("/api/tts/config", j("{service:'sarvam', key:'k'}"));
        assertTrue(get("/api/tts/voices?service=sarvam").json().path("voices").size() >= 3);
        assertFalse(get("/api/tts/voices?service=nope").json().path("error").asText().isEmpty());
        assertNull(get("/api/tts/voices?service=nope").json().get("voices"));
    }

    @Test
    void servicesSpeakInOrderAndTheNextOneTakesOver() throws Exception {
        // a fresh order: the browser voice first, so no service speaks
        JsonNode c = get("/api/tts/config").json();
        assertEquals("browser", c.path("order").get(0).asText());
        assertTrue(c.path("selected").isNull());

        post("/api/tts/config", j("{service:'google', key:'gk'}"));
        post("/api/tts/config", j("{service:'sarvam', key:'sk'}"));
        assertEquals(200, post("/api/tts/config", j("{order:['google','sarvam','browser','azure']}")).status());
        c = get("/api/tts/config").json();
        assertEquals("google", c.path("selected").asText());
        assertEquals(
                "[\"google\",\"sarvam\",\"browser\",\"azure\",\"local\","
                + "\"deepgram\",\"cartesia\",\"elevenlabs\",\"smallest\","
                + "\"speechmatics\",\"gemini\",\"gnani\",\"vartaloop\"]",
                c.path("order").toString(), "a service not in the saved order comes last");
        assertEquals(400, post("/api/tts/config", j("{order:['nope']}")).status());

        // Google fails with a server error: Sarvam speaks instead, and Google is marked
        fake.reply("/v1/text:synthesize", 500, Map.of(), "oops");
        fake.ok("/text-to-speech",
                "{\"audios\":[\"" + java.util.Base64.getEncoder().encodeToString("RIFFfake".getBytes()) + "\"]}");
        Reply r = post("/api/tts", j("{text:'Hello there'}"));
        assertEquals(200, r.status());
        c = get("/api/tts/config").json();
        assertEquals("failed", service(c, "google").path("check").asText());
        assertEquals("ok", service(c, "sarvam").path("check").asText());

        // the check of one service (POST /api/tts/check/{service})
        fake.ok("/text-to-speech",
                "{\"audios\":[\"" + java.util.Base64.getEncoder().encodeToString("RIFFfake".getBytes()) + "\"]}");
        assertEquals("ok", post("/api/tts/check/sarvam", j("{}")).json().path("state").asText());
        fake.reply("/v1/text:synthesize", 403, Map.of(), "{\"error\":{\"message\":\"API key not valid\"}}");
        assertEquals("failed", post("/api/tts/check/google", j("{}")).json().path("state").asText(),
                "the 500 still waits in the fake");
        JsonNode ck = post("/api/tts/check/google", j("{}")).json();
        assertEquals("bad_key", ck.path("state").asText(), ck.toString());
        assertEquals("sarvam", get("/api/tts/config").json().path("selected").asText(), "a bad key is passed over");

        // below the browser voice nothing speaks
        post("/api/tts/config", j("{order:['browser','sarvam','google','azure']}"));
        assertEquals("setup", post("/api/tts", j("{text:'Hi'}")).code());
        assertTrue(get("/api/tts/config").json().path("selected").isNull());
    }
}
