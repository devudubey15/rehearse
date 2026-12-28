# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (c) 2026 Rehearse contributors. See speech/LICENSE.
"""Rehearse's speech helper: the local voice and mic (VOICE-15 to VOICE-17).

The Java backend starts this program and talks to it through standard input and output, one request at a time.
A request is one JSON line, followed by `bytes` raw bytes when it says so. A reply is one JSON line, followed by
`bytes` raw bytes when it says so. Nothing the user said or the helper heard is ever written to standard error:
only error codes (PRIV-07).

Requests:
  {"op": "ping"}                                         -> {"ok": true, "models": {...}, "version": 1}
  {"op": "voices"}                                       -> {"ok": true, "voices": [{"id", "name", "lang", "gender"}]}
  {"op": "speak", "voice", "text", "speed"}              -> {"ok": true, "bytes": N, "rate": R} + N bytes of WAV
  {"op": "open"}                                         -> {"ok": true, "id": "1"}
  {"op": "feed", "id", "bytes": N} + N bytes of PCM      -> {"ok": true, "pieces": [...]}
  {"op": "close", "id"}                                  -> {"ok": true, "pieces": [...]}
  {"op": "listen", "format": "webm" | "pcm", "bytes": N} -> {"ok": true, "words": [...], "text": "..."}
  {"op": "quit"}                                         -> {"ok": true}, then the helper ends

PCM is 16 kHz, mono, 16-bit little-endian. A piece is {"text", "start", "end", "words": [{"w", "start", "end", "c"}]}
with times in seconds from the start of the stream; "c" is the word's confidence from 0 to 1.
Errors are {"ok": false, "code": "not_set_up" | "bad_request" | "failed", "message": "..."}.
"""

import io
import json
import math
import os
import sys
import wave
from pathlib import Path

VERSION = 1
RATE = 16000
THREADS = max(1, min(4, int(os.environ.get("REHEARSE_SPEECH_THREADS", "4"))))

# The local voices (VOICE-15): id, name, gender. All are English with a US accent.
VOICES = [
    ("kokoro:am_michael", "Michael", "male"),
    ("kokoro:af_heart", "Heart", "female"),
    ("piper:en_US-ryan-medium", "Ryan", "male"),
    ("piper:en_US-lessac-medium", "Lessac", "female"),
]
PARAKEET = "parakeet-tdt-0.6b-v2"
PARAKEET_FILES = ["config.json", "decoder_joint-model.int8.onnx", "encoder-model.int8.onnx", "vocab.txt"]
KOKORO_FILES = ["kokoro/kokoro-v1.0.int8.onnx", "kokoro/voices-v1.0.bin"]
MAX_TEXT = 1000


def models_dir():
    """Where speech/setup.sh puts the models."""
    if os.environ.get("REHEARSE_SPEECH_MODELS"):
        return Path(os.environ["REHEARSE_SPEECH_MODELS"])
    data = os.environ.get("XDG_DATA_HOME") or os.path.join(os.path.expanduser("~"), ".local", "share")
    return Path(data) / "rehearse" / "speech" / "models"


class Failure(Exception):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code
        self.message = message


# ---------- the mic: cutting the audio at pauses ----------

FRAME = 320  # 20 ms at 16 kHz


