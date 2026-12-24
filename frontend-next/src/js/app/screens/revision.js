// Revision (DAILY-10, DAILY-15; boards RevisionList, RevisionSession, RevisionResults):
//   #/revision          the list: every question with its steps as ticks, its next date and every try
//   #/revision/session  the due questions one after another; one AI check per part of 10
//   #/revision/results  what the check did to each question (kept in memory from the session)
{
  const BACK = raw('<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"></path></svg>');
  const MIC = raw('<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="12" rx="3"></rect><path d="M5 11a7 7 0 0 0 14 0M12 18v3"></path></svg>');
  const plural = C.plural;

  /** The checked answers of this session, kept for the results screen (also after a reload of that screen: not kept). */
  const Done = {outs: [], unchecked: 0, more: false};

  const ticks = (n, total = 3) => html`<span class="st" role="img" aria-label="${n} of ${total} steps done">${[0, 1, 2].map(k => html`<i class="${k < n ? 'ok' : ''}">${k < n ? '✓' : ''}</i>`)}</span>`;
  const backLink = (to, text) => html`<a class="rv-back" href="${to}">${text === 'Home' ? BACK : ''}${text}</a>`;

  /** One AI call for a list of answers, then the results are saved (POST /api/revision/results). Resolves the updated items. */
  async function checkEntries(settings, entries) {
    const prompt = C.buildRevisionCheckPrompt({s: {role: settings.role}, entries});
    let results = null;
    await AI.run({job: 'check', speed: 'balanced', prompt, accept: t => !!(results = C.normalizeRevisionCheck(C.parseJSONLoose(t), entries))});
    return (await api.post('/api/revision/results', {results})).items || [];
  }

  // ================================================================ the list

  screen({
    path: '/revision', tab: 'home', title: 'Revision list',
    async render(ctx) {
      const r = await api.get('/api/revision', {query: {view: 'all'}});
      const S = ctx.S = {items: r.items || [], today: r.today, filter: 'all', more: false, open: new Set(), ask: null, dead: false};
      return html`<div class="wrap rv" data-rv-list></div>`;
    },
    mount(el, ctx) {
      const S = ctx.S, root = $('[data-rv-list]', el);
      const LIMIT = 8;
      const HELP = {
        all: (c) => ['All · ' + c.all, 'every question on your list: due today, pending and learned.'],
        due: (c) => ['Due today · ' + c.due, 'questions whose revision date is today. Start revision session asks you these.'],
        pend: (c) => ['Pending · ' + c.pend, 'questions not learned yet, including those due today. Each one comes back on its date.'],
        learned: (c) => ['Learned ✓ · ' + c.learned, 'answered well three times in a row. They stay here, and they do not come back.'],
      };
      const rowHtml = row => html`<details class="rv-item" data-id="${row.id}" ${S.open.has(row.id) ? raw('open') : ''}>
        <summary class="rv-row"><span class="rv-q">${row.story ? html`<span class="chip">Story</span> ` : ''}${row.question}</span><span class="rv-sub">${row.topic}</span><span class="rv-sub">${row.from}</span>
          ${ticks(row.step)}<span class="${row.next === 'Today' ? 'rv-today' : 'rv-sub'}">${row.next}</span><span class="rv-chv" aria-hidden="true">▾</span></summary>
        <div class="rv-panel"><div class="rv-col"><span class="kind">Key points</span>${row.keyPoints.length ? html`<ul class="rv-pts">${row.keyPoints.map(k => html`<li>${k}</li>`)}</ul>` : html`<span class="rv-sub">No key points were saved.</span>`}</div>
          <div class="rv-col"><span class="kind">Every try</span>
            <ol class="rv-tries">${row.tries.map(t => html`<li><span>${t.when}</span><span>${t.what}</span></li>`)}${row.now ? html`<li class="now"><span>${row.now.when}</span><span>${row.now.what}</span></li>` : ''}</ol>
            ${S.ask === row.id
    ? html`<div class="rv-ask">Remove this question from your list? <button type="button" class="btn sm" data-act="remove-yes" data-id="${row.id}">Yes, remove</button><button type="button" class="btn ghost sm" data-act="remove-no">No</button></div>`
    : html`<button type="button" class="btn ghost sm rv-rm" data-act="remove" data-id="${row.id}">Remove from list</button>`}
          </div></div></details>`;

      function listHtml() {
        const c = C.revCounts(S.items, S.today);
        const all = C.revFilter(S.items, S.filter, S.today).map(i => C.revRow(i, S.today));
        const shown = S.more ? all : all.slice(0, LIMIT);
        const [hl, ht] = HELP[S.filter](c);
        const total = c[S.filter];
        const tabs = [['all', 'All · ' + c.all], ['due', 'Due today · ' + c.due], ['pend', 'Pending · ' + c.pend], ['learned', 'Learned ✓ · ' + c.learned]];
        return html`
          <div class="rv-bar"><div class="seg" role="radiogroup" aria-label="Show">${tabs.map(([k, t]) => html`<button type="button" role="radio" class="btn sm" aria-checked="${S.filter === k ? 'true' : 'false'}" data-filter="${k}">${t}</button>`)}</div>
            <a class="rv-link" href="#/home">English mistakes are in your English patterns →</a></div>
          <div class="rv-help" aria-live="polite"><strong>${hl}:</strong> ${ht}</div>
          <section class="rv-box" aria-label="Items">
            <div class="rv-row rv-headrow" aria-hidden="true"><span>Question</span><span>Topic</span><span>Came from</span><span>Steps</span><span>Next</span><span></span></div>
            ${shown.length ? shown.map(rowHtml) : html`<div class="rv-none">Nothing here: ${S.filter === 'due' ? 'no question is due today.' : S.filter === 'learned' ? 'no question is learned yet.' : 'no question is waiting.'}</div>`}
            <div class="rv-foot"><span>Showing ${shown.length} of ${all.length}${S.filter === 'all' ? ' · sorted by next date' : ''}</span>
              ${all.length > LIMIT ? html`<button type="button" class="rv-more" data-act="more">${S.more ? 'Show fewer' : 'Show all ' + all.length}</button>` : ''}</div>
          </section>
          <div class="rv-small">Removing an item asks first, and Undo stays for 10 seconds.</div>`;
      }

      function paint() {
        const c = C.revCounts(S.items, S.today);
        if (!c.all) {
          setHtml(root, html`${backLink('#/home', 'Home')}<h1>Revision list</h1>
            <div class="rv-empty"><strong>Nothing in your revision list yet</strong>
              <span>After an interview, its 3 weakest questions come here by themselves. On the day of the interview you can add more from its scorecard.</span>
              <a class="btn" href="#/reports">Open Reports</a></div>`);
          return;
        }
        setHtml(root, html`${backLink('#/home', 'Home')}
          <div class="rv-head"><div class="stack"><h1>Revision list</h1><div class="rv-lead">Questions you got wrong come back here after 1, 3 and 7 days. Three good answers in a row make a question Learned.</div></div>
            ${c.due ? html`<a class="btn big" href="#/revision/session">Start revision session · ${c.due} due</a>` : html`<span class="rv-sub">Nothing is due today.</span>`}</div>
          <div data-list>${listHtml()}</div>`);
      }
      const repaintList = () => { const b = $('[data-list]', root); if (b) setHtml(b, listHtml()); else paint(); };

      async function reload() {
        const r = await api.get('/api/revision', {query: {view: 'all'}});
        S.items = r.items || []; S.today = r.today; S.ask = null; paint();
      }

      const offs = ctx.offs = [];
      offs.push(on(root, 'click', '[data-filter]', (e, b) => { S.filter = b.dataset.filter; S.more = false; repaintList(); }));
      offs.push(on(root, 'click', '[data-act]', async (e, b) => {
        const a = b.dataset.act;
        if (a === 'more') { S.more = !S.more; repaintList(); }
        else if (a === 'remove') { S.ask = b.dataset.id; S.open.add(b.dataset.id); repaintList(); }
        else if (a === 'remove-no') { S.ask = null; repaintList(); }
        else if (a === 'remove-yes') {
          const id = b.dataset.id;
          try {
            await deleteWithUndo('/api/revision/' + encodeURIComponent(id), {text: 'Question removed.', onUndone: () => { if (!S.dead) reload().catch(() => {}); }});
            await reload();
          } catch (err) { toast((err && err.message) || 'Could not remove it.'); }
        }
      }));
      // The open state of each item is kept while the list repaints (a filter, a removal).
      root.addEventListener('toggle', e => { const d = e.target; if (d && d.dataset && d.dataset.id) { if (d.open) S.open.add(d.dataset.id); else S.open.delete(d.dataset.id); } }, true);
      paint();
    },
    unmount(el, ctx) { if (ctx.S) ctx.S.dead = true; if (ctx.offs) for (const f of ctx.offs) f(); },
  });

  // ================================================================ the session

  screen({
    path: '/revision/session', tab: 'home', title: 'Revision session',
    async render(ctx) {
      const [r, set] = await Promise.all([api.get('/api/revision', {query: {view: 'due'}}), api.find('/api/settings').catch(() => null)]);
      const all = await api.get('/api/revision', {query: {view: 'waiting'}}).catch(() => ({items: []}));
      const items = C.sessionItems(r.items || [], r.today);
      const S = ctx.S = {
        items, today: r.today, settings: C.normalizeSettings(set), idx: 0, res: items.map(() => null), mode: 'run', stopped: false, answer: '',
        listening: false, heard: '', base: '', error: '', msg: '', dead: false, waiting: C.waitingEntries(all.items || []),
        before: new Map(items.map(i => [i.id, i])), partOuts: [], checkedUpTo: -1,
      };
      Done.outs = []; Done.unchecked = 0; Done.more = false;
      if (!items.length) {
        return html`<div class="wrap rv"><a class="rv-back" href="#/home">${BACK}Home</a><h1>Revision session</h1>
          <div class="rv-empty"><strong>Nothing is due today</strong><span>${S.waiting.length ? plural(S.waiting.length, 'earlier answer') + (S.waiting.length === 1 ? ' is' : ' are') + ' still waiting for the AI check.' : 'Questions come back here after 1, 3 and 7 days. Come back after your next interview.'}</span>
            <div class="row-c">${S.waiting.length ? html`<button type="button" class="btn" data-act="checkwait">Check them now</button>` : ''}<a class="btn" href="#/home">Back to Home</a><a class="btn ghost" href="#/revision">Open the revision list</a></div></div></div>`;
      }
      return html`<div class="wrap rv" data-rv-session></div>`;
    },
    mount(el, ctx) {
      const S = ctx.S;
      if (!S) return;
      if (!S.items.length) {
        // Nothing is due: the only action is the check of answers that wait for an AI (AI-31).
        ctx.offs = [on(el, 'click', '[data-act="checkwait"]', async (e, b) => {
          b.disabled = true;
          try { await checkEntries(S.settings, S.waiting.slice(0, 50)); toast('Checked. Those questions moved on.'); refreshRoute(); }
          catch (err) { b.disabled = false; toast('The check did not work yet. Try again when an AI is ready.'); }
        })];
        return;
      }
      const root = $('[data-rv-session]', el);
      const total = S.items.length, parts = C.partCount(total);
      const offs = ctx.offs = [];
      const partOf = i => Math.floor(i / C.REV_PART);

      // ---- reading the question aloud (no AI; browser voice, VOICE-01)
      let reading = false;
      const readNow = () => {
        if (S.settings.voiceOn === false || !Voice.canSpeak || S.mode !== 'run') return;
        reading = true; syncReading();
        Voice.speak(S.items[S.idx].question, {rate: S.settings.rate, voice: S.settings.voice, onEnd: () => { reading = false; syncReading(); }});
      };
      const syncReading = () => {
        const b = $('[data-act="read"]', root), t = $('[data-reading]', root);
        if (b) b.disabled = reading;
        if (t) t.hidden = !reading;
      };

      // ---- the screen
      function asideHtml(p, from, to) {
        const firstOpen = (() => { for (let i = from; i < to; i++) if (!S.res[i]) return i; return to; })();
        return html`<aside class="rv-aside" aria-labelledby="rv-pt"><h3 id="rv-pt">${parts > 1 ? 'Part ' + (p + 1) + ' · ' : 'Today · '}${plural(to - from, 'question')}</h3>
          <ol class="rv-plist">${S.items.slice(from, to).map((x, k) => {
    const i = from + k, r = S.res[i], cur = S.mode === 'run' && i === S.idx;
    const canGo = S.mode === 'run' && !cur && (!!r || i === firstOpen);
    const res = cur ? 'Now' : r ? (r.st === 'ans' ? '✓ Answered' : 'Skipped') : 'Due';
    return html`<li class="${cur ? 'cur' : r ? '' : 'later'}" ${cur ? raw('aria-current="step"') : ''}><span class="pn">${i + 1}</span>
      ${canGo ? html`<button type="button" class="pgo" data-go="${i}" aria-label="Go to question ${i + 1}: ${x.question}">${x.question}</button>` : html`<span class="rv-pt">${x.question}</span>`}
      <span class="${r || cur ? 'rs' : 'kind'}${r && r.st === 'skip' ? ' skip' : ''}">${res}</span></li>`;
  })}</ol>
          <div class="rv-small">Click a done or skipped question to go back to it. The AI checks all the answers together at the end of each part.</div></aside>`;
      }

      function questionHtml(p, from, to) {
        const it = S.items[S.idx], saved = S.res[S.idx] && S.res[S.idx].st === 'ans';
        const last = S.idx + 1 === to;
        const nextLabel = last ? (parts > 1 ? 'Finish the part' : 'Finish') : 'Next';
        return html`<section class="rv-card" aria-labelledby="rv-q">
          <div class="rv-meta"><span class="kind">${C.sessionKind(it)}</span>
            <span class="rv-stepline">${ticks(Math.min(3, it.step | 0))} ${C.REV_STEP_TEXT[Math.min(2, it.step | 0)]}</span></div>
          <h2 id="rv-q">${it.question}</h2>
          <div class="row-c"><button type="button" class="btn ghost sm" data-act="read" ${Voice.canSpeak ? '' : raw('hidden')}>🔊 Read it again</button><span class="rv-reading" data-reading hidden><span class="rv-dot"></span>Reading the question aloud…</span></div>
          <div class="rv-ask-row">
            <button type="button" class="${cls('rv-mic', {on: S.listening})}" data-act="mic" aria-label="${S.listening ? 'Stop the mic' : 'Start the mic'}" aria-pressed="${S.listening ? 'true' : 'false'}" ${saved ? raw('disabled') : ''}>${MIC}</button>
            <div class="rv-ans"><label for="rv-ans">${S.listening ? 'Listening… you can also type' : saved ? 'Your answer · saved' : S.answer ? 'Your answer · press the mic to go on speaking' : 'Your answer'}</label>
              <textarea id="rv-ans" data-ans placeholder="Press the mic and answer out loud, or type here" ${saved ? raw('readonly') : ''}>${S.answer}</textarea></div>
          </div>
          ${S.error ? html`<div class="rv-err" role="alert">${S.error}</div>` : ''}
          <div class="rv-card-foot"><span class="rv-sub">${saved ? 'This answer is saved, so it cannot change. ' : ''}Nothing is checked yet. The AI checks all the answers at the end.</span>
            <div class="row-c"><button type="button" class="btn ghost" data-act="prev" ${S.idx <= from || S.listening ? raw('disabled') : ''}>← Previous</button>
              <button type="button" class="btn ghost" data-act="skip" ${saved ? raw('disabled') : ''}>Skip</button>
              <button type="button" class="btn" data-act="next" data-next ${(!saved && !S.answer.trim()) || S.listening || S.busy ? raw('disabled') : ''}>${nextLabel}</button></div></div>
        </section>`;
      }

      function endHtml(p, from, to) {
        const outs = S.partOuts[p] || [];
        const part = S.res.slice(from, to).filter(Boolean);
        const nAns = part.filter(r => r.st === 'ans').length, nSkip = part.filter(r => r.st === 'skip').length;
        const lastPart = to === total;
        const left = total - S.res.filter(Boolean).length;
        const unchecked = S.unchecked;
        const title = unchecked ? 'Your answers are saved' : S.stopped ? 'Your answers so far are checked' : lastPart ? (nSkip ? nAns + ' of ' + (to - from) + ' questions answered' : 'All ' + total + ' due questions done') : 'Part ' + (p + 1) + ' is checked';
        const lead = unchecked ? S.msg : S.stopped ? 'The questions you did not reach stay due today. Continue now or later from Home.'
          : lastPart ? (nSkip ? 'Skipped questions stay due today: start the session again from Home to answer them. ' : 'Nothing is due any more today. ') + 'The AI checked your answers together.' : 'The AI checked this part. ' + plural(left, 'question') + ' to go.';
        const canMore = !unchecked && (S.stopped ? left > 0 : !lastPart);
        return html`<section class="rv-card" aria-labelledby="rv-dn"><span class="kind">${unchecked ? 'Saved, not checked yet' : S.stopped ? 'Stopped for now' : parts > 1 ? 'Part ' + (p + 1) + ' of ' + parts + ' done' : 'Session done'}</span>
          <h2 id="rv-dn">${title}</h2><div class="rv-endlead">${lead}</div>
          <div class="rv-tally"><div><b>${nAns}</b><span>questions answered</span></div><div><b>${nSkip}</b><span>skipped, still due</span></div>${outs.length ? html`<div><b>${outs.filter(o => o.kind !== 'back').length}</b><span>moved forward</span></div>` : ''}</div>
          <div class="row-c rv-endrow">
            ${unchecked ? html`<button type="button" class="btn big" data-act="recheck">Check them now</button>` : html`<a class="btn big" href="#/revision/results">See the results</a>`}
            ${canMore ? html`<button type="button" class="btn ghost" data-act="more">${S.stopped ? 'Continue the session' : 'Continue to part ' + (p + 2) + ' · ' + plural(left, 'question')}</button>` : ''}
            <a class="btn ghost" href="#/home">Back to Home</a></div></section>`;
      }

      function checkingHtml() {
        return html`<section class="rv-card" aria-labelledby="rv-ck" role="status"><span class="kind">Checking</span>
          <h2 id="rv-ck">Checking your answers…</h2><div class="rv-endlead">One small AI call checks all your answers together${parts > 1 ? ', ' + C.REV_PART + ' at a time' : ''}.</div>
          <div class="bar"><span></span></div></section>`;
      }

      function paint() {
        const p = S.mode === 'run' ? partOf(S.idx) : S.cur;
        const [from, to] = C.partRange(total, p);
        const doneIn = S.res.slice(from, to).filter(Boolean).length;
        const where = S.mode === 'run' ? (parts > 1 ? 'Part ' + (p + 1) + ' of ' + parts + ' · ' : '') + 'Question ' + (S.idx - from + 1) + ' of ' + (to - from) : S.stopped ? 'Stopped for now' : (parts > 1 ? 'Part ' + (p + 1) + ' of ' + parts + ' · ' : '') + 'Done';
        setHtml(root, html`<div class="rv-top">${backLink('#/home', 'Home')}<a class="rv-back" href="#/revision">Open the revision list →</a></div>
          <div class="rv-head"><div class="stack"><h1>Revision session</h1><div class="rv-lead">${where}</div></div>
            ${S.mode === 'run' ? html`<div class="row-c"><span class="rv-sub">Your answers are saved</span><button type="button" class="btn ghost" data-act="stop">Stop for now</button></div>` : ''}</div>
          ${S.waiting.length && S.mode === 'run' && S.idx === 0 && !S.res.some(Boolean) ? html`<div class="rv-note" role="status">${plural(S.waiting.length, 'earlier answer')} ${S.waiting.length === 1 ? 'is' : 'are'} still waiting for the AI check. <button type="button" class="btn sm" data-act="checkwait">Check them now</button></div>` : ''}
          <div class="rv-prog" role="img" aria-label="${doneIn} of ${to - from} done in this part">${S.items.slice(from, to).map((x, k) => html`<span class="${S.res[from + k] ? 'dn' : (S.mode === 'run' && from + k === S.idx ? 'now' : '')}"></span>`)}</div>
          <div class="rv-cols">${S.mode === 'run' ? questionHtml(p, from, to) : S.mode === 'check' ? checkingHtml() : endHtml(p, from, to)}${asideHtml(p, from, to)}</div>`);
        if (S.mode === 'run') syncReading();
      }

      // ---- moves
      const stopMic = () => { if (Voice.mic.on) Voice.mic.stop(); S.listening = false; };
      function enter(i) {
        stopMic(); Voice.cancel(); reading = false;
        S.idx = i; S.error = '';
        const r = S.res[i];
        S.answer = r && r.st === 'ans' ? r.answer : '';
        paint(); readNow();
      }
      async function saveAnswer() {
        const text = S.answer.trim(), it = S.items[S.idx];
        if (S.res[S.idx] && S.res[S.idx].st === 'ans') return true;
        S.busy = true;
        try {
          const upd = await api.post('/api/revision/' + encodeURIComponent(it.id) + '/attempts', {where: 'session', answer: text, result: null});
          const a = (upd.attempts || [])[(upd.attempts || []).length - 1];
          S.res[S.idx] = {st: 'ans', answer: text, attempt: a ? a.n : 0};
          return true;
        } catch (err) {
          S.error = (err && err.message) || 'Could not save your answer. Try again.';
          return false;
        } finally { S.busy = false; }
      }
      const advance = () => {
        const [, to] = C.partRange(total, partOf(S.idx));
        if (S.idx + 1 < to) enter(S.idx + 1); else finishPart();
      };
      async function next() {
        stopMic();
        if (!await saveAnswer()) { paint(); return; }
        advance();
      }
      function skip() {
        stopMic();
        if (!S.res[S.idx]) S.res[S.idx] = {st: 'skip'};
        advance();
      }

      // ---- the check of a part: one AI call, then POST /api/revision/results
      async function finishPart() {
        stopMic(); Voice.cancel();
        const p = partOf(S.idx);
        S.cur = p;
        const [from, to] = C.partRange(total, p);
        const entries = [];
        for (let i = from; i < to; i++) {
          const r = S.res[i];
          if (r && r.st === 'ans' && !r.checked) entries.push({n: entries.length + 1, i, item: S.items[i].id, attempt: r.attempt, question: S.items[i].question, keyPoints: S.items[i].keyPoints, story: !!S.items[i].story, answer: r.answer});
        }
        S.unchecked = false; S.msg = '';
        if (!entries.length) { S.mode = 'end'; S.partOuts[p] = S.partOuts[p] || []; paint(); return; }
        S.mode = 'check'; paint();
        try {
          const updated = await checkEntries(S.settings, entries);
          if (S.dead) return;
          const outs = [];
          for (const e of entries) {
            const after = updated.find(u => u.id === e.item);
            if (!after) continue;
            S.res[e.i].checked = true;
            outs.push(C.revOutcome(S.before.get(e.item), after, e.attempt));
          }
          S.partOuts[p] = (S.partOuts[p] || []).concat(outs);
          Done.outs = Done.outs.concat(outs);
        } catch (err) {
          if (S.dead) return;
          S.unchecked = true;
          const w = err && err.code === 'all_failed' ? C.waitLines(C.failureKind(err, Date.now()), err, '', Date.now()) : null;
          S.msg = (w ? w.title + ' ' : ((err && err.message) || 'The check did not work.') + ' ') + 'Your answers are saved. They are checked as soon as an AI is back; until then these questions keep their step and date.';
          Done.unchecked += entries.length;
        }
        S.mode = 'end'; paint();
      }
      // The answers of earlier sessions that never got their check (AI-31).
      async function checkWaiting() {
        const entries = S.waiting.slice();
        if (!entries.length) return;
        S.msg = ''; toast('Checking ' + plural(entries.length, 'earlier answer') + '…');
        try {
          await checkEntries(S.settings, entries.slice(0, 50));
          S.waiting = [];
          toast('Checked. Those questions moved on.');
        } catch (err) { toast('The check did not work yet. Try again when an AI is ready.'); }
        if (!S.dead) paint();
      }
      function stop() {
        stopMic(); Voice.cancel();
        S.stopped = true;
        finishPart();
      }
      function more() {
        S.stopped = false; S.mode = 'run';
        // After a stop: the first question not reached. After a part: the first one of the next part.
        const i = S.res.findIndex(r => !r);
        enter(i < 0 ? total - 1 : i);
      }

      // ---- the mic (VOICE-05: en-IN; the first time one notice, PRIV-05)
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
        if (S.listening) { stopMic(); paint(); return; }
        if (!Voice.mic.supported) { toast('Voice answers need Google Chrome. Type your answer instead.'); return; }
        if (!await micNotice()) return;
        Voice.cancel(); reading = false;
        S.base = S.answer; S.heard = ''; S.error = ''; S.listening = true; paint();
        Voice.mic.start({
          onHeard: (fin, interim) => {
            if (fin) S.heard = C.micJoin(S.heard, fin);
            S.answer = C.micJoin(S.base, C.micJoin(S.heard, interim || ''));
            const t = $('[data-ans]', root); if (t) t.value = S.answer;
            const n = $('[data-next]', root); if (n) n.disabled = S.listening || !S.answer.trim();
          },
          onError: code => {
            if (S.dead || !S.listening) return;
            S.listening = false;
            S.error = code === 'not-allowed' || code === 'service-not-allowed' ? 'The mic is blocked. Allow the microphone for this app in Chrome, or type your answer.'
              : code === 'network' ? 'Voice needs the internet. Type your answer until it is back.' : 'The mic stopped. Press it again, or type.';
            paint();
          },
        });
      }

      // ---- events
      offs.push(on(root, 'click', '[data-act]', (e, b) => {
        const a = b.dataset.act;
        if (a === 'next') next();
        else if (a === 'skip') skip();
        else if (a === 'prev') { const [from] = C.partRange(total, partOf(S.idx)); if (S.idx > from) enter(S.idx - 1); }
        else if (a === 'read') readNow();
        else if (a === 'mic') toggleMic();
        else if (a === 'stop') stop();
        else if (a === 'more') more();
        else if (a === 'recheck') finishPart();
        else if (a === 'checkwait') checkWaiting();
      }));
      offs.push(on(root, 'click', '[data-go]', (e, b) => { if (S.mode === 'run') enter(Number(b.dataset.go)); }));
      offs.push(on(root, 'input', '[data-ans]', (e, t) => {
        S.answer = t.value;
        if (S.listening) stopMic();
        const n = $('[data-next]', root); if (n) n.disabled = !S.answer.trim();
      }));
      offs.push(Voice.subscribe(() => { if (reading && !Voice.speaking) { reading = false; syncReading(); } }));
      ctx.onLeave = () => { stopMic(); Voice.cancel(); };
      paint(); readNow();
    },
    unmount(el, ctx) {
      if (ctx.S) ctx.S.dead = true;
      if (ctx.offs) for (const f of ctx.offs) f();
      if (ctx.onLeave) ctx.onLeave();
    },
  });

  // ================================================================ the results

  screen({
    path: '/revision/results', tab: 'home', title: 'Revision checked',
    render(ctx) {
      const outs = C.resultOrder(Done.outs);
      if (!outs.length) return {redirect: Done.unchecked ? '#/home' : '#/revision'};
      const S = ctx.S = {outs};
      const t = C.resultTally(outs);
      const LIMIT = 5;
      const shown = Done.more ? outs : outs.slice(0, LIMIT);
      const story = outs.some(o => o.story);
      const nextOf = o => o.kind === 'learned' ? html`<span class="chip accent">Learned ✓</span>` : o.kind === 'back' ? html`<span class="rv-bad">Back to tomorrow</span>` : html`<span class="rv-sub">Next: ${C.keyText(o.next)}</span>`;
      return html`<div class="wrap rv" data-rv-res>
        ${backLink('#/home', 'Home')}
        <div class="rv-head"><div class="stack"><h1>Revision checked</h1><div class="rv-lead">The AI checked your ${plural(outs.length, 'answer')} together${story ? ', and the stories on their parts too' : ''}. ${Done.unchecked ? plural(Done.unchecked, 'answer') + (Done.unchecked === 1 ? ' waits' : ' wait') + ' for an AI and keeps its date.' : ''}</div></div>
          <a class="btn big" href="#/home">Back to Home</a></div>
        <div class="rv-tiles"><div class="rv-tile accent"><b>${t.learned}</b><span>Learned ✓</span></div><div class="rv-tile"><b>${t.forward}</b><span>Moved forward</span></div><div class="rv-tile"><b>${t.back}</b><span>Back to tomorrow</span></div></div>
        <section class="rv-box" aria-label="Results">
          <div class="rv-rhead" aria-hidden="true"><span>Kind</span><span>Item</span><span>Score</span><span>Steps</span><span>Now</span></div>
          ${shown.map(o => html`<div class="rv-res"><div class="rv-rrow"><span class="kind">${o.story ? 'Story' : 'Question'}</span><strong>${o.question}</strong><span class="chip">${o.score}/5</span>
              <span class="rv-steps">${ticks(o.from)}<span aria-hidden="true">→</span>${ticks(o.to)}</span>${nextOf(o)}</div>
            ${o.kind === 'back' || o.story && o.parts.length ? html`<div class="rv-detail">
              <div class="rv-dcol">${o.story ? html`<span class="kind">Parts of your story</span><ul class="rv-parts">${C.STORY_PARTS.map(p => o.parts.includes(p) ? html`<li><span aria-hidden="true">✓</span><span class="vh">Told:</span>${C.PART_NAME[p]}</li>` : html`<li class="no"><span aria-hidden="true">✕</span><span class="vh">Missing:</span>${C.PART_NAME[p]}</li>`)}</ul>` : html`<span class="kind">You said</span><span>“${o.answer}”</span>`}
                ${o.missing ? html`<span class="rv-bad">Missing: ${o.missing}</span>` : ''}</div>
              <div class="rv-dcol"><span class="kind">Key points</span>${o.keyPoints.length ? html`<ul class="rv-pts">${o.keyPoints.map(k => html`<li>${k}</li>`)}</ul>` : html`<span class="rv-sub">No key points were saved.</span>`}</div></div>` : ''}</div>`)}
          ${outs.length > LIMIT && !Done.more ? html`<div class="rv-foot"><button type="button" class="rv-more" data-act="more">Show the other ${outs.length - LIMIT}</button></div>` : ''}
        </section></div>`;
    },
    mount(el, ctx) {
      if (!ctx.S) return;
      // "Show the other N" opens the rest: the screen is drawn again with every row.
      ctx.off = on(el, 'click', '[data-act="more"]', () => { Done.more = true; refreshRoute(); });
    },
    unmount(el, ctx) { if (ctx.off) ctx.off(); },
  });
}
