// Interview (board Interview, states from board States): the interviewer and the question at left, the answer
// box under them, the transcript at right. All logic is in Live (62-live.js); this file only shows it.
// Voice, mic, Repeat, Say it simpler, breaks, sleep, offline and the signs (F8) are here too.

const ivName = L => (L.iv.plan && L.iv.plan.interviewer && L.iv.plan.interviewer.name) || 'The interviewer';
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

function ivStageHtml(L) {
  if (!L.iv.plan) return html`<span>Getting ready</span>`;
  const st = C.stageOf(L.iv.plan, L.iv.state);
  return html`<span>${st.label}</span><span class="dots" aria-hidden="true">${st.dots.map(d => html`<i class="${d}"></i>`)}</span>${st.topic ? html`<span class="iv-topic">· ${st.topic}</span>` : ''}`;
}

/** The question area: the line being said, or the planning, waiting and failure states. */
function ivQuestionHtml(L) {
  if (L.phase === 'planning') {
    return html`<div class="iv-wait"><span class="ring" aria-hidden="true"></span><span>${C.isNotes(L.iv.settings) ? 'Choosing topics from your notes…' : 'Planning the questions for this round…'} The timer starts with the first question.</span></div>`;
  }
  if (L.phase === 'failed' && L.fail) {
    const f = L.fail, w = C.waitLines(f.kind, f.err, f.name, Date.now());
    const left = f.kind === 'wait' ? Math.max(0, f.err.waitUntil - Date.now()) : 0;
    return html`<div class="iv-fail" role="alert">
      <div class="${cls('banner', {bad: w.bad})}"><strong>${w.title}</strong><span>${w.text}</span></div>
      ${f.kind === 'offline' ? html`<div class="row-c small soft"><span class="ring" aria-hidden="true"></span><span>Waiting for the internet…</span></div>` : ''}
      ${f.kind === 'wait' ? html`<div class="row-c small soft"><span class="ring" aria-hidden="true"></span><span data-r="next-try">Next try in ${C.mmss(left)}</span></div>` : ''}
      <div class="row-c">
        ${f.kind === 'wait' ? '' : f.kind === 'offline' ? html`<button type="button" class="btn ghost" data-act="retry">Try now</button>` : f.kind === 'setup' ? html`<a class="btn" href="#/settings/ai">Open AI settings</a><button type="button" class="btn ghost" data-act="retry">Try again</button>` : html`<button type="button" class="btn" data-act="retry">Try again</button>`}
        ${L.iv.plan ? html`<button type="button" class="btn ghost" data-act="end">${f.kind === 'wait' ? 'End interview, scorecard later' : 'End interview'}</button>` : html`<a class="btn ghost" href="#/prepare">Back to Prepare</a>`}
      </div>
      ${f.kind === 'long' ? html`<span class="small soft">After "End interview", the scorecard is built as soon as an AI is free.</span>` : ''}
    </div>`;
  }
  const text = L.phase === 'wait' ? '' : L.shown;
  return html`<div class="qtext" aria-live="polite">${text}${L.phase === 'stream' ? html`<span class="caret" aria-hidden="true"></span>` : ''}</div>`;
}

function ivActsHtml(L) {
  if (L.phase === 'stream') return html`<button type="button" class="btn ghost" data-act="stop">Stop</button>`;
  if (L.phase === 'answer' || L.phase === 'break') {
    const ok = L.phase === 'answer', voiceOff = L.iv.settings.voiceOn === false;
    return html`<button type="button" class="btn ghost" data-act="repeat" ${ok && !voiceOff ? '' : 'disabled'} title="${voiceOff ? 'The voice is off: the question is on the screen' : 'Hear the last line again'}">Repeat</button>
      <button type="button" class="btn ghost" data-act="simpler" ${ok && !L.simpler ? '' : 'disabled'} title="Ask the same question in easier English">Say it simpler</button>`;
  }
  if (L.phase === 'done') return html`<button type="button" class="btn" data-act="finish">See your scorecard</button><button type="button" class="btn ghost" data-act="end-nocard">End without a scorecard</button>`;
  return html``;
}