class Segmenter:
    """Cuts a live recording into pieces at pauses, so each piece is written once (VOICE-16).

    A frame is speech when it is louder than the quiet level heard so far by a margin. A piece ends after
    `pause` seconds without speech, or, when it grows past `longest` seconds, at its quietest moment.
    """

    def __init__(self, pause=0.6, longest=15.0, margin_db=10.0, floor_db=-50.0):
        self.pause_frames = int(pause * RATE / FRAME)
        self.longest = int(longest * RATE / FRAME)
        self.margin_db = margin_db
        self.floor_db = floor_db
        self.noise_db = None
        self.rest = b""
        self.frames = []     # the current piece: list of (samples bytes, loud: bool, level dB)
        self.start = 0       # index of the piece's first frame from the start of the stream
        self.seen = 0        # frames seen so far
        self.quiet_run = 0
        self.has_speech = False

    def _level(self, chunk):
        import numpy as np
        samples = np.frombuffer(chunk, dtype="<i2").astype(np.float64)
        if samples.size == 0:
            return -120.0
        rms = math.sqrt(float(np.mean(samples * samples))) / 32768.0
        return 20 * math.log10(rms) if rms > 0 else -120.0

    def _loud(self, level):
        """Speech is louder than the quiet level by the margin. The quiet level starts at the floor, falls at once to
        anything quieter, and rises slowly only while there is no speech, so a room with a fan is learnt."""
        if self.noise_db is None:
            self.noise_db = self.floor_db
        loud = level > max(self.floor_db, self.noise_db + self.margin_db)
        if level < self.noise_db:
            self.noise_db = level
        elif not loud:
            self.noise_db += 0.05 * (level - self.noise_db)
        return loud

    def feed(self, data):
        """Takes PCM bytes; returns the finished pieces as (start frame, PCM bytes)."""
        data = self.rest + data
        whole = len(data) - len(data) % (FRAME * 2)
        self.rest = data[whole:]
        out = []
        for i in range(0, whole, FRAME * 2):
            chunk = data[i:i + FRAME * 2]
            level = self._level(chunk)
            loud = self._loud(level)
            self.frames.append((chunk, loud, level))
            self.seen += 1
            if loud:
                self.has_speech = True
                self.quiet_run = 0
            else:
                self.quiet_run += 1
            if self.has_speech and self.quiet_run >= self.pause_frames:
                out.append(self._cut(len(self.frames)))
            elif len(self.frames) >= self.longest:
                piece = self._cut(self._quietest())
                if piece is not None:
                    out.append(piece)
            elif not self.has_speech and len(self.frames) > 25:
                # Keep only the last 0.5 s of silence before speech starts.
                drop = len(self.frames) - 25
                self.frames = self.frames[drop:]
                self.start += drop
        return [p for p in out if p is not None]

    def _quietest(self):
        """The frame index in the last 3 s where a 0.2 s window is quietest."""
        window = 10
        lo = max(window, len(self.frames) - 150)
        best, best_at = None, len(self.frames)
        for end in range(lo, len(self.frames) + 1):
            level = sum(f[2] for f in self.frames[end - window:end])
            if best is None or level < best:
                best, best_at = level, end
        return best_at

    def _cut(self, at):
        frames, self.frames = self.frames[:at], self.frames[at:]
        start, self.start = self.start, self.start + at
        speech = any(f[1] for f in frames)
        self.has_speech = any(f[1] for f in self.frames)
        self.quiet_run = 0
        if not speech:
            return None
        return start, b"".join(f[0] for f in frames)

    def flush(self):
        """The last piece, when the answer ends."""
        if self.rest:
            self.frames.append((self.rest + b"\0" * (FRAME * 2 - len(self.rest)), False, -120.0))
            self.rest = b""
        piece = self._cut(len(self.frames)) if self.frames else None
        return [piece] if piece is not None else []


# ---------- the models ----------

