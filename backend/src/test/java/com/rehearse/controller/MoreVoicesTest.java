package com.rehearse.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.rehearse.app.Ai;
import com.rehearse.app.Api;
import com.rehearse.app.ApiTestBase;
import com.rehearse.app.AppContext;
import com.rehearse.common.env.Env;
import com.rehearse.provider.ai.FakeProvider;
import com.rehearse.provider.voice.CartesiaTts;
import com.rehearse.provider.voice.GeminiTts;
import com.rehearse.provider.voice.GnaniTts;
import com.rehearse.service.AiError;
import com.rehearse.service.Upstream;
import com.rehearse.service.VoiceService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

import java.net.URI;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** Cartesia, ElevenLabs and Smallest.ai in Your voices (VOICE-14), against a pretend service on 127.0.0.1. */
class MoreVoicesTest extends ApiTestBase {

    FakeProvider fake;

    @Override
    protected Api api(AppContext app) {
        try {
            fake = new FakeProvider();
        } catch (java.io.IOException e) {
            throw new IllegalStateException(e);
        }
        Env env = new Env(Map.of("REHEARSE_TTS_BASE_CARTESIA", fake.base(), "REHEARSE_TTS_BASE_ELEVENLABS", fake.base(),
                "REHEARSE_TTS_BASE_SMALLEST", fake.base(), "REHEARSE_TTS_BASE_SPEECHMATICS", fake.base(),
                "REHEARSE_TTS_BASE_GEMINI", fake.base(),
                "REHEARSE_TTS_BASE_GNANI", fake.base(), "REHEARSE_TTS_BASE_VARTALOOP", fake.base()),
                tmp.resolve("home"));
        return new Api(app, new Ai(env, app.dirs.configFile(), 8000));
    }

    @AfterEach
    void stopFake() {
        fake.close();
    }

