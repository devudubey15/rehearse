// The SQL query problem's screen parts (F22): the problem with its tables (SQL-02), Run and Submit results as tables
// (SQL-04). It uses the coding round's panes (features/coding/coding.js): the same layout, the same editor. The round itself
// (problems, query, runs, saving) is in Live (features/interview/live.js, section "SQL query problems").
import * as C from '../../logic.js';
import {html, cls} from '../../shared/util.js';
import {Live} from '../interview/live.js';
import {cdUi, cdParas} from '../coding/coding.js';
import {sqSchemaHtml, sqOffHtml, sqResultTable} from './sql.view.js';

/** The problem on screen, for the whole question (SQL-02). */
export function sqProblemHtml(L, now) {
  const p = now.problem, n = (L.iv.plan.sqlProblems || []).length;
  return html`<div class="cd-prob" tabindex="0" aria-label="The query problem">
    <div class="sq-top">
    <div class="cd-meta">Query problem${n > 1 ? ' ' + (L.iv.plan.sqlProblems.indexOf(p) + 1) + ' of ' + n : ''} · ${C.DIFF_LABEL[p.difficulty] || p.difficulty}${(p.topics || []).length ? ' · ' + p.topics.join(', ') : ''}</div>
    <h1 class="cd-title">${p.title}</h1>
    <div class="cd-stmt">${cdParas(p.statement).map(x => html`<p>${x}</p>`)}</div>
    ${p.outputFormat ? html`<p class="cd-line"><strong>Output:</strong> <span class="mono">${p.outputFormat}</span></p>` : ''}
    </div>
    <div class="sq-dock"><div class="sq-tables mono" role="group" aria-label="Tables">${(p.tables || []).map(sqSchemaHtml)}</div>
      <div class="sq-note">Sample rows. The tables stay here for the whole question.</div></div>
  </div>`;
}

/** The bar above the editor: round, topic, sandbox. */
export function sqBarHtml(L, now) {
  const s = L.iv.settings, st = L.runStatus, open = !!document.querySelector('.iv.show-tr');
  const round = C.isNotes(s) ? 'From my notes' : (C.roundOf(s) === 'mixed' ? 'Mixed round' : 'Technical round');
  const off = st && st.sql === false;
  return html`<div class="cd-barl"><strong>${round}</strong><span class="soft"> · SQL query · Topic ${now.index + 1} of ${L.iv.plan.topics.length}: ${now.topic.title} · with ${(L.iv.plan.interviewer && L.iv.plan.interviewer.name) || 'the interviewer'}</span></div>
    <div class="cd-barr"><span class="${cls('pill soft-pill', {off})}" data-r="cd-sandbox">${!st ? 'Checking the sandbox…' : off ? 'Sandbox off' : 'Sandbox on'}</span>
    <button type="button" class="btn ghost sm" data-act="tr-toggle" aria-pressed="${open}">${open ? 'Hide transcript' : 'Show transcript'}</button></div>`;
}

/** The kinds of hidden data the problem checks, for the chips (the data itself is never shown). */
export function sqCovers(L) {
  const now = Live.sqlNow(), full = now && L.tests[now.problem.id];
  const list = full ? (full.datasets || []).filter(d => d.hidden).flatMap(d => d.covers || []) : [];
  return Array.from(new Set(list.length ? list : ['nulls', 'ties', 'duplicates', 'empty']));
}

/** What the last Run or Submit says. */
export function sqResultsHtml(L) {
  const st = L.runStatus, now = Live.sqlNow();
  if (!now) return html``;
  if (st && st.sql === false) return sqOffHtml(st);
  if (L.running) return html`<div class="cd-run" role="status"><span class="ring" aria-hidden="true"></span><span>${L.running === 'submit' ? 'Submitting: running your query on the sample and hidden data…' : 'Running on the sample data…'}</span></div>`;
  const it = Live.sqlItem(), r = it && it.last;
  const err = L.runErr ? html`<div class="banner bad" role="alert"><strong>The query did not run.</strong><span>${L.runErr}</span></div>` : '';
  const covers = sqCovers(L);
  const chips = (run) => html`<div style="display:flex;flex-direction:column;gap:8px"><span class="sq-note">Submit also checks hidden data, each run on a fresh copy:</span>
    <ul class="sq-hid">${covers.map(c => { const sub = run && run.mode === 'submit', failed = sub && run.failedOn.includes(c); return html`<li class="${sub ? (failed ? 'fail' : 'ok') : ''}">${sub ? (failed ? '✕ ' : '✓ ') : ''}${C.coverLabel(c)}</li>`; })}</ul></div>`;
  if (!r) return html`${err}<p class="small soft cd-hint">Run tries your query on the sample data and shows your result next to the expected one. The interviewer sees your query and your last result.</p>${chips(null)}`;
  const samples = r.sets.filter(x => !x.hidden), sel = Math.min(cdUi.sel, Math.max(0, samples.length - 1)), s = samples[sel];
  const when = r.mode === 'submit' ? 'Submit' : 'Run';
  return html`${err}
    ${samples.length > 1 ? html`<div class="cd-tests" role="tablist" aria-label="Sample data sets">${samples.map((x, i) => html`<button type="button" role="tab" data-act="cd-test" data-i="${i}" aria-selected="${i === sel}" class="${cls('btn ghost sm cd-tab', {on: i === sel, fail: x.status !== 'pass'})}">${x.status === 'pass' ? '✓' : '✕'} Data ${i + 1}</button>`)}</div>` : ''}
    ${s ? html`<div class="sq-head"><strong>${when} · sample data</strong><span class="small">${s.status === 'pass' ? html`<strong>Same as expected</strong>` : s.status === 'wrong' ? html`<strong class="bad">${s.differs ? s.differs + (s.differs > 1 ? ' rows differ' : ' row differs') : 'Result differs'}</strong>` : html`<strong class="bad">${s.status === 'time_limit' ? 'Time limit exceeded' : 'Error'}</strong>`}${s.yours ? ' · ' + (s.yours.columns.length ? s.yours.total + ' row' + (s.yours.total === 1 ? '' : 's') : '') : ''}</span></div>
      ${s.error ? html`<pre class="sq-err mono">${s.error}</pre>` : ''}
      <div class="sq-tables mono">${s.yours ? sqResultTable('Your result', s.yours, s.diff) : ''}${sqResultTable('Expected', s.expected, null)}</div>` : ''}
    ${r.mode === 'submit' ? html`<p class="small"><strong>${r.hidden[0]} of ${r.hidden[1]}</strong> hidden data sets passed${r.failedOn.length ? html` · it failed on: <strong>${r.failedOn.map(C.coverLabel).join(', ')}</strong>` : ''}.</p>
      ${r.firstHidden && r.firstHidden.error ? html`<pre class="sq-err mono">${r.firstHidden.error}</pre>` : ''}` : ''}
    ${chips(r)}`;
}