/** One transcript line per turn, practice feedback after judged answers (INT-15, INT-17). */
function ivLinesHtml(L) {
  const name = ivName(L), practice = L.iv.settings.practice, out = [];
  L.turns.forEach((t, i) => {
    const anim = i >= L.newSince ? 'ln-new' : '';
    if (t.fixed === 'break') out.push(html`<div class="${cls('ln-sys', anim)}">${t.text}</div>`);
    else if (t.who === 'ai') out.push(html`<div class="${cls('ln-ai', anim)}"><div class="who">${name}</div><div>${t.text}</div></div>`);
    else {
      out.push(html`<div class="${cls('ln-you', {code: t.isCode, skip: t.via === 'skip'}, anim)}"><div class="who">You · ${C.viaLabel(t)}</div><div>${t.via === 'skip' ? 'Skipped this question' : t.text}</div></div>`);
      const fb = practice ? C.practiceFeedback(t.judgement) : null;
      if (fb) out.push(html`<div class="${cls('ln-fb', anim)}"><b>${fb.title}</b><div>${fb.missed}</div><div><span class="k">English:</span> ${fb.english}</div>${fb.explain ? html`<div><span class="k">Explaining:</span> ${fb.explain}</div>` : ''}</div>`);
    }
  });
  if (L.phase === 'stream' || L.phase === 'wait') out.push(html`<div class="ln-ai ln-live"><div class="who">${name}</div><div data-r="live-line">${L.phase === 'wait' ? '…' : L.shown}</div></div>`);
  if (!out.length) out.push(html`<div class="ln-sys">The transcript starts with the first question.</div>`);
  return out;
}

function ivPlaceholder(L, code) {
  if (L.phase === 'break') return 'On a break';
  if (L.phase === 'answer') return code ? 'Write code · Ctrl+Enter sends' : 'Type your answer · Enter sends';
  if (L.phase === 'done' || L.phase === 'reporting') return 'The interview is over';
  return 'Wait for the question';
}

const TTS_WARNED = new Set();
const SPK = raw('<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M11 5L6 9H3v6h3l5 4z"></path>');
/** The voice control (INT-32): on or off, and the speed. */
function ivVoiceHtml(L, rateOpen) {
  const on = L.iv.settings.voiceOn !== false, rate = C.clampRate(L.iv.settings.rate), v = Voice.current(L.iv.settings.voice);
  const warn = on && Voice.serviceWarn;   // VOICE-07: 75% of the month's free voice is used
  const tip = !Voice.canSpeak ? 'This browser has no voice' : (on ? 'Interviewer voice is on' + (v && !Voice.service ? ': ' + C.voiceLabel(v) : '') : 'Interviewer voice is off') + (warn ? '. ' + C.TTS_WARN_TEXT : '');
  return html`<button type="button" data-act="voice" aria-pressed="${on}" title="${tip}">${SPK}${on ? raw('<path d="M15.5 8.5a5 5 0 0 1 0 7"></path></svg>') : raw('<path d="M16 9l6 6M22 9l-6 6"></path></svg>')}${on ? 'Voice on' : 'Voice off'}${warn ? html`<span class="vw" aria-label="75% of the free voice used">75%</span>` : ''}</button>
    <span class="vr">${rateOpen
      ? html`<label for="rate" class="vl">Speed</label><input type="range" id="rate" aria-label="Voice speed" min="0.8" max="1.3" step="0.1" value="${rate}" ${on ? '' : 'disabled'}><span class="vv">${C.rateText(rate)}</span>`
      : html`<button type="button" data-act="rate-open" aria-expanded="false" aria-label="${'Voice speed ' + C.rateText(rate) + ', change it'}" ${on ? '' : 'disabled'}><span class="vl">Speed</span><span class="vv">${C.rateText(rate)}</span></button>`}</span>`;
}

function ivOverlayHtml(L) {
  if (L.phase !== 'break') return html``;
  return html`<div class="brk" role="dialog" aria-label="On a break"><div><strong>On a break</strong><span class="big" data-r="break-clock">${C.mmss(L.brk ? Date.now() - L.brk.at : 0)}</span>
    <span class="soft">The interview timer is stopped at ${C.mmss(Live.activeMs())} and the mic is off. Take the time you need.</span>
    <button type="button" class="btn" data-act="back">Continue the interview</button></div></div>`;
}

/* ---- building the scorecard (board States, "Building the scorecard"; AI-30, SCORE-06, SCORE-17) ---- */

const ivReporting = L => L.phase === 'reporting' || L.iv.status === 'reporting';

function ivStepHtml(x) {
  const mark = x.state === 'done' ? html`<span class="ivr-mk ok" aria-hidden="true">✓</span>` : x.state === 'doing' ? html`<span class="ring" aria-hidden="true"></span>`
    : x.state === 'failed' ? html`<span class="ivr-mk bad" aria-hidden="true">!</span>` : html`<span class="ivr-mk" aria-hidden="true">○</span>`;
  const label = x.state === 'doing' || x.state === 'failed' ? html`<strong>${x.text}</strong>` : html`<span>${x.text}${x.note ? html`<span class="soft"> · ${x.note}</span>` : ''}</span>`;
  return html`<li class="${cls('ivr-' + x.state)}">${mark}${label}${x.score != null ? html`<span class="ivr-score">${x.score}/10</span>` : ''}<span class="sr-only">${x.state === 'done' ? ' (done)' : x.state === 'doing' ? ' (in progress)' : x.state === 'failed' ? ' (not done)' : ' (waiting)'}</span></li>`;
}

