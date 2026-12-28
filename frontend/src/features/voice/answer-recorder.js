// Listen to your answer (SCORE-29): records the mic while it is on during one answer, whichever mic writes it, as
// one Opus file. The mic being turned off pauses it, on again resumes it; take() ends it when the answer is sent.
// Only the interview screen uses it. The recording is sent with the answer by features/interview/live.js.

/** About 7 MB an hour: speech needs no more. */
const BITS = 16000;
const MIME = 'audio/webm;codecs=opus';

export const AnswerRecorder = (() => {
  let rec = null, stream = null, chunks = [], ms = 0, runFrom = 0, starting = null, gen = 0;
  const can = () => !!(window.MediaRecorder && navigator.mediaDevices && navigator.mediaDevices.getUserMedia
    && window.MediaRecorder.isTypeSupported(MIME));
  const now = () => performance.now();
  const stopTracks = () => { if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; } };
  const reset = () => { rec = null; chunks = []; ms = 0; runFrom = 0; stopTracks(); };

  /** The mic is on: start this answer's recording, or go on with it. */
  async function on() {
    if (!can()) return;
    if (rec) {
      if (rec.state === 'paused') { rec.resume(); runFrom = now(); }
      return;
    }
    if (starting) return;
    const my = gen;
    starting = (async () => {
      try {
        const s = await navigator.mediaDevices.getUserMedia({audio: {echoCancellation: true, noiseSuppression: true}});
        if (my !== gen) { s.getTracks().forEach(t => t.stop()); return; }   // the answer ended meanwhile
        stream = s;
        rec = new window.MediaRecorder(stream, {mimeType: MIME, audioBitsPerSecond: BITS});
        const mine = chunks = [];   // this recording's parts: the last one comes after stop()
        rec.ondataavailable = ev => { if (ev.data && ev.data.size) mine.push(ev.data); };
        rec.start(1000);
        runFrom = now();
      } catch (e) { reset(); }   // no mic or not allowed: the answer simply has no recording
    })();
    await starting;
    starting = null;
  }

  /** The mic is off: the recording waits (the time it waits is not in it). */
  function off() {
    if (rec && rec.state === 'recording') { rec.pause(); ms += now() - runFrom; runFrom = 0; }
  }

  /** The answer is sent: {ms, blob: Promise<Blob | null>}, or null when nothing was recorded. */
  function take() {
    gen++;
    const r = rec;
    if (!r) { reset(); return null; }
    const len = Math.round(ms + (r.state === 'recording' && runFrom ? now() - runFrom : 0));
    const parts = chunks;
    const blob = new Promise(done => {
      r.onstop = () => done(parts.length ? new Blob(parts, {type: 'audio/webm'}) : null);
      try { r.stop(); } catch (e) { done(null); }
    });
    const st = stream;
    rec = null; chunks = []; ms = 0; runFrom = 0; stream = null;
    blob.finally(() => { if (st) st.getTracks().forEach(t => t.stop()); });
    return {ms: len, blob};
  }

  /** Leaving the interview, or a new answer before this one was sent: nothing is kept. */
  function drop() {
    gen++;
    if (rec && rec.state !== 'inactive') { rec.onstop = null; try { rec.stop(); } catch (e) { /* already stopped */ } }
    reset();
  }

  return {on, off, take, drop, get supported() { return can(); }, get recording() { return !!rec && rec.state === 'recording'; }};
})();
