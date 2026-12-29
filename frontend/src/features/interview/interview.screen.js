// Interview (board Interview, states from board States): the interviewer and the question at left, the answer
// box under them, the transcript at right. All logic is in Live (features/interview/live.js); this file only shows it.
// Voice, mic, Repeat, Say it simpler, breaks, sleep, offline and the signs (F8) are here too.
import * as C from '../../logic.js';
import {$, setHtml, on, html, href} from '../../shared/util.js';
import {api, deleteWithUndo} from '../../shared/api.js';
import {toast, confirmWindow, longDate} from '../../shared/ui.js';
import {screen, navigate, refreshRoute} from '../../shared/router.js';
import {Live} from './live.js';
import {Voice} from '../voice/voice.js';
import {AnswerRecorder} from '../voice/answer-recorder.js';
import {mountCodingPane} from '../coding/coding.js';
import {ivName, ivStageHtml, ivQuestionHtml, ivActsHtml, ivLinesHtml, ivBuildHtml, ivVoiceHtml, ivOverlayHtml, ivReportHtml, ivLayoutHtml} from './interview.view.js';
const ivFirst = L => ivName(L).split(' ')[0];

/** The status chip on the picture, and the picture's pose. */
function ivStatus(L) {
  const n = ivFirst(L);
  switch (L.phase) {
    case 'loading': return {text: 'Getting ready…', art: '', live: false};
    case 'planning': return {text: 'Planning your interview…', art: 'think', live: false};
    case 'wait': return {text: n + ' is thinking…', art: 'think', live: false};
    case 'stream': return {text: n + ' is writing', art: 'talk', live: true};
    case 'failed': return {text: L.fail && L.fail.kind === 'offline' ? 'You are offline' : L.fail && L.fail.kind === 'wait' ? 'Waiting for the AI' : 'The AI did not answer', art: '', live: false};
    case 'break': return {text: 'On a break', art: '', live: false};
    case 'done': return {text: 'Interview over', art: '', live: false};
    case 'reporting': return {text: 'Interview over', art: '', live: false};
    default: return Voice.speaking ? {text: n + ' is speaking', art: 'talk', live: true} : {text: 'Your turn', art: 'listen', live: false};
  }
}

function ivClock(L) {
  const paused = !['answer', 'stream'].includes(L.phase) && !['done', 'reporting'].includes(L.phase);
  return C.clockText(Live.activeMs(), L.iv.settings, paused && L.phase !== 'planning');
}

function ivPlaceholder(L, code) {
  if (L.phase === 'break') return 'On a break';
  if (L.phase === 'answer') return code ? 'Write code · Ctrl+Enter sends' : 'Type your answer · Enter sends';
  if (L.phase === 'done' || L.phase === 'reporting') return 'The interview is over';
  return 'Wait for the question';
}

const TTS_WARNED = new Set();
/** The voice control (INT-32): on or off, and the speed. */
/** What the voice button shows: the voice state at this moment (the template never touches Voice). */
const voiceState = L => ({canSpeak: Voice.canSpeak, service: Voice.service, serviceWarn: Voice.serviceWarn, current: Voice.current(L.iv.settings.voice)});

/* ---- building the scorecard (board States, "Building the scorecard"; AI-30, SCORE-06, SCORE-17) ---- */

const ivReporting = L => L.phase === 'reporting' || L.iv.status === 'reporting';

