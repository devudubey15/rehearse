// Fix my mistakes (DAILY-06, DAILY-07, DAILY-09; boards FixLearn and FixExplain): two screens opened from the
// scorecard's "Mistakes from this interview" strip: #/fix/<id>/learn (Learn the right answers) and #/fix/<id>/explain
// (Explain it again). The place is saved after every move with PUT /api/scorecards/{id}/fix.
{
  const MIC_ICON = raw('<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="12" rx="3"></rect><path d="M5 11a7 7 0 0 0 14 0M12 18v3"></path></svg>');
  const BACK_ICON = raw('<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"></path></svg>');
  const fixPath = id => '/api/scorecards/' + encodeURIComponent(id) + '/fix';
  const plural = C.plural;

  screen({
    path: '/fix/:id/:step?', tab: 'reports', title: 'Fix my mistakes',
    async render(ctx) {
      const id = ctx.params.id, step = ctx.params.step;
      let sc = null;
      try { sc = await api.get('/api/scorecards/' + encodeURIComponent(id)); } catch (e) { if (!e.gone) throw e; }
      if (!sc) {
        return html`<div class="wrap fix"><div class="fx-empty"><strong>This scorecard is not here any more</strong><span>It may have been deleted.</span>
          <a class="btn" href="#/reports">Go to Reports</a></div></div>`;
      }
      const fix = sc.fix || null;
      if (step !== 'learn' && step !== 'explain') {
        const [a] = C.fixSteps(fix);
        return {redirect: href('fix', id, !a && C.learnCards(sc).length ? 'learn' : 'explain')};
      }
      const S = ctx.S = {sc, id, step, fix, dead: false, msg: ''};
      const notes = (sc.settings || {}).type === 'notes';
      S.sub = notes ? 'From my notes' : (C.ROUND_LABEL[(sc.settings || {}).round] || 'Industry') + ' interview';
      if (step === 'learn') {
        S.cards = C.learnCards(sc);
        const l = fix && fix.learn && Number.isFinite(fix.learn.position) ? fix.learn : null;
        S.i = Math.max(0, Math.min(S.cards.length - 1, l ? l.position : 0));
        S.seen = new Set(l ? l.seen.filter(k => k >= 0 && k < S.cards.length) : []);
        S.sections = [];
        const ids = [...new Set(S.cards.flatMap(c => c.sections))].slice(0, 50);
        if (notes && ids.length) {
          const r = await api.get('/api/sections', {query: {ids: ids.join(',')}}).catch(() => null);
          S.sections = (r && r.sections) || [];
        }
      } else {
        S.items = C.explainItems(sc);
        const saved = fix && fix.explainAgain ? fix.explainAgain : null;
        S.res = S.items.map(it => {
          const r = saved && (saved.results || []).find(x => x.question === it.n);
          return r ? {scores: r.scores.slice(), skipped: !!r.skipped, patterns: r.patterns || [], tries: []} : null;
        });
        S.idx = Math.max(0, Math.min(S.items.length - 1, saved && Number.isFinite(saved.position) ? saved.position : 0));
        S.n = 0; S.phase = 'result'; S.typed = ''; S.heard = ''; S.interim = ''; S.error = ''; S.done = false;
        const [prog, pats] = await Promise.all([
          api.get('/api/progress').catch(() => null),
          api.get('/api/english/patterns', {query: {status: 'all'}}).catch(() => null),
        ]);
        S.focus = prog ? C.todaysFocus(prog.entries || [], (pats && pats.patterns) || []) : null;
      }
      return html`<div class="wrap fix" data-fix></div>`;
    },
    mount(el, ctx) { if (ctx.S) (ctx.S.step === 'learn' ? mountLearn : mountExplain)(el, ctx); },
    unmount(ctx) { if (ctx.S) ctx.S.dead = true; if (ctx.offs) for (const f of ctx.offs) f(); Voice.mic.stop(); },
  });

  /** An item is settled once it is skipped or explained again at least once. */
  const settled = r => !!r && (r.skipped || r.scores.length > 1);

  const topHtml = S => html`<div class="fx-top"><a class="fx-back" href="${href('reports', S.id)}">${BACK_ICON}Scorecard</a>
    <span class="fx-note">Your place is saved: it continues from there.</span></div>`;
  const headHtml = (S, title) => html`<div class="fx-head"><h1>${title}</h1><div class="fx-sub">${S.sub}</div></div>`;

  // ---------------------------------------------------------------- Learn the right answers

  function mountLearn(el, ctx) {
    const S = ctx.S, root = $('[data-fix]', el);
    const cards = S.cards;
    const offs = ctx.offs = [];
    const saveLearn = () => {
      const learn = {cards: cards.length, seen: [...S.seen].sort((a, b) => a - b), position: S.i};
      const body = C.fixBody(S.fix, 'learn', learn);
      S.fix = Object.assign({}, S.fix, {learn, stepsDone: body.stepsDone, steps: 2, at: body.at});
      api.put(fixPath(S.id), body).catch(e => { if (!S.dead) toast((e && e.message) || 'Could not save your place.'); });
    };
    const noteOf = card => {
      const sec = C.pickSection(card, S.sections);
      if (!sec) return null;
      const pg = C.pagesText(sec.pages);
      return {sec, label: 'Open in notes · ' + (sec.noteName || 'note') + (pg ? ', ' + pg : ''), source: [sec.noteName, pg].filter(Boolean).join(' · ')};
    };

    function paint() {
      if (S.dead) return;
      if (!cards.length) {
        setHtml(root, html`${topHtml(S)}${headHtml(S, 'Learn the right answers')}
          <div class="fx-empty"><strong>Nothing to learn from this interview</strong>
          <span>No answer scored low enough and no important point was missed, so there are no cards.</span>
          <a class="btn" href="${href('reports', S.id)}">Back to the scorecard</a></div>`);
        return;
      }
      const c = cards[S.i], n = noteOf(c), last = S.i === cards.length - 1, allSeen = S.seen.size >= cards.length;
      setHtml(root, html`${topHtml(S)}${headHtml(S, 'Learn the right answers')}
<div class="fx-cols">
<section class="fx-panel" aria-labelledby="fq">
  <div class="fx-row"><span class="fx-kind">Card ${S.i + 1} of ${cards.length} · ${c.kindLabel}</span>${c.score !== null ? html`<span class="chip">You got ${c.score} / 5</span>` : ''}</div>
  <h2 class="fx-q" id="fq">${c.question}</h2>
  <h3 class="fx-gh">Your answer</h3>
  <div class="fx-pair"><div class="fx-box"><span class="fx-kind">${c.saidLabel}</span><span>${c.said}</span></div>
    <div class="fx-box"><span class="fx-kind bad">${c.missedLabel}</span><span>${c.missed}</span></div></div>
  <h3 class="fx-gh">Your example</h3>
  <div class="fx-pair"><div class="fx-box"><span class="fx-kind">What you gave</span><span>${c.yourExample}</span></div>
    <div class="fx-box"><span class="fx-kind bad">What was wrong</span><span>${c.exampleWrong}</span></div></div>
  <h3 class="fx-gh">Correct answer</h3>
  <div class="fx-good"><p>${c.explanation}</p>${c.example ? html`<p><strong>Correct example, to say aloud:</strong> <span>${c.example}</span></p>` : ''}</div>
  ${c.model ? html`<div class="fx-better"><span class="fx-kind">How a good answer sounds · about 30 s</span><span>${c.model}</span></div>` : ''}
  <div class="fx-foot">
    <div class="fx-acts">${n ? html`<button type="button" class="btn ghost" data-act="notes">${n.label}</button>` : ''}</div>
    <div class="fx-acts"><button type="button" class="btn ghost" data-act="prev" ${S.i === 0 ? 'disabled' : ''}>← Previous</button>
      ${last ? html`<a class="btn" href="${href('reports', S.id)}">${allSeen ? 'All read · Back to the scorecard' : 'Back to the scorecard'}</a>`
        : html`<button type="button" class="btn" data-act="next">Next card →</button>`}</div>
  </div>
</section>
<aside class="fx-side" aria-labelledby="sd"><h2 id="sd">${plural(cards.length, 'card')}</h2>
  <ol>${cards.map((x, k) => html`<li class="${k === S.i ? 'cur' : ''}"><button type="button" data-act="go" data-k="${k}" ${k === S.i ? raw('aria-current="step"') : ''}><span class="num">${k + 1}</span>
    <span style="flex:1;min-width:0"><span style="display:block">${x.short}</span><span class="sub">${x.sub}</span></span><span class="res">${k === S.i ? 'Now' : S.seen.has(k) ? '✓ Read' : ''}</span></button></li>`)}</ol>
  <div class="fx-small">Only from this interview. The 3 weakest questions also go to your revision list.</div></aside>
</div>`);
    }

    function go(k) {
      if (k < 0 || k >= cards.length || k === S.i) return;
      S.i = k; S.seen.add(k); saveLearn(); paint();
      const h = $('#fq', root); if (h) h.scrollIntoView({block: 'nearest'});
    }

    function openNote() {
      const c = cards[S.i], n = noteOf(c);
      if (!n) return;
      const paras = C.markNote(n.sec.text, c.missedPart || c.missed);
      const w = openWindow({
        title: n.sec.title, sub: n.source,
        body: html`<div class="fx-for">${c.kind === 'missed' ? 'For the point:' : 'For the question:'} <strong>${c.question}</strong></div>
          ${paras.length ? paras.map(p => p.hl ? html`<p class="fx-np">${p.pre}<mark data-mark>${p.hl}</mark>${p.post}</p>` : html`<p class="fx-np">${p.pre}</p>`)
            : html`<p class="fx-gone">This section has no text.</p>`}`,
        foot: html`Marked: the part you missed. Your own note, as the app saved it. No AI.`,
      });
      const m = $('[data-mark]', w.body);
      if (m) m.scrollIntoView({block: 'center'});
    }

    if (S.cards.length) { if (!S.seen.has(S.i)) { S.seen.add(S.i); saveLearn(); } }
    else if (!(S.fix && S.fix.learn && S.fix.learn.cards === 0)) saveLearn();
    paint();
    offs.push(on(el, 'click', '[data-act]', (e, b) => {
      const a = b.dataset.act;
      if (a === 'next') go(S.i + 1);
      else if (a === 'prev') go(S.i - 1);
      else if (a === 'go') go(+b.dataset.k);
      else if (a === 'notes') openNote();
    }));
    ctx.Fix = {S, go};
  }

  // ---------------------------------------------------------------- Explain it again

  /** What one try shows: the interview answer (try 0) or a new try from this screen. */
  function tryView(S, it, r, k) {
    if (k === 0) {
      return {answer: it.answer, seconds: it.seconds, via: 'interview', score: it.score, checks: it.checks, fix: it.fix, why: '', english: it.corrections, fixed: []};
    }
    return r && r.tries[k] ? r.tries[k] : null;
  }
  const saveRes = S => ({
    answers: S.items.length, position: S.idx,
    results: S.items.map((it, i) => ({it, r: S.res[i]})).filter(x => x.r).map(({it, r}) => {
      const o = {question: it.n, scores: r.scores};
      if (r.skipped) o.skipped = true;
      if (r.patterns && r.patterns.length) o.patterns = r.patterns;
      return o;
    }),
  });

  function mountExplain(el, ctx) {
    const S = ctx.S, root = $('[data-fix]', el), items = S.items;
    const offs = ctx.offs = [];
    const save = () => {
      const ea = saveRes(S);
      const body = C.fixBody(S.fix, 'explainAgain', ea);
      S.fix = Object.assign({}, S.fix, {explainAgain: ea, stepsDone: body.stepsDone, steps: 2, at: body.at});
      return api.put(fixPath(S.id), body).catch(e => { if (!S.dead) toast((e && e.message) || 'Could not save your place.'); });
    };
    const cur = () => items[S.idx];
    const resOf = i => S.res[i];
    const ensure = i => (S.res[i] || (S.res[i] = {scores: [items[i].score], skipped: false, patterns: [], tries: []}));
    const unsettled = () => items.map((_, i) => i).filter(i => !settled(S.res[i]));

    function side() {
      return html`<aside class="fx-side" aria-labelledby="xs"><h2 id="xs">${plural(items.length, 'answer')} to explain better</h2>
        <ol>${items.map((it, i) => {
          const r = S.res[i], now = !S.done && i === S.idx, rt = C.fixResultText(r);
          const up = r && !r.skipped && r.scores.length > 1 && r.scores[r.scores.length - 1] > r.scores[0];
          return html`<li class="${now ? 'cur' : ''}"><button type="button" data-act="pick" data-k="${i}" ${now ? raw('aria-current="step"') : ''}><span class="num">${i + 1}</span>
            <span style="flex:1;min-width:0"><span style="display:block">${it.q}</span><span class="sub">${it.sub}</span></span>
            <span class="${cls('res', {up, skip: r && r.skipped})}">${now ? 'Now' : rt}</span></button></li>`;
        })}</ol>
        <div class="fx-small">Weak questions also come back in the revision session from tomorrow. English mistakes count in your English patterns.</div></aside>`;
    }

    function criteria(it) {
      return html`<details class="fx-crit"><summary><span>How every answer is checked</span><small>Answer first · Order · Example · Length · Close · On the question · English</small></summary>
        <ol>${C.FIX_CRITERIA.map(([name, hint], k) => html`<li><b aria-hidden="true">${k < 6 ? k + 1 : '+'}</b><span><strong>${name}</strong><small>${name === 'Length' ? 'within ' + it.len : hint}</small></span></li>`)}</ol></details>`;
    }

    /** The result of one try: what was said, the score and ticks, the fix, the English and the better version. */
    function resultHtml(it, r, k) {
      const t = tryView(S, it, r, k);
      if (!t) return '';
      const first = k === 0;
      const marked = C.markWords(t.answer, t.english);
      const secs = t.seconds, short = secs < it.range[0], long = secs > it.range[1];
      const how = t.via === 'voice' ? 'spoken' : 'typed';
      const kind = first ? 'What you said in the interview · ' + secs + ' s' : 'Your explanation · try ' + k + ' · ' + secs + ' s · ' + how;
      const lenNote = short ? secs + ' s: shorter than ' + it.len : long ? secs + ' s: longer than ' + it.len : secs + ' s: the right length';
      const marks = S.focus ? C.focusMarks(S.focus, t) : [];
      const nCorr = t.english.length;
      return html`<div class="fx-try"><div class="fx-row" style="align-items:baseline"><span class="fx-kind">${kind}</span><span style="font-size:14px;color:var(--text-2)">${lenNote}</span></div>
  <div class="fx-heard">${marked.parts.map(p => p.mk ? html`<span class="fx-mk">${p.t}</span>` : p.t)}</div>
  ${marked.marks ? html`<div style="font-size:13px;color:var(--text-3)">Underlined: English to fix, below.</div>` : ''}</div>
<div class="fx-score"><div class="fx-big"><b>${first ? t.score + ' / 5' : r.scores[0] + ' → ' + t.score + ' / 5'}</b><span>${first ? 'Explanation, in the interview' : 'after the fix: ' + (t.why || 'checked')}</span></div>
  <ul class="fx-chips main" aria-label="How you explained">${C.FIX_CHECK_KEYS.map((key, j) => {
    const ok = !!t.checks[key];
    return html`<li class="${ok ? 'ok' : 'no'}"><span class="m" aria-hidden="true">${ok ? '✓' : '✗'}</span><span>${key === 'length' ? 'Length · ' + secs + ' s' : C.FIX_CHECK_NAMES[j]}</span><span class="vh">${ok ? ': done' : ': not yet'}</span></li>`;
  })}</ul>
  ${marks.length ? html`<div class="fx-focus"><span class="fx-kind">Today's focus</span><ul class="fx-chips">${marks.map(m => html`<li class="${m.v === null ? 'na' : m.v ? 'ok' : 'no'}"><span class="m" aria-hidden="true">${m.v === null ? '–' : m.v ? '✓' : '✗'}</span>${m.name}<span class="vh">${m.v === null ? ': not used in this answer' : m.v ? ': done' : ': not yet'}</span></li>`)}</ul></div>` : ''}</div>
<div class="fx-better"><span class="fx-kind">${t.score >= 5 ? 'Well done' : first ? 'One fix' : 'Next time'}</span><strong>${t.fix || 'Nothing to fix here.'}</strong></div>
<section class="fx-eng" aria-label="English"><h3>${nCorr ? 'English · ' + plural(nCorr, 'correction') : 'English'}</h3>
  ${nCorr ? '' : html`<div style="font-size:15px;color:var(--text-2)">No English mistakes in this answer.</div>`}
  ${t.english.map(c => { const p = c.pattern && C.PATTERN_BY_ID[c.pattern]; return html`<div class="fx-corr"><div class="fx-said">You said: “${c.said}”</div><div class="fx-right">${c.better}</div>
    <div class="fx-pat">${p ? html`<span class="fx-tag">${p.label}</span>` : ''}${p ? p.rule : c.why}</div></div>`; })}
  ${list(t.fixed).length ? html`<div class="fx-fixed">${list(t.fixed).map(i => it.corrections[i] ? '✓ Now right: “' + it.corrections[i].said + '”' : '').filter(Boolean).join(' · ')}</div>` : ''}</section>
${first ? html`<details class="fx-told" open><summary>A better way to say it: ${it.story ? 'headline, situation, task, action, result, learning' : 'answer, reason, example, close'}</summary>
  <div class="fx-parts">${it.told.map(p => html`<div><span class="fx-tag">${p.part}</span><span>${p.text}</span></div>`)}</div>
  ${it.changes.length ? html`<div class="fx-pat" style="padding:0 0 14px">What changed: ${it.changes.join(' · ')}</div>` : ''}</details>` : ''}`;
    }

    const list = v => (Array.isArray(v) ? v : []);

    function askHtml(it) {
      const listening = S.phase === 'listen', prev = tryView(S, it, resOf(S.idx), S.n - 1) || tryView(S, it, resOf(S.idx), 0);
      return html`${S.n > 1 || S.n === 1 ? html`<div class="fx-better"><span class="fx-kind">Your fix for this try</span><strong>${prev ? prev.fix : ''}</strong></div>` : ''}
${S.error ? html`<div class="fx-err" role="alert">${S.error}</div>` : ''}
<div class="fx-ask"><button type="button" class="${cls('fx-mic', {on: listening})}" data-act="mic" aria-label="${listening ? 'Stop the mic' : 'Start the mic'}" aria-pressed="${listening ? 'true' : 'false'}">${MIC_ICON}</button>
  <div class="fx-t"><strong>${listening ? 'Listening… explain it out loud' : S.n > 1 ? 'One more try, with the fix' : 'Explain it out loud'}</strong>
    <span>${listening ? 'Tap the mic again when you have finished.' : 'Take your time. Aim for ' + it.len + '. Do not learn the better version by heart; use your own words.'}</span></div></div>
${listening ? html`<div class="fx-live" data-heard aria-live="polite">${C.micJoin(S.heard, S.interim)}</div>` : ''}
<div class="fx-type"><label for="xa">Voice off? Type your explanation</label>
  <textarea id="xa" class="field" data-typed placeholder="Explain it here, as you would say it" ${listening ? 'disabled' : ''}>${S.typed}</textarea>
  <div><button type="button" class="btn ghost" data-act="check" ${S.typed.trim() && !listening ? '' : 'disabled'}>Check my explanation</button></div></div>`;
    }

    function paint() {
      if (S.dead) return;
      const parts = [topHtml(S), headHtml(S, 'Explain it again')];
      if (!items.length) {
        setHtml(root, html`${parts}<div class="fx-empty"><strong>No answers to explain again</strong>
          <span>In this interview none of your answers needed a better way to tell. Nice. Your weak questions will come back in the revision session.</span>
          <a class="btn" href="${href('reports', S.id)}">Back to the scorecard</a></div>`);
        return;
      }
      if (S.done) { setHtml(root, html`${parts}<div class="fx-cols">${doneHtml()}${side()}</div>`); return; }
      const it = cur(), r = resOf(S.idx), asking = S.phase === 'ask' || S.phase === 'listen';
      const lastOne = items.every((_, j) => j === S.idx || settled(S.res[j]));
      const t = tryView(S, it, r, S.n);
      const canRetry = S.phase === 'result' && S.n + 1 < C.FIX_MAX_TRIES && t && t.score < 5 && (!r || r.scores.length <= S.n + 1);
      const again = !!(r && r.scores.length > 1 && !r.tries[1]);   // explained before: only the scores were saved
      let body = '';
      if (asking) body = askHtml(it);
      else if (S.phase === 'check') {
        body = html`<div class="fx-chk" role="status"><span class="fx-d" aria-hidden="true"><i></i><i></i><i></i></span><div style="display:flex;flex-direction:column;gap:4px"><strong>Checking your explanation…</strong>
          <span style="font-size:14px;color:var(--text-3)">The check appears here as it comes.</span></div></div>`;
      } else {
        body = html`${again ? html`<div class="fx-box" style="font-size:15px"><span>You explained this again before: <strong>${C.fixResultText(r)} / 5</strong>. You can try again now.</span></div>` : ''}${resultHtml(it, r, S.n)}
<div class="fx-row" style="justify-content:flex-start">
  ${S.idx > 0 ? html`<button type="button" class="btn ghost" data-act="prevans">Previous answer</button>` : ''}
  ${canRetry || again ? html`<button type="button" class="btn" data-act="retry">${again ? 'Explain it again' : S.n === 0 ? 'Explain it again' : 'One more try'}</button>` : ''}
  <button type="button" class="${canRetry || again ? 'btn ghost' : 'btn'}" data-act="next">${lastOne ? 'Finish' : 'Next answer'}</button></div>`;
      }
      setHtml(root, html`${parts}<div class="fx-cols"><section class="fx-panel" aria-labelledby="xq">
  <span class="fx-kind">${it.from} · ${it.sub}</span>
  <h2 class="fx-q big" id="xq">${it.q}</h2>
  <div class="fx-meta"><span>Right length: <b>${it.len}</b></span><span>Answer ${S.idx + 1} of ${items.length} · ${S.n === 0 ? 'interview answer' : 'try ' + S.n + ' of ' + (C.FIX_MAX_TRIES - 1)}</span></div>
  ${criteria(it)}
  ${body}
  <div class="fx-foot"><span class="fx-help">These are the answers where your way of explaining was weakest in this interview. Each check is one small AI call.</span>
    ${S.phase === 'check' || settled(r) && S.phase === 'result' ? '' : html`<button type="button" class="btn ghost" data-act="skip">Skip this answer</button>`}</div>
</section>${side()}</div>`);
    }

    function doneHtml() {
      const sum = C.explainSummary(items, S.res.map(r => r || null));
      const retried = sum.tried > 0 && sum.best !== sum.first;
      const fmt = x => (Math.round(x * 10) / 10).toFixed(1);
      const title = !sum.tried ? 'Nothing explained yet' : retried ? 'Explaining: ' + fmt(sum.first) + ' → ' + fmt(sum.best) + ' after the fix' : 'Explaining: ' + fmt(sum.first) + ' out of 5';
      return html`<section class="fx-panel" aria-labelledby="xd"><span class="fx-kind">Explain it again done</span><h2 class="fx-q big" id="xd">${title}</h2>
  <div style="font-size:16px;line-height:1.5;color:var(--text-2)">You practised how you explain: structure, length and English. The questions also come back in the revision session.</div>
  <div class="fx-tally"><div><b>${fmt(sum.first)}</b><span>in the interview, on average</span></div>${retried ? html`<div><b>${fmt(sum.best)}</b><span>after the fix</span></div>` : html`<div><b>0</b><span>tried again with the fix</span></div>`}<div><b>${sum.engCount}</b><span>English mistakes counted</span></div></div>
  <ol class="fx-sum">${items.map((it, i) => ({it, i, r: S.res[i]})).filter(x => settled(x.r)).map(({it, i, r}) => {
    const skip = r.skipped, s = r.scores, up = !skip && s.length > 1 && s[s.length - 1] > s[0];
    return html`<li><span class="num">${i + 1}</span><span style="flex:1;min-width:0"><span style="display:block">${it.q}</span><small>${skip ? 'Skipped' : (r.patterns || []).length ? plural(r.patterns.length, 'English pattern') + ' counted' : 'No English pattern'}</small></span>
      <strong class="${cls({up, skip})}">${skip ? 'Skipped' : s.length > 1 ? s[0] + ' → ' + s[s.length - 1] + ' / 5' : s[0] + ' / 5'}</strong></li>`;
  })}</ol>
  ${sum.patterns.length ? html`<div class="fx-patbox"><span class="fx-kind">English patterns today</span>${sum.patterns.map(p => html`<div><span>${p.label}</span><span style="color:var(--text-2)">${plural(p.n, 'time')}</span></div>`)}<small>A pattern is learned after 5 explained answers in a row without it.</small></div>` : ''}
  <div class="fx-foot" style="justify-content:flex-start"><a class="btn big" href="${href('reports', S.id)}">Back to the scorecard</a></div></section>`;
    }

    // ---- moving between answers
    function show(i) {
      if (Voice.mic.on) Voice.mic.stop();
      S.idx = i; S.done = false; S.phase = 'result'; S.typed = ''; S.heard = ''; S.interim = ''; S.error = '';
      const r = resOf(i);
      S.n = r && r.tries.length ? r.tries.length - 1 : 0;
      paint(); save();
    }
    function next() {
      const left = unsettled().filter(i => i !== S.idx);
      if (!left.length && settled(resOf(S.idx))) { S.done = true; paint(); save(); return; }
      if (!left.length) { S.done = true; paint(); save(); return; }
      const after = left.find(i => i > S.idx);
      show(after !== undefined ? after : left[0]);
    }

    // ---- the mic and typing (VOICE-05: en-IN; the first time one notice, PRIV-05)
    let noticeShown = null;
    async function micNotice() {
      if (noticeShown === null) noticeShown = !!(await api.get('/api/app-state').catch(() => ({}))).micNoticeShown;
      if (noticeShown) return true;
      if (!await confirmWindow({title: 'Voice and privacy', text: C.MIC_NOTICE, ok: 'Turn the mic on', cancel: 'Not now'})) return false;
      noticeShown = true;
      api.patch('/api/app-state', {micNoticeShown: true}).catch(() => {});
      return true;
    }
    let micAt = 0;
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
      runCheck(text, 'voice', secs);
    }

    // ---- the check of one new try: one small AI call, then the English patterns are counted
    async function runCheck(text, via, secs) {
      const it = cur(), idx = S.idx, k = (resOf(idx) ? resOf(idx).tries.length || 1 : 1);
      const kTry = Math.max(1, S.n + 1);
      const prev = tryView(S, it, resOf(idx), kTry - 1) || tryView(S, it, resOf(idx), 0);
      S.phase = 'check'; S.error = ''; paint();
      let out = null;
      const prompt = C.buildExplainCheckPrompt({s: S.sc.settings, item: it, answer: text, seconds: secs, via, prev, corrections: prev.english});
      try {
        await AI.run({job: 'check', speed: 'balanced', prompt, accept: t => !!(out = C.normalizeExplainCheck(C.parseJSONLoose(t), it, secs, prev.english.length))});
      } catch (err) {
        if (S.dead || S.idx !== idx) return;
        S.phase = 'ask'; S.typed = text;
        if (err && err.code === 'all_failed') { const w = C.waitLines(C.failureKind(err, Date.now()), err, '', Date.now()); S.error = 'The check did not work. ' + w.title + ' Your explanation is kept: press Check again.'; }
        else S.error = ((err && err.message) || 'The check did not work.') + ' Your explanation is kept: press Check again.';
        paint(); return;
      }
      if (S.dead) return;
      const r = ensure(idx);
      out.answer = text; out.via = via;
      r.tries[kTry] = out; r.scores = [r.scores[0]]; for (let j = 1; j <= kTry; j++) r.scores[j] = r.tries[j] ? r.tries[j].score : r.scores[j - 1];
      r.skipped = false;
      for (const c of out.english) if (c.pattern && !r.patterns.includes(c.pattern)) r.patterns.push(c.pattern);
      S.n = kTry; S.phase = 'result'; S.typed = ''; S.heard = ''; S.interim = '';
      paint(); save();
      api.post('/api/english/checks', C.patternsBody(S.id, it.n, kTry, out.english)).catch(() => {});
    }

    // ---- events
    paint();
    offs.push(on(el, 'click', '[data-act]', (e, b) => {
      const a = b.dataset.act;
      if (a === 'pick') { const i = +b.dataset.k; if (i !== S.idx || S.done) show(i); }
      else if (a === 'next') next();
      else if (a === 'prevans') show(S.idx - 1);
      else if (a === 'retry') {
        const r = resOf(S.idx);
        if (r && r.scores.length > 1 && !r.tries[1]) { r.scores = [r.scores[0]]; r.patterns = []; r.tries = []; S.n = 0; }
        S.phase = 'ask'; S.typed = ''; S.error = ''; paint();
      }
      else if (a === 'skip') {
        if (Voice.mic.on) Voice.mic.stop();
        const r = ensure(S.idx);
        if (r.scores.length <= 1) r.skipped = true;
        S.phase = 'result'; next();
      }
      else if (a === 'mic') toggleMic();
      else if (a === 'check') { const t = S.typed.trim(); if (t) runCheck(t, 'typed', Math.max(1, Math.round(C.words(t) / 130 * 60))); }
    }));
    offs.push(on(el, 'input', '[data-typed]', (e, t) => {
      S.typed = t.value;
      const b = $('[data-act="check"]', root); if (b) b.disabled = !S.typed.trim();
    }));
    if (!items.length && !(S.fix && S.fix.explainAgain && S.fix.explainAgain.answers === 0)) save();
    ctx.Fix = {S, show, next};
  }
}
