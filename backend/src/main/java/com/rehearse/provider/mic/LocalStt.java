package com.rehearse.provider.mic;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.json.Json;
import com.rehearse.service.AiError;
import com.rehearse.service.LocalMic;
import com.rehearse.service.MicStream;
import com.rehearse.service.SpeechService;

import java.time.Duration;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Consumer;

/**
 * Rehearse mic, on local system (VOICE-16): Parakeet through the speech helper. The page sends 16 kHz mono 16-bit PCM;
 * the helper cuts it at each pause and writes each piece once, so each piece is one final line. English only, no key
 * terms, no key and no credit.
 */
public final class LocalStt implements LocalMic {

    public static final String ID = "local";

    /** Opening loads the model the first time (a few seconds); a piece of up to 15 s is written well within this. */
    static final Duration OPEN_LIMIT = Duration.ofSeconds(60);
    static final Duration PIECE_LIMIT = Duration.ofSeconds(30);

    private final SpeechService speech;

    public LocalStt(SpeechService speech) {
        this.speech = speech;
    }

    @Override
    public String id() {
        return ID;
    }

    @Override
    public String name() {
        return "Rehearse mic (on local system)";
    }

    @Override
    public boolean ready() {
        return speech.ready();
    }

    @Override
    public String setupCommand() {
        return speech.setupCommand();
    }

    @Override
    public MicStream open(String id, Consumer<MicStream> onStop) {
        SpeechService.Reply r;
        try {
            r = speech.ask(Json.MAPPER.createObjectNode().put("op", "open"), null, OPEN_LIMIT);
        } catch (SpeechService.Failed e) {
            boolean setup = e.code().equals("not_set_up") || e.code().equals("models_missing");
            throw new AiError(setup ? "setup" : "upstream_error", name() + " did not start, so Chrome listens.",
                    setup ? 400 : 502);
        }
        return new LocalStream(id, onStop, speech, r.json().path("id").asText());
    }

    /** One answer: the audio parts go to the helper in order, on one thread, so a sending request never waits. */
    static final class LocalStream extends MicStream {

        private final SpeechService speech;
        private final String helperId;
        private final ExecutorService worker = Executors.newSingleThreadExecutor(r -> {
            Thread t = new Thread(r, "local-mic");
            t.setDaemon(true);
            return t;
        });

        LocalStream(String id, Consumer<MicStream> onStop, SpeechService speech, String helperId) {
            super(id, ID, onStop);
            this.speech = speech;
            this.helperId = helperId;
        }

        @Override
        public boolean counted() {
            return false;
        }

        @Override
        public void sendAudio(byte[] part) {
            lastAudio = System.currentTimeMillis();
            if (done() || closing) {
                return;
            }
            worker.submit(() -> ask("feed", part));
        }

        @Override
        public void finish() {
            if (closing || done()) {
                return;
            }
            closing = true;
            closingAt = System.currentTimeMillis();
            worker.submit(() -> {
                ask("close", null);
                stop();
            });
            worker.shutdown();
        }

        @Override
        public void abort() {
            worker.shutdownNow();
            stop();
        }

        /** One request to the helper; its pieces become final lines. A failure ends the stream with an error line. */
        private void ask(String op, byte[] audio) {
            if (done()) {
                return;
            }
            ObjectNode req = Json.MAPPER.createObjectNode().put("op", op).put("id", helperId);
            try {
                SpeechService.Reply r = speech.ask(req, audio, PIECE_LIMIT);
                for (JsonNode piece : r.json().path("pieces")) {
                    offer(line(piece));
                    heard = Math.max(heard, piece.path("end").asDouble(0));
                }
                lastSent = System.currentTimeMillis();
            } catch (SpeechService.Failed e) {
                fail("upstream_error", "Rehearse mic stopped, so Chrome listens.");
                worker.shutdownNow();
                stop();
            }
        }

        /** The same line as a mic service's: {"text", "final": true, "words": [{"w", "c"}]}. */
        static String line(JsonNode piece) {
            ObjectNode o = Json.MAPPER.createObjectNode();
            o.put("text", piece.path("text").asText(""));
            o.put("final", true);
            ArrayNode words = o.putArray("words");
            for (JsonNode w : piece.path("words")) {
                ObjectNode x = words.addObject();
                x.put("w", w.path("w").asText(""));
                x.put("c", w.path("c").asDouble(1.0));
            }
            return o.toString();
        }
    }
}