screen({
  path: '/interview', tab: 'interview', title: 'Interview',
  async render(ctx) {
    const L = Live.L, start = ctx.query.start === '1';
    if (L && !start) return ivReporting(L) ? ivReportHtml(L, Live.activeMs()) : ivLayoutHtml(L);
    const doc = await api.find('/api/interview');
    if (doc && start) {
      const st = doc.plan ? C.stageOf(doc.plan, doc.state) : null;
      return html`<div class="wrap"><div class="stack" style="max-width:640px">
        <h1>You have an unfinished interview</h1>
        <p class="lead">Only one interview runs at a time. You started it at ${C.clockAt(doc.startedAt)}${doc.startedAt < Date.now() - 86400000 ? ' on ' + longDate(new Date(doc.startedAt)) : ''}. ${doc.status === 'reporting' ? 'It has ended, and its scorecard is not built yet.' : st ? (C.isPoints(doc.plan) ? 'It stopped after you c' + st.label.slice(1) : 'It stopped at ' + st.label) + (st.topic ? ' · ' + st.topic : '') + (((doc.state && doc.state.activeMs) || 0) >= 60000 ? ', with ' + C.mmss(doc.state.activeMs) + ' used.' : ', right after it began.') : 'It was still being planned.'}</p>
        <div class="row-c"><button type="button" class="btn" data-act="continue">Continue it</button>
          <button type="button" class="btn ghost" data-act="discard-start">Discard it and start the new one</button></div></div></div>`;
    }
    if (doc) { if (!L || L.iv.id !== doc.id) Live.resume(doc); return doc.status === 'reporting' ? ivReportHtml(Live.L, Live.activeMs()) : ivLayoutHtml(Live.L); }
    if (L) Live.drop();   // finished or discarded elsewhere
    if (start) { history.replaceState(null, '', '#/interview'); await Live.begin(); return ivLayoutHtml(Live.L); }
    return html`<div class="wrap"><div class="empty"><strong>No interview is running</strong>
      <span>Choose what to practise on Prepare, then press Start. An unfinished interview opens here, so you can continue it.</span>
      <a class="btn" href="#/prepare">Go to Prepare</a></div></div>`;
  },
  mount(el, ctx) {
    const offs = [];
    const act = (name, fn) => offs.push(on(el, 'click', '[data-act="' + name + '"]', fn));
    act('continue', () => { history.replaceState(null, '', '#/interview'); refreshRoute(); });
    act('discard-start', async () => {
      if (!await confirmWindow({title: 'Discard the unfinished interview?', text: 'Its answers are not scored. You can undo this for 10 seconds.', ok: 'Discard', danger: true})) return;
      Live.drop();
      await deleteWithUndo('/api/interview', {text: 'Interview discarded.', onUndone: () => toast('The old interview is back. Finish or discard it from Interview.')});
      refreshRoute();
    });
    const L0 = Live.L;
    act('discard', async () => {
      if (!await confirmWindow({title: 'Discard this interview?', text: 'Its answers are not scored. You can undo this for 10 seconds.', ok: 'Discard', danger: true})) return;
      await Live.saved();
      Live.drop();
      await deleteWithUndo('/api/interview', {text: 'Interview discarded.'});
      refreshRoute();
    });
    act('retry', () => Live.retry());
    // VOICE-07: once per interview, say when 75% of the month's free voice is used
    if (L0 && L0.iv && L0.iv.settings && L0.iv.settings.voiceOn !== false && Voice.service && !TTS_WARNED.has(L0.iv.id)) {
      Voice.refreshUsage().then(() => { if (Voice.serviceWarn && !TTS_WARNED.has(L0.iv.id)) { TTS_WARNED.add(L0.iv.id); toast({text: C.TTS_WARN_TEXT, ms: 10000}); const vc = el.querySelector('[data-r="vc"]'); if (vc && Live.L && !vc.querySelector('#rate')) setHtml(vc, ivVoiceHtml(Live.L, false, voiceState(Live.L))); } });
    }
    if (L0 && $('.ivr', el)) {
      const box = $('[data-r="build"]', el);
      const paintBuild = () => { if (Live.L) setHtml(box, ivBuildHtml(Live.L)); };
      offs.push(Live.subscribe(what => {
        if (what === 'saved') { navigate(href('reports', Live.lastSaved)); return; }
        if (what === 'report' || what === 'phase') paintBuild();
      }));
      const t = setInterval(() => {
        const L = Live.L, nt = $('[data-r="next-try"]', el);
        if (nt && L && L.rep && L.rep.fail && L.rep.fail.kind === 'wait') nt.textContent = 'Next try in ' + C.mmss(Math.max(0, L.rep.fail.err.waitUntil - Date.now()));
      }, 1000);
      offs.push(() => clearInterval(t));
      paintBuild();
      return void (this._offs = offs);
    }
    if (!L0 || !$('.iv', el)) return void (this._offs = offs);

    const ans = $('#ans', el), code = $('[data-act="code"]', el);
    const R = name => $('[data-r="' + name + '"]', el);
    // The coding panes: always in a Coding round, and in other rounds from the moment the SQL problem is given (SQL-03).
    let pane = null;
    const ivEl = $('.iv', el);
    function syncPane() {
      const cur = Live.L;
      if (!cur || !ivEl) return;
      const sql = !!Live.sqlNow(), sd = C.isDesignRound(cur.iv.settings), hands = !!Live.handsNow(), want = C.isCodingRound(cur.iv.settings) || sd || sql || hands, main = R('main');
      ivEl.classList.toggle('iv-cd', want); ivEl.classList.toggle('iv-sql', sql); ivEl.classList.toggle('iv-sd', sd); ivEl.classList.toggle('iv-hands', hands);
      if (main) { main.classList.toggle('cd-main', want); main.classList.toggle('iv-main', !want); }
      if (want && !pane) pane = mountCodingPane(el);
      else if (!want && pane) { pane.destroy(); pane = null; }
    }
    syncPane();
    offs.push(Live.subscribe(what => { if (what === 'sql' || what === 'code' || what === 'design' || what === 'plan' || what === 'start' || what === 'phase') syncPane(); }));
    // a skipped or unsent answer keeps no recording, so the next answer starts its own
    offs.push(Live.subscribe(what => { if (what === 'phase' && Live.L && Live.L.phase !== 'answer') AnswerRecorder.drop(); }));
    offs.push(() => { if (pane) { pane.destroy(); pane = null; } });
    let lastLines = -1, lastPhase = '', rateOpen = false, baseText = '', heardFinal = '', micAll = '', usedVoice = false, micWas = false, silentBase = 0, signsKey = null, unsure = [];
    const meter = C.pauseMeter();   // SCORE-05: the pauses of this spoken answer
    // SCORE-29: the recorder follows the mic during an answer, unless Settings › Voice turned it off
    let saveRec = true;
    api.find('/api/settings').then(g => { saveRec = C.normalizeSettings(g).saveRecordings; }).catch(() => {});
    offs.push(() => AnswerRecorder.drop());
    const micBtn = $('[data-act="mic"]', el);
    // Today's focus, small in a corner (DAILY-03, no AI): the habit and the 2 English patterns
    Promise.all([api.get('/api/progress').catch(() => null), api.get('/api/english/patterns', {query: {status: 'all'}}).catch(() => null)]).then(([pr, pt]) => {
      const f = R('focus');
      if (!f || !pr) return;
      const focus = C.todaysFocus(pr.entries || [], (pt && pt.patterns) || []);
      f.textContent = 'Today\'s focus: ' + [focus.habit.label.toLowerCase()].concat(focus.patterns.map(p => p.label.toLowerCase())).join(' · ');
    });

    function paintClock() {
      const L = Live.L;
      if (!L) return;
      const c = ivClock(L), box = R('clock');
      box.textContent = c.text;
      box.setAttribute('aria-label', c.label);
      box.classList.toggle('paused', c.text.endsWith('paused'));
      const tc = R('task-clock'), hc = Live.handsClock();
      if (tc && hc) { tc.textContent = 'Task ' + hc.text; tc.classList.toggle('over', hc.over); }
      const bc = R('break-clock');
      if (bc && L.brk) bc.textContent = C.mmss(Date.now() - L.brk.at);
      const nt = R('next-try');
      if (nt && L.fail && L.fail.kind === 'wait') nt.textContent = 'Next try in ' + C.mmss(Math.max(0, L.fail.err.waitUntil - Date.now()));
    }
    function paintStatus() {
      const L = Live.L;
      if (!L) return;
      const s = ivStatus(L);
      R('status').textContent = s.text;
      R('dot').classList.toggle('livedot', s.live);
      $('svg.illus', el).setAttribute('class', 'illus' + (s.art ? ' ' + s.art : '') + (L.iv.plan ? '' : ' noname'));
      $('.iv', el).classList.toggle('yours', s.art === 'listen');   // INT-40: your turn, the scene folds into a strip
      paintLogo();
    }
    function paintMic() {
      const L = Live.L, on = Voice.mic.on;
      micBtn.classList.toggle('on', on);
      micBtn.setAttribute('aria-pressed', String(on));
      micBtn.setAttribute('aria-label', on ? 'Stop the mic' : 'Answer with the mic');
      micBtn.disabled = !L || L.phase !== 'answer';
      if (L && L.phase !== 'answer' && on) Voice.mic.stop();
      if (on && saveRec && L && L.phase === 'answer') AnswerRecorder.on(); else AnswerRecorder.off();
      paintLogo();
    }
    /** The logo's sound wave moves while a voice is live: the interviewer speaking or the mic on (motion.css). */
    function paintLogo() {
      const L = Live.L, talk = !!L && ivStatus(L).art === 'talk';
      document.documentElement.classList.toggle('logo-live', talk || Voice.mic.on);
    }
    /** VOICE-06: the layer behind the box that underlines the pieces Chrome was unsure of. */
    function paintMirror() {
      const segs = C.unsureSegments(ans.value, unsure);
      setHtml(R('mirror'), html`${segs.map(g => g.unsure ? html`<u class="uns">${g.text}</u>` : g.text)}\u200b`);
      R('mirror').scrollTop = ans.scrollTop;
    }
    function paintVoice() { const L = Live.L; if (L) setHtml(R('vc'), ivVoiceHtml(L, rateOpen, voiceState(L))); }
    /** The light signs (INT-26, INT-27, INT-31, PRIV-05): only signs, the interviewer never cuts in. */
    function paintSigns() {
      const L = Live.L;
      if (!L) return;
      const answering = L.phase === 'answer', ms = Live.answerMs();
      if (Voice.speaking || !answering) { silentBase = ms; meter.begin(ms); }
      const sg = answering && !Live.codingNow() && !Live.sqlNow() ? C.answerSigns({ansMs: ms, silentMs: ms - silentBase, hasText: !!ans.value.trim(), said: L.quietSaid, code: code.checked}) : {};
      if (sg.say) Live.sayQuiet();
      const offline = answering && navigator.onLine === false;
      const key = [sg.long, sg.quiet || L.quietSaid && !ans.value.trim() && answering, L.breakOffer, offline].join('|');
      if (key === signsKey) return;
      signsKey = key;
      setHtml(R('signs'), html`${sg.long ? html`<span class="sign">${sg.long}</span>` : ''}${answering && L.quietSaid && !ans.value.trim() ? html`<span class="sign">Take your time. There is no hurry.</span>` : ''}${offline ? html`<span class="sign warn">${C.OFFLINE_NOTE}</span>` : ''}${L.breakOffer ? html`<span class="sign offer">Would you like a short break? <button type="button" class="btn text" data-act="break">Take a break</button><button type="button" class="btn text" data-act="offer-no">Not now</button></span>` : ''}`);
    }
    function scrollLines() { const box = R('lines'); requestAnimationFrame(() => { box.scrollTop = box.scrollHeight; }); }
    function paint(what) {
      const L = Live.L;
      if (!L) return;
      if (what === 'voice') { paintVoice(); setHtml(R('acts'), ivActsHtml(L)); return; }
      if (what === 'stream') {
        const q = $('.qtext', el), live = R('live-line');
        if (q) setHtml(q, html`${L.shown}<span class="caret" aria-hidden="true"></span>`);
        if (live) { live.textContent = L.shown; scrollLines(); }
        return;
      }
      paintStatus();
      const plate = $('svg.illus text', el);
      if (plate && L.iv.plan) plate.textContent = C.clip(ivName(L), 22);
      paintClock();
      setHtml(R('stage'), ivStageHtml(L));
      if (L.phase !== lastPhase || what !== 'tick') { setHtml(R('q'), ivQuestionHtml(L)); setHtml(R('acts'), ivActsHtml(L)); }
      const using = R('using');
      // the AI and model answering (AI-19): always shown once known, "Now using" after a backup took over
      const who = L.model ? L.model.name.split(' (')[0].replace(/^Google /, '') + (L.model.model ? ' · ' + L.model.model : '') : '';
      using.hidden = !who;
      using.textContent = L.using ? 'Now using ' + who : who;
      using.title = L.using ? 'The main AI did not answer, so a backup took over' : 'The AI and model answering now';
      using.classList.toggle('warn-pill', !!L.using);
      const answering = L.phase === 'answer';
      ans.disabled = !answering;
      ans.placeholder = ivPlaceholder(L, code.checked);
      ans.classList.toggle('code', code.checked);
      $('[data-act="send"]', el).disabled = !answering || !ans.value.trim();
      $('[data-act="skip"]', el).disabled = !answering || L.iv.state.phase === 'questions';
      code.disabled = !answering;
      $('.iv-tools [data-act="end"]', el).disabled = !L.iv.plan || L.phase === 'reporting' || L.phase === 'done';
      setHtml(R('lines'), html`${ivLinesHtml(L)}`);
      setHtml(R('overlay'), ivOverlayHtml(L, Live.activeMs()));
      $('[data-act="break"]', el).disabled = !answering;
      paintMic(); paintVoice(); paintSigns();
      if (L.turns.length !== lastLines || L.phase !== lastPhase) scrollLines();
      lastLines = L.turns.length;
      if (answering && lastPhase !== 'answer' && document.activeElement !== ans) ans.focus({preventScroll: true});
      lastPhase = L.phase;
      L.newSince = L.turns.length;
    }

    // The typed draft survives a reload (kept for this tab only).
    ans.addEventListener('scroll', () => { R('mirror').scrollTop = ans.scrollTop; });
    const draftKey = 'rehearse-draft-' + L0.iv.id;
    try { ans.value = sessionStorage.getItem(draftKey) || ''; } catch (e) { /* storage off */ }
    const keepDraft = () => { try { if (ans.value) sessionStorage.setItem(draftKey, ans.value); else sessionStorage.removeItem(draftKey); } catch (e) { /* storage off */ } };
    function send() {
      const pauses = usedVoice ? meter.result() : null;
      const recording = usedVoice && ans.value.trim() ? AnswerRecorder.take() : null;
      if (Live.send(ans.value, {via: usedVoice ? 'voice' : 'typed', isCode: code.checked, pauses, recording, heard: usedVoice ? micAll : ''})) { Voice.mic.stop(); usedVoice = false; heardFinal = ''; micAll = ''; ans.value = ''; unsure = []; meter.reset(); keepDraft(); paintMirror(); }
    }
    act('send', send);
    act('skip', () => Live.skip());
    act('stop', () => Live.stop());
    act('repeat', () => Live.repeat());
    act('simpler', () => Live.simpler());
    act('break', () => Live.takeBreak());
    act('offer-no', () => Live.dismissOffer());
    act('back', () => Live.endBreak());
    act('voice', () => Live.setVoice({on: Live.L.iv.settings.voiceOn === false}));
    act('rate-open', () => { rateOpen = true; paintVoice(); const r = $('#rate', el); if (r) r.focus(); });
    offs.push(on(el, 'input', '#rate', e => { Live.setVoice({rate: e.target.value}); $('.vv', el).textContent = C.rateText(e.target.value); }));
    const docOn = (type, fn) => { document.addEventListener(type, fn); offs.push(() => document.removeEventListener(type, fn)); };
    docOn('pointerdown', e => { if (rateOpen && !e.target.closest('.vr')) { rateOpen = false; paintVoice(); } });

    // The mic (VOICE-05: en-IN). The first time, one notice about Google's speech service (PRIV-05).
    let noticeShown = null;
    async function micNotice() {
      if (noticeShown === null) noticeShown = !!(await api.get('/api/app-state').catch(() => ({}))).micNoticeShown;
      if (noticeShown) return true;
      if (!await confirmWindow({title: 'Voice and privacy', text: C.MIC_NOTICE, ok: 'Turn the mic on', cancel: 'Not now'})) return false;
      noticeShown = true;
      api.patch('/api/app-state', {micNoticeShown: true}).catch(() => {});
      return true;
    }
    async function toggleMic() {
      const L = Live.L;
      if (!L || L.phase !== 'answer') return;
      if (Voice.mic.on) { Voice.mic.stop(); return; }
      if (!Voice.mic.supported) { toast('Voice answers need Google Chrome. Type your answer instead.'); return; }
      if (Voice.mic.service === 'chrome' && !await micNotice()) return;   // Deepgram's notice was shown when it was chosen; the mic on local system sends nothing
      Voice.cancel();
      baseText = ans.value; heardFinal = '';
      let onDevice = false;
      try { onDevice = C.normalizeSettings(await api.find('/api/settings')).micOnDevice; } catch (e) { /* online recognition */ }
      Voice.mic.start({
        onHeard: (fin, interim, sure) => {
          meter.heard(Live.answerMs(), !usedVoice && !!ans.value.trim());   // text typed first: no pause before speaking
          if (fin) { heardFinal = C.micJoin(heardFinal, fin); micAll = C.micJoin(micAll, fin); }   // micAll: what the mic wrote, for ENG-07
          if (sure && sure.length) unsure = unsure.concat(sure);
          ans.value = C.micJoin(baseText, C.micJoin(heardFinal, interim));
          ans.scrollTop = ans.scrollHeight;   // the newest words, and their underline, stay in view
          usedVoice = true; keepDraft(); paintMirror();
          $('[data-act="send"]', el).disabled = !ans.value.trim();
        },
        onFallback: () => toast('Speech on local system is not ready (Chrome has not downloaded its speech pack), so the mic uses online recognition.'),
        onError: code2 => toast(code2 === 'not-allowed' || code2 === 'service-not-allowed' ? 'The mic is blocked. Allow the microphone for this app in Chrome, or type your answer.'
          : code2 === 'network' ? 'Voice needs the internet. Type your answer until it is back.' : 'The mic stopped. Press it again, or type.'),
      }, {onDevice, keyterms: questionTerms(L)});
    }
    /** VOICE-12: the topic, its subject and section titles, and the question's technical words, so Deepgram spells them right. */
    function questionTerms(L) {
      const st = (L.iv && L.iv.state) || {}, topics = (L.iv && L.iv.plan && L.iv.plan.topics) || [];
      const tp = st.phase === 'topics' && st.topic >= 0 ? topics[st.topic] : null;
      return C.micKeyterms({topic: tp && tp.title, subject: tp && tp.subject,
        titles: tp ? (tp.sections || []).map(k => ((L.byKey || {})[k] || {}).title) : [], question: L.shown});
    }
    function micWhenQuiet() {
      if (Voice.mic.on || !Live.L || Live.L.phase !== 'answer') return;
      if (!Voice.speaking) { toggleMic(); return; }
      const off = Voice.subscribe(() => { if (!Voice.speaking) { off(); micWhenQuiet(); } });
    }
    act('mic', toggleMic);
    docOn('keydown', e => { if (e.ctrlKey && (e.key === 'm' || e.key === 'M')) { e.preventDefault(); toggleMic(); } });
    offs.push(Voice.mic.subscribe(() => { if (!Voice.mic.on) meter.micOff(); paintMic(); }));
    Voice.mic.loadService();   // VOICE-12: each interview gives Deepgram its two tries again
    offs.push(Voice.subscribe(() => { paintStatus(); }));
    offs.push(() => { Voice.mic.stop(); Voice.cancel(); });
    const syncNet = () => { signsKey = null; paintSigns(); };
    window.addEventListener('online', syncNet); window.addEventListener('offline', syncNet);
    offs.push(() => { window.removeEventListener('online', syncNet); window.removeEventListener('offline', syncNet); });
    /** INT-37: no AI, nothing counted; only the day counts as practised. */
    async function endNoCard() {
      try { await Live.endWithout(); } catch (e) { toast('Could not end the interview: ' + e.message); return; }
      toast('Interview ended. No scorecard.');
      navigate('#/home');
    }
    act('finish', () => Live.finish());
    act('end', async () => {
      const L = Live.L;
      if (!L) return;
      const ok = await confirmWindow({title: 'End the interview now?', text: C.endText(L.iv.plan, L.iv.state), ok: 'End and see the scorecard', cancel: 'Keep going', alt: 'End without a scorecard'});
      if (ok === 'alt') await endNoCard(); else if (ok) Live.end();
    });
    act('end-nocard', () => endNoCard());
    offs.push(on(el, 'input', '#ans', () => { baseText = ans.value; heardFinal = ''; keepDraft(); paintMirror(); $('[data-act="send"]', el).disabled = Live.L.phase !== 'answer' || !ans.value.trim(); }));
    offs.push(on(el, 'change', '[data-act="code"]', () => { ans.classList.toggle('code', code.checked); ans.placeholder = ivPlaceholder(Live.L, code.checked); ans.focus(); }));
    offs.push(on(el, 'keydown', '#ans', e => {
      if (e.key !== 'Enter' || e.isComposing) return;
      const now = code.checked ? (e.ctrlKey || e.metaKey) : !e.shiftKey;   // INT-11
      if (now) { e.preventDefault(); send(); }
    }));

    offs.push(Live.subscribe(what => {
      if (what === 'drop') return;
      if (what === 'sleep') { micWas = Voice.mic.on; Voice.mic.stop(); return; }
      if (what === 'wake') { if (micWas) { micWas = false; micWhenQuiet(); } return; }
      if (what === 'micagain') { micWhenQuiet(); return; }
      if (Live.L && Live.L.phase === 'reporting') { refreshRoute(); return; }
      paint(what);
    }));
    const tick = setInterval(() => { Live.tick(); paintClock(); paintSigns(); }, 1000);
    offs.push(() => clearInterval(tick));
    document.documentElement.classList.add('iv-on');
    offs.push(() => document.documentElement.classList.remove('iv-on', 'logo-live'));
    Live.setVisible(true);
    offs.push(() => Live.setVisible(false));
    paint('all');
    this._offs = offs;
  },
  unmount() {
    for (const f of this._offs || []) f();
    this._offs = null;
  },
});

// A scorecard finished while another screen is open (it builds in the background).
Live.subscribe(what => {
  if (what !== 'saved' || location.hash.startsWith('#/interview')) return;
  const id = Live.lastSaved;
  toast({text: 'Your scorecard is ready.', action: 'Open it', onAction: () => navigate(href('reports', id))});
});
