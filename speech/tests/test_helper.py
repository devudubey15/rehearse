# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (c) 2026 Rehearse contributors. See speech/LICENSE.
"""Tests for speech/helper.py (VOICE-15 to VOICE-17).

Run with the helper's own Python, after speech/setup.sh:
  ~/.local/share/rehearse/speech/venv/bin/python -m unittest discover -s speech/tests
The model tests are skipped when the models are not set up. They speak a line with Piper and give it to the mic, so
no recording of a person is needed.
"""

import io
import json
import math
import os
import struct
import subprocess
import sys
import time
import unittest
import wave
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
import helper  # noqa: E402

RATE = helper.RATE


def tone(seconds, freq=220.0, level=0.3):
    n = int(seconds * RATE)
    return b"".join(struct.pack("<h", int(level * 32767 * math.sin(2 * math.pi * freq * i / RATE))) for i in range(n))


def quiet(seconds, level=0.0005):
    n = int(seconds * RATE)
    return b"".join(struct.pack("<h", int(level * 32767 * math.sin(i))) for i in range(n))


class SegmenterTest(unittest.TestCase):
    def feed_all(self, seg, pcm, part=8000):
        out = []
        for i in range(0, len(pcm), part):
            out += seg.feed(pcm[i:i + part])
        return out

    def test_cuts_at_a_pause(self):
        seg = helper.Segmenter()
        pcm = quiet(0.5) + tone(1.0) + quiet(1.0) + tone(1.0) + quiet(1.0)
        pieces = self.feed_all(seg, pcm) + seg.flush()
        self.assertEqual(len(pieces), 2)
        first_start = pieces[0][0] * helper.FRAME / RATE
        second_start = pieces[1][0] * helper.FRAME / RATE
        self.assertLess(first_start, 0.6)
        self.assertGreater(second_start, 1.4)

    def test_short_gaps_stay_in_one_piece(self):
        seg = helper.Segmenter()
        pcm = tone(0.8) + quiet(0.3) + tone(0.8) + quiet(1.0)
        pieces = self.feed_all(seg, pcm) + seg.flush()
        self.assertEqual(len(pieces), 1)

    def test_silence_gives_nothing(self):
        seg = helper.Segmenter()
        self.assertEqual(self.feed_all(seg, quiet(3.0)) + seg.flush(), [])

    def test_a_long_piece_is_cut(self):
        seg = helper.Segmenter(longest=5.0)
        pieces = self.feed_all(seg, tone(12.0)) + seg.flush()
        self.assertGreaterEqual(len(pieces), 3)
        total = sum(len(p[1]) for p in pieces) / 2 / RATE
        self.assertAlmostEqual(total, 12.0, delta=0.6)

    def test_odd_byte_counts(self):
        seg = helper.Segmenter()
        pcm = tone(1.0) + quiet(1.0)
        pieces = self.feed_all(seg, pcm, part=333) + seg.flush()
        self.assertEqual(len(pieces), 1)


class Running:
    """The helper as the backend runs it: a child process with JSON lines on its standard input and output."""

    def __init__(self):
        env = dict(os.environ, REHEARSE_SPEECH_THREADS="4")
        self.p = subprocess.Popen([sys.executable, str(HERE / "helper.py")], stdin=subprocess.PIPE,
                                  stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=env)

    def ask(self, req, data=None):
        if data is not None:
            req = dict(req, bytes=len(data))
        self.p.stdin.write((json.dumps(req) + "\n").encode())
        if data:
            self.p.stdin.write(data)
        self.p.stdin.flush()
        reply = json.loads(self.p.stdout.readline())
        body = self.p.stdout.read(reply["bytes"]) if reply.get("ok") and reply.get("bytes") else None
        return reply, body

    def close(self):
        try:
            self.ask({"op": "quit"})
        finally:
            self.p.wait(timeout=10)


def to_pcm16k(wav):
    """WAV bytes at any rate to 16 kHz mono PCM, with av's resampler (as the helper reads recordings)."""
    import av
    out = bytearray()
    with av.open(io.BytesIO(wav)) as c:
        r = av.AudioResampler(format="s16", layout="mono", rate=RATE)
        for frame in c.decode(audio=0):
            for f in r.resample(frame):
                out += bytes(f.planes[0])[:f.samples * 2]
        for f in r.resample(None):
            out += bytes(f.planes[0])[:f.samples * 2]
    return bytes(out)


def to_webm(pcm):
    """16 kHz PCM to Opus in WebM, like the page's MediaRecorder."""
    import av
    import numpy as np
    buf = io.BytesIO()
    with av.open(buf, mode="w", format="webm") as c:
        s = c.add_stream("libopus", rate=48000, layout="mono")
        samples = np.frombuffer(pcm, dtype="<i2").reshape(1, -1)
        frame = av.AudioFrame.from_ndarray(samples, format="s16", layout="mono")
        frame.rate = RATE
        r = av.AudioResampler(format="s16", layout="mono", rate=48000)
        for f in r.resample(frame) + r.resample(None):
            for packet in s.encode(f):
                c.mux(packet)
        for packet in s.encode(None):
            c.mux(packet)
    return buf.getvalue()


