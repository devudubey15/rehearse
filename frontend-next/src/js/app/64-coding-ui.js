// The coding round's screen parts (F21): the problem (CODE-01), the simple Java editor (CODE-04), Run and Submit
// with their results (CODE-05, CODE-10, CODE-13). The round itself (problems, code, runs, saving) is in Live
// (62-live.js); this file only shows it. The interview screen puts the two panes in its layout and mounts them.

const cdUi = {sel: 0};   // the sample test shown in the results

const cdParas = text => String(text || '').split(/\n{2,}/).map(x => x.trim()).filter(Boolean);

/** The problem on screen, for the whole round (CODE-01). */
function cdProblemHtml(L) {
  const sq = Live.sqlNow();
  if (sq) return sqProblemHtml(L, sq);
  if (C.isDesignRound(L.iv.settings)) return sdProblemHtml(L);
  const now = Live.codingNow();
  if (now && now.hands) return hoProblemHtml(L, now);
  if (!now) {
    return html`<div class="cd-prob"><p class="soft">${L.iv.plan ? 'No coding problem was available, so this round has questions only. The interviewer asks them aloud.' : 'The problem shows here when the interview starts.'}</p></div>`;
  }
  const p = now.problem, n = L.iv.plan.problems.length;
  return html`<div class="cd-prob" tabindex="0" aria-label="The problem">
    <div class="cd-meta">Problem ${now.index + 1} of ${n} · ${C.DIFF_LABEL[p.difficulty] || p.difficulty}${(p.topics || []).length ? ' · ' + p.topics.join(', ') : ''}</div>
    <h1 class="cd-title">${p.title}</h1>
    <div class="cd-stmt">${cdParas(p.statement).map(x => html`<p>${x}</p>`)}</div>
    ${(p.examples || []).slice(0, 2).map((e, i) => html`<div class="cd-ex"><div class="cd-exh">Example ${i + 1}</div>
      <div class="mono cd-pre">Input:\n${String(e.input || '').trimEnd()}\nOutput:\n${String(e.output || '').trimEnd()}</div>${e.explain ? html`<p class="small soft">${e.explain}</p>` : ''}</div>`)}
    ${(p.constraints || []).length ? html`<p class="cd-line"><strong>Constraints:</strong> ${p.constraints.join(' · ')}</p>` : ''}
    ${p.inputFormat ? html`<p class="cd-line"><strong>Input:</strong> ${p.inputFormat}</p>` : ''}
    ${p.outputFormat ? html`<p class="cd-line"><strong>Output:</strong> ${p.outputFormat}</p>` : ''}
  </div>`;
}

/** Run and Submit can be pressed: a problem is on screen, a sandbox is there, and the interview is going. */
function cdCanRun(L) {
  const st = L.runStatus, sq = !!Live.sqlNow(), now = Live.codingNow();
  if (now && now.hands && !now.problem.runnable) return false;
  return (!!now || sq) && !L.running && !(st && (sq ? st.sql === false : !st.sandbox)) && ['answer', 'wait', 'stream', 'failed'].includes(L.phase);
}

/** The line above the editor: round, problem, time (CODE-09), sandbox. */
function cdBarHtml(L) {
  const sq = Live.sqlNow();
  if (sq) return sqBarHtml(L, sq);
  if (C.isDesignRound(L.iv.settings)) return sdBarHtml(L);
  const now = Live.codingNow(), st = L.runStatus, open = !!document.querySelector('.iv.show-tr');
  if (now && now.hands) return hoBarHtml(L, now);
  return html`<div class="cd-barl"><strong>Coding round</strong>${now ? html`<span class="soft"> · Problem ${now.index + 1} of ${L.iv.plan.problems.length} · ${C.DIFF_LABEL[now.problem.difficulty] || ''}</span>` : ''}<span class="soft"> · with ${(L.iv.plan && L.iv.plan.interviewer && L.iv.plan.interviewer.name) || 'the interviewer'}</span></div>
    <div class="cd-barr"><span class="${cls('pill soft-pill', {off: st && !st.sandbox})}" data-r="cd-sandbox">${!st ? 'Checking the sandbox…' : st.sandbox ? 'Sandbox on' : 'Sandbox off'}</span>
    <button type="button" class="btn ghost sm" data-act="tr-toggle" aria-pressed="${open}">${open ? 'Hide transcript' : 'Show transcript'}</button></div>`;
}

