package com.rehearse.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rehearse.common.error.ApiException;
import com.rehearse.common.json.Json;
import com.rehearse.repository.RecordingRepository;

import java.time.Duration;
import java.util.Locale;

/**
 * Listen to your answer (SCORE-29, docs/api/02-interview.md and 03-scorecards.md): the page sends each spoken answer's
 * recording once; it is saved with the ongoing interview, moves to the scorecard with it, and goes to the trash with
 * it. Recordings are never logged and never sent anywhere (PRIV-07).
 */
public final class RecordingService {

    /** The largest recording: about 9 hours of speech at 16 kbit/s, so in practice never reached. */
    public static final long MAX_BYTES = 16L * 1024 * 1024;

    /** The second listen's time limit: this much, plus one second per second of audio (16 kbit/s is 2,000 bytes). */
    private static final Duration LISTEN_BASE = Duration.ofSeconds(60);

    private final RecordingRepository recordings;
    private final SpeechService speech;

    public RecordingService(RecordingRepository recordings, SpeechService speech) {
        this.recordings = recordings;
        this.speech = speech;
    }

    /**
     * Saves the recording of turn {@code n} of the ongoing interview. {@code interviewId}, when sent, must name it, so
     * a late upload never lands in a newer interview.
     */
    public void save(int n, String interviewId, String contentType, byte[] audio) {
        if (!isAudio(contentType, audio)) {
            throw ApiException.badRequest("Send the answer's recording as audio/webm.");
        }
        recordings.writeVoid(() -> {
            ObjectNode state = recordings.interviewState();
            if (state == null) {
                throw ApiException.notFound("There is no ongoing interview.");
            }
            if (interviewId != null && !interviewId.equals(state.path("id").asText())) {
                throw ApiException.conflict("This recording belongs to another interview.");
            }
            recordings.putInterviewRecording(n, audio);
        });
    }

    /** {"items": [{"n", "bytes"}]} of a scorecard. */
    public ObjectNode list(String scorecardId) {
        mustExist(scorecardId);
        ObjectNode out = Json.MAPPER.createObjectNode();
        ArrayNode items = out.putArray("items");
        for (RecordingRepository.Item i : recordings.list(scorecardId)) {
            items.addObject().put("n", i.n()).put("bytes", i.bytes());
        }
        return out;
    }

    /** The audio of one answer. */
    public byte[] audio(String scorecardId, int n) {
        mustExist(scorecardId);
        byte[] audio = recordings.read(scorecardId, n);
        if (audio == null) {
            throw ApiException.notFound("This answer has no recording.");
        }
        return audio;
    }

    /**
     * The second listen of ENG-07 (docs/api/08-voice.md): the mic model on local system listens to answer {@code n}'s
     * recording again. → {"words": [{"w", "start", "end", "c"?}]}, times in seconds from the start of the recording.
     */
    public ObjectNode listen(String scorecardId, int n) {
        if (!speech.ready()) {
            throw new ApiException(400, "setup", "Set up the voice and mic on local system first.");
        }
        byte[] audio = audio(scorecardId, n);
        ObjectNode ask = Json.MAPPER.createObjectNode().put("op", "listen").put("format", "webm");
        SpeechService.Reply reply;
        try {
            reply = speech.ask(ask, audio, LISTEN_BASE.plusSeconds(audio.length / 2000));
        } catch (SpeechService.Failed e) {
            boolean setup = e.code().equals("not_set_up") || e.code().equals("models_missing");
            throw setup ? new ApiException(400, "setup", "Set up the voice and mic on local system first.")
                    : new ApiException(502, "upstream_error", "The mic on local system could not listen to it.");
        }
        ObjectNode out = Json.MAPPER.createObjectNode();
        ArrayNode words = out.putArray("words");
        for (JsonNode w : reply.json().path("words")) {
            if (!w.path("w").isTextual() || !w.path("start").isNumber() || !w.path("end").isNumber()) {
                continue;
            }
            ObjectNode o = words.addObject();
            o.put("w", w.path("w").asText());
            o.put("start", w.path("start").asDouble()).put("end", w.path("end").asDouble());
            if (w.path("c").isNumber()) {
                o.put("c", w.path("c").asDouble());
            }
        }
        return out;
    }

    /** {"count", "bytes"} over all scorecards, for Settings › Voice. */
    public ObjectNode totals() {
        long[] t = recordings.totals();
        return Json.MAPPER.createObjectNode().put("count", t[0]).put("bytes", t[1]);
    }

    private void mustExist(String scorecardId) {
        if (!recordings.scorecardExists(scorecardId)) {
            throw ApiException.notFound("No such scorecard.");
        }
    }

    /** WebM (the EBML start) or Ogg, and a matching Content-Type. */
    static boolean isAudio(String contentType, byte[] audio) {
        String type = contentType == null ? "" : contentType.toLowerCase(Locale.ROOT).split(";")[0].strip();
        if (audio == null || audio.length < 4) {
            return false;
        }
        boolean webm = (audio[0] & 0xff) == 0x1a && (audio[1] & 0xff) == 0x45 && (audio[2] & 0xff) == 0xdf
                && (audio[3] & 0xff) == 0xa3;
        boolean ogg = audio[0] == 'O' && audio[1] == 'g' && audio[2] == 'g' && audio[3] == 'S';
        return type.equals("audio/webm") && webm || type.equals("audio/ogg") && ogg;
    }
}
