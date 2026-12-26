// Reports (board Scorecard, HIST-01..05, SCORE-07, SCORE-14, SCORE-15, SCORE-17, SCORE-18, SCORE-25): the list of past
// interviews at the left and one scorecard at the right. Top first: Since last time, score and verdict, Top 3, the
// Mistakes strip and the revision picks (today only); everything else is a closed section that opens on click.
// #/reports shows the newest scorecard; #/reports/<id> shows that one.
import * as C from '../../logic.js';
import {$, setHtml, on, html, href} from '../../shared/util.js';
import {api, deleteWithUndo} from '../../shared/api.js';
import {toast, confirmWindow} from '../../shared/ui.js';
import {screen, navigate} from '../../shared/router.js';
import {HomeWindows} from '../home/home-windows.js';
import {AI} from '../ai/ai.js';
import {plural, listHtml, mainHtml} from './reports.view.js';

/** Reads everything one scorecard screen needs. id: a scorecard id or null for the newest. */
async function load(id) {
  const list = ((await api.get('/api/scorecards')) || {}).scorecards || [];
  const pick = id || (list[0] && list[0].id);
  return {list, id: pick};
}

async function render(ctx) {
  const {list, id} = await load(ctx.params.id);
  if (!list.length) {
    return html`<div class="wrap"><h1>Reports</h1><div class="empty"><strong>No interviews yet</strong><span>Your scorecards will be listed here, newest first.</span>
        <a class="btn" href="#/prepare">Go to Prepare</a></div></div>`;
  }
  await AI.load().catch(() => null);
  const now = Date.now();
  const rows = list.map(sm => C.listRow(sm, now));
  let sc = null;
  try { sc = await api.get('/api/scorecards/' + encodeURIComponent(id)); } catch (e) { if (!e.gone) throw e; }
  if (!sc) {
    return html`<div class="wrap scr"><div class="scr-cols">${listHtml(rows, '')}<main class="scr-body"><div class="empty"><strong>This scorecard is not here any more</strong>
        <span>It may have been deleted.</span><a class="btn" href="#/reports">Show the newest</a></div></main></div></div>`;
  }
  const hr = C.hasHrPart(sc.settings || {});
  const today = C.isToday(sc, now);
  const [items, issues, patterns] = await Promise.all([
    api.get('/api/revision').then(r => (r && r.items) || []).catch(() => []),
    loadIssues(sc),
    loadPatterns(),
  ]);
  const aiNames = Object.fromEntries((sc.ai || []).map(a => [a.provider, AI.nameOf(a.provider)]).filter(x => x[1]));
  ctx.S = {rows, sc, hr, aiNames, fix: sc.fix || null, items, issues, revIds: new Set(items.filter(i => i.status !== 'removed').map(i => i.id)),
    patterns, engView: null,
    open: {}, qOpen: {}, qMore: {}, weakOnly: false, allCorr: false, told: 0, code: {}, rc: {}, pick: {}, doneOpen: false, pkMsg: '', pkBusy: false, msg: '', picks: [], weakTopics: []};
  refreshDerived(ctx.S);
  for (const p of ctx.S.picks) if (!p.inList && p.recommended) ctx.S.pick[p.n] = true;
  return html`<div class="wrap scr"><div class="scr-cols">${listHtml(rows, sc.id)}<main class="scr-body" data-main></main></div></div>`;
}

/** The possible mistakes saved for this scorecard's notes (SCORE-14): [{noteId, id, correct, status}]. */
async function loadIssues(sc) {
  if (!C.questionsOfScorecard(sc).some(q => q.notesIssue)) return [];
  try {
    const list = await api.get('/api/notes');
    const notes = Array.isArray(list) ? list : (list && list.notes) || [];
    const out = [];
    for (const n of notes) {
      const d = await api.find('/api/notes/' + encodeURIComponent(n.id));
      for (const i of (d && d.issues) || []) if (i.scorecard === sc.id) out.push({noteId: n.id, id: i.id, correct: i.correct, status: i.status});
    }
    return out;
  } catch (e) { return []; }
}