function cdSandboxOffHtml(st) {
  return html`<div class="banner cd-off"><strong>Run and Submit are off.</strong>
    <span>${String(st.reason || 'Code cannot run on this computer').replace(/\.?$/, '.')} The interviewer reads your code and asks about it.${st.install ? html` To run code, install it with: <code>${st.install}</code>` : ''}</span></div>`;
}

function cdTestHtml(t, i) {
  const ok = t.status === 'pass';
  return html`<div class="cd-grid mono">
    <div><div class="cd-k">Input</div><pre>${t.input || '(empty)'}</pre></div>
    <div><div class="cd-k">Expected</div><pre>${t.expected}</pre></div>
    <div><div class="cd-k">Your output</div><pre class="${ok ? '' : 'bad'}">${t.error ? t.error + (t.line ? ' (line ' + t.line + ')' : '') : t.output || '(nothing printed)'}</pre></div>
    <div><div class="cd-k">Time</div><pre>${t.ms} ms</pre></div></div>`;
}

/** What the last Run or Submit says (CODE-05). Hidden tests: how many passed, and the input of the first failure. */
function cdResultsHtml(L) {
  if (Live.sqlNow()) return sqResultsHtml(L);
  if (C.isDesignRound(L.iv.settings)) return html``;
  const st = L.runStatus, now = Live.codingNow();
  if (!now) return html``;
  if (now.hands && !now.problem.runnable) return html`<p class="small soft cd-hint">${now.problem.language === 'text' ? 'Write your answer in the editor. Nothing runs here. The interviewer reads it.' : 'Run and Submit are off for this task. The interviewer reads your code.'}</p>`;
  if (st && !st.sandbox) return cdSandboxOffHtml(st);
  if (L.running) return html`<div class="cd-run" role="status"><span class="ring" aria-hidden="true"></span><span>${L.running === 'submit' ? 'Submitting: compiling, running every test and measuring the speed…' : 'Running on the sample tests…'}</span></div>`;
  const it = Live.codingItem(), r = it && it.last;
  const err = L.runErr ? html`<div class="banner bad" role="alert"><strong>The code did not run.</strong><span>${L.runErr}</span></div>` : '';
  if (!r) return html`${err}<p class="small soft cd-hint">Run tries your code on the sample tests. Submit also runs the hidden tests and estimates how the time grows. The interviewer sees your code and your last result.</p>`;
  const when = r.mode === 'submit' ? 'Submit' : 'Run';
  if (!r.compile.ok) {
    return html`${err}<div class="banner bad" role="alert"><strong>${when}: the code did not compile.</strong>
      <ul class="cd-errs mono">${r.compile.errors.map(e => html`<li>${e.line ? 'Line ' + e.line + ': ' : ''}${e.message}</li>`)}</ul></div>`;
  }
  const sel = Math.min(cdUi.sel, Math.max(0, r.tests.length - 1)), t = r.tests[sel];
  const passedAll = r.sample[0] === r.sample[1];
  return html`${err}<div class="cd-tests" role="tablist" aria-label="Sample test results">${r.tests.map((x, i) =>
      html`<button type="button" role="tab" data-act="cd-test" data-i="${i}" aria-selected="${i === sel}" class="${cls('btn ghost sm cd-tab', {on: i === sel, fail: x.status !== 'pass'})}">${x.status === 'pass' ? '✓' : '✕'} Test ${i + 1}</button>`)}</div>
    ${t ? html`<div class="cd-status ${t.status === 'pass' ? '' : 'bad'}">${C.statusWord[t.status] || t.status}</div>${cdTestHtml(t, sel)}` : ''}
    <p class="small ${passedAll ? 'soft' : ''}">${when}: ${r.sample[0]} of ${r.sample[1]} sample tests passed${r.mode === 'submit' ? html` · <strong>${r.hidden[0]} of ${r.hidden[1]}</strong> hidden tests passed` : html` · Submit also runs the hidden tests and measures the complexity`}</p>
    ${r.mode === 'submit' && r.firstHidden ? html`<div class="cd-hid"><strong>A hidden test failed (${C.statusWord[r.firstHidden.status] || r.firstHidden.status}).</strong> Its input:<pre class="mono">${r.firstHidden.input || '(empty)'}</pre>${r.firstHidden.error ? html`<span class="small">${r.firstHidden.error}</span>` : ''}</div>` : ''}
    ${r.mode === 'submit' ? cdComplexityHtml(r.complexity) : ''}`;
}

