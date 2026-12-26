// Home (APP-06, DAILY-01): Overall score and Speaking tiles, Revision, Streak with the month calendar, Explain better and
// Topics covered. One screen for a user with scorecards, another (the empty Home) before the first one.
// The windows behind the tiles (Overall score, Speaking, Subjects: F15) and English patterns (F18) are hooks in HOOKS below.
import * as C from '../../logic.js';
import {$, setHtml, on, html} from '../../shared/util.js';
import {api} from '../../shared/api.js';
import {screen, refreshRoute} from '../../shared/router.js';
import {HomeWindows} from './home-windows.js';
import {AI} from '../ai/ai.js';
import {calendarHtml, revisionHtml, pageHtml} from './home.view.js';

// The windows are in features/home/home-windows.js; F18 replaces the last one. `S` is the screen state (S.progress, S.today …).
const HOOKS = {
  'open-score': S => HomeWindows.score(S),
  'open-speaking': S => HomeWindows.speaking(S),
  'open-subjects': (S, root) => HomeWindows.subjects(S, {onChange: () => refreshRoute()}),
  'open-patterns': () => HomeWindows.patterns({onChange: () => refreshRoute()}),
};

/* ---------- data ---------- */

/** Shows another month from the days already read (no new request). */
function showMonth(S, year, month) {
  S.cal = {year, month};
  S.grid = C.monthGrid({year, month, days: S.calDays, entries: S.progress.entries || [], todayKey: S.todayKey});
}

async function mainAiName() {
  try { await AI.load(); const m = AI.main(); return m ? AI.nameOf(m.account || m.id) : ''; } catch (e) { return ''; }
}

screen({
  path: '/home', tab: 'home', title: 'Home',
  async render(ctx) {
    const now = new Date(), todayKey = C.dayKeyOf(now);
    const [progress, summary, dueR, explain, pats] = await Promise.all([
      api.get('/api/progress'),
      api.get('/api/revision/summary'),
      api.get('/api/revision', {query: {view: 'due'}}),
      api.get('/api/explain', {query: {days: 14}}).catch(() => ({days: []})),
      api.get('/api/english/patterns', {query: {status: 'all'}}).catch(() => ({patterns: []})),
    ]);
    const entries = progress.entries || [];
    const S = {
      progress, summary, due: dueR.items || [], todayKey, empty: C.isEmptyHome(progress), info: null,
      nowY: now.getFullYear(), nowM: now.getMonth(), cal: {year: now.getFullYear(), month: now.getMonth()},
      score: C.scoreTile(entries, 'overall'), speak: C.scoreTile(entries, 'english'),
      focus: C.todaysFocus(entries, pats.patterns), last: C.lastPractice(explain.days, todayKey),
      pat: {patterns: (pats.patterns || []).filter(p => p.status === 'active' && p.level === 'pattern').length, fresh: (pats.patterns || []).filter(p => p.status === 'active' && p.level !== 'pattern').length},
      cov: C.topicsCovered(progress), streak: 0, week: [],
    };
    // One read for the last 400 days: the streak, this month and every month the user can browse back to.
    const from = C.dayKeyOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 399));
    const cal = await api.get('/api/calendar', {query: {from, to: todayKey}});
    S.todayKey = cal.today || todayKey; S.calDays = cal.days || {};
    const firstDays = Object.keys(S.calDays).filter(k => C.practisedDay(S.calDays[k])).sort();
    const firstAt = Math.min(entries.length ? entries[0].at : Infinity, firstDays.length ? C.dayStart(firstDays[0]) : Infinity, now.getTime());
    S.minIdx = new Date(firstAt).getFullYear() * 12 + new Date(firstAt).getMonth();
    showMonth(S, S.nowY, S.nowM);
    S.streak = (cal.streak && cal.streak.current) || 0; S.week = (cal.streak && cal.streak.thisWeek) || [];
    if (S.empty) {
      const [res, notes] = await Promise.all([api.find('/api/resume').catch(() => null), api.get('/api/notes').catch(() => ({notes: []}))]);
      S.mainAi = await mainAiName();
      S.steps = [{done: !!S.mainAi}, {done: !!res || (notes.notes || []).length > 0}, {done: false}];
    }
    ctx.S = S;
    return html`<div class="wrap home" id="home-root">${pageHtml(S)}</div>`;
  },
  mount(el, ctx) {
    const S = ctx.S, root = $('#home-root', el);
    const repaintCal = () => { const old = $('[data-cal]', root); const tmp = document.createElement('div'); setHtml(tmp, calendarHtml(S)); old.replaceWith(tmp.firstElementChild); };
    const repaintRev = () => { const old = $('.rev', root); const tmp = document.createElement('div'); setHtml(tmp, revisionHtml(S)); old.replaceWith(tmp.firstElementChild); placeInfo(); };
    // The explanation box sits under the clicked (i) button, its arrow pointing at it.
    const placeInfo = () => {
      const box = $('.rvx', root), btn = S.info && $('.cnt-i[data-k="' + S.info.k + '"]', root), sec = $('.rev', root);
      if (!box || !btn) return;
      const s = sec.getBoundingClientRect(), b = btn.getBoundingClientRect(), pad = 32;
      box.style.left = pad + 'px'; box.style.width = (s.width - 2 * pad) + 'px';
      box.style.top = (b.bottom - s.top + 14) + 'px';
      box.style.setProperty('--cx', (b.left + b.width / 2 - s.left - pad - 7) + 'px');
    };
    const offs = [];
    offs.push(on(root, 'click', '[data-act]', async (e, b) => {
      const act = b.dataset.act;
      if (HOOKS[act]) return HOOKS[act](S, root);
      if (act === 'cal-prev' || act === 'cal-next') {
        const to = C.shiftMonth(S.cal.year, S.cal.month, act === 'cal-prev' ? -1 : 1);
        showMonth(S, to.year, to.month); repaintCal(); $('[data-act="' + act + '"]:not(:disabled)', root)?.focus();
      } else if (act === 'rv-close') {
        S.info = null; repaintRev();
      } else if (act === 'rv-info') {
        const k = b.dataset.k;
        if (S.info && S.info.k === k) { S.info = null; repaintRev(); return; }
        const view = k === 'due' ? 'due' : k === 'pend' ? 'pending' : 'learned';
        let item = null;
        try { item = ((await api.get('/api/revision', {query: {view}})).items || [])[0] || null; } catch (err) { /* the box still opens, without an example */ }
        S.info = {k, item}; repaintRev(); $('.cnt-i[data-k="' + k + '"]', root)?.focus();
      }
    }));
    const onKey = e => { if (e.key === 'Escape' && S.info) { const k = S.info.k; S.info = null; repaintRev(); $('.cnt-i[data-k="' + k + '"]', root)?.focus(); } };
    const onResize = () => placeInfo();
    document.addEventListener('keydown', onKey); window.addEventListener('resize', onResize);
    offs.push(() => { document.removeEventListener('keydown', onKey); window.removeEventListener('resize', onResize); });
    ctx.offs = offs;
  },
  unmount(el, ctx) { (ctx.offs || []).forEach(f => f()); },
});
