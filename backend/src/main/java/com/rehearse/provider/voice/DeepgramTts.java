package com.rehearse.provider.voice;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.json.Json;
import com.rehearse.model.Audio;
import com.rehearse.provider.mic.DeepgramStt;
import com.rehearse.service.AiError;
import com.rehearse.service.Upstream;
import com.rehearse.service.VoiceSettings;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * Deepgram Aura-2 (VOICE-13). It uses the mic's Deepgram key (stt.services.deepgram.key, VOICE-12): one key for both,
 * never kept under "tts", and one credit for both.
 */
public final class DeepgramTts extends BaseTts {

    /**
     * Deepgram's Aura-2 English voices (developers.deepgram.com/docs/tts-models, read on 2026-12-26): id, accent,
     * gender.
     * None is Indian; British and Australian come first. Deepgram has no Hindi voice.
     */
    static final List<String[]> VOICES = List.of(
            new String[]{"pandora", "en-GB", "female"}, new String[]{"draco", "en-GB", "male"},
            new String[]{"theia", "en-AU", "female"}, new String[]{"hyperion", "en-AU", "male"},
            new String[]{"amalthea", "en-PH", "female"},
            new String[]{"andromeda", "en-US", "female"}, new String[]{"apollo", "en-US", "male"},
            new String[]{"arcas", "en-US", "male"},
            new String[]{"aries", "en-US", "male"}, new String[]{"asteria", "en-US", "female"},
            new String[]{"athena", "en-US", "female"},
            new String[]{"atlas", "en-US", "male"}, new String[]{"aurora", "en-US", "female"},
            new String[]{"callista", "en-US", "female"},
            new String[]{"cora", "en-US", "female"}, new String[]{"cordelia", "en-US", "female"},
            new String[]{"delia", "en-US", "female"},
            new String[]{"electra", "en-US", "female"}, new String[]{"harmonia", "en-US", "female"},
            new String[]{"helena", "en-US", "female"},
            new String[]{"hera", "en-US", "female"}, new String[]{"hermes", "en-US", "male"},
            new String[]{"iris", "en-US", "female"},
            new String[]{"janus", "en-US", "female"}, new String[]{"juno", "en-US", "female"},
            new String[]{"jupiter", "en-US", "male"},
            new String[]{"luna", "en-US", "female"}, new String[]{"mars", "en-US", "male"},
            new String[]{"minerva", "en-US", "female"},
            new String[]{"neptune", "en-US", "male"}, new String[]{"odysseus", "en-US", "male"},
            new String[]{"ophelia", "en-US", "female"},
            new String[]{"orion", "en-US", "male"}, new String[]{"orpheus", "en-US", "male"},
            new String[]{"phoebe", "en-US", "female"},
            new String[]{"pluto", "en-US", "male"}, new String[]{"saturn", "en-US", "male"},
            new String[]{"selene", "en-US", "female"},
            new String[]{"thalia", "en-US", "female"}, new String[]{"vesta", "en-US", "female"},
            new String[]{"zeus", "en-US", "male"});

    private static final String CREDIT_GONE = "Deepgram's credit is used up, so the next voice speaks. Add credit on "
            + "Deepgram and press Check.";

    private final VoiceSettings settings;

    public DeepgramTts(Upstream upstream, VoiceSettings settings) {
        super(upstream, "deepgram", "Deepgram", "aura-2-pandora-en", "https://console.deepgram.com/");
        this.settings = settings;
    }

    @Override
    public String base(ObjectNode sc) {
        return "https://api.deepgram.com";
    }

    @Override
    public boolean knowsVoice(String voice) {
        for (String[] v : VOICES) {
            if (("aura-2-" + v[0] + "-en").equals(voice)) {
                return true;
            }
        }
        return false;
    }