/** The user's patterns with their level today (GET /api/english/patterns), or null when they cannot be read. */
const loadPatterns = () => api.get('/api/english/patterns', {query: {status: 'all'}}).then(r => (r && r.patterns) || []).catch(() => null);

function refreshDerived(S) {
  S.engView = C.englishView(S.sc, S.patterns);
  S.picks = C.revisionPicks(S.sc, S.items);
  S.weakTopics = C.weakTopicsOf(S.sc, C.WEAK_MAX);
}

screen({
  path: '/reports', tab: 'reports', title: 'Reports', render,
  mount: mountReports, unmount: unmountReports,
});
screen({
  path: '/reports/:id', tab: 'reports', title: 'Scorecard', render,
  mount: mountReports, unmount: unmountReports,
});

function mountReports(el, ctx) {
  const S = ctx.S;
  if (!S) return;
  const main = $('[data-main]', el);
  const paint = () => { setHtml(main, mainHtml(S)); };
  paint();
  const offs = [];
  const say = (key, text, ms = 5000) => { S[key] = text; paint(); if (text) setTimeout(() => { if (S[key] === text) { S[key] = ''; if (ctx.S === S && main.isConnected) paint(); } }, ms); };
  const reloadItems = async () => {
    const r = await api.get('/api/revision').catch(() => null);
    if (r) { S.items = r.items || []; S.revIds = new Set(S.items.filter(i => i.status !== 'removed').map(i => i.id)); refreshDerived(S); for (const p of S.picks) if (!p.inList && p.recommended && S.pick[p.n] === undefined) S.pick[p.n] = true; }
  };

  offs.push(on(el, 'click', '[data-act]', async (e, b) => {
    const act = b.dataset.act, n = +b.dataset.n;
    if (act === 'sec') { S.open[b.dataset.k] = !S.open[b.dataset.k]; paint(); }
    else if (act === 'goto') {
      const k = b.dataset.k; S.open[k] = true; paint();
      const t = $('#sec-' + k, el);
      if (t) t.scrollIntoView({behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start'});
    }
    else if (act === 'q') { S.qOpen[n] = !S.qOpen[n]; paint(); }
    else if (act === 'qmore') { S.qMore[n] = !S.qMore[n]; paint(); }
    else if (act === 'qf') { S.weakOnly = b.dataset.v === 'weak'; paint(); }
    else if (act === 'allcorr') { S.allCorr = !S.allCorr; paint(); }
    else if (act === 'told') { S.told++; paint(); }
    else if (act === 'patterns') {
      HomeWindows.patterns({onChange: async () => { S.patterns = await loadPatterns(); refreshDerived(S); if (ctx.S === S && main.isConnected) paint(); }});
    }
    else if (act === 'code') { S.code[b.dataset.i] = !S.code[b.dataset.i]; paint(); }
    else if (act === 'done') { S.doneOpen = !S.doneOpen; paint(); }
    else if (act === 'copy') {
      let ok = false;
      try { await navigator.clipboard.writeText(C.scorecardMarkdown(S.sc)); ok = true; } catch (err) { ok = false; }
      say('msg', ok ? 'Copied: the report is ready to paste.' : 'Could not copy here. Select the page text instead.', 4000);
    }
    else if (act === 'delete') {
      const yes = await confirmWindow({title: 'Delete this scorecard?', text: 'It leaves your list and your progress. The questions it added to your revision list stay.', ok: 'Delete', danger: true});
      if (!yes) return;
      try {
        await deleteWithUndo('/api/scorecards/' + encodeURIComponent(S.sc.id), {text: 'Scorecard deleted.', onUndone: () => navigate(href('reports', S.sc.id))});
        navigate('#/reports');
      } catch (err) { toast(err.message || 'Could not delete it.'); }
    }
    else if (act === 'practise') {
      try {
        const saved = C.normalizeSettings(await api.find('/api/settings'));
        const s = Object.assign({}, saved, {type: 'notes', ask: 'weak', weak: {from: 'scorecard', ref: S.sc.id, topics: S.weakTopics}});
        await api.put('/api/settings', s);
        navigate('#/prepare');
      } catch (err) { toast(err.message || 'Could not open Prepare.'); }
    }
    else if (act === 'addpicks') {
      const q = C.questionsOfScorecard(S.sc), chosen = S.picks.filter(p => !p.inList && S.pick[p.n]);
      if (!chosen.length || S.pkBusy) return;
      S.pkBusy = true; paint();
      try {
        const r = await api.post('/api/revision', {scorecard: S.sc.id, items: chosen.map(p => C.revisionBody(S.sc, q.find(x => x.n === p.n)))});
        const k = (r.added || []).length;
        await reloadItems();
        S.pkBusy = false;
        say('pkMsg', k ? 'Added ' + plural(k, 'topic') + ' to your revision list.' : 'Those topics were already in your list.');
      } catch (err) {
        S.pkBusy = false;
        say('pkMsg', err.code === 'not_today' ? 'This list can only be changed on the day of the interview.' : (err.message || 'Could not add them.'), 7000);
      }
    }
    else if (act === 'issue') {
      const [noteId, id] = b.dataset.id.split(':');
      try {
        const r = await api.patch('/api/notes/' + encodeURIComponent(noteId) + '/issues/' + encodeURIComponent(id), {status: b.dataset.v});
        const i = S.issues.find(x => x.id === id); if (i) i.status = (r && r.status) || b.dataset.v;
        paint();
      } catch (err) { toast(err.message || 'Could not save that.'); }
    }
    else if (act === 'recheck') {
      const q = C.questionsOfScorecard(S.sc).find(x => x.n === n);
      if (!q || q.rechecked || S.rc[n]) return;
      S.rc[n] = 'checking'; paint();
      try {
        let out = null;
        let excerpt = '';
        if ((S.sc.settings || {}).type === 'notes' && q.sections && q.sections.length) {
          const r = await api.get('/api/sections', {query: {ids: q.sections.slice(0, 3).join(',')}}).catch(() => null);
          excerpt = r && r.sections ? r.sections.map(x => x.title + '\n' + x.text).join('\n\n') : '';
        }
        const prompt = C.buildRecheckPrompt({s: S.sc.settings || {}, q, answer: C.answerText(S.sc, q), excerpt});
        const res = await AI.run({job: 'report', speed: 'best', prompt, accept: t => !!(out = C.normalizeRecheck(C.parseJSONLoose(t)))});
        const saved = await api.post('/api/scorecards/' + encodeURIComponent(S.sc.id) + '/questions/' + n + '/recheck',
          {score: out.score, reason: out.reason, provider: res.provider, model: res.model || ''});
        const list = S.sc.evaluation.questions, at = list.findIndex(x => x.n === n);
        if (at >= 0 && saved) list[at] = Object.assign({}, list[at], saved);
        delete S.rc[n];
        await reloadItems();
        paint();
      } catch (err) {
        delete S.rc[n]; paint();
        if (err && err.code === 'conflict') { toast('This question was already rechecked.'); return; }
        if (err && err.code === 'all_failed') { const w = C.waitLines(C.failureKind(err, Date.now()), err, '', Date.now()); toast('Recheck did not work. ' + w.title); }
        else toast((err && err.message) || 'Recheck did not work.');
      }
    }
  }));
  offs.push(on(el, 'change', 'input[data-act="pick"]', (e, b) => { S.pick[+b.dataset.n] = b.checked; paint(); }));
  ctx.offs = offs;
}
function unmountReports(el, ctx) { (ctx.offs || []).forEach(f => f()); }