/** The measured complexity, always called an estimate (CODE-13). */
function cdComplexityHtml(k) {
  if (!k) return html`<p class="small soft">The complexity was not measured for this submit.</p>`;
  if (k.error && !k.estimate) return html`<p class="small soft">Complexity: not measured (${k.error}).</p>`;
  return html`<div class="cd-cx"><span><strong>Measured: ${k.estimate || 'unknown'}</strong> <span class="soft">(an estimate: Java's warm-up and this computer's speed change the times)</span></span>
    ${(k.points || []).length ? html`<span class="small soft mono">${k.points.map(p => 'n = ' + p.n + ': ' + p.ms + ' ms').join(' · ')}</span>` : ''}</div>`;
}

/** The editor pane's skeleton (CODE-04): toolbar, line numbers, the text, the results. Painted once; the parts are repainted. */
function cdEditorHtml() {
  return html`<div class="cd-tool"><span class="mono soft" data-r="cd-file">Main.java · Java 17</span><span class="sd-hint">Java-like outline · not run, no tests · saved with the interview</span>
      <span class="cd-toolr"><button type="button" class="btn ghost" data-act="cd-run" title="Run on the sample tests · Ctrl+Enter">Run</button><button type="button" class="btn" data-act="cd-submit" title="Run all the tests and measure the speed">Submit</button></span></div>
    <div class="cd-code"><pre class="cd-gut mono" aria-hidden="true">1</pre>
      <textarea class="cd-ta mono" id="cd-ta" spellcheck="false" autocomplete="off" autocapitalize="off" wrap="off" aria-label="Java code" aria-describedby="cd-keys"></textarea></div>
    <div class="sr-only" id="cd-keys">Tab indents. Press Escape, then Tab, to move out of the editor. Ctrl+Enter runs the code.</div>
    <div class="cd-res" data-r="cd-res" aria-live="polite"></div>
    <div class="sd-foot">The interviewer reads these notes on every turn and asks why: why this class, why inheritance and not composition, which pattern and why.</div>`;
}