    @Override
    public void usage(ObjectNode u, ObjectNode conf, ObjectNode sc, Long free, long now) {
        u.putNull("free");
        u.putNull("stopAt");
        u.put("creditGone", sc.path("creditGone").asBoolean(false));
        u.put("spent", sc.path("spent").asLong(0));
        u.put("usdPer1000", DeepgramStt.VOICE_USD_PER_1000);
    }

    @Override
    public void checkLimit(ObjectNode conf, ObjectNode sc, String lang, String text, String type, Long free, long now) {
        if (sc.path("creditGone").asBoolean(false)) {
            throw new AiError("rate_limited", CREDIT_GONE, 429, 402, "free_limit");
        }
        if (!lang.startsWith("en")) {
            throw new AiError("setup", "Deepgram has no Hindi voice, so the next voice speaks this line.", 400);
        }
    }

    /** Every character since the key was saved: Deepgram's share of its one credit (VOICE-13). */
    @Override
    public void count(ObjectNode conf, long chars, long now) {
        ObjectNode sc = VoiceSettings.service(conf, id());
        sc.put("spent", sc.path("spent").asLong(0) + chars);
    }

    /** The mic's key and credit state (VOICE-12, VOICE-13). */
    @Override
    public ObjectNode adjustSaved(ObjectNode conf, ObjectNode sc) {
        sc = sc.deepCopy();
        JsonNode mic = conf.path("stt").path("services").path("deepgram");
        sc.put("key", mic.path("key").asText(""));
        sc.remove("creditGone");
        if (mic.path("creditGone").asBoolean(false)) {
            sc.put("creditGone", true);
        }
        return sc;
    }

    @Override
    public void beforeKeep(ObjectNode sc) {
        sc.remove(List.of("key", "creditGone"));
    }

    @Override
    public void afterSave(ObjectNode conf, ObjectNode sc) {
        String k = sc.path("key").asText("");
        ObjectNode mic = micDeepgram(conf);
        if (!k.isEmpty() && !k.equals(mic.path("key").asText(""))) {
            // a new key: as POST /api/stt/config does, the mic's check and count start again
            mic.remove(List.of("checked", "creditGone", "balance"));
            mic.put("seconds", 0);
            mic.put("key", k);
            sc.put("spent", 0);
        }
    }

    @Override
    public AiError ownError(AiError e) {
        if (e.http() != 402) {
            return null;
        }
        // the project's credit is empty: the mic stops asking too, until a check or a new key (VOICE-12)
        settings.change(conf -> {
            micDeepgram(conf).put("creditGone", true);
            return true;
        });
        return new AiError("rate_limited", CREDIT_GONE, 429, 402, "free_limit");
    }

    @Override
    public List<Map<String, String>> voices(String base, String key) {
        List<Map<String, String>> out = new ArrayList<>();
        for (String[] v : VOICES) {
            out.add(voice("aura-2-" + v[0] + "-en", capitalized(v[0]), v[1], v[2]));
        }
        return out;
    }

    /** POST /v1/speak: MP3; speed only when the pace is not 1.0 (VOICE-13). */
    @Override
    public Audio speak(SpeakCall c) throws IOException {
        ObjectNode req = Json.MAPPER.createObjectNode();
        req.put("text", c.text());
        String url = c.base() + "/v1/speak?model=" + c.voice() + "&encoding=mp3"
                + (Math.abs(c.rate() - 1.0) > 0.01 ? "&speed=" + c.rate() : "");
        return audio(url, req, Map.of("Authorization", "Token " + c.key()), "audio/mpeg");
    }

    /** The mic's Deepgram settings, made when missing. */
    private static ObjectNode micDeepgram(ObjectNode conf) {
        ObjectNode stt = conf.get("stt") instanceof ObjectNode o ? o : conf.putObject("stt");
        ObjectNode services = stt.get("services") instanceof ObjectNode o ? o : stt.putObject("services");
        return services.get("deepgram") instanceof ObjectNode o ? o : services.putObject("deepgram");
    }
}
