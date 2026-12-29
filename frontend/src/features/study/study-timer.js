// The study timer's runtime (STUDY-02, STUDY-13, STUDY-14, STUDY-16): it runs on every screen, so the chip in the
// top bar and the bells work wherever the user is. The rules are in features/study/study.logic.js; the Study tab draws it
// (features/study/study.screen.js). Bells are queued ahead on the audio clock, so they ring on time in a hidden window.
import * as C from '../../logic.js';
import {randomId} from '../../shared/util.js';
import {api} from '../../shared/api.js';
import {toast} from '../../shared/ui.js';
import {navigate} from '../../shared/router.js';
import {Live} from '../interview/live.js';


export const Study = (() => {
  let setup = C.studyDefaults(), run = null, plans = [], studyToday = 0, today = '', loaded = false, loading = null;
  const subs = new Set();
  let timer = 0, quiet = false, sentMin = -1, sentAt = 0, setupT = 0, wakeLock = null;
  const emit = what => { for (const f of subs) { try { f(what); } catch (e) { console.error(e); } } };

  /* ---------- sound (the tones are made here: no files, nothing from the internet) ----------
     Each note is a real bell's set of overtones; the high ones fade first, as in a struck bell. The notes go
     through a soft low-pass, a small room echo and a compressor, so bells sound warm and never crackle. */
  let ac = null, master = null, bus = null, scheduled = [], testNodes = [];
  function ensureAudio() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    if (!ac) {
      ac = new AC();
      master = ac.createGain(); master.gain.value = setup.sounds.vol;
      const comp = ac.createDynamicsCompressor();
      comp.threshold.value = -18; comp.knee.value = 12; comp.ratio.value = 4; comp.attack.value = 0.003; comp.release.value = 0.25;
      master.connect(comp); comp.connect(ac.destination);
      // bus → warm low-pass → dry to master, plus two short echoes that feed back a little (a small room)
      bus = ac.createGain();
      const warm = ac.createBiquadFilter(); warm.type = 'lowpass'; warm.frequency.value = 7000; warm.Q.value = 0.5;
      bus.connect(warm); warm.connect(master);
      for (const [t, g] of [[0.083, 0.22], [0.131, 0.16]]) {
        const d = ac.createDelay(1), fb = ac.createGain(), damp = ac.createBiquadFilter(), out = ac.createGain();
        d.delayTime.value = t; fb.gain.value = 0.32; damp.type = 'lowpass'; damp.frequency.value = 2600; out.gain.value = g;
        warm.connect(d); d.connect(damp); damp.connect(fb); fb.connect(d); damp.connect(out); out.connect(master);
      }
    }
    if (ac.state === 'suspended') ac.resume().then(() => { if (scheduled.length === 0) scheduleSounds(); }).catch(() => {});
    return true;
  }
  /** One note: partials [ratio, gain, decay share]; each partial fades on its own, the high ones sooner. */
  function note(freq, when, {dur = 1.6, peak = 0.5, wave = 'sine', attack = 0.006, partials = [[1, 1, 1]], detune = 0} = {}, keep) {
    for (const [mult, g, share = 1] of partials) {
      const o = ac.createOscillator(), env = ac.createGain();
      o.type = wave; o.frequency.value = freq * mult; if (detune) o.detune.value = detune;
      const d = Math.max(0.08, dur * share);
      env.gain.setValueAtTime(0.0001, when);
      env.gain.exponentialRampToValueAtTime(peak * g, when + attack);
      env.gain.exponentialRampToValueAtTime(0.0001, when + attack + d);
      o.connect(env); env.connect(bus);
      o.start(when); o.stop(when + attack + d + 0.05);
      if (keep) keep.push({o, when});
    }
  }
  // A temple-style gong: low, slow, with the "shimmer" of a slightly detuned second voice.
  const GONG = {dur: 4.2, peak: 0.42, attack: 0.012, partials: [[1, 1, 1], [1.003, 0.5, 0.95], [2.0, 0.28, 0.6], [2.76, 0.2, 0.45], [5.4, 0.07, 0.25], [8.93, 0.03, 0.15]]};
  // A clear tubular chime: bright, with the bell's typical minor-third partial.
  const CHIME = {dur: 2.2, peak: 0.26, attack: 0.004, partials: [[1, 1, 1], [2.0, 0.42, 0.6], [2.4, 0.22, 0.5], [3.0, 0.12, 0.35], [4.5, 0.05, 0.2]]};
  const BEEP = {dur: 0.11, peak: 0.16, wave: 'square', attack: 0.004};
  // A soft singing-bowl ding: round, long, gentle.
  const DING = {dur: 3.4, peak: 0.34, attack: 0.02, partials: [[1, 1, 1], [1.002, 0.45, 0.9], [2.71, 0.14, 0.45], [5.15, 0.04, 0.2]]};
  const DONE_TUNE = [[523.25, 0, CHIME], [659.25, .16, CHIME], [783.99, .32, CHIME], [1046.5, .48, CHIME],
    [523.25, 1.1, {...CHIME, dur: 3.6, peak: 0.18}], [659.25, 1.1, {...CHIME, dur: 3.6, peak: 0.16}], [783.99, 1.1, {...CHIME, dur: 3.6, peak: 0.16}], [1046.5, 1.1, {...CHIME, dur: 3.6, peak: 0.14}],
    [1567.98, 1.7, {...CHIME, peak: 0.08}], [2093, 1.95, {...CHIME, peak: 0.06}]];
  const TUNES = {
    gong: [[196, 0, GONG], [146.83, 1.4, GONG], [196, 3.2, {...GONG, peak: 0.34}], [146.83, 4.6, {...GONG, peak: 0.3, dur: 5.5}]],
    chime: DONE_TUNE,
    fanfare: [...DONE_TUNE, ...DONE_TUNE.map(([f, t, o]) => [f * 1.122, t + 4.2, o]), [130.81, 8.6, {...GONG, dur: 6}], [261.63, 8.6, {...CHIME, dur: 5, peak: 0.16}], [392, 8.6, {...CHIME, dur: 5, peak: 0.12}]],
    beeps: [0, .15, .3, .45, .85, 1.0, 1.15, 1.3, 1.7, 1.85, 2.0, 2.15].map(t => [1760, t, BEEP]),
    twonote: [[880, 0, CHIME], [659.25, .55, CHIME], [880, 1.8, CHIME], [659.25, 2.35, {...CHIME, dur: 3}]],
    rising: [[392, 0, CHIME], [523.25, .28, CHIME], [659.25, .56, CHIME], [783.99, .84, {...CHIME, dur: 3.4}], [1046.5, 1.4, {...DING, peak: 0.18}]],
    ding: [[659.25, 0, DING]],
  };
  function play(event, when, keep, force) {
    const sc = setup.sounds.events[event];
    if (!ac || !sc || (!sc.on && !force)) return;
    for (const [f, t, o] of TUNES[sc.tone] || TUNES.gong) note(f, when + t, o, keep);
  }
  /** Stops only bells that have not started, so a bell ringing now finishes. */
  function cancelSounds() {
    const now = ac ? ac.currentTime : 0;
    for (const {o, when} of scheduled) if (when > now + 0.02) { try { o.stop(0); o.disconnect(); } catch (e) { /* already stopped */ } }
    scheduled = [];
  }
  function scheduleSounds() {
    cancelSounds();
    if (!ac || quiet || !run) return;
    const base = ac.currentTime;
    for (const b of C.bellPlan(run, Date.now())) play(b.event, base + b.ms / 1000, scheduled);
  }
  /** ▶ Play in the Sounds window: always rings, even when that moment is off. */
  function test(event) {
    if (!ensureAudio()) return;
    for (const {o} of testNodes) { try { o.stop(0); o.disconnect(); } catch (e) { /* done */ } }
    testNodes = [];
    play(event, ac.currentTime + 0.05, testNodes, true);
  }

  /* ---------- the interview keeps the timer quiet (STUDY-14) ---------- */
  let quietForTest = null;
  function interviewLive() {
    if (quietForTest !== null) return quietForTest;
    const L = Live.L;
    return !!L && !!L.visible && !['done', 'reporting', 'break'].includes(L.phase);
  }
  function checkQuiet() {
    const q = interviewLive();
    if (q === quiet) return;
    quiet = q;
    if (q) { cancelSounds(); return; }
    scheduleSounds();
    if (run && run.missed && run.missed.length) {
      // Study shows the same lines in its card, so the toast is only for the other screens and ends on Study
      const onStudy = () => location.hash.startsWith('#/study');
      if (!onStudy()) {
        const watch = () => { if (onStudy()) t.close(); };
        const t = toast({text: 'While you were in the interview: ' + C.missedLines(run.missed).join('; ') + '.', action: 'Open Study', onAction: () => navigate('#/study'), ms: 15000,
          onClose: () => removeEventListener('hashchange', watch)});
        addEventListener('hashchange', watch);
      }
    }
    emit('missed');
  }

  /* ---------- saving ---------- */
  function saveRun() {
    if (!run) return Promise.resolve();
    return api.put('/api/study/run', run).catch(e => console.warn('study timer not saved', e));
  }
  function sendMinutes(force) {
    if (!run) return;
    const m = C.studyMinutes(run, Date.now());
    if (m <= sentMin && !force) return;
    if (!force && Date.now() - sentAt < 5 * 60000 && m - sentMin < 5 && run.state !== 'done') return;
    sentMin = m; sentAt = Date.now();
    api.put('/api/study/days/' + run.day, {run: run.id, minutes: m})
      .then(r => { if (r && r.day === today) { studyToday = r.minutes; emit('minutes'); } })
      .catch(e => console.warn('study minutes not saved', e));
  }
  function saveSetup() {
    clearTimeout(setupT);
    setupT = setTimeout(() => api.put('/api/study/setup', setup).catch(e => console.warn('study plan not saved', e)), 400);
  }

  /* ---------- the clock ---------- */
  async function lockScreen() {
    try { if ('wakeLock' in navigator && !wakeLock && C.studyActive(run)) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); } } catch (e) { /* not allowed now */ }
  }
  function unlockScreen() { try { if (wakeLock) wakeLock.release(); } catch (e) { /* gone */ } wakeLock = null; }

  function tick() {
    checkQuiet();
    if (!run) { setChip(); return; }
    const {events, changed} = C.advanceRun(run, Date.now());
    if (events.length) {
      if (quiet) { run.missed = (run.missed || []).concat(events).slice(-50); }
      if (events.some(e => e.event === 'begin') && !quiet) { scheduled = []; scheduleSounds(); }
    }
    if (changed) {
      saveRun(); sendMinutes(true);
      if (run.state === 'done') unlockScreen();
      emit('move');
    } else sendMinutes(false);
    setChip();
    emit('tick');
  }
  function startClock() { if (!timer) timer = setInterval(tick, 250); }

  /** After an action: save, queue the bells again, redraw. */
  function commit() {
    sendMinutes(true);
    saveRun();
    scheduleSounds();
    if (C.studyActive(run)) lockScreen(); else unlockScreen();
    setChip();
    emit('move');
  }

  /* ---------- the chip in the top bar (STUDY-02) ---------- */
  function setChip() {
    const a = document.getElementById('studychip');
    if (!a) return;
    const c = C.studyChip(run, Date.now());
    if (!c) { if (!a.hidden) a.hidden = true; return; }
    if (a.hidden) a.hidden = false;
    a.dataset.tone = c.tone;
    const t = a.querySelector('.sc-t');
    if (t.textContent !== c.text) t.textContent = c.text;
    a.setAttribute('aria-label', c.text + '. Open Study.');
  }

  /* ---------- loading ---------- */
  function load() {
    if (loading) return loading;
    loading = api.get('/api/study').then(r => {
      setup = C.normalizeStudySetup(r.setup);
      run = r.run || null;
      plans = r.plans || [];
      studyToday = r.studyToday || 0; today = r.today || C.localDay(Date.now());
      loaded = true;
      if (run) {
        sentMin = C.studyMinutes(run, Date.now()) - 1;
        const moved = C.advanceRun(run, Date.now());   // a block that ended while the window was closed moves on
        if (moved.changed) saveRun();
        sendMinutes(true);
      }
      if (master) master.gain.value = setup.sounds.vol;
      // The app window allows sound without a click (the launcher's flag); otherwise the first click turns it on.
      // Only a running timer needs sound now; without one the first action makes it (no AudioContext warning on load).
      if (C.studyLocked(run)) ensureAudio();
      scheduleSounds();
      if (C.studyActive(run)) lockScreen();
      startClock();
      setChip();
      emit('load');
    }).catch(e => { loading = null; throw e; });
    return loading;
  }
  const wake = () => { if (ac && ac.state === 'suspended') ensureAudio(); };
  document.addEventListener('pointerdown', wake, {capture: true});
  document.addEventListener('keydown', wake, {capture: true});
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { if (C.studyActive(run)) lockScreen(); tick(); } });

  /* ---------- actions (each one saves) ---------- */
  const act = fn => (...a) => { ensureAudio(); fn(...a); commit(); };
  const now = () => Date.now();
  return {
    load, subscribe(f) { subs.add(f); return () => subs.delete(f); },
    get setup() { return setup; }, get run() { return run; }, get plans() { return plans; }, get loaded() { return loaded; },
    get studyToday() { return studyToday; }, get today() { return today; }, get quiet() { return quiet; },
    test, ensureAudio,
    /** Test tools only: pretend an interview runs (true), does not (false), or follow the real one (null). */
    setQuietForTest(v) { quietForTest = v; tick(); },
    get bellsQueued() { return scheduled.length; },
    /** Start. Returns {over} instead of starting when the plan runs past the finish time and force is not set. */
    start(force) {
      ensureAudio();
      if (!run || run.state === 'done') {
        const over = C.overByMin(setup.plan, now());
        if (over > 0 && !force) return {over};
        run = C.newRun(setup.plan, now(), randomId(13));
        sentMin = -1;
      } else C.resumeRun(run, now());
      commit();
      return {};
    },
    beginNow: act(() => C.beginRun(run, now())),
    pause: act(() => C.pauseRun(run, now())),
    resume: act(() => C.resumeRun(run, now())),
    skip: act(() => C.skipBlock(run, now())),
    prev: act(() => C.prevBlock(run, now())),
    nap: act(() => C.interruptRun(run, 'nap', now())),
    otherBreak: act(() => C.interruptRun(run, 'other', now())),
    back: act(() => { if (run.state === 'interrupt') C.backFromInterrupt(run, now()); else C.skipBlock(run, now()); }),
    jump: act((k, acc) => C.jumpTo(run, k, acc, now())),
    cut: act(min => C.trimTail(run, min)),
    clearMissed() { if (run && run.missed && run.missed.length) { run.missed = []; saveRun(); emit('missed'); } },
    async reset() {
      cancelSounds(); unlockScreen();
      if (run) sendMinutes(true);
      run = null; setChip(); emit('move');
      await api.del('/api/study/run');
    },
    /** The plan or sounds changed in the editor. */
    changed() {
      C.syncGaps(setup.plan);
      if (master) master.gain.value = setup.sounds.vol;
      saveSetup(); scheduleSounds(); emit('setup');
    },
    async savePlan(name) {
      const r = await api.post('/api/study/plans', {name, plan: setup.plan});
      plans = (await api.get('/api/study')).plans || plans;
      emit('plans');
      return r.id;
    },
    async loadPlan(id) {
      const p = await api.get('/api/study/plans/' + encodeURIComponent(id));
      setup = C.normalizeStudySetup({plan: p.plan, sounds: setup.sounds});
      this.changed();
    },
    async refreshPlans() { plans = (await api.get('/api/study')).plans || []; emit('plans'); },
  };
})();