/** Mounts the problem, the bar and the editor inside `el` (the interview screen). Returns a destroy function. */
function mountCodingPane(el) {
  const R = n => $('[data-r="' + n + '"]', el);
  const ta = $('#cd-ta', el), gut = $('.cd-gut', el);
  const offs = [];
  let freeTab = false, shown = {};

  function gutter() {
    const n = C.lineCount(ta.value);
    if (gut.dataset.n !== String(n)) { gut.dataset.n = String(n); gut.textContent = Array.from({length: n}, (_, i) => i + 1).join('\n'); }
    gut.scrollTop = ta.scrollTop;
  }
  /** Writes a key rule's result into the text; the caret case goes through the browser so Undo still works. */
  function apply(r, start, end) {
    const ins = r.value.slice(start, r.end);
    if (start === end && r.value.length - ta.value.length === ins.length && document.execCommand && document.execCommand('insertText', false, ins)) return;
    ta.value = r.value; ta.setSelectionRange(r.start, r.end);
    ta.dispatchEvent(new Event('input', {bubbles: true}));
  }
  function paint(what) {
    const L = Live.L;
    if (!L) return;
    const sq = Live.sqlNow(), sd = C.isDesignRound(L.iv.settings), dn = sd ? Live.designNow() : null, now = sq || (sd ? dn : Live.codingNow());
    const key = (sq ? 'sql:' : sd ? 'sd:' : '') + (sd ? (dn ? dn.index + ':' + (L.iv.state.designStep || 1) : '-') : now ? now.problem.id + ':' + now.index : '-') + '|' + !!L.iv.plan;
    if (shown.key !== key) { shown.key = key; setHtml(R('cd-problem'), cdProblemHtml(L)); }
    const barKey = key + '|' + (L.runStatus ? L.runStatus.sandbox : '?') + '|' + (L.iv.state.designStep || 1);
    if (shown.bar !== barKey) { shown.bar = barKey; setHtml(R('cd-bar'), cdBarHtml(L)); const t = $('[data-act="tr-toggle"]', el); if (t) t.setAttribute('aria-pressed', String($('.iv', el).classList.contains('show-tr'))); }
    if (what !== 'tick') setHtml(R('cd-res'), cdResultsHtml(L));
    const forKey = sq ? 'sql:' + L.sqlFor : sd ? 'sd' : L.codeFor;
    if (forKey !== shown.codeFor) { shown.codeFor = forKey; ta.value = (sq ? L.query : sd ? L.designNotes : L.code) || ''; gutter(); const f = R('cd-file'); if (f) f.textContent = sq ? 'query.sql · MySQL syntax' : sd ? 'Design notes' : now && now.hands && now.problem.language === 'text' ? 'Answer · not run' : 'Main.java · Java 17'; ta.setAttribute('aria-label', sq ? 'SQL query' : sd ? 'Design notes' : 'Java code'); }
    if (sd && document.activeElement !== ta && ta.value !== L.designNotes) { ta.value = L.designNotes; gutter(); }   // after a reload, or a new heading
    const can = cdCanRun(L), editable = (sd ? !!L.iv.plan : !!now) && !['planning', 'loading', 'break', 'reporting', 'done'].includes(L.phase);
    $('.cd-toolr', el).hidden = !!(now && now.hands && !now.problem.runnable);   // a written task has nothing to run
    $('[data-act="cd-run"]', el).disabled = !can;
    $('[data-act="cd-submit"]', el).disabled = !can;
    ta.readOnly = !editable;
    ta.placeholder = sd ? 'Write the components, classes, APIs, tables and flows here.' : now ? '' : L.iv.plan ? 'There is no problem to solve in this round.' : 'The editor opens with the first problem.';
  }
  function run(mode) { const L = Live.L; if (L && cdCanRun(L)) { cdUi.sel = 0; if (Live.sqlNow()) Live.runSql(mode); else Live.runCode(mode); } }

  offs.push(on(el, 'click', '[data-act="cd-run"]', () => run('run')));
  offs.push(on(el, 'click', '[data-act="cd-submit"]', () => run('submit')));
  offs.push(on(el, 'click', '[data-act="cd-test"]', (e, b) => { cdUi.sel = Number(b.dataset.i) || 0; setHtml(R('cd-res'), cdResultsHtml(Live.L)); }));
  offs.push(on(el, 'click', '[data-act="tr-toggle"]', (e, b) => {
    const iv = $('.iv', el), open = iv.classList.toggle('show-tr');
    b.setAttribute('aria-pressed', String(open));
    b.textContent = open ? 'Hide transcript' : 'Show transcript';
  }));
  ta.addEventListener('input', () => { if (Live.sqlNow()) Live.setQuery(ta.value); else if (C.isDesignRound(Live.L.iv.settings)) Live.setDesignNotes(ta.value); else Live.setCode(ta.value); gutter(); });
  ta.addEventListener('scroll', () => { gut.scrollTop = ta.scrollTop; });
  ta.addEventListener('keydown', e => {
    if (e.isComposing) return;
    if (e.key === 'Escape') { freeTab = true; return; }
    if (e.key === 'Tab' && freeTab) { freeTab = false; return; }
    freeTab = false;
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); run('run'); return; }
    if ((e.key !== 'Tab' && e.key !== 'Enter') || e.altKey || e.ctrlKey || e.metaKey || (e.key === 'Enter' && e.shiftKey)) return;
    const s = ta.selectionStart, en = ta.selectionEnd, r = C.editorKey(ta.value, s, en, e.key, e.shiftKey);
    if (r) { e.preventDefault(); apply(r, s, en); }
  });
  offs.push(Live.subscribe(what => { if (what === 'drop') return; paint(what); }));
  paint('all');
  gutter();
  return {paint, destroy() { for (const f of offs) f(); Live.flushCode(); }};
}