class Engine:
    """Loads each model the first time it is needed and keeps it."""

    def __init__(self, root):
        self.root = root
        self.asr = None
        self.kokoro = None
        self.pipers = {}

    def have(self):
        return {
            "parakeet": all((self.root / PARAKEET / f).is_file() for f in PARAKEET_FILES),
            "kokoro": all((self.root / f).is_file() for f in KOKORO_FILES),
            "piper": all((self.root / "piper" / f"{v[0][6:]}.onnx").is_file() for v in VOICES if v[0].startswith("piper:")),
        }

    def _options(self):
        import onnxruntime as ort
        so = ort.SessionOptions()
        so.intra_op_num_threads = THREADS
        so.inter_op_num_threads = 1
        return so

    # The mic.

    def recognizer(self):
        if self.asr is None:
            if not self.have()["parakeet"]:
                raise Failure("not_set_up", "The mic model is missing.")
            import onnx_asr
            model = onnx_asr.load_model("nemo-parakeet-tdt-0.6b-v2", str(self.root / PARAKEET),
                                        quantization="int8", sess_options=self._options())
            self.asr = model.with_timestamps()
        return self.asr

    def recognize(self, pcm, offset=0.0):
        """PCM bytes to a piece: its text and its words with times and confidence."""
        import numpy as np
        audio = np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768.0
        if audio.size < RATE // 10:
            return {"text": "", "start": offset, "end": offset, "words": []}
        result = self.recognizer().recognize(audio, sample_rate=RATE)
        words = to_words(result, offset)
        return {"text": result.text.strip(), "start": round(offset, 2),
                "end": round(offset + audio.size / RATE, 2), "words": words}

    # The voice.

    def speak(self, voice, text, speed):
        if voice.startswith("kokoro:"):
            return self._kokoro(voice[7:], text, speed)
        if voice.startswith("piper:"):
            return self._piper(voice[6:], text, speed)
        raise Failure("bad_request", "Unknown voice.")

    def _kokoro(self, name, text, speed):
        if self.kokoro is None:
            if not self.have()["kokoro"]:
                raise Failure("not_set_up", "The Kokoro voice is missing.")
            import onnxruntime as ort
            from kokoro_onnx import Kokoro
            session = ort.InferenceSession(str(self.root / KOKORO_FILES[0]), sess_options=self._options(),
                                           providers=["CPUExecutionProvider"])
            self.kokoro = Kokoro.from_session(session, str(self.root / KOKORO_FILES[1]))
        if name not in self.kokoro.get_voices():
            raise Failure("bad_request", "Unknown voice.")
        audio, rate = self.kokoro.create(text, voice=name, speed=speed, lang="en-us")
        return wav_bytes(audio, rate)

    def _piper(self, name, text, speed):
        voice = self.pipers.get(name)
        if voice is None:
            path = self.root / "piper" / f"{name}.onnx"
            if not path.is_file():
                raise Failure("not_set_up", "The Piper voice is missing.")
            import onnxruntime as ort
            from piper_tts import PiperConfig, PiperVoice
            with open(f"{path}.json", encoding="utf-8") as f:
                config = PiperConfig.from_dict(json.load(f))
            session = ort.InferenceSession(str(path), sess_options=self._options(), providers=["CPUExecutionProvider"])
            voice = PiperVoice(session=session, config=config, download_dir=self.root / "piper")
            self.pipers[name] = voice
        from piper_tts import SynthesisConfig
        out = io.BytesIO()
        with wave.open(out, "wb") as w:
            voice.synthesize_wav(text, w, syn_config=SynthesisConfig(length_scale=1.0 / speed))
        return out.getvalue(), voice.config.sample_rate


def to_words(result, offset):
    """Joins the model's tokens into words. A token starting with a space starts a new word."""
    tokens = result.tokens or []
    starts = result.timestamps or []
    ends = getattr(result, "end_timestamps", None) or []
    probs = result.logprobs or []
    words = []
    for i, tok in enumerate(tokens):
        start = starts[i] if i < len(starts) else 0.0
        end = ends[i] if i < len(ends) else start + 0.08
        lp = probs[i] if i < len(probs) else 0.0
        if not words or tok.startswith(" "):
            words.append({"w": tok.strip(), "start": start, "end": end, "lp": lp})
        else:
            words[-1]["w"] += tok
            words[-1]["end"] = end
            words[-1]["lp"] = min(words[-1]["lp"], lp)
    out = []
    for w in words:
        if not w["w"]:
            continue
        out.append({"w": w["w"], "start": round(offset + w["start"], 2), "end": round(offset + w["end"], 2),
                    "c": round(math.exp(w["lp"]), 2)})
    return out


