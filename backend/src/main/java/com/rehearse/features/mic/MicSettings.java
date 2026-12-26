package com.rehearse.features.mic;

import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.json.Json;
import com.rehearse.storage.ConfigFile;

import java.util.function.Consumer;
import java.util.function.Predicate;

/** The mic's part of config.json (mode 600), "stt": which mic to use and each service's key, check and count. */
public final class MicSettings {

    private final ConfigFile config;

    public MicSettings(ConfigFile config) {
        this.config = config;
    }

    public ObjectNode read() {
        return config.read();
    }

    /** One service's saved settings; an empty object when none are saved. */
    public static ObjectNode saved(ObjectNode conf, String id) {
        return conf.path("stt").path("services").get(id) instanceof ObjectNode o ? o : Json.MAPPER.createObjectNode();
    }

    public static ObjectNode stt(ObjectNode conf) {
        return conf.get("stt") instanceof ObjectNode o ? o : conf.putObject("stt");
    }

    public static ObjectNode services(ObjectNode conf) {
        ObjectNode stt = stt(conf);
        return stt.get("services") instanceof ObjectNode o ? o : stt.putObject("services");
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

    /** Runs {@code change} on a copy of one service's settings and saves it. */
    public void changeService(String id, Consumer<ObjectNode> change) {
        change(conf -> {
            ObjectNode sc = saved(conf, id).deepCopy();
            change.accept(sc);
            services(conf).set(id, sc);
            return true;
        });
    }
}
