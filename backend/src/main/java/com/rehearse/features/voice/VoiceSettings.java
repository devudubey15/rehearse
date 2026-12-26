package com.rehearse.features.voice;

import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.storage.ConfigFile;

import java.util.List;
import java.util.function.Predicate;

/**
 * The voices' part of config.json (mode 600), "tts". The repository of the voice feature: every read and write of these settings goes here.
 */
public final class VoiceSettings {

    private final ConfigFile config;

    public VoiceSettings(ConfigFile config) {
        this.config = config;
    }

    public ObjectNode read() {
        return config.read();
    }

    /** Changes config.json under its lock; nothing is written when {@code edit} returns false. */
    public void change(Predicate<ObjectNode> edit) {
        synchronized (config) {
            ObjectNode conf = config.read();
            if (edit.test(conf)) {
                config.write(conf);
            }
        }
    }

    public static ObjectNode tts(ObjectNode conf) {
        return conf.get("tts") instanceof ObjectNode o ? o : conf.putObject("tts");
    }

    public static ObjectNode services(ObjectNode conf) {
        ObjectNode tts = tts(conf);
        return tts.get("services") instanceof ObjectNode o ? o : tts.putObject("services");
    }

    /** One service's settings under "tts", made when missing. */
    public static ObjectNode service(ObjectNode conf, String id) {
        ObjectNode services = services(conf);
        return services.get(id) instanceof ObjectNode o ? o : services.putObject(id);
    }

    /** Sets or clears (0) the time until which a service that reported a limit is left alone (VOICE-08). */
    public void setLimited(String id, long until) {
        change(conf -> {
            ObjectNode sc = service(conf, id);
            if (until <= 0) {
                return sc.remove("limitedUntil") != null;
            }
            sc.put("limitedUntil", until);
            return true;
        });
    }

    /** Marks a service's credit as used up (until a check, a new key or its next month), or clears that. */
    public void setCreditGone(String id, boolean gone, boolean onceCredit, long now) {
        change(conf -> {
            ObjectNode sc = service(conf, id);
            if (!gone) {
                if (!sc.has("creditGone")) {
                    return false;
                }
                sc.remove(List.of("creditGone", "creditUntil"));
                return true;
            }
            sc.put("creditGone", true);
            long reset = sc.path("balance").path("resetAt").asLong(0);
            sc.put("creditUntil", onceCredit ? 0 : reset > now ? reset : UsagePolicy.nextMonth(now));
            return true;
        });
    }

    /** Keeps a balance read from the service, unless the key changed meanwhile. */
    public void putBalance(String id, String key, ObjectNode balance) {
        change(conf -> {
            ObjectNode sc = service(conf, id);
            if (!sc.path("key").asText("").equals(key)) {
                return false;
            }
            sc.set("balance", balance);
            return true;
        });
    }
}