def wav_bytes(audio, rate):
    import numpy as np
    pcm = (np.clip(audio, -1.0, 1.0) * 32767).astype("<i2").tobytes()
    out = io.BytesIO()
    with wave.open(out, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(pcm)
    return out.getvalue(), rate


def decode_webm(data):
    """A saved recording (Opus in WebM) to 16 kHz mono PCM bytes."""
    import av
    out = bytearray()
    try:
        with av.open(io.BytesIO(data), mode="r") as container:
            resampler = av.AudioResampler(format="s16", layout="mono", rate=RATE)
            for frame in container.decode(audio=0):
                for f in resampler.resample(frame):
                    out += bytes(f.planes[0])[:f.samples * 2]
            for f in resampler.resample(None):
                out += bytes(f.planes[0])[:f.samples * 2]
    except av.error.FFmpegError:
        raise Failure("bad_request", "The recording could not be read.")
    return bytes(out)


# ---------- the protocol ----------

class Helper:
    def __init__(self, engine):
        self.engine = engine
        self.streams = {}
        self.next_id = 1

    def handle(self, req, payload):
        op = req.get("op")
        if op == "ping":
            return {"ok": True, "models": self.engine.have(), "version": VERSION}, None
        if op == "voices":
            return {"ok": True, "voices": [{"id": i, "name": n, "lang": "en-US", "gender": g} for i, n, g in VOICES]}, None
        if op == "speak":
            text = str(req.get("text") or "").strip()
            voice = str(req.get("voice") or VOICES[0][0])
            speed = float(req.get("speed") or 1.0)
            if not text or len(text) > MAX_TEXT or not 0.5 <= speed <= 2.0:
                raise Failure("bad_request", "Text or speed is out of range.")
            audio, rate = self.engine.speak(voice, text, speed)
            return {"ok": True, "bytes": len(audio), "rate": rate}, audio
        if op == "open":
            self.engine.recognizer()
            sid = str(self.next_id)
            self.next_id += 1
            self.streams = {sid: Segmenter()}  # one live stream at a time
            return {"ok": True, "id": sid}, None
        if op in ("feed", "close"):
            seg = self.streams.get(str(req.get("id")))
            if seg is None:
                raise Failure("bad_request", "Unknown stream.")
            parts = seg.feed(payload or b"") if op == "feed" else seg.flush()
            if op == "close":
                self.streams.pop(str(req.get("id")), None)
            pieces = [self.engine.recognize(pcm, start * FRAME / RATE) for start, pcm in parts]
            return {"ok": True, "pieces": [p for p in pieces if p["text"]]}, None
        if op == "listen":
            fmt = req.get("format")
            if fmt not in ("webm", "pcm") or not payload:
                raise Failure("bad_request", "Unknown audio.")
            pcm = decode_webm(payload) if fmt == "webm" else payload
            seg = Segmenter(pause=0.6, longest=25.0)
            parts = seg.feed(pcm) + seg.flush()
            pieces = [self.engine.recognize(p, start * FRAME / RATE) for start, p in parts]
            words = [w for p in pieces for w in p["words"]]
            return {"ok": True, "words": words, "text": " ".join(p["text"] for p in pieces if p["text"])}, None
        if op == "quit":
            return {"ok": True}, None
        raise Failure("bad_request", "Unknown request.")


def read_exact(stream, n):
    data = bytearray()
    while len(data) < n:
        part = stream.read(n - len(data))
        if not part:
            raise EOFError
        data += part
    return bytes(data)


def main():
    try:
        os.nice(10)
    except OSError:
        pass
    inp, out = sys.stdin.buffer, sys.stdout.buffer
    helper = Helper(Engine(models_dir()))
    while True:
        line = inp.readline()
        if not line:
            return
        payload, req = None, None
        try:
            req = json.loads(line)
            n = int(req.get("bytes") or 0)
            if n < 0 or n > 64 * 1024 * 1024:
                raise Failure("bad_request", "Too many bytes.")
            payload = read_exact(inp, n) if n else None
            reply, data = helper.handle(req, payload)
        except EOFError:
            return
        except Failure as e:
            reply, data = {"ok": False, "code": e.code, "message": e.message}, None
        except (ValueError, TypeError):
            reply, data = {"ok": False, "code": "bad_request", "message": "The request could not be read."}, None
        except Exception as e:  # the error's type only, never its message (PRIV-07)
            print(f"speech helper error: {type(e).__name__}", file=sys.stderr, flush=True)
            reply, data = {"ok": False, "code": "failed", "message": "The speech helper failed."}, None
        out.write((json.dumps(reply) + "\n").encode("utf-8"))
        if data:
            out.write(data)
        out.flush()
        if reply.get("ok") and isinstance(req, dict) and req.get("op") == "quit":
            return


if __name__ == "__main__":
    main()
