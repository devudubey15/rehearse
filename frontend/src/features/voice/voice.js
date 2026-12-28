// Voice in the page (VOICE-01, VOICE-02, VOICE-05, PRIV-05, VOICE-12, VOICE-16): the interviewer's voice from the
// browser's speech synthesis, and the mic from Chrome's speech recognition (en-IN), the mic on local system or Deepgram
// through the backend. The pure parts are in features/voice/voice.logic.js; the PCM worklet is pcm.worklet.js.
import * as C from '../../logic.js';
import {api, TOKEN, WINDOW_ID} from '../../shared/api.js';
import {toast} from '../../shared/ui.js';


export const Voice = (() => {
  const synth = window.speechSynthesis || null;
  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  const subs = new Set();
  const emit = () => { for (const f of subs) { try { f(); } catch (e) { console.error(e); } } };
  let voices = [], speaking = false, gen = 0;

  const loadVoices = () => { voices = synth ? synth.getVoices() : []; };
  if (synth) { loadVoices(); synth.addEventListener && synth.addEventListener('voiceschanged', () => { loadVoices(); emit(); }); }

  /* ---- the voice service (VOICE-03): audio from POST /api/tts, the browser voice when it fails ---- */
  let svc = null, svcUse = null, svcDown = 0, svcUntil = 0, told = false, fell = false, why = '', live = null;

  /** Reads which service is chosen (null: the browser voice). Call at start and after Settings changes it. */
  async function loadService() {
    try { const c = await api.find('/api/tts/config'); svc = (c && c.selected) || null; svcUse = useOf(c); }
    catch (e) { svc = null; svcUse = null; }
    svcDown = 0; svcUntil = 0; why = '';
    await mic.loadService();
    emit();
  }
  const useOf = c => (svc && c && Array.isArray(c.services) && (c.services.find(x => x.id === svc) || {}).usage) || null;
  /** Reads only this month's count of the chosen service again (VOICE-07: the 75% warning). */
  async function refreshUsage() {
    try { svcUse = useOf(await api.find('/api/tts/config')); } catch (e) { /* keep the last count */ }
    emit();
  }

  /* Waking the speaker. PipeWire puts an idle speaker to sleep after about 3 seconds, and a Bluetooth one takes about half a
     second to wake, so the first words of a line were lost ("t a project you are proud of"). Before a line, a quiet hum
     (far below hearing) keeps the speaker awake; after a quiet spell the line waits WAKE_MS; the hum stops KEEP_MS after the
     last line, so the speaker can sleep again. */
  const WAKE_MS = 700, KEEP_MS = 15000;
  let actx = null, hum = null, wokeAt = 0, sleepT = 0;
  function wake() {
    clearTimeout(sleepT);
    if (hum) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      if (!actx) actx = new AC();
      if (actx.state !== 'running') actx.resume().catch(() => {});
      const buf = actx.createBuffer(1, actx.sampleRate, actx.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() - 0.5) * 2e-4;   // about -80 dB: not heard, but not silence either
      hum = actx.createBufferSource();
      hum.buffer = buf;
      hum.loop = true;
      hum.connect(actx.destination);
      hum.start();
      wokeAt = performance.now();
    } catch (e) { hum = null; }
  }
  /** How long a line should still wait for the speaker to wake. */
  const wakeLeft = () => Math.max(0, wokeAt + WAKE_MS - performance.now());
  function letSleep() {
    clearTimeout(sleepT);
    sleepT = setTimeout(() => {
      if (hum) { try { hum.stop(); } catch (e) { /* already stopped */ } hum = null; }
      if (actx && actx.state === 'running') actx.suspend().catch(() => {});
    }, KEEP_MS);
  }

  function playBlob(blob, h) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(blob);
      const a = new Audio(url);
      h.audio = a;
      const end = fn => v => { URL.revokeObjectURL(url); h.audio = null; fn(v); };
      a.onended = end(resolve);
      a.onerror = end(() => reject(new Error('audio')));
      h.stop = end(resolve);
      a.play().catch(end(reject));
    });
  }

  /** Browser voice for the given chunks. my: the call number; done() runs after the last chunk. */
  function speakBrowser(chunks, o, my, done) {
    if (!synth) { done(); return; }
    const w = wakeLeft();
    if (w) { setTimeout(() => { if (my === gen) speakBrowser(chunks, o, my, done); }, w); return; }
    chunks.forEach((chunk, i) => {
      const u = new SpeechSynthesisUtterance(chunk);
      const v = C.pickVoice(voices, o.voice);
      u.lang = v ? v.lang : 'en-IN';
      if (v) u.voice = v;
      u.rate = C.clampRate(o.rate);
      const end = () => { if (my === gen && i === chunks.length - 1) done(); };
      u.onend = end;
      u.onerror = end;
      synth.speak(u);
    });
  }

  /**
   * The service speaks piece by piece. Up to AHEAD pieces are asked for while one plays, at least SPACING ms apart
   * (some services allow one request a second), so a slow voice leaves short gaps (VOICE-08).
   */
  const AHEAD = 3, SPACING = 1100;
  function speakService(chunks, o, my, done) {
    const h = live = {ctl: new AbortController(), audio: null, stop: null};
    const rate = C.clampRate(o.rate);
    const get = i => {
      const body = {text: chunks[i], lang: 'en-IN', rate};
      if (o.service) body.service = o.service;   // Settings › Voice: "Hear this voice" of one service
      const p = api.request('POST', '/api/tts', {body, stream: true, signal: h.ctl.signal}).then(r => r.blob());
      p.catch(() => {});
      return p;
    };
    const asked = [];
    let lastAt = 0;
    const want = i => {
      if (i >= chunks.length || asked[i]) return;
      const wait = Math.max(0, lastAt + SPACING - Date.now());
      lastAt = Date.now() + wait;
      asked[i] = (wait ? new Promise(r => setTimeout(r, wait)) : Promise.resolve())
        .then(() => (my !== gen || h.ctl.signal.aborted ? Promise.reject(new Error('cancelled')) : get(i)));
      asked[i].catch(() => {});
    };
    (async () => {
      for (let i = 0; i < chunks.length; i++) {
        try {
          for (let k = i; k < i + AHEAD; k++) want(k);
          const blob = await asked[i];
          if (my !== gen) return;
          const w = wakeLeft();
          if (w) { await new Promise(r => setTimeout(r, w)); if (my !== gen) return; }
          await playBlob(blob, h);
        } catch (e) {
          if (my !== gen) return;
          // VOICE-03: the interview goes on with the browser voice.
          if (!o.service) svcDown = Date.now();
          fell = true;
          // VOICE-07: the month's free amount is nearly used: the browser voice until next month
          const free = e && e.reason === 'free_limit';
          if (free) { svcUntil = e.retryAt || Date.now() + 86400000; why = e.message; }
          else why = 'The voice service did not answer, so the browser voice is used for now.';
          if (!told && !o.quiet) { told = true; toast(why); }
          h.ctl.abort();
          speakBrowser(chunks.slice(i), o, my, done);
          return;
        }
        if (my !== gen) return;
      }
      done();
    })();
  }

  /** Says a line. o: {rate (0.8–1.3), voice (saved name), quiet, onEnd}. Cancels what is being said. */
  function speak(text, o = {}) {
    cancel();
    fell = false;
    const svcAsked = o.service && o.service !== 'browser';
    if ((!synth && !svc && !svcAsked) || !String(text || '').trim()) { if (o.onEnd) o.onEnd(); return false; }
    const my = ++gen, chunks = C.speechChunks(text);
    speaking = true;
    emit();
    wake();
    const done = () => { if (my !== gen) return; speaking = false; live = null; letSleep(); emit(); if (o.onEnd) o.onEnd(); };
    // After a failure the service is left alone for a minute, so every line is not delayed by a failing call.
    if (o.service === 'browser') speakBrowser(chunks, o, my, done);
    else if (o.service) speakService(chunks, o, my, done);
    else if (svc && Date.now() - svcDown > 60000 && Date.now() >= svcUntil) speakService(chunks, o, my, done);
    else speakBrowser(chunks, o, my, done);
    return true;
  }
  function cancel() {
    gen++;
    if (live) { live.ctl.abort(); if (live.audio) { live.audio.pause(); if (live.stop) live.stop(); } live = null; }
    if (synth && (synth.speaking || synth.pending)) synth.cancel();
    if (speaking) { speaking = false; letSleep(); emit(); }
  }

  /* ---- the mic ---- */
  const mic = (() => {
    let rec = null, wanted = false, handlers = null, local = false, startedAt = 0;
    const msub = new Set();
    // VOICE-12, VOICE-16: Deepgram or the mic on local system when it is chosen and ready. After two failures Chrome hears
    // the rest, until the service is loaded again (an interview start, or Settings). The mic on local system hears
    // English only, so a Hindi answer goes to Chrome.
    const media = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
    const canRecord = media && !!window.MediaRecorder;
    const canPcm = media && !!(window.AudioContext && window.AudioWorkletNode);
    let stt = {use: 'chrome', ready: false}, sttFails = 0, dg = null;
    const useSvc = () => stt.ready && (stt.use === 'local' ? canPcm : canRecord) && sttFails < 2;
    const svcFor = o => useSvc() && !(stt.use === 'local' && o && o.lang && o.lang !== 'en-IN');
    const SVC_NAME = {local: 'Rehearse mic', deepgram: 'Deepgram'};
    const mEmit = () => { for (const f of msub) { try { f(); } catch (e) { console.error(e); } } };

    function make() {
      const r = new Rec();
      r.lang = 'en-IN';   // VOICE-05: always en-IN, also for Hinglish
      r.continuous = true;
      r.interimResults = true;
      // PRIV-05: Chrome's online recognition by default; on this computer only when the Settings switch is on and Chrome can
      // (it falls back to online when the language pack is missing).
      if (local && 'processLocally' in r) { try { r.processLocally = true; } catch (e) { local = false; } }
      r.onresult = ev => {
        if (r !== rec) return;   // a recogniser that was replaced
        const h = C.micResults(ev.results, ev.resultIndex);
        if (handlers && handlers.onHeard) handlers.onHeard(h.fin, h.interim, h.unsure);
      };
      r.onerror = ev => {
        if (r !== rec) return;
        if (ev.error === 'language-not-supported' && local) {
          // Chrome has not downloaded the speech pack for this computer: it says so at once and then never ends this
          // recogniser, so waiting for onend left the mic looking on while nothing listened. Go online now.
          local = false;
          rec = null;
          try { r.abort(); } catch (e) { /* already stopped */ }
          if (wanted) { start2(); if (handlers && handlers.onFallback) handlers.onFallback(); }
          return;
        }
        if (ev.error === 'no-speech' || ev.error === 'aborted') return;
        wanted = false;
        if (handlers && handlers.onError) handlers.onError(ev.error);
      };
      r.onend = () => {
        if (r !== rec) return;
        rec = null;
        if (wanted && performance.now() - startedAt > 400) { start2(); return; }   // Chrome ends after a pause: go on listening
        if (wanted) { wanted = false; if (handlers && handlers.onError) handlers.onError('stopped'); }
        mEmit();
      };
      return r;
    }
    function start2() {
      if (!Rec) { wanted = false; if (handlers && handlers.onError) handlers.onError('network'); mEmit(); return; }
      try { rec = make(); startedAt = performance.now(); rec.start(); } catch (e) { wanted = false; rec = null; if (handlers && handlers.onError) handlers.onError('start'); }
      mEmit();
    }

    /* ---- a speech service (VOICE-12, VOICE-16): the audio goes to the backend in parts of 250 ms (Deepgram: webm from
       MediaRecorder; the mic on local system: 16 kHz PCM from the worklet); the words come back as lines ---- */
    const WORKLET = new URL('./pcm.worklet.js', import.meta.url).href;
    const PCM_TYPE = 'audio/L16; rate=16000';
    const hdr = extra => Object.assign({'X-MI-Token': TOKEN, 'X-MI-Window': WINDOW_ID}, extra || {});
    const streamUrl = (my, tail) => '/api/stt/streams/' + encodeURIComponent(my.id) + (tail || '');
    const stopTracks = my => { if (my.stream) { my.stream.getTracks().forEach(t => t.stop()); my.stream = null; } };
    const endStream = my => (my.id ? fetch(streamUrl(my), {method: 'DELETE', headers: hdr()}).catch(() => {}) : Promise.resolve());

    async function startSvc(o) {
      const my = dg = {svc: stt.use, id: null, rec: null, pcm: null, stream: null, h: handlers, ctl: new AbortController(), chain: Promise.resolve(), dead: false};
      try {
        my.stream = await navigator.mediaDevices.getUserMedia({audio: {echoCancellation: true, noiseSuppression: true}});
        if (dg !== my || !wanted) { my.dead = true; stopTracks(my); return; }
        const r = await api.post('/api/stt/streams', {lang: o.lang || 'en-IN', keyterms: Array.isArray(o.keyterms) ? o.keyterms : []});
        my.id = r && r.id;
        if (!my.id) throw new Error('no stream');
        if (dg !== my || !wanted) { my.dead = true; stopTracks(my); endStream(my); return; }
        readWords(my);
        if (my.svc === 'local') await startPcm(my); else startRecorder(my);
        mEmit();
      } catch (e) { dgFailed(my, e); }
    }
    function startRecorder(my) {
      const mime = window.MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : '';
      my.rec = new window.MediaRecorder(my.stream, mime ? {mimeType: mime} : undefined);
      my.rec.ondataavailable = ev => { if (ev.data && ev.data.size) my.chain = my.chain.then(() => sendPart(my, ev.data)); };
      my.rec.onstop = () => { stopTracks(my); my.chain = my.chain.then(() => endStream(my)); };
      my.rec.start(250);
    }
    /** VOICE-16: the worklet posts 16 kHz PCM parts; the audio context only runs it (its output is silence). */
    async function startPcm(my) {
      const ctx = new window.AudioContext();
      my.pcm = {ctx, node: null, flushed: null};
      await ctx.audioWorklet.addModule(WORKLET);
      if (my.dead || !my.pcm) { ctx.close().catch(() => {}); return; }   // the answer ended while it loaded
      const node = my.pcm.node = new window.AudioWorkletNode(ctx, 'pcm16k', {processorOptions: {rate: 16000, partMs: 250}});
      node.port.onmessage = ev => {
        if (ev.data === 'flushed') { if (my.pcm.flushed) my.pcm.flushed(); return; }
        if (ev.data instanceof ArrayBuffer && ev.data.byteLength) my.chain = my.chain.then(() => sendPart(my, ev.data, PCM_TYPE));
      };
      ctx.createMediaStreamSource(my.stream).connect(node);
      node.connect(ctx.destination);
      if (ctx.state !== 'running') await ctx.resume().catch(() => {});
    }
    /** The answer ended: the worklet's last part is sent, then the stream ends (at most half a second of waiting). */
    async function stopPcm(my) {
      const p = my.pcm;
      if (p && p.node) {
        await new Promise(res => { p.flushed = res; p.node.port.postMessage('flush'); setTimeout(res, 500); });
      }
      closePcm(my);
      my.chain = my.chain.then(() => endStream(my));
    }
    function closePcm(my) {
      const p = my.pcm;
      if (!p) return;
      my.pcm = null;
      try { if (p.node) { p.node.port.onmessage = null; p.node.disconnect(); } } catch (e) { /* already gone */ }
      p.ctx.close().catch(() => {});
      stopTracks(my);
    }
    async function sendPart(my, body, type) {
      if (my.dead || !my.id) return;
      const res = await fetch(streamUrl(my, '/audio'), {method: 'POST', headers: hdr({'Content-Type': type || 'application/octet-stream'}), body, signal: my.ctl.signal}).catch(() => null);
      if (!my.dead && (!res || !res.ok)) dgFailed(my, null);
    }
    async function readWords(my) {
      let res = null;
      try { res = await fetch(streamUrl(my, '/words'), {headers: hdr(), signal: my.ctl.signal}); } catch (e) { /* below */ }
      if (!res || !res.ok || !res.body) { dgFailed(my, null); return; }
      const rd = res.body.getReader(), dec = new TextDecoder();
      let buf = '';
      try {
        for (;;) {
          const {value, done} = await rd.read();
          if (done) break;
          buf += dec.decode(value, {stream: true});
          let i;
          while ((i = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, i);
            buf = buf.slice(i + 1);
            let o = null;
            try { o = JSON.parse(line); } catch (e) { continue; }
            const h = C.sttLine(o);
            if (h.error) { dgFailed(my, null); return; }
            if ((h.fin || h.interim) && my.h && my.h.onHeard) my.h.onHeard(h.fin, h.interim, h.unsure);
          }
        }
      } catch (e) { dgFailed(my, null); return; }
      // The words ended: after the answer was stopped, or because the service went away during it.
      if (my.dead) return;
      my.dead = true;
      closePcm(my);
      stopTracks(my);
      if (dg !== my) return;
      dg = null;
      if (wanted) { sttFails++; fallBack(my.svc); } else mEmit();
    }
    function dgFailed(my, e) {
      if (my.dead) return;
      my.dead = true;
      try { my.ctl.abort(); } catch (x) { /* already stopped */ }
      if (my.rec && my.rec.state !== 'inactive') { my.rec.onstop = null; try { my.rec.stop(); } catch (x) { /* already stopped */ } }
      closePcm(my);
      stopTracks(my);
      endStream(my);
      if (dg !== my) return;
      dg = null;
      if (e && e.name === 'NotAllowedError') { wanted = false; if (my.h && my.h.onError) my.h.onError('not-allowed'); mEmit(); return; }
      sttFails++;
      if (wanted) fallBack(my.svc); else mEmit();
    }
    /** What was written stays; Chrome hears the rest of the answer (VOICE-12, VOICE-16). */
    function fallBack(svc) {
      if (Rec) toast((SVC_NAME[svc] || 'The speech service') + ' is not working, so the mic uses Chrome now.');
      start2();
    }
    return {
      get supported() { return !!Rec || useSvc(); },
      get on() { return wanted; },
      /** Who turns the voice into text now: 'local', 'deepgram' or 'chrome' (VOICE-12, VOICE-16). */
      get service() { return useSvc() ? stt.use : 'chrome'; },
      /** Who hears an answer in this language: the mic on local system hears English only. */
      serviceFor: lang => (svcFor({lang}) ? stt.use : 'chrome'),
      /** Reads the mic's choice from GET /api/stt/config and gives the service its two tries again. */
      async loadService() {
        try {
          const c = await api.find('/api/stt/config');
          const use = c && c.use;
          const d = ((c && c.services) || []).find(x => x.id === use) || {};
          const ready = use === 'local' ? d.check === 'ok'
            : use === 'deepgram' && d.hasKey && d.check !== 'bad_key' && !(d.usage && d.usage.creditGone);
          stt = {use: use || 'chrome', ready: !!ready};
        } catch (e) { stt = {use: 'chrome', ready: false}; }
        sttFails = 0;
        mEmit();
      },
      subscribe(f) { msub.add(f); return () => msub.delete(f); },
      /** True when this Chrome can recognise speech on the computer itself (the Settings switch is only shown then). */
      canOnDevice: !!Rec && 'processLocally' in Rec.prototype,
      /** Whether Chrome can recognise en-IN on this computer now: 'available', 'downloadable', 'downloading', 'unavailable' or 'unknown'. */
      async localState() {
        if (!Rec || typeof Rec.available !== 'function') return 'unknown';
        try { return String(await Rec.available({langs: ['en-IN'], processLocally: true})); } catch (e) { return 'unknown'; }
      },
      /**
       * Start listening. h: {onHeard(finalText, interimText, unsurePieces), onError(code)}; o.onDevice: the Settings switch;
       * o.keyterms: the question's key terms for Deepgram (VOICE-12); o.lang: 'en-IN' (default) or 'hi-IN' (Deepgram or
       * Chrome; the mic on local system hears English only, so Chrome hears a Hindi answer).
       */
      start(h, o = {}) {
        if (wanted || (!Rec && !svcFor(o))) return false;
        handlers = h; local = !!o.onDevice; wanted = true;
        if (svcFor(o)) { startSvc(o); mEmit(); } else start2();
        return true;
      },
      stop() {
        wanted = false;
        if (rec) { try { rec.stop(); } catch (e) { /* already stopped */ } }
        const my = dg;
        if (my && !my.dead) {
          // The last part is sent, then the stream ends; the last words still come to this answer's handlers.
          if (my.rec && my.rec.state !== 'inactive') { try { my.rec.stop(); } catch (e) { dgFailed(my, null); } }
          else if (my.pcm) stopPcm(my);
          else if (my.id) { stopTracks(my); endStream(my); }
        }
        mEmit();
      },
    };
  })();

  return {
    get speaking() { return speaking; }, get canSpeak() { return !!synth || !!svc; }, get service() { return svc; }, get fellBack() { return fell; }, get fellWhy() { return why; }, loadService, refreshUsage, get serviceWarn() { return !!svc && C.ttsWarn(svcUse); }, get voices() { return voices; },
    speak, cancel, mic, subscribe(f) { subs.add(f); return () => subs.delete(f); },
    /** The voice that would speak now (for the tooltip and the "(online)" label). */
    current: name => C.pickVoice(voices, name),
  };
})();
