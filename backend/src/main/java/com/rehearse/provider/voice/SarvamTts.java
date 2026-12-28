package com.rehearse.provider.voice;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.json.Json;
import com.rehearse.model.Audio;
import com.rehearse.service.AiError;
import com.rehearse.service.Upstream;
import com.rehearse.service.UsagePolicy;
import com.rehearse.service.VoiceSettings;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * Sarvam AI: ₹100 of credit once, on sign-up (not each month; it never expires and all its APIs share it), and
 * bulbul:v3 costs ₹3 per 1,000 characters (sarvam.ai/api-pricing, read on 2026-12-24). So the app counts every
 * character spoken with the saved key and stops at 90% of about 33,333.
 */
public final class SarvamTts extends BaseTts {

    public static final String MODEL = "bulbul:v3";
    public static final long CREDIT_INR = 100;
    public static final long INR_PER_1000 = 3;
    public static final long CREDIT_CHARS = CREDIT_INR * 1000 / INR_PER_1000;

    /**
     * Sarvam has no voice list to ask for, so these are the documented bulbul:v3 speakers (Sarvam does not say which is
     * male or female).
     */
    static final List<String> VOICES = List.of(
            "shubh", "aditya", "ritu", "priya", "neha", "rahul", "pooja", "rohan",
            "simran", "kavya", "amit", "dev", "ishita", "shreya", "ratan", "varun",
            "manan", "sumit", "roopa", "kabir", "aayan", "ashutosh", "advait", "anand",
            "tanya", "tarun", "sunny", "mani", "gokul", "vijay", "shruti", "suhani",
            "mohit", "kavitha", "rehan", "soham", "rupali");

    private static final String CREDIT_GONE = "Sarvam AI's credit is used up, so the browser voice speaks."
            + " Add credit on Sarvam AI and press Check, or save another account's key.";

    private final VoiceSettings settings;

    public SarvamTts(Upstream upstream, VoiceSettings settings) {
        super(upstream, "sarvam", "Sarvam AI", "shubh", "https://dashboard.sarvam.ai/");
        this.settings = settings;
    }

    @Override
    public String base(ObjectNode sc) {
        return "https://api.sarvam.ai";
    }

    @Override
    public String engine() {
        return MODEL;
    }

    @Override
    public boolean knowsVoice(String voice) {
        return VOICES.contains(voice);
    }

    /** Characters spoken with the saved key since it was saved (before 2026-12-24: the monthly counts). */
    static long spent(ObjectNode conf) {
        JsonNode sc = conf.path("tts").path("services").path("sarvam");
        if (sc.has("spent")) {
            return sc.path("spent").asLong(0);
        }
        long sum = 0;
        for (JsonNode month : conf.path("tts").path("used").path("sarvam")) {
            for (JsonNode n : month) {
                sum += n.asLong(0);
            }
        }
        return sum;
    }

    @Override
    public void usage(ObjectNode u, ObjectNode conf, ObjectNode sc, Long free, long now) {
        // a one-time credit, not a monthly free amount
        u.put("period", "once");
        u.put("chars", spent(conf));
        u.put("free", CREDIT_CHARS);
        u.put("stopAt", UsagePolicy.stopAt(CREDIT_CHARS));
        u.put("creditInr", CREDIT_INR);
        u.put("inrPer1000", INR_PER_1000);
        u.put("creditGone", sc.path("creditGone").asBoolean(false));
    }

    @Override
    public void checkLimit(ObjectNode conf, ObjectNode sc, String lang, String text, String type, Long free, long now) {
        if (sc.path("creditGone").asBoolean(false)) {
            throw new AiError("rate_limited", CREDIT_GONE, 429, 402, "free_limit");
        }
        if (spent(conf) + text.length() > UsagePolicy.stopAt(CREDIT_CHARS)) {
            throw new AiError("rate_limited",
                    "90% of Sarvam AI's free credit is used (the app's count), so the browser voice speaks,"
                    + " and it never costs money. Save another account's key to use Sarvam AI again.", 429, 0,
                    "free_limit");
        }
    }

    @Override
    public void count(ObjectNode conf, long chars, long now) {
        long before = spent(conf);
        VoiceSettings.service(conf, id()).put("spent", before + chars);
    }

    @Override
    public void onNewKey(ObjectNode sc) {
        // a new key is most likely a new account with its own ₹100 of credit
        sc.put("spent", 0);
        sc.remove("creditGone");
    }

    @Override
    public void onCheck() {
        // the user may have added credit on Sarvam AI; a 402 sets it again
        settings.change(conf -> conf.path("tts").path("services").path("sarvam") instanceof ObjectNode o
                && o.remove("creditGone") != null);
    }

    @Override
    public AiError ownError(AiError e) {
        if (e.http() != 402) {
            return null;
        }
        // 402 Payment Required: the account's credit is empty, and no retry clears it
        settings.change(conf -> {
            VoiceSettings.service(conf, id()).put("creditGone", true);
            return true;
        });
        return new AiError("rate_limited", CREDIT_GONE, 429, 402, "free_limit");
    }

    @Override
    public List<Map<String, String>> voices(String base, String key) {
        List<Map<String, String>> out = new ArrayList<>();
        for (String v : VOICES) {
            out.add(voice(v, capitalized(v), "en-IN", ""));
        }
        return out;
    }

    @Override
    public Audio speak(SpeakCall c) throws IOException {
        ObjectNode req = Json.MAPPER.createObjectNode();
        req.put("text", c.text());
        req.put("language_code", c.lang());
        req.put("speaker", c.voice());
        req.put("pace", c.rate());
        req.put("model", MODEL);
        JsonNode j = postJson(c.base() + "/text-to-speech", req, Map.of("api-subscription-key", c.key()));
        return new Audio(decode(j.path("audios").path(0).asText("")), "audio/wav");
    }
}
