package com.rehearse.provider.voice;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.model.Audio;
import com.rehearse.service.Upstream;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Microsoft Azure Speech: needs a region; 500,000 free neural characters a month (VOICE-07). */
public final class AzureTts extends BaseTts {

    public AzureTts(Upstream upstream) {
        super(upstream, "azure", "Microsoft Azure Speech", "en-IN-NeerjaNeural", "https://portal.azure.com/");
    }

    @Override
    public boolean needsRegion() {
        return true;
    }

    @Override
    public String base(ObjectNode sc) {
        return "https://" + sc.path("region").asText() + ".tts.speech.microsoft.com";
    }

    @Override
    public String limitEvery() {
        return "month";
    }

    @Override
    public String type(String voice) {
        return "neural";
    }

    @Override
    public Long free(String type) {
        return 500_000L;
    }

    @Override
    public List<Map<String, String>> voices(String base, String key) {
        List<Map<String, String>> out = new ArrayList<>();
        JsonNode j = upstream.getJson(base + "/cognitiveservices/voices/list",
                Map.of("Ocp-Apim-Subscription-Key", key), name());
        for (JsonNode v : j) {
            String lang = v.path("Locale").asText("");
            String id = v.path("ShortName").asText("");
            if ((lang.equals("en-IN") || lang.equals("hi-IN")) && !id.isEmpty()) {
                String name = v.path("LocalName").asText(v.path("DisplayName").asText(id));
                out.add(voice(id, name, lang, v.path("Gender").asText("")));
            }
        }
        return out;
    }

    @Override
    public Audio speak(SpeakCall c) {
        String voiceLang = c.voice().matches("^[a-z]{2}-[A-Z]{2}-.*") ? c.voice().substring(0, 5) : c.lang();
        int percent = (int) Math.round((c.rate() - 1.0) * 100);
        String ssml = "<speak version='1.0' xml:lang='" + voiceLang + "' xmlns='http://www.w3.org/2001/10/synthesis'>"
                + "<voice name='" + c.voice() + "'><prosody rate='" + (percent >= 0 ? "+" : "") + percent + "%'>"
                + xml(c.text())
                + "</prosody></voice></speak>";
        Map<String, String> h = new LinkedHashMap<>();
        h.put("Ocp-Apim-Subscription-Key", c.key());
        h.put("Content-Type", "application/ssml+xml");
        h.put("X-Microsoft-OutputFormat", "audio-24khz-48kbitrate-mono-mp3");
        h.put("User-Agent", "rehearse");
        return audio(c.base() + "/cognitiveservices/v1", ssml.getBytes(StandardCharsets.UTF_8), h, "audio/mpeg");
    }

    private static String xml(String t) {
        return t.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;")
                .replace("'", "&apos;");
    }
}
