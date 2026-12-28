// The ongoing interview in this page (INT-19): planning, turns, the timer (INT-34), saving every turn
// (docs/api/02-interview.md), the AI wait and failure states (AI-21, AI-31), Stop, Skip and End.
// The engine is in core (C.directive, C.buildTurnPrompt, C.applyTurnReply…); this file owns the network and time.
// The interview screen only shows Live.L and calls these functions. Voice, breaks, sleep, offline and the quiet signs
// (F8) are here too; the speaking and the mic are in features/voice/voice.js.
import * as C from '../../logic.js';
import {randomId} from '../../shared/util.js';
import {api} from '../../shared/api.js';
import {toast} from '../../shared/ui.js';
import {AI} from '../ai/ai.js';
import {Voice} from '../voice/voice.js';


export const Live = (() => {
  let L = null;                 // the running interview, or null
  const subs = new Set();
  const emit = what => { for (const f of subs) { try { f(what); } catch (e) { console.error(e); } } };

  /** Phases: planning, wait (AI thinking), stream (the reply arrives), answer (the user's turn),
      failed (every AI failed; L.fail says why), break (INT-31), done (the interviewer said goodbye), reporting.
      Fixed lines (Take your time, Welcome back, break marks) are turns with `fixed` set: they never go to the AI. */
  const COUNTS = ['answer', 'stream'];

  function fresh(doc) {
    return {
      iv: doc, turns: [], parts: {}, phase: 'planning', shown: '', raw: '', fail: null, using: null,
      activeMs: (doc.state && doc.state.activeMs) || 0, runFrom: 0, ansFrom: 0, ansMs: 0, visible: true,
      byKey: {}, resumeText: '', modelInfo: null, ctrl: null, stopped: false, retryT: 0, saveQ: Promise.resolve(), unsaved: 0,
      calls: doc.aiCalls || {}, newSince: 0, starting: false,
      tests: {}, designOn: false, designNotes: '', designTopic: -1, code: '', codeFor: null, query: '', sqlFor: null, codeT: 0, running: null, submitted: false, runErr: null, runStatus: null, timeUp: false,
      req: null, brk: null, offered: false, breakOffer: false, quietSaid: false, simpler: false, tickD: 0, tickP: 0, offH: null, prefT: 0,
    };
  }

  /* ---- time (INT-34): counts only while the user answers or the reply streams, and the screen is open ---- */

  function clockStop() {
    const t = performance.now();
    if (L.runFrom) { L.activeMs += t - L.runFrom; L.runFrom = 0; }
    if (L.ansFrom) { L.ansMs += t - L.ansFrom; L.ansFrom = 0; }
  }
  function clockStart() {
    const t = performance.now();
    if (L.visible && COUNTS.includes(L.phase) && !L.runFrom) L.runFrom = t;
    if (L.visible && L.phase === 'answer' && !L.ansFrom) L.ansFrom = t;
  }
  const activeMs = () => !L ? 0 : L.activeMs + (L.runFrom ? performance.now() - L.runFrom : 0);
  /** How long the user has been on this answer (the timer's rules). */
  const answerMs = () => !L ? 0 : L.ansMs + (L.ansFrom ? performance.now() - L.ansFrom : 0);

  function setPhase(p) {
    if (!L) return;
    clockStop();
    if (p === 'answer') { L.ansMs = 0; L.quietSaid = false; }
    L.phase = p;
    clockStart();
    emit('phase');
  }

  /** The screen is open or not: the timer stops while the interview is not on screen. */
  function setVisible(v) { if (!L) return; clockStop(); L.visible = v; L.tickD = v ? Date.now() : 0; L.tickP = performance.now(); clockStart(); }

  /* ---- saving: in order, never blocking the interview (REL-09 retries inside api) ---- */

  function stateDoc() {
    const iv = L.iv;
    return {
      id: iv.id, startedAt: iv.startedAt, status: iv.status, settings: iv.settings, plan: iv.plan,
      state: Object.assign({}, iv.state, {activeMs: Math.round(activeMs()), onBreak: L.phase === 'break'}),
      diary: iv.diary || [], resumeNote: iv.resumeNote || null, sectionRefs: iv.sectionRefs || {},
      coding: iv.coding || null, handsOn: iv.handsOn || null, sql: iv.sql || null, aiCalls: L.calls, updatedAt: Date.now(),
    };
  }
  function queue(fn) {
    const me = L;
    me.unsaved++;
    const p = me.saveQ.then(fn).catch(e => { console.error(e); if (me === L) toast('Could not save the interview: ' + e.message); })
      .finally(() => { me.unsaved--; });
    me.saveQ = p;
    return p;
  }
  const saveState = () => { if (L.posting) return L.saveQ; L.savedAt = performance.now(); const body = stateDoc(); return queue(() => api.put('/api/interview', body)); };
  /** While the clock runs, the state (with the time used) is saved every 30 s, so a crash loses little time. */
  function heartbeat() { if (L && L.runFrom && L.iv.plan && performance.now() - (L.savedAt || 0) > 30000) saveState(); }
  const savePart = (key, piece) => { const body = {interview: L.iv.id, piece}; return queue(() => api.put('/api/interview/parts/' + encodeURIComponent(key), body)); };
  const saveTurn = t => { const body = Object.assign({interview: L.iv.id}, t); return queue(() => api.put('/api/interview/turns/' + t.n, body)); };
  /** SCORE-29: the answer's recording, once its file is ready, in the same queue (so it is saved before the scorecard). */
  function saveRecording(n, blob) {
    const me = L, id = L.iv.id;
    blob.then(b => {
      if (!b || me !== L) return;
      // a recording that cannot be saved is only missing on the scorecard: no toast for it
      queue(() => api.request('PUT', '/api/interview/recordings/' + n, {rawBody: b, headers: {'Content-Type': 'audio/webm'}, query: {interview: id}})
        .catch(e => console.warn('recording not saved:', e && e.code)));
    });
  }

  /* ---- inputs for the AI: resume (Industry interview) and note sections (From my notes) ---- */

  async function loadResume() {
    const r = await api.find('/api/resume');
    if (!r) return {id: null, text: ''};
    const secs = await api.get('/api/resume/sections', {query: {text: 1}}).catch(() => ({sections: []}));
    return {id: r.id, text: C.scrubContacts((secs.sections || []).map(x => x.text || '').join('\n\n'))};
  }

  /** The chosen notes' sections with text, keyed c1, c2… in reading order (NOTE-17). */
  async function loadOutline() {
    const list = await api.get('/api/notes');
    const notes = (list.notes || []).filter(n => n.use !== false && !n.isResume);
    const keyed = [];
    for (const n of notes) {
      const r = await api.get('/api/notes/' + encodeURIComponent(n.id) + '/sections');   // a failure stops the plan: no note may be left out (NOTE-23)
      for (const x of r.sections || []) if (x.use !== false && x.characters > 0) keyed.push({key: 'c' + (keyed.length + 1), id: x.id, title: x.title, note: n.id});
    }
    return keyed;
  }

  /** Loads the text of the sections behind these keys into L.byKey (GET /api/sections, 50 at a time).
      must: a failed request is an error, not an empty text (a points interview leaves nothing out). */
  async function loadSections(keys, must) {
    const refs = L.iv.sectionRefs || {};
    const need = (keys || []).filter(k => refs[k] && !(L.byKey[k] && L.byKey[k].text !== undefined));
    for (let i = 0; i < need.length; i += 50) {
      const part = need.slice(i, i + 50);
      const r = await api.get('/api/sections', {query: {ids: part.map(k => refs[k]).join(',')}}).catch(e => { if (must) throw e; return {sections: []}; });
      const byId = {};
      for (const x of r.sections || []) byId[x.id] = x;
      for (const k of part) { const x = byId[refs[k]]; L.byKey[k] = x ? {title: x.title, text: x.text || '', note: x.note} : {title: '', text: ''}; }
    }
  }

  async function excerptOf(topic) {
    if (!topic || !topic.sections || !topic.sections.length) return '';
    if (C.isPoints(L.iv.plan)) { await loadSections(topic.sections, true); return C.partExcerpt(topic, L.byKey); }
    await loadSections(topic.sections);
    return C.excerptFor(topic.sections, L.byKey);
  }

  async function modelInfo(job) {
    const main = AI.main();
    if (!main) return null;
    const p = (AI.config.providers || []).find(x => (x.account || x.id) === main.id);
    const name = p && p.models ? p.models.main : null; // one model per AI (AI-06)
    const r = await api.get('/api/models', {query: {provider: main.id}}).catch(() => null);
    return r && r.info && name && r.info[name] ? r.info[name] : null;
  }

  /* ---- start ---- */

  /** Starts a new interview from the saved settings (Prepare's Start). Resolves once Live.L exists;
      planning goes on in the background. */
  async function begin() {
    const [saved, appState] = await Promise.all([api.find('/api/settings'), api.get('/api/app-state').catch(() => ({}))]);
    const s0 = C.normalizeSettings(saved);
    const settings = Object.assign({}, s0, {style: C.resolveStyle(s0.style, appState && appState.autoStyle), styleChosen: s0.style});
    L = fresh({id: randomId(6), startedAt: Date.now(), status: 'planning', settings, plan: null, state: C.newState(), diary: [], resumeNote: null, sectionRefs: {}});
    emit('start');
    saveState();   // creates it (the queue keeps the order of every later save)
    plan();
    return L;
  }

  /** Makes the plan (INT-01) and asks the first question. Safe to call again after a failure. */
  async function plan() {
    const me = L, iv = L.iv, s = iv.settings;
    setPhase('planning');
    L.fail = null;
    L.ctrl = new AbortController();
    const over = () => me !== L || L.phase === 'reporting';
    try {
      await AI.load(true);
      if (!AI.main()) throw Object.assign(new Error('No AI is set up.'), {code: 'all_failed', needsSetup: true, errors: []});
      let prompt, read, probs = null;   // read: the reply as a plan, or null
      if (C.isNotes(s)) {
        s.untilDone = true;   // From my notes has no length (SETUP-14)
        const keyed = await loadOutline();
        iv.sectionRefs = Object.fromEntries(keyed.map(k => [k.key, k.id]));
        for (const k of keyed) L.byKey[k.key] = {title: k.title};
        const outline = C.outlineFor(keyed);
        await loadSections(keyed.map(k => k.key), true);   // cut into parts here; the AI gets only the titles (NOTE-17, NOTE-23)
        const sections = keyed.map(k => Object.assign({}, k, {text: L.byKey[k.key].text}));
        prompt = C.buildPointsPlanPrompt({s, outline});
        read = j => C.normalizePointsPlan(j, {s, sections, groups: outline.groups});
      } else {
        const r = await loadResume();
        iv.resumeNote = r.id;
        L.resumeText = r.text;
        if (C.isCodingRound(s)) probs = await chooseProblems(s);
        prompt = C.buildPlanPrompt({s, resume: r.text, problems: probs ? probs.map(p => ({key: p.key, title: p.title})) : undefined});
        const opts = {notes: false, problems: probs ? new Set(probs.map(p => p.key)) : undefined, design: C.isDesignRound(s), lld: C.isLld(s)};
        read = j => C.normalizePlan(j, opts);
      }
      let planned = null;
      const r = await AI.run({job: 'plan', speed: 'fast', prompt, calls: L.calls, signal: L.ctrl.signal,
        accept: t => !!(planned = read(C.parseJSONLoose(t)))});
      if (over()) return;
      iv.plan = planned || read(C.parseJSONLoose(r.text));
      if (C.isPoints(iv.plan)) iv.state = Object.assign({}, iv.state, C.pointsState());
      if (probs) { iv.plan = C.attachProblems(iv.plan, probs); iv.coding = {problem: null, startedAt: null, lastRun: null, items: {}}; }
      else if (C.sqlWanted(s)) await sqlChoose();   // SQL-01
      iv.status = 'live';
      L.modelInfo = await modelInfo();
      if (over()) return;
      if (probs) await codeSetup();
      if (iv.sql) await sqlSetup();
      L.designOn = C.isDesignRound(s);
      if (L.designOn) designSync();
      saveState();
      emit('plan');
      L.ctrl = null;
      return turn();
    } catch (e) {
      if (over() || (e && e.code === 'cancelled')) return;
      return failed(e, plan);
    }
  }

  /** Continues an interview read from GET /api/interview (after a reload, INT-19). */
  async function resume(doc) {
    const keep = Object.assign({}, doc);
    const turns = (doc.turns || []).slice().sort((a, b) => a.n - b.n), parts = doc.parts || {};
    const editor = keep.editor;
    delete keep.turns; delete keep.editor; delete keep.parts;
    keep.state = Object.assign(C.newState(), keep.state || {});
    L = fresh(keep);
    L.turns = turns; L.parts = parts; L.newSince = turns.length; L.phase = 'loading';
    emit('start');
    if (!keep.plan || keep.status === 'planning') return plan();
    try { await AI.load(); } catch (e) { /* shown when the AI is called */ }
    if (keep.resumeNote && !C.isNotes(keep.settings)) L.resumeText = (await loadResume().catch(() => ({text: ''}))).text;
    L.modelInfo = await modelInfo().catch(() => null);
    if (keep.plan.problems && keep.plan.problems.length && keep.status !== 'reporting') await codeSetup(editor && editor.code);
    if (keep.sql && keep.status !== 'reporting') await sqlSetup(editor && editor.query);
    if (keep.handsOn && keep.status !== 'reporting') await handsSetup(editor && editor.code);
    L.designOn = C.isDesignRound(keep.settings);
    if (L.designOn) { L.designNotes = (editor && editor.designNotes) || ''; L.designTopic = (keep.state || {}).topic; }
    if (keep.status === 'reporting') { setPhase('reporting'); return report(); }
    if (C.isPoints(keep.plan)) pointsBack();
    const last = turns[turns.length - 1], lastQ = turns.filter(t => t.who === 'ai' && !t.fixed).pop();
    const due = C.breakOfferMin(keep.settings);
    L.offered = !!due && C.elapsedMin(L.activeMs) >= due;
    if (keep.state.phase === 'done') { L.shown = lastQ ? lastQ.text : ''; setPhase('done'); return; }
    if (!last || last.who === 'me') return turn();     // the reply never came: ask again
    L.shown = lastQ ? lastQ.text : last.text;
    L.simpler = !!(lastQ && lastQ.move === 'rephrase');
    if (keep.state.onBreak) { L.brk = {at: Date.now()}; setPhase('break'); return; }   // INT-31: back on the break screen
    setPhase('answer');
  }

  /** A points interview after a reload (INT-19): a state one turn behind its turns catches up (a crash between the two
      saves), and an answer that was a Submit is known as one again, for the interviewer's question about it. */
  function pointsBack() {
    const iv = L.iv, turns = eng(), last = turns[turns.length - 1];
    const r = C.catchUpPoints({plan: iv.plan, state: iv.state, turns, diary: iv.diary});
    if (r) {
      iv.state = r.state; iv.diary = r.diary;
      if (iv.handsOn) codeSwitch();
      if (iv.sql) sqlSync();
      saveState();
    }
    const sql = sqlNow(), hands = sql ? null : handsNow(), it = sql ? sqlItemOf(sql.problem) : hands ? itemOf(hands.problem) : null;
    if (it && it.submit && last && last.who === 'me') L.submitted = last.text === (sql ? C.sqlSubmitLine(it.submit) : C.submitLine(it.submit));
  }

  /* ---- one interviewer turn ---- */

  /** From my notes: make a topic's questions when it starts (NOTE-17, INT-30): the current one if it is
      not ready, and the next one when moving on is allowed and likely. Failures are not fatal. */
  async function fillTopics(d) {
    const iv = L.iv, s = iv.settings;
    if (!C.isNotes(s)) return;
    const st = iv.state, n = iv.plan.topics.length, want = [];
    if (st.phase === 'topics' && st.topic >= 0 && !iv.plan.topics[st.topic].ready) want.push(st.topic);
    const likely = !L.turns.length || st.phase === 'opening' || st.follow >= 1;
    if (d.allowed.includes('next_topic') && likely && st.topic + 1 < n && !iv.plan.topics[st.topic + 1].ready) want.push(st.topic + 1);
    for (const i of want) {
      try {
        const excerpt = await excerptOf(iv.plan.topics[i]);
        let fill = null;
        await AI.run({job: 'topic', speed: 'fast', prompt: C.buildTopicPrompt({s, plan: iv.plan, index: i, excerpt}), calls: L.calls, signal: L.ctrl && L.ctrl.signal,
          accept: t => !!(fill = C.normalizeTopicFill(C.parseJSONLoose(t)))});
        if (fill) iv.plan = C.fillTopic(iv.plan, i, fill);
      } catch (e) {
        if (e && e.code === 'cancelled') throw e;
        console.warn('topic questions not made', i, e && e.code);
      }
    }
  }

  /** A points interview (NOTE-24, INT-38): lists the points of a part when it starts, from its own text. Returns true when some were listed. */
  async function listPoints(d) {
    const iv = L.iv, want = C.partsToFill(iv.plan, iv.state, d.allowed);
    for (const i of want) {
      const excerpt = await excerptOf(iv.plan.topics[i]);
      let points = null;
      try {
        await AI.run({job: 'topic', speed: 'fast', prompt: C.buildPointsPrompt({plan: iv.plan, index: i, excerpt}), calls: L.calls, signal: L.ctrl && L.ctrl.signal,
          accept: t => !!(points = C.normalizePoints(C.parseJSONLoose(t)))});
      } catch (e) {
        if (!C.pointsUnusable(e)) throw e;   // at the limit or offline: the turn waits and tries again (AI-31)
        console.warn('points not listed', i);
      }
      iv.plan = C.fillPoints(iv.plan, i, points);
      saveState();
    }
    return want.length > 0;
  }

  /** The turns the engine sees: the fixed lines are left out. */
  const eng = () => L.turns.filter(t => !t.fixed);

  /** Asks the AI for the interviewer's next line. request: 'rephrase' for Say it simpler (INT-33). */
  async function turn(request) {
    const me = L, iv = L.iv, s = iv.settings;
    clearTimeout(L.retryT);
    if (L.offH) { window.removeEventListener('online', L.offH); L.offH = null; }
    L.req = request;
    L.fail = null; L.raw = ''; L.stopped = false;
    const prevShown = L.shown;
    L.shown = '';
    setPhase('wait');
    const ctrl = L.ctrl = new AbortController();
    const el = C.elapsedMin(activeMs());
    const dir = () => C.directive({settings: s, plan: iv.plan, state: iv.state, turns: eng(), coding: codingCtx(), sql: sqlCtx(), hands: handsCtx(), design: designCtx()}, el, request);
    let d = dir();
    try {
      if (C.isPoints(iv.plan)) { if (await listPoints(d)) d = dir(); } else await fillTopics(d);
      if (await handsMake(d)) d = dir();
      const topic = iv.state.phase === 'topics' ? iv.plan.topics[iv.state.topic] : null;
      const excerpt = C.isNotes(s) ? await excerptOf(topic) : '';
      const p = C.buildTurnPrompt({s, plan: iv.plan, state: iv.state, turns: eng(), diary: iv.diary, excerpt, resume: L.resumeText, coding: codingPromptData(), sql: sqlPromptData(), hands: handsPromptData(), design: designPromptData(),
        elapsedMin: el, directive: d, budget: C.promptBudget('turn', L.modelInfo)});
      if (p.dropped.length) console.info('turn prompt made smaller:', p.dropped.join(', '));
      const r = await AI.run({job: 'turn', speed: 'fast', prompt: p.prompt, signal: ctrl.signal, calls: L.calls,
        accept: t => !!C.parseTurn(t).say,
        onText: ({text}) => {
          if (me !== L) return;
          L.raw = text;
          const say = C.liveSay(text);
          if (!say) return;
          L.shown = say;
          if (L.phase === 'wait') setPhase('stream'); else emit('stream');
        },
        onRestart: () => { if (me !== L) return; L.shown = ''; L.raw = ''; if (L.phase === 'stream') setPhase('wait'); },
      });
      if (me !== L || L.phase === 'reporting') return;
      const main = AI.main();
      L.using = main && r.provider !== main.id ? AI.nameOf(r.provider) : null;
      L.model = {name: AI.nameOf(r.provider), model: r.model || ''}; // shown on the interview screen (AI-19)
      apply(r.text, d, el);
    } catch (e) {
      if (me !== L) return;
      if (e && e.code === 'cancelled' && L.stopped) {
        // Stop (INT-14): the line stays as far as it came.
        if (!apply(L.raw, d, el, true)) { L.shown = prevShown; setPhase('answer'); }
        return;
      }
      if (e && e.code === 'cancelled' || L.phase === 'reporting') return;
      L.shown = prevShown;
      return failed(e, () => turn(request));
    } finally {
      if (me === L && L.ctrl === ctrl) L.ctrl = null;
    }
  }

  /** Applies one reply: judgement on the user's last turn, the interviewer's turn, the new state. */
  function apply(text, d, el, cut) {
    const iv = L.iv;
    const r = C.applyTurnReply({settings: iv.settings, plan: iv.plan, state: iv.state, turns: eng(), diary: iv.diary}, text, d, el);
    if (!r) return false;
    if (r.judgement) {
      const last = eng().pop();
      last.judgement = r.judgement;
      saveTurn(last);
    }
    const topicBefore = iv.state.topic;
    iv.state = Object.assign({}, r.state, {activeMs: Math.round(activeMs())});
    iv.diary = r.diary;
    L.submitted = false;
    if ((iv.plan.problems && iv.plan.problems.length && iv.state.topic !== topicBefore) || iv.handsOn) codeSwitch();
    if (iv.sql) sqlSync();
    if (L.designOn) designSync();
    const t = C.aiTurn(L.turns.length, r.turn);
    if (cut) t.text = t.text.replace(/[.\s…]*$/, '') + '…';
    L.turns.push(t);
    saveTurn(t);
    L.shown = t.text;
    L.simpler = r.move === 'rephrase';
    saveState();
    setPhase(r.state.phase === 'done' ? 'done' : 'answer');
    speak(t.text);
    return true;
  }

  /** Every AI failed (AI-21) or all are at their limit (AI-31): show it, and retry by itself when one opens soon. */
  function failed(e, retry) {
    L.fail = failInfo(e, retry, () => L && L.fail && L.fail.retry === retry);
    setPhase('failed');
  }

  /** What failed and how to go on: {kind, err, retry, name}. A short wait (AI-31) or the internet coming back
      (AI-35) calls retry by itself while current() is still true. */
  function failInfo(e, retry, current) {
    const all = e && e.code === 'all_failed';
    const kind = all ? (e.offline && navigator.onLine === false ? 'offline' : C.failureKind(e, Date.now())) : 'error';
    if (!all) console.error(e);
    const info = {kind, err: all ? e : {code: 'all_failed', errors: [{code: e && e.code, message: e && e.message}]}, retry,
      name: e && e.waitProvider ? AI.nameOf(e.waitProvider) : ''};
    clearTimeout(L.retryT);
    if (kind === 'wait') L.retryT = setTimeout(() => { if (current()) retry(); }, Math.max(1000, e.waitUntil - Date.now() + 1000));
    if (L.offH) { window.removeEventListener('online', L.offH); L.offH = null; }
    if (kind === 'offline') {
      const h = () => { window.removeEventListener('online', h); if (L && L.offH === h) L.offH = null; if (current()) retry(); };
      L.offH = h;
      window.addEventListener('online', h);
    }
    return info;
  }

  /** Try again (AI-21, SCORE-06). */
  function retry() {
    if (!L) return;
    clearTimeout(L.retryT);
    if (L.phase === 'reporting' && L.rep && L.rep.fail) return report();
    if (L.fail && L.fail.retry) L.fail.retry();
  }

  /* ---- the user's side ---- */

  /** Sends the user's answer (typed, or voice from F8) and asks for the next line. */
  function send(text, o = {}) {
    if (!L || L.phase !== 'answer') return false;
    text = String(text || '').trim();
    if (!text && o.via !== 'skip') return false;
    Voice.cancel();
    L.breakOffer = false;
    const t = C.userTurn({n: L.turns.length, text, via: o.via || 'typed', isCode: o.isCode, pauses: o.pauses, seconds: answerMs() / 1000, state: L.iv.state});
    const rec = t.via === 'voice' ? o.recording : null;   // SCORE-29: {ms, blob} from AnswerRecorder.take()
    if (rec) { t.recorded = true; t.recordedMs = rec.ms; }
    // ENG-07: what the mic wrote before the user typed into it; absent when nothing was changed
    const heard = t.via === 'voice' ? C.str(o.heard, 100000) : '';
    if (heard && heard !== C.str(t.text, 100000)) t.heard = heard;
    L.turns.push(t);
    saveTurn(t);
    if (rec) saveRecording(t.n, rec.blob);
    turn();
    return true;
  }

  /** Skip (INT-13): counts as no answer; the interviewer moves on. */
  const skip = () => send('', {via: 'skip'});

  /** Stop the reply in the middle (INT-14). */
  function stop() {
    if (!L || L.phase !== 'stream' || !L.ctrl) return;
    L.stopped = true;
    L.ctrl.abort();
  }

  /** End interview (INT-14): stops any AI call, saves, then builds the scorecard (F9 fills finish()). */
  async function end() {
    if (!L) return;
    clearTimeout(L.retryT);
    Voice.cancel();
    if (L.ctrl) L.ctrl.abort();
    L.fail = null;
    L.brk = null;
    await finish();
  }

  /** End without a scorecard (INT-37): no AI call, nothing counted; the server only marks the day as practised. */
  async function endWithout() {
    if (!L) return;
    clearTimeout(L.retryT);
    Voice.cancel();
    if (L.ctrl) L.ctrl.abort();
    await L.saveQ;
    drop();
    await api.del('/api/interview?practised=1');
  }

  /** The interview is over: status reporting (so a reload goes on building), then the scorecard. */
  async function finish() {
    if (!L || L.phase === 'reporting') return;
    Voice.cancel(); Voice.mic.stop();
    codeClose();
    sqlClose();
    flushCode();
    L.iv.status = 'reporting';
    L.iv.state = Object.assign({}, L.iv.state, {endedAt: Date.now()});
    setPhase('reporting');
    saveState();
    return report();
  }

  /* ---- the scorecard (AI-30, SCORE-06, SCORE-17) ---- */

  /**
   * Builds the scorecard: the figures at once (no AI), one call per topic (each saved at once with
   * PUT /api/interview/parts/{key}, never built again), one small final call, then one POST /api/scorecards.
   * Safe to call again after a failure or a reload: finished pieces are reused. L.rep holds what the screen shows:
   * {pieces, doing (a piece key, 'save' or null), fail, stats, empty}.
   */
  async function report() {
    if (!L || L.phase !== 'reporting' || (L.rep && L.rep.running)) return;
    const me = L, iv = L.iv, s = iv.settings, turns = eng();
    const gone = () => me !== L;
    if (!iv.plan || !C.hasAnswers(turns)) { L.rep = {empty: true}; emit('report'); return; }
    const pieces = C.reportPieces(iv.plan, turns);
    L.rep = {pieces, doing: null, fail: null, stats: C.answerStats(turns, 0), running: true};
    emit('report');
    const ctrl = L.ctrl = new AbortController();
    const step = key => { me.rep.doing = key; emit('report'); };
    try {
      await AI.load(true);
      if (gone()) return;
      if (!AI.main()) throw Object.assign(new Error('No AI is set up.'), {code: 'all_failed', needsSetup: true, errors: []});
      const info = await modelInfo('report').catch(() => null);
      const maxChars = C.promptBudget('piece', info) * 4;
      for (const p of pieces) {
        if (p.key === 'final' || me.parts[p.key]) continue;
        step(p.key);
        const topic = p.topic >= 0 ? iv.plan.topics[p.topic] : null;
        const excerpt = C.isNotes(s) && topic ? await excerptOf(topic) : '';
        const pt = C.pieceTurns(turns, p.topic);
        const ctx = {s, plan: iv.plan, topic: p.topic, turns: pt};
        const cprob = topic ? C.problemOfTopic(iv.plan, topic) : null, citem = cprob ? codingItems()[cprob.id] : null;
        const codingAsk = cprob ? C.codingNoteAsk(cprob, citem, citem && citem.code) : undefined;
        const sprob = topic ? C.sqlOfTopic(iv.plan, topic) : null, sitem = sprob ? sqlItems()[sprob.id] : null;
        const sqlAsk = sprob && sitem && sitem.startedMs != null ? C.sqlNoteAsk(sprob, sitem, sitem.query) : undefined;
        const htask = topic ? handsTasks()[p.topic] : null, hitem = htask ? handsItems()[htask.id] : null;
        const handsAsk = htask && hitem && hitem.startedMs != null ? C.handsNoteAsk(htask, hitem, hitem.code) : undefined;
        const designAsk = topic && C.isDesignTopic(topic) ? C.designNoteAsk(designOf(topic), L.designNotes) : undefined;
        const prompt = C.buildPiecePrompt(Object.assign({excerpt, maxChars, codingAsk, sqlAsk, handsAsk, designAsk, sectionTitles: topic ? (topic.sections || []).map(k => (me.byKey[k] || {}).title).filter(Boolean) : []}, ctx));
        let piece = null;
        await AI.run({job: 'report', speed: 'fast', prompt, calls: me.calls, signal: ctrl.signal,
          accept: t => !!(piece = C.normalizePiece(C.parseJSONLoose(t), ctx))});
        if (gone()) return;
        me.parts[p.key] = piece;
        savePart(p.key, piece);
        saveState();   // with the calls so far (AI-19), so a reload counts them
        emit('report');
      }
      const done = pieces.filter(p => p.key !== 'final').map(p => me.parts[p.key]);
      if (!me.parts.final) {
        step('final');
        const qs = done.flatMap(p => p.questions);
        const prompt = C.buildFinalPrompt({s, plan: iv.plan, pieces: done, stats: me.rep.stats, habits: C.countHabits(qs), corrections: C.mergeCorrections(qs), userTurns: C.ownQuestions(turns)});
        let fin = null;
        await AI.run({job: 'report', speed: 'fast', prompt, calls: me.calls, signal: ctrl.signal,
          accept: t => { const j = C.parseJSONLoose(t); fin = j && typeof j === 'object' ? C.normalizeFinal(j) : null; return !!(fin && fin.overall !== null); }});
        if (gone()) return;
        me.parts.final = fin;
        savePart('final', fin);
      }
      step('save');
      saveState();
      const progress = await api.get('/api/progress').catch(() => null);
      if (gone()) return;
      const sectionInfo = {};
      for (const [k, id] of Object.entries(iv.sectionRefs || {})) { const x = me.byKey[k]; if (x && x.note) sectionInfo[id] = {note: x.note, title: x.title}; }
      const body = C.assembleScorecard({
        id: iv.id, at: iv.state.endedAt || Date.now(), minutes: C.reportMinutes(activeMs()), settings: s, interviewer: iv.plan.interviewer,
        ai: C.aiUsed(me.calls), plan: iv.plan, pieces: done, final: me.parts.final, stats: me.rep.stats, turns,
        sectionRefs: iv.sectionRefs, sectionInfo, past: C.pastFromProgress(progress, iv.id), now: Date.now(),
        problems: (iv.plan.problems || []).concat(handsEntries(done).length ? Object.values(handsTasks()).filter(t => handsItems()[t.id] && handsItems()[t.id].startedMs != null).map(C.taskCopy) : []),
        coding: codingEntries(done), sql: sqlEntries(done), handsOn: handsEntries(done), design: C.isDesignRound(s) ? designEntryOf(done) : null,
      });
      await me.saveQ;      // every turn, piece and state first: the POST removes the ongoing interview (INT-19)
      if (gone()) return;
      me.posting = true;
      await api.post('/api/scorecards', body);
      if (gone()) return;
      lastSaved = iv.id;
      drop();
      emit('saved');
    } catch (e) {
      if (gone()) return;
      me.posting = false;
      me.rep.running = false;
      if (e && e.code === 'cancelled') return;
      me.rep.fail = failInfo(e, report, () => L === me && me.rep && !!me.rep.fail);
      emit('report');
    } finally {
      if (me.ctrl === ctrl) me.ctrl = null;
    }
  }
  let lastSaved = null;

  /** Forget the interview in this page (after Discard or once the scorecard is saved). */
  function drop() {
    if (L) { clearTimeout(L.retryT); clearTimeout(L.prefT); clearTimeout(L.codeT); if (L.offH) window.removeEventListener('online', L.offH); if (L.ctrl) L.ctrl.abort(); }
    Voice.cancel(); Voice.mic.stop();
    L = null; emit('drop');
  }

  /* ---- the coding round (F21, CODE-01 … CODE-13) ----
     The interview keeps the problems in plan.problems (copies without tests), the code in the editor file, and per
     problem an item in iv.coding.items: {startedMs, endedMs (time used, INT-34), runs, submits, last, submit, code}. */

  /** The ids of problems done in the last coding interviews (CODE-01: not asked again soon). */
  async function recentProblemIds() {
    try {
      const r = await api.get('/api/scorecards', {query: {limit: 8}});
      const ids = ((r && r.scorecards) || []).filter(x => x.round === 'coding').slice(0, 4).map(x => x.id);
      const all = await Promise.all(ids.map(id => api.get('/api/scorecards/' + encodeURIComponent(id)).catch(() => null)));
      return all.flatMap(sc => ((sc && sc.problems) || []).map(p => p.id));
    } catch (e) { return []; }
  }
  /** Picks the round's problems from the bank; null when the bank has none (the plan then is only talk). */
  async function chooseProblems(s) {
    const [bank, recent] = await Promise.all([api.get('/api/problems', {query: {kind: 'coding'}}), recentProblemIds()]);
    const picks = C.pickProblems((bank && bank.problems) || [], {exp: s.exp, count: C.codingProblemCount(s.mins), exclude: recent});
    if (!picks.length) return null;
    const full = await Promise.all(picks.map(p => api.get('/api/problems/' + encodeURIComponent(p.id))));
    full.forEach(p => { L.tests[p.id] = p; });
    return full.map(C.planCopy);
  }
  const codingItems = () => (L.iv.coding && L.iv.coding.items) || {};
  function itemOf(p) {
    if (p.kind === 'hands_on') { const h = L.iv.handsOn; return h.items[p.id] || (h.items[p.id] = {startedMs: null, endedMs: null, runs: 0, submits: 0, last: null, submit: null, code: null, timeUp: false}); }
    const c = L.iv.coding || (L.iv.coding = {problem: null, startedAt: null, lastRun: null, items: {}});
    return c.items[p.id] || (c.items[p.id] = {startedMs: null, endedMs: null, runs: 0, submits: 0, last: null, submit: null, code: null});
  }
  /** The coding topic on screen: {index, topic, problem}, or null (not a coding round). */
  function codingNow() {
    const iv = L && L.iv;
    if (!iv || !iv.plan) return null;
    if ((iv.plan.problems || []).length) {
      const index = C.codingIndex(iv.plan, iv.state), topic = iv.plan.topics[index], problem = C.problemOfTopic(iv.plan, topic);
      return problem ? {index, topic, problem} : null;
    }
    return handsNow();   // a hands-on task uses the coding editor and runs (HANDS-04)
  }
  const itemsFor = now => now.hands ? handsItems() : codingItems();
  /** The problem with its tests, from the bank (the plan copy has none). */
  async function fullProblem(p) {
    if (!L.tests[p.id]) L.tests[p.id] = await api.get('/api/problems/' + encodeURIComponent(p.id));
    return L.tests[p.id];
  }
  /** After the plan or a reload: can code run here, which problem is on screen, and its code. */
  async function codeSetup(savedCode) {
    const iv = L.iv;
    api.get('/api/run/status').then(r => { if (L) { L.runStatus = r; emit('code'); } }).catch(() => {});
    const now = codingNow();
    if (!now) return;
    const it = itemOf(now.problem);
    if (it.startedMs == null && iv.state.topic >= 0) it.startedMs = Math.round(activeMs());
    L.codeFor = now.problem.id;
    iv.coding.problem = now.problem.id;
    if (!iv.coding.startedAt) iv.coding.startedAt = Date.now();
    L.code = savedCode != null ? savedCode : it.code != null ? it.code : now.problem.starter || '';
    await fullProblem(now.problem).catch(() => null);   // the tests are ready before Run
  }
  /** The state moved to another topic: close the old problem's item, open the next (code, time). */
  function codeSwitch() {
    const iv = L.iv, now = codingNow();
    const prev = L.codeFor && (iv.plan.problems || []).concat(Object.values(handsTasks())).find(p => p.id === L.codeFor);
    if (prev && (!now || prev.id !== now.problem.id)) { const pit = itemOf(prev); pit.code = L.code; if (pit.endedMs == null) pit.endedMs = Math.round(activeMs()); }
    if (!now) { if (prev) { L.codeFor = null; flushCode(); emit('code'); } return; }
    const it = itemOf(now.problem);
    if (it.startedMs == null && iv.state.topic >= 0) it.startedMs = Math.round(activeMs());
    if (L.codeFor === now.problem.id) return;
    L.codeFor = now.problem.id;
    if (iv.coding) iv.coding.problem = now.problem.id;
    L.code = it.code != null ? it.code : now.problem.starter || '';
    L.runErr = null;
    flushCode();
    fullProblem(now.problem).catch(() => {});
    emit('code');
  }
  /** The interview ends: the code on screen and the time stay with its item. */
  function codeClose() {
    const now = codingNow();
    if (!now) return;
    const it = itemOf(now.problem);
    it.code = L.code;
    if (it.startedMs != null && it.endedMs == null) it.endedMs = Math.round(activeMs());
  }
  const editorBody = () => ({interview: L.iv.id, code: L.codeFor ? L.code : null, query: L.sqlFor || L.query ? L.query : null, designNotes: L.designOn ? L.designNotes : null});
  /** The editor text is saved every few seconds while typing (CODE-04). */
  function flushCode() {
    if (!L) return Promise.resolve();
    clearTimeout(L.codeT); L.codeT = 0;
    if (!L.codeFor && !L.sqlFor && !L.designOn) return Promise.resolve();
    const body = editorBody();
    return queue(() => api.put('/api/interview/editor', body));
  }
  function setCode(text) {
    if (!L || !L.codeFor) return;
    text = String(text).slice(0, C.CODE_LIMIT);
    if (text === L.code) return;
    L.code = text;
    clearTimeout(L.codeT);
    L.codeT = setTimeout(flushCode, 3000);
  }
  /** What the directive needs to know about the coding topic (CODE-07). */
  function codingCtx() {
    const iv = L.iv, now = codingNow();
    if (!now || iv.state.phase !== 'topics') return {};
    return {turnsInTopic: eng().filter(t => t.who === 'me' && t.via !== 'skip' && !t.isCode && t.phase === 'topics' && t.topic === iv.state.topic).length, submitted: L.submitted};
  }
  /** The problem, the code and the last run for the turn prompt, only while a coding topic is current. */
  function codingPromptData() {
    const iv = L.iv, now = codingNow();
    if (!now || now.hands || iv.state.phase !== 'topics' || now.index !== iv.state.topic) return null;
    const it = codingItems()[now.problem.id];
    return {problem: now.problem, code: L.code, run: it ? it.last : null};
  }
  /** Run (sample tests) or Submit (all tests and the complexity estimate) in the sandbox (CODE-05, CODE-13). */
  async function runCode(mode) {
    const now = codingNow(), me = L;
    if (!me || !now || me.running) return null;
    if (me.runStatus && !me.runStatus.sandbox) return null;
    me.running = mode; me.runErr = null; emit('code');
    try {
      flushCode();
      const prob = await fullProblem(now.problem);
      const reply = await api.post('/api/run/java', C.runBody(mode, me.code, prob));
      if (me !== L) return null;
      const run = C.compactRun(reply, mode, prob, Date.now());
      const it = itemOf(now.problem);
      it.last = run; it.runs++;
      if (mode === 'submit') { it.submit = run; it.submits++; }
      if (me.iv.coding) me.iv.coding.lastRun = run;
      if (now.hands && mode === 'submit' && it.endedMs == null) it.endedMs = Math.round(activeMs());
      me.running = null;
      saveState();
      emit('code');
      if (mode === 'submit') {   // the interviewer asks about it (CODE-07)
        me.submitted = true;
        if (me.phase === 'answer') send(C.submitLine(run), {via: 'typed', isCode: true});
      }
      return run;
    } catch (e) {
      if (me !== L) return null;
      me.running = null;
      me.runErr = e && e.code === 'sandbox_missing' ? 'Code cannot run on this computer. ' + (e.message || '') : (e && e.message) || 'The code could not run.';
      if (e && e.code === 'sandbox_missing') me.runStatus = Object.assign({}, me.runStatus || {}, {sandbox: false, reason: e.message});
      emit('code');
      return null;
    }
  }
  /** Coding rounds are timed: when the time is up the interviewer stops politely (CODE-09). */
  function codingTimeUp() {
    const s = L.iv.settings;
    if (L.timeUp || L.phase !== 'answer' || !C.isCodingRound(s) || C.untimed(s) || L.iv.state.phase !== 'topics' || !codingNow()) return;
    if (C.elapsedMin(activeMs()) < s.mins) return;
    L.timeUp = true;
    codeClose();
    flushCode();
    turn();
  }

  /** The scorecard's coding entries (SCORE-11), one per problem that was started. */
  function codingEntries(pieces) {
    const iv = L.iv, items = codingItems();
    return (iv.plan.problems || []).filter(p => items[p.id] && items[p.id].startedMs != null).map(p => {
      const ti = iv.plan.topics.findIndex(t => t.problem === p.key), piece = pieces.find(x => x && x.topic === ti);
      return C.codingEntry({problem: p, item: items[p.id], note: piece ? piece.codingNote : null});
    });
  }


  /* ---- SQL query problems (F22, SQL-01 … SQL-07, SCORE-13) ----
     A topic of kind "sql" has a problem (plan.sqlProblems, copies without data sets; topic.sql is its key). The editor
     and the tables show from the moment the interviewer gives the problem (the "problem" move) until the topic is over.
     Per problem an item in iv.sql.items: {startedMs, endedMs, runs, submits, last, submit, query}. */

  const sqlItems = () => (L.iv.sql && L.iv.sql.items) || {};
  function sqlItemOf(p) {
    const q = L.iv.sql || (L.iv.sql = {items: {}});
    return q.items[p.id] || (q.items[p.id] = {startedMs: null, endedMs: null, runs: 0, submits: 0, last: null, submit: null, query: null});
  }
  /** The ids of SQL problems in the last scorecards (SQL-01: not asked again soon). */
  async function recentSqlIds() {
    try {
      const r = await api.get('/api/scorecards', {query: {limit: 6}});
      const all = await Promise.all(((r && r.scorecards) || []).slice(0, 4).map(x => api.get('/api/scorecards/' + encodeURIComponent(x.id)).catch(() => null)));
      return all.flatMap(sc => (((sc && sc.evaluation) || {}).sql || []).map(x => x.problem));
    } catch (e) { return []; }
  }
  /** After the plan: gives each SQL topic a problem from the bank (at most one each); without a bank problem it is a talk topic. */
  async function sqlChoose() {
    const iv = L.iv, s = iv.settings;
    const idx = C.sqlTopicIndexes(iv.plan);
    if (!idx.length) return;
    let full = [];
    try {
      const [bank, recent] = await Promise.all([api.get('/api/problems', {query: {kind: 'sql'}}), recentSqlIds()]);
      const picks = C.pickSqlProblems((bank && bank.problems) || [], {exp: C.isNotes(s) ? 'junior' : s.exp, count: Math.min(idx.length, C.sqlProblemCount(s)), exclude: recent});
      full = await Promise.all(picks.map(p => api.get('/api/problems/' + encodeURIComponent(p.id))));
      full.forEach(p => { L.tests[p.id] = p; });
    } catch (e) { full = []; console.warn('no SQL problem', e && e.code); }
    iv.plan = C.attachSql(iv.plan, full.map(C.sqlPlanCopy));
    if (iv.plan.sqlProblems.length) iv.sql = {items: {}};
  }
  /** The SQL topic on screen: {index, topic, problem}, from the moment the problem was given until the topic is over. */
  function sqlNow() {
    const iv = L && L.iv;
    if (!iv || !iv.plan || !(iv.plan.sqlProblems || []).length || !iv.state || iv.state.phase !== 'topics') return null;
    const index = iv.state.topic, topic = iv.plan.topics[index], problem = C.sqlOfTopic(iv.plan, topic);
    return problem && (iv.state.problemTopics || []).includes(index) ? {index, topic, problem} : null;
  }
  const sqlStatus = () => api.get('/api/run/status').then(r => { if (L) { L.runStatus = r; emit('sql'); } }).catch(() => {});
  /** After the plan or a reload: can SQL run here, and the query on screen. */
  async function sqlSetup(savedQuery) {
    sqlStatus();
    const now = sqlNow();
    if (!now) return;
    const it = sqlItemOf(now.problem);
    L.sqlFor = now.problem.id;
    L.query = savedQuery != null ? savedQuery : it.query != null ? it.query : '';
    await fullProblem(now.problem).catch(() => null);
    emit('sql');
  }
  /** The state moved: open the item of a problem that was just given, close the one that is over. */
  function sqlSync() {
    const now = sqlNow();
    if (L.sqlFor && (!now || now.problem.id !== L.sqlFor)) sqlClose();
    if (!now || L.sqlFor === now.problem.id) return;
    const it = sqlItemOf(now.problem);
    if (it.startedMs == null) it.startedMs = Math.round(activeMs());
    L.sqlFor = now.problem.id;
    L.query = it.query != null ? it.query : '';
    L.runErr = null;
    if (!L.runStatus) sqlStatus();
    flushCode();
    fullProblem(now.problem).catch(() => {});
    emit('sql');
  }
  /** The problem is over (next topic, or the end): the query and the time stay with its item. */
  function sqlClose() {
    if (!L.sqlFor) return;
    const p = ((L.iv.plan && L.iv.plan.sqlProblems) || []).find(x => x.id === L.sqlFor);
    if (p) { const it = sqlItemOf(p); it.query = L.query; if (it.startedMs != null && it.endedMs == null) it.endedMs = Math.round(activeMs()); }
    flushCode();
    L.sqlFor = null;
    emit('sql');
  }
  /** The query is saved every few seconds while typing (SQL-03). */
  function setQuery(text) {
    if (!L || !L.sqlFor) return;
    text = String(text).slice(0, C.SQL_LIMIT);
    if (text === L.query) return;
    L.query = text;
    clearTimeout(L.codeT);
    L.codeT = setTimeout(flushCode, 3000);
  }
  function sqlCtx() {
    const now = sqlNow();
    return {active: !!now, submitted: L.submitted, senior: ['mid', 'senior'].includes(L.iv.settings.exp)};
  }
  function sqlPromptData() {
    const now = sqlNow();
    if (!now) return null;
    const it = sqlItems()[now.problem.id];
    return {problem: now.problem, query: L.query, run: it ? it.last : null};
  }
  /** Run (sample data) or Submit (sample and hidden data) in the sandbox (SQL-04). */
  async function runSql(mode) {
    const now = sqlNow(), me = L;
    if (!me || !now || me.running) return null;
    if (me.runStatus && me.runStatus.sql === false) return null;
    if (!String(me.query || '').trim()) { me.runErr = 'Write a query first.'; emit('sql'); return null; }
    me.running = mode; me.runErr = null; emit('sql');
    try {
      flushCode();
      const prob = await fullProblem(now.problem);
      const reply = await api.post('/api/run/sql', C.sqlRunBody(mode, me.query, prob));
      if (me !== L) return null;
      const run = C.compactSqlRun(reply, mode, prob, Date.now());
      const it = sqlItemOf(now.problem);
      it.last = run; it.runs++;
      if (mode === 'submit') { it.submit = run; it.submits++; }
      me.running = null;
      saveState();
      emit('sql');
      if (mode === 'submit') {   // the interviewer asks about it (SQL-07)
        me.submitted = true;
        if (me.phase === 'answer') send(C.sqlSubmitLine(run), {via: 'typed', isCode: true});
      }
      return run;
    } catch (e) {
      if (me !== L) return null;
      me.running = null;
      me.runErr = e && e.code === 'sandbox_missing' ? 'Queries cannot run on this computer. ' + (e.message || '') : (e && e.message) || 'The query could not run.';
      if (e && e.code === 'sandbox_missing') me.runStatus = Object.assign({}, me.runStatus || {}, {sandbox: false, sql: false, reason: e.message});
      emit('sql');
      return null;
    }
  }
  /** The scorecard's SQL entries (SCORE-13), one per problem that was given. */
  function sqlEntries(pieces) {
    const iv = L.iv, items = sqlItems();
    return ((iv.plan && iv.plan.sqlProblems) || []).filter(p => items[p.id] && items[p.id].startedMs != null).map(p => {
      const ti = iv.plan.topics.findIndex(t => t.sql === p.key), piece = pieces.find(x => x && x.topic === ti);
      return C.sqlEntry({problem: p, item: items[p.id], note: piece ? piece.sqlNote : null});
    });
  }

  /* ---- hands-on tasks (F23, HANDS-01 … HANDS-05, SCORE-19) ----
     A topic with `handsOn` can bring a small task. It is made when the "problem" move first becomes possible
     (iv.handsOn.tasks[topic index], with its tests and reference solution), shown from the "problem" move until the
     topic is over, and runs in the coding editor. Per task an item in iv.handsOn.items (like the coding items, plus timeUp). */

  const handsItems = () => (L.iv.handsOn && L.iv.handsOn.items) || {};
  const handsTasks = () => (L.iv.handsOn && L.iv.handsOn.tasks) || {};
  /** The task on screen: {index, topic, problem (the task), hands: true}, from the "problem" move until the topic is over. */
  function handsNow() {
    const iv = L && L.iv;
    if (!iv || !iv.handsOn || !iv.state || iv.state.phase !== 'topics') return null;
    const index = iv.state.topic, task = handsTasks()[index];
    return task && (iv.state.problemTopics || []).includes(index) ? {index, topic: iv.plan.topics[index], problem: task, hands: true} : null;
  }
  /** Makes the task for the current topic when the "problem" move is possible. Returns true when the topic had to give up its task. */
  async function handsMake(d) {
    const iv = L.iv, s = iv.settings;
    if (!C.handsOnWanted(s) || iv.state.phase !== 'topics' || !d.allowed.includes('problem')) return false;
    const idx = iv.state.topic, topic = iv.plan.topics[idx];
    if (!topic || !topic.handsOn || handsTasks()[idx]) return false;
    const max = C.handsMaxMinutes(s);
    try {
      const excerpt = C.isPoints(iv.plan) ? (await Promise.all(C.topicParts(iv.plan, idx).map(excerptOf))).join('\n\n') : await excerptOf(topic);
      let task = null;
      await AI.run({job: 'plan', speed: 'fast', prompt: C.buildHandsPrompt({s, topic: topic.topic ? Object.assign({}, topic, {title: topic.topic}) : topic, excerpt, maxMin: max}), calls: L.calls, signal: L.ctrl && L.ctrl.signal,
        accept: t => !!(task = C.normalizeTask(C.parseJSONLoose(t), idx, max))});
      task = await handsCheck(task);
      const h = iv.handsOn || (iv.handsOn = {tasks: {}, items: {}});
      h.tasks[idx] = task;
      L.tests[task.id] = task;
      saveState();
      return false;
    } catch (e) {
      if (e && e.code === 'cancelled') throw e;
      console.warn('hands-on task not made', e && e.code);
      topic.handsOn = false;   // no task for this topic: it goes on with questions only
      return true;
    }
  }
  /** The reference solution must pass every test in the sandbox; wrong tests are dropped, too few left means no tests (HANDS-04). */
  async function handsCheck(task) {
    if (task.language !== 'java' || !task.reference.code || !task.tests.length) return C.applyRefCheck(task, null);
    try {
      if (!L.runStatus) L.runStatus = await api.get('/api/run/status');
      if (!L.runStatus.sandbox) return C.applyRefCheck(task, null);
      return C.applyRefCheck(task, await api.post('/api/run/java', C.handsRefBody(task)));
    } catch (e) { return C.applyRefCheck(task, null); }
  }
  /** After a reload: the tasks keep their tests, the sandbox is looked at again, the code on screen is back. */
  async function handsSetup(savedCode) {
    for (const t of Object.values(handsTasks())) L.tests[t.id] = t;
    api.get('/api/run/status').then(r => { if (L) { L.runStatus = r; emit('code'); } }).catch(() => {});
    const now = handsNow();
    if (!now) return;
    const it = itemOf(now.problem);
    L.codeFor = now.problem.id;
    L.code = savedCode != null ? savedCode : it.code != null ? it.code : now.problem.starter || '';
  }
  function handsCtx() {
    const now = handsNow(), t = handsTasks()[L.iv.state.topic];
    if (!t) return null;
    const it = now ? handsItems()[t.id] : null;
    return {task: t, submitted: L.submitted, timeUp: !!(it && it.timeUp), runnable: t.runnable && !(L.runStatus && !L.runStatus.sandbox)};
  }
  /** The task and (once given) the code and the last run, for the turn prompt (HANDS-05). */
  function handsPromptData() {
    const iv = L.iv, t = iv.state.phase === 'topics' ? handsTasks()[iv.state.topic] : null;
    if (!t) return null;
    const now = handsNow(), it = now ? handsItems()[t.id] : null;
    return {task: t, given: !!now, code: L.code, run: it ? it.last : null};
  }
  /** The task's clock for the bar: {text: "06:40 / 10:00", over}. */
  function handsClock() {
    const now = handsNow();
    if (!now) return null;
    const c = C.taskClock(now.problem, handsItems()[now.problem.id], activeMs());
    return {text: C.mmss(c.total - c.left) + ' / ' + C.mmss(c.total), over: c.over};
  }
  /** Time is up: the interviewer stops politely and the code is checked as it is (HANDS-03). */
  async function handsTimeUp() {
    const now = handsNow(), me = L;
    if (!now || me.phase !== 'answer') return;
    const it = handsItems()[now.problem.id];
    if (!it || it.timeUp || it.startedMs == null || !C.taskClock(now.problem, it, activeMs()).over) return;
    it.timeUp = true;
    if (it.endedMs == null) it.endedMs = it.startedMs + now.problem.minutes * 60000;
    flushCode();
    saveState();
    const canRun = now.problem.runnable && !(me.runStatus && !me.runStatus.sandbox) && !it.submit && String(me.code || '').trim();
    const run = canRun ? await runCode('submit') : null;
    if (me === L && !run && L.phase === 'answer') turn();
  }
  function handsEntries(pieces) {
    const iv = L.iv, items = handsItems();
    return Object.values(handsTasks()).filter(t => items[t.id] && items[t.id].startedMs != null).map(t => {
      const piece = pieces.find(x => x && x.topic === t.topicIndex), topic = iv.plan.topics[t.topicIndex];
      return C.handsEntry({task: t, topic: topic && (topic.topic || topic.title), item: items[t.id], note: piece ? piece.handsNote : null, code: items[t.id].code});
    });
  }

  /* ---- the System design round (F23, SD-01 … SD-05, SCORE-12) ---- */

  /** The design problem of the current topic: {index, topic, design, lld}, or null before the first problem. */
  function designNow() {
    const iv = L && L.iv;
    if (!iv || !iv.plan || !L.designOn || iv.state.phase !== 'topics') return null;
    const index = iv.state.topic, topic = iv.plan.topics[index];
    return C.isDesignTopic(topic) ? {index, topic, design: designOf(topic), lld: C.isLld(iv.settings)} : null;
  }
  const designOf = topic => topic.design || {kind: C.isLld(L.iv.settings) ? 'lld' : 'hld', statement: topic.questions[0] || topic.title, facts: [], change: '', concurrency: '', deepDive: []};
  /** A new design problem starts a new part in the same notes box. */
  function designSync() {
    const now = designNow();
    if (!now || L.designTopic === now.index) return;
    if (L.designTopic >= 0 && L.designNotes.trim()) { L.designNotes += '\n\n--- ' + now.topic.title + ' ---\n'; clearTimeout(L.codeT); L.codeT = setTimeout(flushCode, 3000); }
    L.designTopic = now.index;
    emit('design');
  }
  function setDesignNotes(text) {
    if (!L || !L.designOn) return;
    text = String(text).slice(0, C.CODE_LIMIT);
    if (text === L.designNotes) return;
    L.designNotes = text;
    clearTimeout(L.codeT);
    L.codeT = setTimeout(flushCode, 3000);
  }
  function designCtx() {
    const st = L.iv.state;
    return {lld: C.isLld(L.iv.settings), step: st.designStep || 1, changeDone: !!st.designChange};
  }
  function designPromptData() {
    const now = designNow();
    return now ? {design: now.design, notes: L.designNotes, lld: now.lld} : null;
  }
  /** evaluation.design (SCORE-12): the parts of every design problem that was given. */
  function designEntryOf(pieces) {
    const iv = L.iv;
    return C.designEntry(iv.plan.topics.map((t, i) => C.isDesignTopic(t) ? {design: designOf(t), title: t.title, note: (pieces.find(x => x && x.topic === i) || {}).designNote} : null).filter(Boolean));
  }

  /* ---- voice, fixed lines, breaks, sleep (F8) ---- */

  /** Says a line when the interviewer voice is on (VOICE-01). The mic pauses while the interviewer speaks. */
  function speak(text) {
    const st = L && L.iv.settings;
    if (!st || st.voiceOn === false || !Voice.canSpeak) return;
    const wasMic = Voice.mic.on;
    if (wasMic) Voice.mic.stop();
    Voice.speak(text, {rate: st.rate, voice: st.voice, onEnd: () => { if (wasMic && L && L.phase === 'answer') emit('micagain'); }});
  }

  /** A line the app says itself, with no AI (Take your time, Welcome back, break marks). It is saved as a turn. */
  function addFixed(kind, text) {
    const st = L.iv.state;
    const t = {n: L.turns.length, who: 'ai', at: Date.now(), text, move: 'repeat', fixed: kind, phase: st.phase, topic: st.topic};
    L.turns.push(t);
    saveTurn(t);
    return t;
  }

  /** Repeat (INT-12): the last line again, no AI. */
  function repeat() { if (L && L.phase === 'answer' && L.iv.settings.voiceOn !== false) speak(L.shown); }

  /** Say it simpler (INT-33): the same question in easier English, once per question. */
  function simpler() {
    if (!L || L.phase !== 'answer' || L.simpler) return false;
    Voice.cancel();
    L.breakOffer = false;
    turn('rephrase');
    return true;
  }

  /** Take a break (INT-31): the timer and the mic stop. */
  function takeBreak() {
    if (!L || L.phase !== 'answer') return false;
    Voice.cancel();
    L.breakOffer = false;
    L.brk = {at: Date.now()};
    setPhase('break');
    saveState();
    return true;
  }

  /** After a break or sleep: the fixed welcome and the last question again, no AI (INT-31, INT-35). */
  function welcomeBack(mark) {
    if (C.isPoints(L.iv.plan)) L.iv.state = Object.assign({}, L.iv.state, {breakFromMs: Math.round(activeMs())});   // the next offer counts from here
    addFixed('break', mark);
    const t = addFixed('welcome', C.welcomeBackText(L.shown));
    L.brk = null;
    setPhase('answer');
    saveState();
    speak(t.text);
    emit('wake');
  }
  function endBreak() { if (L && L.phase === 'break') welcomeBack(C.breakLine(Date.now() - (L.brk ? L.brk.at : Date.now()))); }

  /** The computer woke up (INT-35): like a break. An unfinished AI call runs again. */
  function woke(ms, clockRan) {
    if (clockRan) { const t = performance.now(); if (L.runFrom) L.runFrom = Math.min(t, L.runFrom + ms); if (L.ansFrom) L.ansFrom = Math.min(t, L.ansFrom + ms); }
    if (L.phase === 'answer') {
      emit('sleep');
      welcomeBack('Laptop asleep · ' + Math.max(1, Math.round(ms / 60000)) + ' min');
      toast('Welcome back. The ' + Math.max(1, Math.round(ms / 60000)) + ' min your computer slept do not count.');
    } else if (L.phase === 'wait' || L.phase === 'stream') {
      if (L.ctrl) L.ctrl.abort();
      turn(L.req);
    }
  }

  /** "Take your time." once per question after a quiet while (INT-27). A fixed line, not an AI call. */
  function sayQuiet() {
    if (!L || L.phase !== 'answer' || L.quietSaid) return;
    L.quietSaid = true;
    const t = addFixed('quiet', C.LINES.takeYourTime);
    emit('phase');
    speak(t.text);
  }

  /** Once a second from the screen: the sleep check, the break offer (INT-31), the 30 s save. */
  function tick() {
    if (!L) return;
    const nd = Date.now(), np = performance.now();
    if (L.tickD && L.visible) {
      const dD = nd - L.tickD, dP = np - L.tickP, slept = C.sleptMs(dD, dP, document.visibilityState === 'visible');
      if (slept > 0) woke(slept, dD - dP < C.SLEEP_MIN_MS);
    }
    L.tickD = nd; L.tickP = np;
    if (L.phase === 'answer' && C.breakDue({settings: L.iv.settings, plan: L.iv.plan, state: L.iv.state, activeMs: activeMs(), offered: L.offered})) {
      L.offered = true;
      if (C.isPoints(L.iv.plan)) { L.iv.state = Object.assign({}, L.iv.state, {breakFromMs: Math.round(activeMs())}); saveState(); }
      L.breakOffer = true;
      const t = addFixed('offer', 'We have been going for a while. Would you like a short break? Press Take a break whenever you want, and we will continue after.');
      emit('phase');
      speak(t.text);
    }
    codingTimeUp();
    handsTimeUp();
    heartbeat();
  }
  function dismissOffer() { if (L) { L.breakOffer = false; emit('phase'); } }

  /** Voice on/off and speed during the interview (INT-32); also remembered for next time (SETUP-11). */
  function setVoice(o) {
    if (!L) return;
    const s = L.iv.settings;
    if ('on' in o) s.voiceOn = !!o.on;
    if ('rate' in o) s.rate = C.clampRate(o.rate);
    if (!s.voiceOn) Voice.cancel();
    saveState();
    clearTimeout(L.prefT);
    const on = s.voiceOn, rate = s.rate;
    L.prefT = setTimeout(async () => {
      try { const g = C.normalizeSettings(await api.find('/api/settings')); g.voiceOn = on; g.rate = rate; await api.put('/api/settings', g); } catch (e) { console.warn('voice setting not saved', e); }
    }, 600);
    emit('voice');
  }

  return {
    get L() { return L; }, subscribe(f) { subs.add(f); return () => subs.delete(f); },
    begin, resume, plan, turn, send, skip, stop, end, finish, report, retry, drop, get lastSaved() { return lastSaved; }, setVisible, activeMs, answerMs, saveState, heartbeat,
    codingNow, setCode, flushCode, runCode, sqlNow, setQuery, runSql, sqlItem: () => { const n = sqlNow(); return n ? sqlItems()[n.problem.id] || null : null; }, codingItem: () => { const n = codingNow(); return n ? itemsFor(n)[n.problem.id] || null : null; },
    handsNow, handsClock, designNow, setDesignNotes,
    repeat, simpler, takeBreak, endBreak, sayQuiet, tick, dismissOffer, setVoice, speak: t => speak(t),
    /** Settled when every queued save is done (tests and End). */
    saved: () => L ? L.saveQ : Promise.resolve(),
    endWithout,
  };
})();
