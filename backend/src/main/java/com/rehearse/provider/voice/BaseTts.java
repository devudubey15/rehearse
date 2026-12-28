package com.rehearse.provider.voice;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.json.Json;
import com.rehearse.model.Audio;
import com.rehearse.service.AiError;
import com.rehearse.service.TtsProvider;
import com.rehearse.service.Upstream;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;

/** What every voice service shares: who it is, and the HTTP and audio helpers. */
abstract class BaseTts implements TtsProvider {

    static final int MAX_AUDIO = 8 * 1024 * 1024;

    protected final Upstream upstream;
    private final String id;
    private final String name;
    private final String defaultVoice;
    private final String keyUrl;

    BaseTts(Upstream upstream, String id, String name, String defaultVoice, String keyUrl) {
        this.upstream = upstream;
        this.id = id;
        this.name = name;
        this.defaultVoice = defaultVoice;
        this.keyUrl = keyUrl;
    }

    @Override
    public String id() {
        return id;
    }

    @Override
    public String name() {
        return name;
    }

    @Override
    public String defaultVoice() {
        return defaultVoice;
    }

    @Override
    public String keyUrl() {
        return keyUrl;
    }

    /** POSTs JSON and reads the JSON reply (audio in base64). */
    JsonNode postJson(String url, ObjectNode body, Map<String, String> auth) throws IOException {
        Map<String, String> h = new LinkedHashMap<>(auth);
        h.put("Content-Type", "application/json");
        try (Upstream.Stream r = upstream.send(url, Json.MAPPER.writeValueAsBytes(body), h, name,
                Duration.ofSeconds(30))) {
            return Json.MAPPER.readTree(r.readBytes(MAX_AUDIO * 2));
        }
    }

    /** POSTs a body and reads the audio bytes of the reply. */
    Audio audio(String url, byte[] body, Map<String, String> headers, String contentType) {
        try (Upstream.Stream r = upstream.send(url, body, headers, name, Duration.ofSeconds(30))) {
            return new Audio(nonEmpty(r.readBytes(MAX_AUDIO)), contentType);
        }
    }

    /** POSTs JSON and reads the audio bytes of the reply. */
    Audio audio(String url, ObjectNode body, Map<String, String> headers, String contentType) throws IOException {
        Map<String, String> h = new LinkedHashMap<>(headers);
        h.put("Content-Type", "application/json");
        return audio(url, Json.MAPPER.writeValueAsBytes(body), h, contentType);
    }

    byte[] decode(String b64) {
        try {
            return nonEmpty(Base64.getDecoder().decode(b64));
        } catch (IllegalArgumentException e) {
            throw new AiError("upstream_error", name + " sent audio that could not be read.");
        }
    }

    byte[] nonEmpty(byte[] audio) {
        if (audio.length == 0) {
            throw new AiError("upstream_error", name + " sent no audio.");
        }
        return audio;
    }

    static Map<String, String> bearer(String key) {
        Map<String, String> h = new LinkedHashMap<>();
        h.put("Authorization", "Bearer " + key);
        return h;
    }

    /** One voice of a list: id, name, lang and gender. */
    static Map<String, String> voice(String id, String name, String lang, String gender) {
        Map<String, String> v = new LinkedHashMap<>();
        v.put("id", id);
        v.put("name", name);
        v.put("lang", lang);
        v.put("gender", gender.toLowerCase(Locale.ROOT));
        return v;
    }

    static String capitalized(String s) {
        return Character.toUpperCase(s.charAt(0)) + s.substring(1);
    }

    static boolean startsWith(byte[] a, String magic) {
        if (a.length < magic.length()) {
            return false;
        }
        for (int i = 0; i < magic.length(); i++) {
            if (a[i] != (byte) magic.charAt(i)) {
                return false;
            }
        }
        return true;
    }

    /** Raw 16-bit mono PCM with a WAV header in front. */
    public static byte[] wav(byte[] pcm, int rate) {
        ByteBuffer b = ByteBuffer.allocate(44 + pcm.length).order(ByteOrder.LITTLE_ENDIAN);
        b.put("RIFF".getBytes(StandardCharsets.US_ASCII)).putInt(36 + pcm.length)
                .put("WAVE".getBytes(StandardCharsets.US_ASCII));
        b.put("fmt ".getBytes(StandardCharsets.US_ASCII)).putInt(16).putShort((short) 1).putShort((short) 1)
                .putInt(rate).putInt(rate * 2)
                .putShort((short) 2).putShort((short) 16);
        b.put("data".getBytes(StandardCharsets.US_ASCII)).putInt(pcm.length).put(pcm);
        return b.array();
    }
}
