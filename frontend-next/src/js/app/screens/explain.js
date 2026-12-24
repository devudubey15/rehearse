// Explain practice (DAILY-18, DAILY-03; board ExplainPractice): #/explain. Today's 3 prompts are picked without AI, the
// user explains each one (voice or typed), one small AI call checks each try, then "Try again with the fix".
// The day is kept by the server (/api/explain/{date}); the English patterns are counted by it.
{
  const MIC_ICON = raw('<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="12" rx="3"></rect><path d="M5 11a7 7 0 0 0 14 0M12 18v3"></path></svg>');
  const BACK_ICON = raw('<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"></path></svg>');
  const dayPath = d => '/api/explain/' + encodeURIComponent(d);
  const plural = C.plural;
  const list = v => (Array.isArray(v) ? v : []);

  screen({
    path: '/explain', tab: 'home', title: 'Explain practice',
    async render(ctx) {
      const date = C.dayKeyOf(new Date());
      const [prog, pats] = await Promise.all([
        api.get('/api/progress').catch(() => null),
        api.get('/api/english/patterns', {query: {status: 'all'}}).catch(() => null),
      ]);
      const focus = C.todaysFocus((prog && prog.entries) || [], (pats && pats.patterns) || []);
      let day = null;
      // ask the short list first, so a day not started yet does not log a 404 in the console
      const recent = await api.get('/api/explain', {query: {days: 1}}).catch(() => null);
      const started = !recent || list(recent.days).some(d => d && d.date === date);
      if (started) {
        try { day = await api.get(dayPath(date)); } catch (e) { if (!e.gone && e.status !== 404) throw e; }
      }
      let cards = {};
      if (!day) {
        // pick the 3 prompts without AI: the newest scorecards in full, My answers, the recent topics
        const [lst, mine] = await Promise.all([
          api.get('/api/scorecards', {query: {limit: 3}}).catch(() => ({scorecards: []})),
          api.get('/api/my-answers').catch(() => ({answers: []})),
        ]);
        const full = (await Promise.all(list(lst.scorecards).map(s => api.get('/api/scorecards/' + encodeURIComponent(s.id)).catch(() => null)))).filter(Boolean);
        const prompts = C.pickPrompts({cards: full, answers: mine.answers || [], progress: prog || {}, day: date});
        day = await api.put(dayPath(date), {focus: {habit: focus.habit.id, patterns: focus.patterns.map(p => p.id)}, prompts});
      }
      for (const p of list(day.prompts)) if (p.from && p.from.kind === 'answer' && !cards[p.from.ref]) cards[p.from.ref] = null;
      await Promise.all(Object.keys(cards).map(id => api.get('/api/scorecards/' + encodeURIComponent(id)).then(s => { cards[id] = s; }).catch(() => {})));
      const S = ctx.S = {date, day, focus, cards, dead: false, phase: 'ask', idx: 0, n: 0, typed: '', heard: '', interim: '', error: '', stopped: false, view: 'practice'};
      const at = C.resumeAt(day);
      if (day.status === 'done' || at.index < 0) { S.view = 'done'; S.stopped = false; }
      else { S.idx = at.index; S.phase = at.view; S.n = at.view === 'result' ? 0 : C.triesOf(day, at.index).length; if (day.status === 'stopped') S.stopped = true; }
      return html`<div class="wrap fix" data-fix></div>`;
    },
    mount(el, ctx) { if (ctx.S) mountExplain(el, ctx); },
    unmount(ctx) { if (ctx.S) ctx.S.dead = true; if (ctx.offs) for (const f of ctx.offs) f(); Voice.mic.stop(); },
  });

  function mountExplain(el, ctx) {
    const S = ctx.S, root = $('[data-fix]', el), offs = ctx.offs = [];
    const prompts = () => list(S.day.prompts);
    const tries = i => C.triesOf(S.day, i);
    const story = p => !!(p.from && p.from.kind === 'story');
    const isDone = () => S.view === 'done';
    const left = () => prompts().map((_, i) => i).filter(i => !tries(i).length);

    const topHtml = () => html`<div class="fx-top"><a class="fx-back" href="#/home">${BACK_ICON}Home</a>
      <span class="fx-note">${S.view === 'practice' ? 'Saved as you go.' : ''}</span>
      ${S.view === 'practice' ? html`<button type="button" class="btn ghost" data-act="stop">Stop for now</button>` : ''}</div>`;
    const headHtml = () => html`<div class="fx-head"><h1>Explain practice</h1>
      <div class="fx-sub">Explain ${prompts().length} things as you would in an interview. You get one fix for the explanation and the English mistakes you made, then you try again with the fix. About 6 minutes.</div>
      <div class="fx-sub">${C.dayTitle(S.date)} · picked without AI</div></div>`;

    // ---- the side list
    function side() {
      const ps = prompts();
      return html`<aside class="fx-side" aria-labelledby="xs"><h2 id="xs">Today · ${plural(ps.length, 'prompt')}</h2>
        <ol>${ps.map((p, i) => {
          const t = tries(i), a = t[0], b = t[1], now = !isDone() && i === S.idx;
          let res = '', up = false, skip = false;
          if (a && !a.check) res = 'Waiting';
          else if (a && b && b.check) { res = a.check.score + ' → ' + b.check.score; up = b.check.score > a.check.score; }
          else if (a) res = a.check.score + ' / 5';
          else if (i < S.idx || isDone()) { res = 'Not done'; skip = true; }
          return html`<li class="${now ? 'cur' : ''}"><button type="button" data-act="pick" data-k="${i}" ${now ? raw('aria-current="step"') : ''}><span class="num">${i + 1}</span>
            <span style="flex:1;min-width:0"><span style="display:block">${p.text}</span><span class="sub">${C.SOURCE_SHORT[p.from.kind] || 'Prompt'}</span></span>
            <span class="${cls('res', {up, skip})}">${now ? 'Now' : res}</span></button></li>`;
        })}</ol>
        <div class="fx-small">Picked without AI: an answer you explained poorly, one of My answers, and a topic you practised lately. English mistakes count in your English patterns.</div></aside>`;
    }

    // ---- one checked try
    function resultHtml(p, k) {
      const t = tries(S.idx)[k];
      if (!t) return '';
      if (!t.check) {
        return html`<div class="fx-try"><div class="fx-row" style="align-items:baseline"><span class="fx-kind">Your explanation · try ${k + 1} · ${t.seconds || 0} s · waiting for a check</span></div>
          <div class="fx-heard">${t.answer}</div></div>
          <div class="fx-box" role="status"><span><strong>Saved.</strong> No AI was free, so this will be checked as soon as one is back. It then counts in your English patterns.</span></div>`;
      }
      const ck = t.check, first = tries(S.idx)[0];
      const marked = C.markWords(t.answer, ck.corrections), secs = t.seconds || 0;
      const short = secs < p.seconds[0], long = secs > p.seconds[1];
      const how = t.voice ? 'spoken' : 'typed';
      const lenNote = short ? secs + ' s: shorter than ' + C.lenText(p.seconds) : long ? secs + ' s: longer than ' + C.lenText(p.seconds) : secs + ' s: the right length';
      const marks = S.focus ? C.focusMarks(S.focus, {checks: ck.checks, english: ck.corrections}) : [];
      const nCorr = ck.corrections.length;
      const before = k === 1 && first && first.check ? first.check : null;
      const nowOk = [];
      if (before) {
        C.PRACTICE_CHECK_KEYS.forEach((key, j) => { if (!before.checks[key] && ck.checks[key]) nowOk.push(C.PRACTICE_CHECK_NAMES[j] + ' ✓ now'); });
        for (const c of before.corrections) {
          if (!ck.corrections.some(d => (c.pattern && d.pattern === c.pattern) || d.said === c.said)) nowOk.push('“' + c.said + '” said right ✓');
        }
      }
      return html`<div class="fx-try"><div class="fx-row" style="align-items:baseline"><span class="fx-kind">Your explanation · try ${k + 1} · ${secs} s · ${how}</span><span style="font-size:14px;color:var(--text-2)">${lenNote}</span></div>
  <div class="fx-heard">${marked.parts.map(x => x.mk ? html`<span class="fx-mk">${x.t}</span>` : x.t)}</div>
  ${marked.marks ? html`<div style="font-size:13px;color:var(--text-3)">Underlined: English to fix, below.</div>` : ''}</div>
<div class="fx-score"><div class="fx-big"><b>${before ? before.score + ' → ' + ck.score + ' / 5' : ck.score + ' / 5'}</b><span>${before ? 'after the fix: ' + (ck.why || 'checked') : ck.why || 'How well you explained'}</span></div>
  <ul class="fx-chips main" aria-label="How you explained">${C.PRACTICE_CHECK_KEYS.map((key, j) => {
    const ok = !!ck.checks[key];
    return html`<li class="${ok ? 'ok' : 'no'}"><span class="m" aria-hidden="true">${ok ? '✓' : '✗'}</span><span>${key === 'length' ? 'Length · ' + secs + ' s' : C.PRACTICE_CHECK_NAMES[j]}</span><span class="vh">${ok ? ': done' : ': not yet'}</span></li>`;
  })}</ul></div>
${nowOk.length ? html`<div class="fx-fixed">${nowOk.join(' · ')}</div>` : ''}
<div class="fx-better"><span class="fx-kind">${ck.score >= 5 ? 'Well done' : k === 0 ? 'Your fix' : 'Next time'}</span><strong>${ck.fix || 'Nothing to fix here.'}</strong></div>
${ck.fact ? html`<div class="fx-box" style="font-size:15px"><span><strong>A fact to check:</strong> ${ck.fact}</span></div>` : ''}
<section class="fx-eng" aria-label="English"><h3>${nCorr ? 'English · ' + plural(nCorr, 'correction') : 'English'}</h3>
  ${nCorr ? '' : html`<div style="font-size:15px;color:var(--text-2)">No English mistakes in this answer.</div>`}
  ${ck.corrections.map(c => { const pi = c.pattern && C.PATTERN_BY_ID[c.pattern]; return html`<div class="fx-corr"><div class="fx-said">You said: “${c.said}”</div><div class="fx-right">${c.better}</div>
    <div class="fx-pat">${pi ? html`<span class="fx-tag">${pi.label}</span>` : ''}${pi ? pi.rule : c.why}</div></div>`; })}
  ${list(ck.hindi).map(h => html`<div class="fx-corr"><div class="fx-said">You said, in Hindi: “${h.said}”</div><div class="fx-right">${h.english}</div><div class="fx-pat"><span class="fx-tag">In English</span>Say it like this in an interview.</div></div>`)}</section>
${marks.length ? html`<div class="fx-focus"><span class="fx-kind">Today's focus</span><ul class="fx-chips">${marks.map(m => html`<li class="${m.v === null ? 'na' : m.v ? 'ok' : 'no'}"><span class="m" aria-hidden="true">${m.v === null ? '–' : m.v ? '✓' : '✗'}</span>${m.name}<span class="vh">${m.v === null ? ': not seen in one answer' : m.v ? ': done' : ': not yet'}</span></li>`)}</ul></div>` : ''}
${k === 0 && list(ck.betterParts).length ? html`<details class="fx-told" open><summary>Your answer, told better (from your own facts)</summary>
  <div class="fx-parts">${ck.betterParts.map(b => html`<div><span class="fx-tag">${b.part}</span><span>${b.text}</span></div>`)}</div></details>` : ''}`;
    }

    function askHtml(p) {
      const listening = S.phase === 'listen', t = tries(S.idx), prev = t[0] && t[0].check;
      return html`${S.n >= 1 && prev ? html`<div class="fx-better"><span class="fx-kind">Your fix for this try</span><strong>${prev.fix || ''}</strong></div>` : ''}
${S.error ? html`<div class="fx-err" role="alert">${S.error}</div>` : ''}
<div class="fx-ask"><button type="button" class="${cls('fx-mic', {on: listening})}" data-act="mic" aria-label="${listening ? 'Stop the mic' : 'Start the mic'}" aria-pressed="${listening ? 'true' : 'false'}">${MIC_ICON}</button>
  <div class="fx-t"><strong>${listening ? 'Listening… explain it out loud' : S.n >= 1 ? 'One more try, with the fix' : 'Explain it out loud'}</strong>
    <span>${listening ? 'Tap the mic again when you have finished.' : 'Take your time. Aim for ' + C.lenText(p.seconds) + '. Use your own words.'}</span></div></div>
${listening ? html`<div class="fx-live" data-heard aria-live="polite">${C.micJoin(S.heard, S.interim)}</div>` : ''}
<div class="fx-type"><label for="xa">Voice off? Type your explanation</label>
  <textarea id="xa" class="field" data-typed placeholder="Explain it here, as you would say it" ${listening ? 'disabled' : ''}>${S.typed}</textarea>
  <div><button type="button" class="btn ghost" data-act="check" ${S.typed.trim() && !listening ? '' : 'disabled'}>Check my explanation</button></div></div>`;
    }

    function waitingBanner() {
      const w = C.waitingTries(S.day).length;
      return w && S.phase !== 'check' ? html`<div class="fx-box" role="status" style="font-size:15px"><span><strong>${plural(w, 'answer')}</strong> ${w === 1 ? 'is' : 'are'} saved and waiting for a check.</span>
        <button type="button" class="btn ghost sm" data-act="recheck">Check ${w === 1 ? 'it' : 'them'} now</button></div>` : '';
    }

    function paint() {
      if (S.dead) return;
      if (isDone()) { setHtml(root, html`${topHtml()}${headHtml()}<div class="fx-cols">${doneHtml()}${side()}</div>`); return; }
      const ps = prompts(), p = ps[S.idx], t = tries(S.idx), focus = S.focus;
      const asking = S.phase === 'ask' || S.phase === 'listen';
      let body = '';
      if (asking) body = askHtml(p);
      else if (S.phase === 'check') body = html`<div class="fx-chk" role="status"><span class="fx-d" aria-hidden="true"><i></i><i></i><i></i></span><div style="display:flex;flex-direction:column;gap:4px"><strong>Checking your explanation…</strong>
        <span style="font-size:14px;color:var(--text-3)">Your answer is already saved. The check appears here as it comes.</span></div></div>`;
      else {
        const last = t.length - 1, a = t[0], canRetry = t.length === 1 && a.check && a.check.score < 5;
        const lastOne = left().filter(i => i !== S.idx).length === 0;
        body = html`<div role="status" aria-live="polite" style="display:contents">${resultHtml(p, last)}</div>
<div class="fx-row" style="justify-content:flex-start">
  ${canRetry ? html`<button type="button" class="btn" data-act="retry">Try again with the fix</button>` : ''}
  <button type="button" class="${canRetry ? 'btn ghost' : 'btn'}" data-act="next">${lastOne ? 'Finish' : 'Next prompt'}</button>
  <span style="font-size:14px;color:var(--text-3)">${canRetry ? 'One more try is allowed.' : t.length > 1 ? 'Both tries are saved.' : ''}</span></div>`;
      }
      setHtml(root, html`${topHtml()}${headHtml()}${waitingBanner()}<div class="fx-cols"><section class="fx-panel" aria-labelledby="xq">
  <span class="fx-kind">${C.promptSource(p.from, S.cards)}</span>
  <h2 class="fx-q big" id="xq">${p.text}</h2>
  <div class="fx-meta"><span>Right length: <b>${C.lenText(p.seconds)}</b></span><span>Prompt ${S.idx + 1} of ${ps.length} · ${asking ? (t.length === 0 ? 'first try' : 'second try') : 'try ' + t.length + ' of ' + C.PRACTICE_TRIES}</span>
    ${focus ? html`<span>Today's focus: <b>${[focus.habit.label].concat(focus.patterns.map(x => x.label)).join(' · ')}</b></span>` : ''}</div>
  ${body}
  <div class="fx-foot"><span class="fx-help">Each check is one small AI call. If no AI is free, your answer is saved and checked later.</span>
    ${S.phase === 'check' || (S.phase === 'result' && t.length) ? '' : html`<button type="button" class="btn ghost" data-act="skip">Skip this prompt</button>`}</div>
</section>${side()}</div>`);
    }

    function doneHtml() {
      const sum = C.daySummary(S.day), n = left().length, fmt = x => (x === null ? '–' : (Math.round(x * 10) / 10).toFixed(1));
      const t = sum.tally, did = sum.rows.filter(r => r.first !== null || r.waiting).length;
      const title = !did ? 'Nothing explained yet' : t.after !== null ? 'Explaining: ' + fmt(t.first) + ' → ' + fmt(t.after) + ' after the fix' : 'Explaining: ' + fmt(t.first) + ' out of 5';
      const habit = sum.habit.id && sum.habit.of ? C.HABITS[sum.habit.id].label + ': done in ' + sum.habit.ok + ' of ' + sum.habit.of + ' ' + (sum.habit.of === 1 ? 'try' : 'tries') : '';
      return html`<section class="fx-panel" aria-labelledby="xd"><span class="fx-kind">${S.stopped ? 'Stopped for now' : 'Explain practice done'}</span><h2 class="fx-q big" id="xd">${title}</h2>
  <div style="font-size:16px;line-height:1.5;color:var(--text-2)">You practised how you explain: structure, length and English. Today counts as a practice day on your calendar.</div>
  <div class="fx-tally"><div><b>${fmt(t.first)}</b><span>first tries, on average</span></div><div><b>${fmt(t.after)}</b><span>after the fix</span></div><div><b>${t.english}</b><span>English mistakes counted</span></div></div>
  <ol class="fx-sum">${sum.rows.map(r => html`<li><span class="num">${r.i + 1}</span><span style="flex:1;min-width:0"><span style="display:block">${r.text}</span><small>${C.SOURCE_SHORT[r.kind] || ''}</small></span>
    <strong class="${cls({up: r.second !== null && r.second > r.first, skip: r.skipped})}">${r.skipped ? 'Not done' : r.waiting && r.first === null ? 'Waiting for a check' : r.second !== null ? r.first + ' → ' + r.second + ' / 5' : r.first + ' / 5'}</strong></li>`)}</ol>
  ${sum.patterns.length ? html`<div class="fx-patbox"><span class="fx-kind">English patterns today</span>${sum.patterns.map(x => html`<div><span>${x.label}</span><span style="color:var(--text-2)">${plural(x.n, 'time')}</span></div>`)}<small>Open your English patterns to see every sample and the right pattern.</small></div>` : ''}
  ${habit ? html`<div class="fx-box" style="font-size:15px"><span>Today's habit, ${habit}.</span></div>` : ''}
  <div class="fx-foot" style="justify-content:flex-start"><a class="btn big" href="#/home">Back to Home</a>
    <button type="button" class="btn ghost" data-act="patterns">See your English patterns</button>
    ${S.stopped && n ? html`<button type="button" class="btn ghost" data-act="more">Continue · ${n} left</button>` : ''}</div></section>`;
    }

    // ---- moving
    const putStatus = status => api.put(dayPath(S.date), {status}).then(d => { if (d) S.day = d; }).catch(e => toast((e && e.message) || 'Could not save your place.'));
    function show(i, phase) {
      if (Voice.mic.on) Voice.mic.stop();
      S.idx = i; S.typed = ''; S.heard = ''; S.interim = ''; S.error = ''; S.view = 'practice';
      const t = tries(i);
      S.n = t.length; S.phase = phase || (t.length ? 'result' : 'ask');
      paint();
    }
    async function finish(stopped) {
      if (Voice.mic.on) Voice.mic.stop();
      S.view = 'done'; S.stopped = !!stopped; paint();
      await putStatus(stopped ? 'stopped' : 'done'); paint();
    }
    function next() {
      const rest = left().filter(i => i !== S.idx), after = rest.find(i => i > S.idx);
      if (!rest.length) { finish(false); return; }
      show(after !== undefined ? after : rest[0], 'ask');
    }

    // ---- the mic and typing (VOICE-05: en-IN; one notice the first time, PRIV-05)
    let noticeShown = null, micAt = 0;
    async function micNotice() {
      if (noticeShown === null) noticeShown = !!(await api.get('/api/app-state').catch(() => ({}))).micNoticeShown;
      if (noticeShown) return true;
      if (!await confirmWindow({title: 'Voice and privacy', text: C.MIC_NOTICE, ok: 'Turn the mic on', cancel: 'Not now'})) return false;
      noticeShown = true;
      api.patch('/api/app-state', {micNoticeShown: true}).catch(() => {});
      return true;
    }
    async function toggleMic() {
      if (S.phase === 'listen') {
        Voice.mic.stop();
        setTimeout(() => { if (S.dead || S.phase !== 'listen') return; finishListening(); }, 450);
        return;
      }
      if (S.phase !== 'ask') return;
      if (!Voice.mic.supported) { toast('Voice answers need Google Chrome. Type your answer instead.'); return; }
      if (!await micNotice()) return;
      Voice.cancel();
      S.heard = ''; S.interim = ''; S.error = ''; micAt = performance.now(); S.phase = 'listen'; paint();
      Voice.mic.start({
        onHeard: (fin, interim) => {
          if (fin) S.heard = C.micJoin(S.heard, fin);
          S.interim = interim || '';
          const h = $('[data-heard]', root); if (h) h.textContent = C.micJoin(S.heard, S.interim);
        },
        onError: code => {
          if (S.dead || S.phase !== 'listen') return;
          S.phase = 'ask';
          S.error = code === 'not-allowed' || code === 'service-not-allowed' ? 'The mic is blocked. Allow the microphone for this app in Chrome, or type your explanation.'
            : code === 'network' ? 'Voice needs the internet. Type your explanation until it is back.' : 'The mic stopped. Press it again, or type.';
          paint();
        },
      });
    }
    function finishListening() {
      const text = C.micJoin(S.heard, S.interim).trim();
      const secs = Math.max(1, Math.round((performance.now() - micAt) / 1000));
      if (!text) { S.phase = 'ask'; S.error = 'I did not hear anything. Press the mic and try again, or type your explanation.'; paint(); return; }
      runCheck(text, true, secs);
    }

    // ---- one try: save it with its check (one small AI call). With no AI free it is saved waiting (AI-31).
    const tryBody = (idx, n, text, voice, secs, check) => ({prompt: idx, n, answer: text, seconds: secs, voice, check});
    async function aiCheck(p, text, voice, secs, n, prevCheck) {
      let out = null;
      const prompt = C.buildPracticePrompt({prompt: p, story: story(p), answer: text, seconds: secs, via: voice ? 'voice' : 'typed', focus: S.focus, n, prev: prevCheck});
      await AI.run({job: 'check', speed: 'balanced', prompt, accept: t => !!(out = C.normalizePracticeCheck(C.parseJSONLoose(t), p, secs, S.focus))});
      return out;
    }
    async function runCheck(text, voice, secs) {
      const idx = S.idx, p = prompts()[idx], n = tries(idx).length, prev = n ? tries(idx)[0].check : null;
      if (n >= C.PRACTICE_TRIES) return;
      S.phase = 'check'; S.error = ''; paint();
      let check = null;
      try { check = await aiCheck(p, text, voice, secs, n, prev); }
      catch (err) {
        if (S.dead || S.idx !== idx) return;
        if (!(err && err.code === 'all_failed')) { S.phase = 'ask'; S.typed = text; S.error = ((err && err.message) || 'The check did not work.') + ' Your explanation is kept: press Check again.'; paint(); return; }
      }
      if (S.dead) return;
      try { S.day = await api.post(dayPath(S.date) + '/tries', tryBody(idx, n, text, voice, secs, check)); }
      catch (e) { S.phase = 'ask'; S.typed = text; S.error = ((e && e.message) || 'Could not save your answer.') + ' Press Check again.'; paint(); return; }
      S.n = tries(idx).length; S.phase = 'result'; S.typed = ''; S.heard = ''; S.interim = '';
      paint();
    }

    // answers that waited for an AI: check them now (the second try is not offered afterwards)
    async function recheck() {
      const w = C.waitingTries(S.day);
      if (!w.length) return;
      const saved = S.phase; S.phase = 'check'; paint();
      let fail = '';
      for (const t of w) {
        const p = prompts()[t.prompt], first = tries(t.prompt)[0];
        try {
          const check = await aiCheck(p, t.answer, !!t.voice, t.seconds || 1, t.n, t.n === 1 && first ? first.check : null);
          if (S.dead) return;
          S.day = await api.post(dayPath(S.date) + '/tries/' + t.prompt + '/' + t.n + '/check', {check});
        } catch (e) { fail = (e && e.code === 'all_failed') ? 'No AI is free yet. They stay saved.' : ((e && e.message) || 'The check did not work.'); break; }
      }
      S.phase = saved === 'check' ? 'result' : saved;
      if (fail) toast(fail);
      paint();
    }

    function openPatterns() { HomeWindows.patterns({onChange: () => {}}); }

    // ---- events
    paint();
    offs.push(on(el, 'click', '[data-act]', (e, b) => {
      const a = b.dataset.act;
      if (a === 'pick') { const i = +b.dataset.k; if (isDone() || i !== S.idx) show(i); }
      else if (a === 'next') next();
      else if (a === 'retry') { S.phase = 'ask'; S.typed = ''; S.error = ''; S.n = tries(S.idx).length; paint(); }
      else if (a === 'skip') next();
      else if (a === 'stop') finish(true);
      else if (a === 'more') { const i = left()[0]; S.stopped = false; show(i, 'ask'); }
      else if (a === 'mic') toggleMic();
      else if (a === 'check') { const t = S.typed.trim(); if (t) runCheck(t, false, Math.max(1, Math.round(C.words(t) / 130 * 60))); }
      else if (a === 'recheck') recheck();
      else if (a === 'patterns') openPatterns();
    }));
    offs.push(on(el, 'input', '[data-typed]', (e, t) => {
      S.typed = t.value;
      const b = $('[data-act="check"]', root); if (b) b.disabled = !S.typed.trim();
    }));
    ctx.Explain = {S, show, next};
  }
}