/** The part that changes while it builds: the steps, a failure, the buttons. */
function ivBuildHtml(L) {
  const r = L.rep;
  if (r && r.empty) {
    return html`<div class="banner"><strong>There is nothing to score.</strong><span>The interview ended before you answered a question, so it has no scorecard. Discard it, then start a new one from Prepare.</span></div>
      <div class="row-c"><button type="button" class="btn" data-act="discard">Discard the interview</button><a class="btn ghost" href="#/prepare">Go to Prepare</a></div>`;
  }
  if (!r) return html`<div class="row-c small soft"><span class="ring" aria-hidden="true"></span><span>Getting ready…</span></div>`;
  const steps = C.reportSteps(r.pieces, L.parts, r.doing, !!r.fail);
  if (r.doing === 'save' && !r.fail) steps.push({state: 'doing', text: 'Saving your scorecard'});
  const f = r.fail, w = f ? C.waitLines(f.kind, f.err, f.name, Date.now()) : null;
  const left = f && f.kind === 'wait' ? Math.max(0, f.err.waitUntil - Date.now()) : 0;
  return html`<ul class="ivr-steps" aria-live="polite">${steps.map(ivStepHtml)}</ul>
    ${f ? html`<div class="ivr-fail" role="alert">
      <div class="${cls('banner', {bad: w.bad})}"><strong>${f.kind === 'error' ? 'The scorecard is not finished.' : w.title}</strong><span>${f.kind === 'error' ? w.text.replace(/Your answers are saved\.$/, '') + 'Your answers and the parts already scored are saved, so Try again goes on from here.' : w.text.replace('The timer is stopped.', 'The parts already scored are kept.')}</span></div>
      ${f.kind === 'offline' ? html`<div class="row-c small soft"><span class="ring" aria-hidden="true"></span><span>Waiting for the internet…</span></div>` : ''}
      ${f.kind === 'wait' ? html`<div class="row-c small soft"><span class="ring" aria-hidden="true"></span><span data-r="next-try">Next try in ${C.mmss(left)}</span></div>` : ''}
      <div class="row-c">
        ${f.kind === 'setup' ? html`<a class="btn" href="#/settings/ai">Open AI settings</a>` : ''}
        ${f.kind === 'wait' ? '' : html`<button type="button" class="${cls('btn', {ghost: f.kind === 'setup' || f.kind === 'offline'})}" data-act="retry">${f.kind === 'offline' ? 'Try now' : 'Try again'}</button>`}
        <a class="btn ghost" href="#/home">Later: go to Home</a>
        <button type="button" class="btn text" data-act="discard">Discard the interview</button>
      </div>
      <span class="small soft">The interview waits here. Open Interview any time to finish its scorecard.</span>
    </div>` : ''}`;
}

function ivReportHtml(L) {
  const r = L.rep, figs = C.reportFigures(r && r.stats);
  const mins = C.reportMinutes(Live.activeMs()), name = ivName(L);
  return html`<div class="wrap ivr">
  <div class="stack ivr-head">
    <span class="kicker">Interview over · ${mins} min with ${name}</span>
    <h1>${r && r.empty ? 'No scorecard for this interview' : 'Building your scorecard'}</h1>
    ${r && r.empty ? '' : html`<p class="lead">Each part shows as soon as it is ready. Your answers are saved: if you leave or close the app, it goes on from here next time.</p>`}
  </div>
  <div class="ivr-grid">
    <section class="card ivr-card" aria-labelledby="ivr-h">
      <h2 id="ivr-h" class="sr-only">Scorecard progress</h2>
      ${r && r.empty ? '' : html`<div class="ivr-top" aria-hidden="true"><span class="sk ivr-sk-score"></span><div class="ivr-sk-lines"><span class="sk" style="width:60%"></span><span class="sk" style="width:40%"></span></div></div>
      <span class="tiny soft">Score, verdict, Top 3 and "Since last time" come last.</span>`}
      <div class="stack" data-r="build">${ivBuildHtml(L)}</div>
    </section>
    ${figs.length ? html`<section class="card ivr-figs" aria-labelledby="ivr-f"><h2 id="ivr-f">Your figures</h2><span class="small soft">Counted by the app, without AI.</span>
      <dl class="ivr-dl">${figs.map(x => html`<div><dt>${x.label}</dt><dd><b>${x.value}</b><span>${x.note}</span></dd></div>`)}</dl></section>` : ''}
  </div>
</div>`;
}