    HttpResponse<byte[]> speak(String body) throws Exception {
        HttpRequest r = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + server.port() + "/api/tts"))
                .header("X-MI-Token", server.token()).timeout(Duration.ofSeconds(20))
                .POST(HttpRequest.BodyPublishers.ofString(body)).build();
        return http.send(r, HttpResponse.BodyHandlers.ofByteArray());
    }

    JsonNode row(String id) throws Exception {
        for (JsonNode s : get("/api/tts/config").json().path("services")) {
            if (s.path("id").asText().equals(id)) {
                return s;
            }
        }
        throw new AssertionError("no row " + id);
    }

    FakeProvider.Seen seen(String pathStart) {
        for (int i = fake.seen.size() - 1; i >= 0; i--) {
            if (fake.seen.get(i).path().startsWith(pathStart)) {
                return fake.seen.get(i);
            }
        }
        throw new AssertionError("nothing sent to " + pathStart);
    }

    @Test
    void threeMoreServicesWaitBelowTheBrowserVoice() throws Exception {
        JsonNode c = get("/api/tts/config").json();
        assertEquals(12, c.path("services").size());
        assertEquals(
                "[\"browser\",\"local\","
                + "\"google\",\"azure\",\"sarvam\",\"deepgram\",\"cartesia\",\"elevenlabs\",\"smallest\","
                + "\"speechmatics\",\"gemini\",\"gnani\",\"vartaloop\"]",
                c.path("order").toString());
        assertEquals(20_000, row("cartesia").path("usage").path("free").asLong());
        assertEquals("month", row("cartesia").path("limitEvery").asText());
        assertEquals("day", row("gemini").path("limitEvery").asText());
        assertEquals("once", row("gnani").path("limitEvery").asText());
        assertEquals("paid", row("vartaloop").path("limitEvery").asText());
        assertEquals(10_000, row("elevenlabs").path("usage").path("free").asLong());
        JsonNode paid = row("smallest").path("usage");
        assertEquals("paid", paid.path("period").asText());
        assertEquals(0, paid.path("free").asLong());
        assertTrue(paid.path("stopAt").isNull(), "the app never stops a paid service");
        assertEquals(0.0195, paid.path("usdPer1000").asDouble(), 1e-9);
    }

    @Test
    void cartesiaListsIndianVoicesAndSpeaksWithTheFirst() throws Exception {
        fake.ok("/voices?limit=100&language=en_IN",
                "{\"data\":[{\"id\":\"v-us\",\"name\":\"Ann\",\"gender\":\"feminine\","
                + "\"accents\":[{\"locale\":\"en-US\",\"is_native\":true}]},"
                + "{\"id\":\"v-in\",\"name\":\"Riya\",\"gender\":\"feminine\",\"accents\":[{\"locale\":\"en-IN\","
                + "\"is_native\":true}]}],\"has_more\":false}");
        fake.ok("/voices?limit=100&language=hi",
                "{\"data\":[{\"id\":\"v-hi\",\"name\":\"Arjun\",\"gender\":\"masculine\",\"language\":\"hi\","
                + "\"accents\":[{\"locale\":\"hi-IN\",\"is_native\":true}]}],\"has_more\":false}");
        fake.ok("/tts/bytes", "MP3");
        assertEquals(200,
                post("/api/tts/config", Map.of("service", "cartesia", "key", "sk_car_test_1234567")).status());
        JsonNode v = get("/api/tts/voices?service=cartesia").json().path("voices");
        assertEquals(2, v.size(), "only the Indian English and Hindi voices");
        assertEquals("v-in", v.path(0).path("id").asText());
        assertEquals("en-IN", v.path(0).path("lang").asText());
        assertEquals("female", v.path(0).path("gender").asText());
        assertEquals("male", v.path(1).path("gender").asText());

        assertEquals(200,
                speak("{\"text\":\"Tell me about yourself.\",\"service\":\"cartesia\",\"rate\":1.2}").statusCode());
        FakeProvider.Seen s = seen("/tts/bytes");
        assertEquals("Bearer sk_car_test_1234567", s.header("authorization"));
        assertEquals(CartesiaTts.VERSION, s.header("cartesia-version"));
        JsonNode b = s.json();
        assertEquals("sonic-3.6", b.path("model_id").asText());
        assertEquals("v-in", b.path("voice").path("id").asText());
        assertEquals("en", b.path("language").asText());
        assertEquals(1.2, b.path("generation_config").path("speed").asDouble(), 1e-9);
        assertEquals("mp3", b.path("output_format").path("container").asText());
        assertEquals("v-in", row("cartesia").path("voice").asText(), "the first voice is saved");
        assertEquals(23, row("cartesia").path("usage").path("chars").asLong());

        speak("{\"text\":\"Namaste.\",\"lang\":\"hi-IN\",\"service\":\"cartesia\"}");
        assertEquals("hi", seen("/tts/bytes").json().path("language").asText());
    }

    @Test
    void elevenLabsReadsItsExactCountAndStopsAt90Percent() throws Exception {
        long reset = System.currentTimeMillis() / 1000 + 86_400 * 10;
        fake.ok("/v2/voices?page_size=100",
                "{\"voices\":[{\"voice_id\":\"us1\",\"name\":\"Sam\",\"labels\":{\"accent\":\"american\","
                + "\"gender\":\"male\"}},"
                + "{\"voice_id\":\"in1\",\"name\":\"Priya\",\"labels\":{\"accent\":\"indian\","
                + "\"gender\":\"female\"}}],\"has_more\":false}");
        fake.ok("/v1/text-to-speech/in1?output_format=mp3_44100_128", "MP3");
        fake.ok("/v1/user/subscription",
                "{\"character_count\":8990,\"character_limit\":10000,\"next_character_count_reset_unix\":" + reset
                + "}");
        post("/api/tts/config", Map.of("service", "elevenlabs", "key", "xi-test-key-123456"));
        assertEquals("in1",
                get("/api/tts/voices?service=elevenlabs").json().path("voices").path(0).path("id").asText(),
                "Indian accent first");

        assertEquals("ok", post("/api/tts/check/elevenlabs", "{}").json().path("state").asText());
        FakeProvider.Seen s = seen("/v1/text-to-speech/");
        assertEquals("xi-test-key-123456", s.header("xi-api-key"));
        assertEquals("eleven_flash_v2_5", s.json().path("model_id").asText());
        assertEquals("en", s.json().path("language_code").asText());
        JsonNode u = row("elevenlabs").path("usage");
        assertTrue(u.path("exact").asBoolean(), "the count comes from ElevenLabs");
        assertEquals(8990, u.path("chars").asLong());
        assertEquals(10_000, u.path("free").asLong());
        assertEquals(reset * 1000, u.path("resetAt").asLong());

        int before = fake.seen.size();
        assertEquals(429,
                speak("{\"text\":\"This line is longer than ten.\",\"service\":\"elevenlabs\"}").statusCode(),
                "past 90% of the exact limit");
        assertEquals(before, fake.seen.size(), "nothing went to ElevenLabs");
    }

    @Test
    void aUsedUpQuotaIsNotAWrongKey() throws Exception {
        fake.ok("/v2/voices?page_size=100",
                "{\"voices\":[{\"voice_id\":\"v1\",\"name\":\"Sam\",\"labels\":{}}],\"has_more\":false}");
        fake.reply("/v1/text-to-speech/v1?output_format=mp3_44100_128", 401, Map.of(),
                "{\"detail\":{\"status\":\"quota_exceeded\",\"message\":\"This request exceeds your quota.\"}}");
        post("/api/tts/config", Map.of("service", "elevenlabs", "key", "xi-test-key-123456"));
        assertEquals(429, speak("{\"text\":\"Hello.\",\"service\":\"elevenlabs\"}").statusCode());
        JsonNode r = row("elevenlabs");
        assertFalse(r.path("check").asText().equals("bad_key"), "the key is fine; the quota is used");
        assertTrue(r.path("usage").path("creditGone").asBoolean());
        int before = fake.seen.size();
        assertEquals(429, speak("{\"text\":\"Hello.\",\"service\":\"elevenlabs\"}").statusCode());
        assertEquals(before, fake.seen.size(), "it is not asked again until a check or next month");
    }

    @Test
    void smallestIsPaidSpeaksIndianAndStopsOnlyWhenItsCreditIsGone() throws Exception {
        fake.ok("/waves/v1/lightning-v3.1-pro/get_voices",
                "{\"voices\":[{\"voiceId\":\"meher\",\"displayName\":\"Meher\",\"tags\":{\"accent\":\"indian\","
                + "\"gender\":\"female\"}},"
                + "{\"voiceId\":\"liam\",\"displayName\":\"Liam\",\"tags\":{\"accent\":\"american\","
                + "\"gender\":\"male\"}}]}");
        fake.ok("/waves/v1/tts", "MP3");
        post("/api/tts/config", Map.of("service", "smallest", "key", "sk_small_123456"));
        JsonNode v = get("/api/tts/voices?service=smallest").json().path("voices");
        assertEquals(1, v.size(), "only the Indian voices");
        assertEquals("en-IN", v.path(0).path("lang").asText());

        assertEquals(200,
                speak("{\"text\":\"Tell me about yourself.\",\"service\":\"smallest\",\"rate\":0.8}").statusCode());
        FakeProvider.Seen s = seen("/waves/v1/tts");
        assertEquals("Bearer sk_small_123456", s.header("authorization"));
        JsonNode b = s.json();
        assertEquals("meher", b.path("voice_id").asText());
        assertEquals("lightning_v3.1_pro", b.path("model").asText());
        assertEquals("hi", b.path("language").asText(), "Indian English and Hindi");
        assertEquals("mp3", b.path("output_format").asText());
        assertEquals(0.8, b.path("speed").asDouble(), 1e-9);
        assertEquals(23, row("smallest").path("usage").path("chars").asLong());

        fake.reply("/waves/v1/tts", 402, Map.of(), "{\"error\":\"Out of credits\"}");
        assertEquals(200, speak("{\"text\":\"Hello.\",\"service\":\"smallest\"}").statusCode(),
                "the fake's queued 200 goes first");
        assertEquals(429, speak("{\"text\":\"Hello.\",\"service\":\"smallest\"}").statusCode());
        assertTrue(row("smallest").path("usage").path("creditGone").asBoolean());
    }

    @Test
    void speechmaticsSpeaksEnglishWithSarahAndCountsItsOwnCredit() throws Exception {
        fake.reply("/generate/sarah?output_format=wav_16000", 200, Map.of("Content-Type", "audio/wav"), "RIFFWAVE");
        post("/api/tts/config", Map.of("service", "speechmatics", "key", "sm-test-key-123456"));
        JsonNode v = get("/api/tts/voices?service=speechmatics").json().path("voices");
        assertEquals(4, v.size());
        assertEquals("en-GB", v.path(0).path("lang").asText());

        HttpResponse<byte[]> a = speak(
                "{\"text\":\"Tell me about yourself.\",\"service\":\"speechmatics\",\"rate\":1.2}");
        assertEquals(200, a.statusCode());
        assertEquals("audio/wav", a.headers().firstValue("content-type").orElse(""));
        FakeProvider.Seen s = seen("/generate/");
        assertEquals("Bearer sm-test-key-123456", s.header("authorization"));
        assertEquals("Tell me about yourself.", s.json().path("text").asText());
        JsonNode u = row("speechmatics").path("usage");
        assertEquals("once", u.path("period").asText());
        assertEquals(23, u.path("chars").asLong(), "its own count, not Deepgram's");
        assertEquals(100, u.path("creditUsd").asLong());
        assertEquals(0, row("deepgram").path("usage").path("spent").asLong());

        int before = fake.seen.size();
        assertEquals(400,
                speak("{\"text\":\"Namaste.\",\"lang\":\"hi-IN\",\"service\":\"speechmatics\"}").statusCode(),
                "no Hindi voice");
        assertEquals(before, fake.seen.size());
        assertEquals(400, post("/api/tts/config", Map.of("service", "speechmatics", "voice", "bad voice!")).status());
    }

    @Test
    void geminiUsesTheAiKeyAndWrapsRawAudioAsWav() throws Exception {
        assertFalse(row("gemini").path("hasKey").asBoolean());
        assertEquals(200,
                post("/api/config",
                Map.of("provider", "gemini", "models", Map.of("main", "g"), "key", "AIza-ai-key-123456")).status());
        JsonNode r = row("gemini");
        assertTrue(r.path("hasKey").asBoolean(), "the Gemini key of Settings › AI");
        assertTrue(r.path("fromAi").asBoolean());
        assertEquals("Kore", r.path("voice").asText());
        assertTrue(r.path("usage").path("free").isNull(), "Google publishes no free amount, so the app only counts");
        assertEquals(30, get("/api/tts/voices?service=gemini").json().path("voices").size());

        String pcm = java.util.Base64.getEncoder().encodeToString(new byte[]{1, 0, 2, 0});
        fake.ok("/v1beta/interactions",
                "{\"steps\":[{\"type\":\"model_output\",\"content\":[{\"type\":\"audio\","
                + "\"mime_type\":\"audio/L16;rate=24000\",\"data\":\"" + pcm + "\"}]}]}");
        assertEquals(200, post("/api/tts/config", Map.of("service", "gemini", "voice", "Charon")).status());
        HttpResponse<byte[]> a = speak("{\"text\":\"Tell me about yourself.\",\"service\":\"gemini\",\"rate\":0.85}");
        assertEquals(200, a.statusCode());
        assertEquals(48, a.body().length, "a WAV header in front of the PCM");
        assertEquals("RIFF", new String(a.body(), 0, 4));
        FakeProvider.Seen s = seen("/v1beta/interactions");
        assertEquals("AIza-ai-key-123456", s.header("x-goog-api-key"));
        JsonNode b = s.json();
        assertEquals(GeminiTts.MODEL, b.path("model").asText());
        assertEquals("Charon", b.path("generation_config").path("speech_config").path(0).path("voice").asText());
        assertEquals("Tell me about yourself.", b.path("input").path(0).path("content").path(0).path("text").asText());
        assertTrue(b.path("input").path(0).path("content").path(0).path("annotations").path(0).path("style").asText()
                .contains("slowly"));
        assertTrue(row("gemini").path("fromAi").asBoolean(), "saving a voice keeps the AI's key where it is");
        String saved = java.nio.file.Files.readString(app.dirs.configFile());
        assertEquals(1, saved.split("AIza-ai-key-123456", -1).length - 1, "the key is kept once, under the AI");

        post("/api/tts/config", Map.of("service", "gemini", "key", "AIza-voice-only-99"));
        assertFalse(row("gemini").path("fromAi").asBoolean());
        speak("{\"text\":\"Hello.\",\"service\":\"gemini\"}");
        assertEquals("AIza-voice-only-99", seen("/v1beta/interactions").header("x-goog-api-key"));
    }

    @Test
    void gnaniSpeaksIndianVoicesAndCountsItsOnceCredit() throws Exception {
        fake.ok("/api/v1/tts/inference", "MP3");
        post("/api/tts/config", Map.of("service", "gnani", "key", "gn-test-key-123456"));
        JsonNode v = get("/api/tts/voices?service=gnani").json().path("voices");
        assertEquals(34, v.size());
        assertEquals("Shivani", row("gnani").path("voice").asText());
        assertEquals(200,
                speak("{\"text\":\"Namaste.\",\"lang\":\"hi-IN\",\"service\":\"gnani\",\"rate\":1.25}").statusCode());
        FakeProvider.Seen s = seen("/api/v1/tts/inference");
        assertEquals("gn-test-key-123456", s.header("x-api-key-id"));
        JsonNode b = s.json();
        assertEquals("timbre-v3.0", b.path("model").asText());
        assertEquals("hi-IN", b.path("language").asText());
        assertEquals(1.2, b.path("speed").asDouble(), 1e-9);
        assertEquals("mp3", b.path("audio_config").path("container").asText());
        speak("{\"text\":\"Hello.\",\"service\":\"gnani\"}");
        assertFalse(seen("/api/v1/tts/inference").json().has("speed"), "1.0 is left out");
        JsonNode u = row("gnani").path("usage");
        assertEquals("once", u.path("period").asText());
        assertEquals(14, u.path("chars").asLong());
        assertEquals(GnaniTts.CREDIT_CHARS, u.path("free").asLong());
        assertEquals(5000, u.path("creditInr").asLong());
        assertEquals(0, row("deepgram").path("usage").path("spent").asLong(), "Gnani's count stays its own");

        fake.reply("/api/v1/tts/inference", 402, Map.of(), "{\"success\":false,\"message\":\"Insufficient credits\"}");
        speak("{\"text\":\"Hello.\",\"service\":\"gnani\"}");
        HttpResponse<byte[]> gone = speak("{\"text\":\"Hello.\",\"service\":\"gnani\"}");
        assertEquals(429, gone.statusCode());
        assertTrue(row("gnani").path("usage").path("creditGone").asBoolean());
    }

    @Test
    void vartaloopListsIndianVoicesAndReadsItsExactBalance() throws Exception {
        fake.ok("/v1/voices", "{\"voices\":[{\"name\":\"ananya\",\"language\":\"en-IN\",\"gender\":\"female\"},"
                + "{\"name\":\"saanvi\",\"language\":\"hi-IN+en-IN\",\"gender\":\"female\"},{\"name\":\"kenji\","
                + "\"language\":\"ja-JP\",\"gender\":\"male\"}]}");
        fake.reply("/v1/tts", 200, Map.of("Content-Type", "audio/wav"), "RIFFWAVE");
        fake.ok("/v1/balance", "{\"balance_chars\":9000,\"month_chars\":1000}");
        post("/api/tts/config", Map.of("service", "vartaloop", "key", "vt_live_test_123456"));
        JsonNode v = get("/api/tts/voices?service=vartaloop").json().path("voices");
        assertEquals(2, v.size(), "only the voices that speak Indian English");
        assertEquals("saanvi", v.path(0).path("id").asText(), "Hinglish first");
        assertEquals("Saanvi (Hinglish)", v.path(0).path("name").asText());

        assertEquals("ok", post("/api/tts/check/vartaloop", Map.of()).json().path("state").asText());
        FakeProvider.Seen s = seen("/v1/tts");
        assertEquals("vt_live_test_123456", s.header("x-api-key"));
        assertEquals("saanvi", s.json().path("voice").asText());
        assertEquals("wav", s.json().path("format").asText());
        JsonNode u = row("vartaloop").path("usage");
        assertEquals("prepaid", u.path("period").asText());
        assertEquals(9000, u.path("balanceChars").asLong());
        assertTrue(u.path("stopAt").isNull());

        fake.ok("/v1/balance", "{\"balance_chars\":3}");
        post("/api/tts/check/vartaloop", Map.of());   // the fake's earlier reply goes first
        post("/api/tts/check/vartaloop", Map.of());
        assertEquals(3, row("vartaloop").path("usage").path("balanceChars").asLong());
        assertEquals(429, speak("{\"text\":\"Tell me about yourself.\",\"service\":\"vartaloop\"}").statusCode(),
                "the balance is too small for this line");
    }

    @Test
    void anElevenLabsKeyWithoutAPermissionSaysSoAndIsMarked() throws Exception {
        fake.reply("/v2/voices?page_size=100", 401, Map.of(),
                "{\"detail\":{\"status\":\"missing_permissions\",\"message\":\"The API key you used is missing the "
                + "permission voices_read to execute this operation.\"}}");
        post("/api/tts/config", Map.of("service", "elevenlabs", "key", "xi-restricted-key-123"));
        JsonNode c = post("/api/tts/check/elevenlabs", Map.of()).json();
        assertEquals("bad_key", c.path("state").asText());
        String m = c.path("message").asText();
        assertTrue(m.contains("missing a permission") && m.contains("voices_read") && m.contains("Replace"), m);
        assertFalse(m.contains("AI settings"), "a voice key is fixed in Settings › Voice");
        assertEquals("bad_key", row("elevenlabs").path("check").asText(),
                "the row shows the key does not work, not \"Not checked yet\"");

        String said = Upstream.upstreamMessage(
                "{\"detail\":{\"status\":\"detected_unusual_activity\",\"message\":\"Unusual activity detected. Free "
                + "Tier usage disabled.\"}}");
        AiError e = VoiceService.keyError("ElevenLabs",
                (AiError) new AiError("bad_key", "x", 502, 401, null).said(said));
        assertTrue(e.getMessage().contains("turned off its free plan")
                && e.getMessage().contains("Free Tier usage disabled"), e.getMessage());
    }

    @Test
    void aVoiceAtItsLimitIsLeftAloneUntilItOpensAgain() throws Exception {
        String pcm = java.util.Base64.getEncoder().encodeToString(new byte[]{1, 0});
        fake.ok("/v1beta/interactions",
                "{\"steps\":[{\"type\":\"model_output\",\"content\":[{\"type\":\"audio\",\"data\":\"" + pcm
                + "\"}]}]}");
        fake.reply("/v1beta/interactions", 429, Map.of(),
                "{\"error\":{\"message\":\"Rate limit exceeded for model gemini-3.8-flash-tts (limit: 10 requests per "
                + "day on Free Tier). Please retry in 2h0m0s.\",\"code\":\"too_many_requests\"}}");
        post("/api/tts/config", Map.of("service", "gemini", "key", "AIza-voice-only-77"));
        post("/api/tts/config", Map.of("order", java.util.List.of("gemini", "browser")));
        assertEquals(200, speak("{\"text\":\"Hello.\"}").statusCode());
        JsonNode u = row("gemini").path("usage");
        assertEquals("day", u.path("period").asText());
        assertEquals(10, u.path("perDay").asInt());
        assertEquals(1, u.path("linesToday").asInt());

        long before = System.currentTimeMillis();
        HttpResponse<byte[]> r = speak("{\"text\":\"Tell me about yourself.\"}");
        assertEquals(429, r.statusCode());
        long until = row("gemini").path("limitedUntil").asLong();
        assertTrue(until >= before + 2 * 3600_000L - 5_000
                && until <= System.currentTimeMillis() + 2 * 3600_000L + 5_000, "the time Google gave");
        assertTrue(get("/api/tts/config").json().path("selected").isNull(), "the browser voice speaks meanwhile");
        long asked = fake.seen.stream().filter(x -> x.path().startsWith("/v1beta/interactions")).count();
        assertEquals(429, speak("{\"text\":\"Next question.\",\"service\":\"gemini\"}").statusCode());
        assertEquals(asked, fake.seen.stream().filter(x -> x.path().startsWith("/v1beta/interactions")).count(),
                "no request while the limit runs");

        post("/api/tts/check/gemini", Map.of());
        assertTrue(fake.seen.stream().filter(x -> x.path().startsWith("/v1beta/interactions")).count() > asked,
                "Check asks again");
    }
}