def words(text):
    return [w.strip(".,?!").lower() for w in text.split()]


HAVE = helper.Engine(helper.models_dir()).have()


@unittest.skipUnless(all(HAVE.values()), "the models are not set up (speech/setup.sh)")
class HelperTest(unittest.TestCase):
    LINE = "A hash map stores keys and values, and it finds a value by its key in constant time."

    @classmethod
    def setUpClass(cls):
        cls.h = Running()

    @classmethod
    def tearDownClass(cls):
        cls.h.close()

    def test_ping_and_voices(self):
        reply, _ = self.h.ask({"op": "ping"})
        self.assertTrue(reply["ok"])
        self.assertEqual(reply["models"], {"parakeet": True, "kokoro": True, "piper": True})
        reply, _ = self.h.ask({"op": "voices"})
        self.assertEqual(reply["voices"][0]["id"], "kokoro:am_michael")

    def speak(self, voice, text=LINE, speed=1.0):
        t = time.time()
        reply, body = self.h.ask({"op": "speak", "voice": voice, "text": text, "speed": speed})
        self.assertTrue(reply["ok"], reply)
        with wave.open(io.BytesIO(body)) as w:
            seconds = w.getnframes() / w.getframerate()
            self.assertEqual(w.getframerate(), reply["rate"])
        return body, seconds, time.time() - t

    def test_every_voice_speaks(self):
        for voice in ("piper:en_US-ryan-medium", "piper:en_US-lessac-medium", "kokoro:am_michael", "kokoro:af_heart"):
            _, seconds, took = self.speak(voice, "Tell me about yourself.")
            self.assertGreater(seconds, 0.7, voice)
            print(f"\n  {voice}: {seconds:.1f} s of audio in {took:.1f} s", file=sys.stderr)

    def test_speed_changes_the_length(self):
        _, slow, _ = self.speak("piper:en_US-ryan-medium", speed=0.8)
        _, fast, _ = self.speak("piper:en_US-ryan-medium", speed=1.25)
        self.assertGreater(slow, fast * 1.3)

    def test_bad_requests(self):
        reply, _ = self.h.ask({"op": "speak", "voice": "kokoro:nobody", "text": "Hello."})
        self.assertEqual(reply["code"], "bad_request")
        reply, _ = self.h.ask({"op": "speak", "voice": "piper:en_US-ryan-medium", "text": ""})
        self.assertEqual(reply["code"], "bad_request")
        reply, _ = self.h.ask({"op": "feed", "id": "99"}, b"\0\0")
        self.assertEqual(reply["code"], "bad_request")
        reply, _ = self.h.ask({"op": "nothing"})
        self.assertEqual(reply["code"], "bad_request")
        reply, _ = self.h.ask({"op": "listen", "format": "webm"}, b"not audio at all")
        self.assertEqual(reply["code"], "bad_request")

    def test_the_mic_writes_each_piece_after_a_pause(self):
        one, _, _ = self.speak("piper:en_US-ryan-medium", "A hash map stores keys and values.")
        two, _, _ = self.speak("piper:en_US-ryan-medium", "It finds a value by its key.")
        pcm = quiet(0.4) + to_pcm16k(one) + quiet(1.2) + to_pcm16k(two) + quiet(0.3)
        reply, _ = self.h.ask({"op": "open"})
        sid = reply["id"]
        pieces, part = [], RATE // 2  # 250 ms of 16-bit audio
        for i in range(0, len(pcm), part):
            reply, _ = self.h.ask({"op": "feed", "id": sid}, pcm[i:i + part])
            self.assertTrue(reply["ok"], reply)
            pieces += reply["pieces"]
        written_before_end = len(pieces)
        reply, _ = self.h.ask({"op": "close", "id": sid})
        pieces += reply["pieces"]
        self.assertGreaterEqual(written_before_end, 1, "the first piece is written at the pause, not at the end")
        text = " ".join(p["text"] for p in pieces)
        for w in ("hash", "map", "stores", "keys", "values", "finds", "value", "key"):
            self.assertIn(w, words(text), text)
        times = [w["start"] for p in pieces for w in p["words"]]
        self.assertEqual(times, sorted(times))
        self.assertTrue(all(0 <= w["c"] <= 1 for p in pieces for w in p["words"]))

    def test_listen_to_a_recording(self):
        body, seconds, _ = self.speak("kokoro:am_michael")
        pcm = to_pcm16k(body)
        webm = to_webm(pcm)
        t = time.time()
        reply, _ = self.h.ask({"op": "listen", "format": "webm"}, webm)
        took = time.time() - t
        self.assertTrue(reply["ok"], reply)
        heard = words(reply["text"])
        for w in ("stores", "keys", "values", "finds", "constant", "time"):
            self.assertIn(w, heard, reply["text"])
        last = reply["words"][-1]
        self.assertLessEqual(last["end"], seconds + 0.5)
        print(f"\n  listen: {seconds:.1f} s of speech in {took:.1f} s", file=sys.stderr)


if __name__ == "__main__":
    unittest.main()