function ivLayoutHtml(L) {
  const sd = C.isDesignRound(L.iv.settings);   // the design round: the problem at left, the design notes box at right (SD-03)
  const cd = C.isCodingRound(L.iv.settings) || sd;   // the coding round: the problem at left, the editor at right (CODE-01, CODE-04)
  // The coding panes are always in the page; CSS hides them outside a coding round or an SQL query problem (SQL-03),
  // and the screen switches the classes by itself when the interviewer gives the query problem.
  return html`<div class="${cls('iv', {'iv-cd': cd, 'iv-sd': sd})}">
  <div class="cd-bar" data-r="cd-bar"></div>
  <div class="${cd ? 'cd-main' : 'iv-main'}" data-r="main">
  <section class="iv-left" aria-label="Interview">
    <div class="cd-probwrap" data-r="cd-problem"></div>
    <div class="iv-plane">
      <div class="iv-art" data-r="art">${interviewerArt(L.iv.plan ? ivName(L) : '', L.iv.plan ? '' : 'noname')}
        <div class="iv-tl"><span class="pill" role="status"><span class="iv-dot" data-r="dot"></span><span data-r="status"></span></span></div>
        <div class="iv-tr"><span class="pill" data-r="clock"></span></div>
      </div>
      <div class="iv-q">
        <div class="iv-stage" data-r="stage"></div>
        <div data-r="q"></div>
        <div class="row-c" data-r="acts"></div>
        <div class="iv-focus" data-r="focus"></div>
      </div>
    </div>
    <div class="iv-ans">
      <div class="iv-signs" data-r="signs" aria-live="polite"></div>
      <div class="iv-ans-row">
        <button type="button" class="mic" data-act="mic" aria-pressed="false" aria-label="Answer with the mic" title="Mic · Ctrl+M">${raw('<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"></rect><path d="M5 11a7 7 0 0 0 14 0M12 18v3"></path></svg>')}</button>
        <label class="iv-ans-box"><span class="sr-only">Your answer</span><span class="ans-wrap"><textarea id="ans" class="ans" rows="2"></textarea><span class="ans-mirror" data-r="mirror" aria-hidden="true"></span></span></label>
        <button type="button" class="btn" data-act="send">Send</button>
      </div>
      <div class="iv-tools">
        <label class="iv-code" title="Enter gives a new line, Ctrl+Enter sends"><input type="checkbox" data-act="code">Code</label>
        <button type="button" class="btn text" data-act="skip">Skip</button>
        <button type="button" class="btn text" data-act="break">Take a break</button>
        <span class="vc" data-r="vc"></span>
        <span class="iv-gap"></span>
        <button type="button" class="btn iv-end" data-act="end">End interview</button>
      </div>
    </div>
    <div data-r="overlay"></div>
  </section>
  <section class="cd-ed" aria-label="Code editor">${cdEditorHtml()}</section>
  <aside class="iv-tr-side" aria-labelledby="tr-h">
    <div class="iv-tr-head"><h2 id="tr-h">Transcript</h2><span class="pill soft-pill" data-r="using" hidden></span></div>
    <div class="lines" id="lines" data-r="lines"></div>
  </aside>
  </div>
</div>`;
}

screen({
  path: '/interview', tab: 'interview', title: 'Interview',
  async render(ctx) {
    const L = Live.L, start = ctx.query.start === '1';
    if (L && !start) return ivReporting(L) ? ivReportHtml(L) : ivLayoutHtml(L);
    const doc = await api.find('/api/interview');
    if (doc && start) {
      const st = doc.plan ? C.stageOf(doc.plan, doc.state) : null;
      return html`<div class="wrap"><div class="stack" style="max-width:640px">
        <h1>You have an unfinished interview</h1>
        <p class="lead">Only one interview runs at a time. You started it at ${C.clockAt(doc.startedAt)}${doc.startedAt < Date.now() - 86400000 ? ' on ' + longDate(new Date(doc.startedAt)) : ''}. ${doc.status === 'reporting' ? 'It has ended, and its scorecard is not built yet.' : st ? 'It stopped at ' + st.label + (st.topic ? ' · ' + st.topic : '') + ', with ' + C.mmss((doc.state && doc.state.activeMs) || 0) + ' used.' : 'It was still being planned.'}</p>
        <div class="row-c"><button type="button" class="btn" data-act="continue">Continue it</button>
          <button type="button" class="btn ghost" data-act="discard-start">Discard it and start the new one</button></div></div></div>`;
    }
    if (doc) { if (!L || L.iv.id !== doc.id) Live.resume(doc); return doc.status === 'reporting' ? ivReportHtml(Live.L) : ivLayoutHtml(Live.L); }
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
      Voice.refreshUsage().then(() => { if (Voice.serviceWarn && !TTS_WARNED.has(L0.iv.id)) { TTS_WARNED.add(L0.iv.id); toast({text: C.TTS_WARN_TEXT, ms: 10000}); const vc = el.querySelector('[data-r="vc"]'); if (vc && Live.L && !vc.querySelector('#rate')) setHtml(vc, ivVoiceHtml(Live.L, false)); } });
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
    offs.push(() => { if (pane) { pane.destroy(); pane = null; } });
    let lastLines = -1, lastPhase = '', rateOpen = false, baseText = '', heardFinal = '', usedVoice = false, micWas = false, silentBase = 0, signsKey = null, unsure = [];
    const meter = C.pauseMeter();   // SCORE-05: the pauses of this spoken answer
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
    }
    function paintMic() {
      const L = Live.L, on = Voice.mic.on;
      micBtn.classList.toggle('on', on);
      micBtn.setAttribute('aria-pressed', String(on));
      micBtn.setAttribute('aria-label', on ? 'Stop the mic' : 'Answer with the mic');
      micBtn.disabled = !L || L.phase !== 'answer';
      if (L && L.phase !== 'answer' && on) Voice.mic.stop();
    }
    /** VOICE-06: the layer behind the box that underlines the pieces Chrome was unsure of. */
    function paintMirror() {
      const segs = C.unsureSegments(ans.value, unsure);
      setHtml(R('mirror'), html`${segs.map(g => g.unsure ? html`<u class="uns">${g.text}</u>` : g.text)}\u200b`);
      R('mirror').scrollTop = ans.scrollTop;
    }
    function paintVoice() { const L = Live.L; if (L) setHtml(R('vc'), ivVoiceHtml(L, rateOpen)); }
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
      setHtml(R('overlay'), ivOverlayHtml(L));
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
      if (Live.send(ans.value, {via: usedVoice ? 'voice' : 'typed', isCode: code.checked, pauses})) { Voice.mic.stop(); usedVoice = false; heardFinal = ''; ans.value = ''; unsure = []; meter.reset(); keepDraft(); paintMirror(); }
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
      if (!await micNotice()) return;
      Voice.cancel();
      baseText = ans.value; heardFinal = '';
      let onDevice = false;
      try { onDevice = C.normalizeSettings(await api.find('/api/settings')).micOnDevice; } catch (e) { /* online recognition */ }
      Voice.mic.start({
        onHeard: (fin, interim, sure) => {
          meter.heard(Live.answerMs(), !usedVoice && !!ans.value.trim());   // text typed first: no pause before speaking
          if (fin) heardFinal = C.micJoin(heardFinal, fin);
          if (sure && sure.length) unsure = unsure.concat(sure);
          ans.value = C.micJoin(baseText, C.micJoin(heardFinal, interim));
          ans.scrollTop = ans.scrollHeight;   // the newest words, and their underline, stay in view
          usedVoice = true; keepDraft(); paintMirror();
          $('[data-act="send"]', el).disabled = !ans.value.trim();
        },
        onError: code2 => toast(code2 === 'not-allowed' || code2 === 'service-not-allowed' ? 'The mic is blocked. Allow the microphone for this app in Chrome, or type your answer.'
          : code2 === 'network' ? 'Voice needs the internet. Type your answer until it is back.' : 'The mic stopped. Press it again, or type.'),
      }, {onDevice});
    }
    function micWhenQuiet() {
      if (Voice.mic.on || !Live.L || Live.L.phase !== 'answer') return;
      if (!Voice.speaking) { toggleMic(); return; }
      const off = Voice.subscribe(() => { if (!Voice.speaking) { off(); micWhenQuiet(); } });
    }
    act('mic', toggleMic);
    docOn('keydown', e => { if (e.ctrlKey && (e.key === 'm' || e.key === 'M')) { e.preventDefault(); toggleMic(); } });
    offs.push(Voice.mic.subscribe(() => { if (!Voice.mic.on) meter.micOff(); paintMic(); }));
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
    offs.push(() => document.documentElement.classList.remove('iv-on'));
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
