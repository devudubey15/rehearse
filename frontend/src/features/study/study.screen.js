// The Study tab (STUDY-01 to STUDY-14): #/study. The timer on the left, the plan on the right. The timer itself
// runs everywhere (features/study/study-timer.js); this screen draws it and edits the plan. Rules: features/study/study.logic.js.
import * as C from '../../logic.js';
import {setHtml, on, html, cls} from '../../shared/util.js';
import {deleteWithUndo} from '../../shared/api.js';
import {toast, openWindow, confirmWindow} from '../../shared/ui.js';
import {screen} from '../../shared/router.js';
import {Study} from './study-timer.js';
import {CIRC, timerHtml, todayText, metaHtml, planHtml} from './study.view.js';
const now = () => Date.now();
/** What the templates read: the timer's data at this moment (the view never touches the running timer). */
const studyModel = () => ({setup: Study.setup, run: Study.run, plans: Study.plans, quiet: Study.quiet,
  studyToday: Study.studyToday, today: Study.today, now: now()});
const pad2 = n => String(n).padStart(2, '0');

/** Every second: only text and the ring change, so no button is replaced under a click. */
function patchTimer(el, S) {
  const box = el.querySelector('.st-timer');
  if (!box) return;
  const v = C.studyView(Study.setup, Study.run, now());
  const key = [v.state, v.tone, v.button, v.canPrev, v.canSkip, v.canReset, v.showBreakRow, v.startOff, !!v.hint].join('|');
  if (key !== S.timerKey) { S.timerKey = key; drawTimer(el, S); return; }
  const set = (f, t) => { const n = box.querySelector(`[data-f="${f}"]`); if (n && n.textContent !== t) n.textContent = t; };
  set('phase', v.phase); set('big', v.big); set('sub', v.sub); set('hint', v.hint); set('today', todayText(studyModel()));
  const ring = box.querySelector('[data-f="ring"]');
  if (ring) ring.setAttribute('stroke-dashoffset', (CIRC * (1 - v.frac)).toFixed(2));
  const meta = box.querySelector('[data-f="meta"]');
  const mh = metaHtml(studyModel()), mk = String(mh);
  if (meta && mk !== S.metaKey) { S.metaKey = mk; setHtml(meta, mh || html``); }
}
function drawTimer(el, S) {
  const left = el.querySelector('[data-part="timer"]');
  const v = C.studyView(Study.setup, Study.run, now());
  S.timerKey = [v.state, v.tone, v.button, v.canPrev, v.canSkip, v.canReset, v.showBreakRow, v.startOff, !!v.hint].join('|');
  S.metaKey = String(metaHtml(studyModel()));
  const had = document.activeElement && left.contains(document.activeElement) ? document.activeElement.dataset.act : null;
  setHtml(left, timerHtml(studyModel()));
  if (had) { const b = left.querySelector(`[data-act="${had}"]`); if (b && !b.disabled) b.focus({preventScroll: true}); }
}

function drawPlan(el, S) {
  const right = el.querySelector('[data-part="plan"]');
  const focus = document.activeElement;
  const keep = focus && right.contains(focus) ? (focus.dataset.act ? `[data-act="${focus.dataset.act}"]${focus.dataset.i ? `[data-i="${focus.dataset.i}"]` : ''}` : null) : null;
  setHtml(right, planHtml(studyModel(), S));
  if (keep) { const n = right.querySelector(keep); if (n) n.focus({preventScroll: true}); }
}

/* ---------- time picker (12-hour, 5-minute steps, no scrolling list) ---------- */

function timePop(pop, which, done) {
  const plan = Study.setup.plan;
  const cur = which === 'end' ? plan.deadline : (plan.startAt || C.STUDY_DEFAULT_START);
  const [h0, m0] = cur.split(':').map(Number);
  const pick = {h: String(h0 % 12 || 12), ap: h0 < 12 ? 'AM' : 'PM', m: pad2(Math.floor(m0 / 5) * 5), now: false};
  const grid = (key, vals) => html`<div class="${cls('st-grid', key)}" role="group">${vals.map(v => html`<button type="button" class="opt sm" data-k="${key}" data-v="${v}" aria-pressed="${pick[key] === v}">${v}</button>`)}</div>`;
  const draw = () => setHtml(pop, html`
      ${which === 'start' ? html`<div class="row-c" style="gap:6px"><button type="button" class="opt sm" data-k="now" data-v="1" aria-pressed="${pick.now}">Now (${C.to12(C.nowHHMM(now()))})</button><button type="button" class="opt sm" data-k="now" data-v="" aria-pressed="${!pick.now}">A time</button></div>` : ''}
      ${pick.now ? '' : html`<div class="st-tgrid"><div><span class="tiny muted">Hour</span>${grid('h', Array.from({length: 12}, (_, i) => String(i + 1)))}</div>
        <div><span class="tiny muted">&nbsp;</span>${grid('ap', ['AM', 'PM'])}</div>
        <div><span class="tiny muted">Minute</span>${grid('m', Array.from({length: 12}, (_, i) => pad2(i * 5)))}</div></div>`}
      <div class="row-c" style="justify-content:flex-end"><button type="button" class="btn sm" data-k="done">Done</button></div>`);
  pop.onclick = e => {
    const b = e.target.closest('button[data-k]');
    if (!b) return;
    e.preventDefault();
    const k = b.dataset.k;
    if (k === 'done') {
      const v = pick.now ? C.nowHHMM(now()) : `${pad2((+pick.h % 12) + (pick.ap === 'PM' ? 12 : 0))}:${pick.m}`;
      done(v); return;
    }
    if (k === 'now') pick.now = !!b.dataset.v; else pick[k] = b.dataset.v;
    draw();
    const again = pop.querySelector(`button[data-k="${k}"][data-v="${b.dataset.v}"]`);
    if (again) again.focus({preventScroll: true});
  };
  draw();
}

/* ---------- windows: Sounds, All blocks ---------- */

function openSounds() {
  const ev = () => Study.setup.sounds.events;
  const rows = () => html`<div class="st-vol"><span class="lbl" style="margin:0">Volume</span>
      <input type="range" min="0" max="1" step="0.05" value="${Study.setup.sounds.vol}" data-f="vol" aria-label="Volume"></div>
      <div class="st-snds">${C.STUDY_EVENTS.map(([id, title, when]) => { const sc = ev()[id]; return html`<div class="${cls('st-snd', {'is-off': !sc.on})}">
        <div class="st-snd-t"><b>${title}</b><span class="help">${when}</span></div>
        <button type="button" class="sw" role="switch" data-act="snd-on" data-id="${id}" aria-checked="${sc.on}" aria-label="${title}: ${sc.on ? 'on' : 'off'}"><i></i>${sc.on ? 'On' : 'Off'}</button>
        <select class="sel" data-id="${id}" aria-label="Tone for ${title}">${C.STUDY_TONES.map(([k, name]) => html`<option value="${k}" ${k === sc.tone ? 'selected' : ''}>${name}</option>`)}</select>
        <button type="button" class="btn sm ghost" data-act="snd-play" data-id="${id}">▶ Play</button></div>`; })}</div>`;
  const w = openWindow({title: 'Sounds', sub: 'A bell for each moment. They stay quiet during an interview.', body: rows()});
  const redraw = focusSel => { setHtml(w.body, rows()); if (focusSel) { const n = w.body.querySelector(focusSel); if (n) n.focus({preventScroll: true}); } };
  w.body.addEventListener('click', e => {
    const b = e.target.closest('button[data-act]');
    if (!b) return;
    const id = b.dataset.id;
    if (b.dataset.act === 'snd-play') Study.test(id);
    if (b.dataset.act === 'snd-on') { ev()[id].on = !ev()[id].on; Study.changed(); redraw(`[data-act="snd-on"][data-id="${id}"]`); }
  });
  w.body.addEventListener('change', e => {
    const s = e.target.closest('select[data-id]');
    if (s) { ev()[s.dataset.id].tone = s.value; Study.changed(); Study.test(s.dataset.id); }
  });
  w.body.addEventListener('input', e => {
    if (e.target.dataset.f === 'vol') { Study.setup.sounds.vol = +e.target.value; Study.changed(); }
  });
}

function openBlocks() {
  let sel = -1, key = '';
  const body = () => {
    const run = Study.run, t = now();
    const started = run && run.blocks.length && run.state !== 'waiting';
    const blocks = started ? run.blocks : C.buildBlocks(Study.setup.plan), mode = started ? run.mode : Study.setup.plan.mode;
    const blockMs = b => b.m * 60000;
    let head;
    if (!started) head = html`<div class="st-now"><span class="tlabel">Not started</span><strong>${blocks.length} blocks planned</strong></div>`;
    else {
      const s = C.studySchedule(run, t), b = run.blocks[Math.min(run.i, run.blocks.length - 1)];
      const mins = Math.round(Math.abs(s.delay) / 60000), behind = Math.max(0, s.p - run.i);
      let sessEnd = 0; run.blocks.forEach((x, k) => { if (x.sess === b.sess && (x.k === 's' || x.k === 'b')) sessEnd = run.blocks.slice(0, k).reduce((a, y) => a + blockMs(y), 0) + blockMs(x); });
      const sched = mins < 1 ? ['ok', 'On time'] : s.delay > 0 ? ['late', `${C.shortLen(mins)} behind${behind ? ` · ${behind} block${behind === 1 ? '' : 's'}` : ''}`] : ['ok', `${C.shortLen(mins)} ahead`];
      const jump = s.delay >= 60000 && C.canJump(run) ? (s.p >= run.blocks.length ? 'over' : s.p > run.i ? `Jump to the on-time block (${s.p + 1}) · skips ${s.p - run.i}` : `Catch up ${C.shortLen(mins)} in this block`) : '';
      head = html`<div class="st-now">
          ${run.state === 'done' ? html`<span class="tlabel">Finished</span><strong>Everything on the plan is done</strong>` : html`<span class="tlabel">Now · block ${run.i + 1} of ${run.blocks.length}</span><strong>${mode === 'day' ? `Session ${b.sess + 1} · ` : ''}${C.rowName(b)} · ${C.shortLen(b.m)}</strong>`}
          <div class="st-stats"><div class="st-${sched[0]}"><span>Schedule</span><b>${sched[1]}</b></div>
            <div><span>${mode === 'day' ? `Session ${b.sess + 1} should end` : 'Session should end'}</span><b>${C.clock12(s.planStart + sessEnd)}</b></div>
            <div><span>Blocks done</span><b>${Math.min(run.i, run.blocks.length)} of ${run.blocks.length}</b></div></div>
          ${jump === 'over' ? html`<p class="help">The plan should be over by now.</p>` : jump ? html`<div><button type="button" class="btn sm" data-act="catch-up">${jump}</button></div>` : ''}
        </div>`;
    }
    const base = started ? C.studySchedule(run, t).planStart : C.planBase(Study.setup.plan, t);
    const dl = started ? run.deadline : (Study.setup.plan.mode === 'day' ? C.deadlineFrom(Study.setup.plan, t) : null);
    const starts = []; blocks.reduce((acc, b) => (starts.push(acc), acc + blockMs(b)), base);
    const groups = [];
    blocks.forEach((b, k) => {
      const between = b.k === 'gap' || b.k === 'main';
      if (!groups.length || (!between && b.sess !== groups[groups.length - 1].sess && !groups[groups.length - 1].between)) groups.push({sess: b.sess, ks: []});
      if (between) { groups.push({sess: b.sess, between: true, ks: [k]}); groups.push({sess: b.sess + 1, ks: []}); return; }
      groups[groups.length - 1].ks.push(k);
    });
    const tile = k => {
      const b = blocks[k];
      const st = started ? (k < run.i ? 'done' : k === run.i && run.state !== 'done' ? 'cur' : '') : '';
      const late = dl && starts[k] >= dl;
      return html`<button type="button" class="${cls('st-tile', st, {'is-break': b.k !== 's', 'is-late': late, picked: k === sel})}" data-k="${k}" aria-pressed="${k === sel}" aria-label="Block ${k + 1}: ${C.rowName(b)}, ${C.shortLen(b.m)}, planned ${C.clock12(starts[k])}">
          <span class="st-tn">${k + 1}${st === 'cur' ? ' · now' : st === 'done' ? ' · ✓' : ''}</span><span class="st-tl">${b.k === 's' ? `Study ${b.sub + 1}` : b.k === 'b' ? 'Stretch' : 'Break'}</span>
          <span class="st-tm">${C.shortLen(b.m)}${b.k === 'main' ? ' · wait' : ''}</span><span class="st-tm">${C.clock12(starts[k])}</span></button>`;
    };
    const rows = groups.filter(g => g.ks.length).map(g => {
      if (g.between) return html`<div class="st-brow">${tile(g.ks[0])}</div>`;
      const last = g.ks[g.ks.length - 1], studies = g.ks.filter(k => blocks[k].k === 's').length;
      return html`<section class="st-srow"><h3>${mode === 'day' ? `Session ${g.sess + 1}` : 'Session'} <span class="soft">${C.clock12(starts[g.ks[0]])} – ${C.clock12(starts[last] + blockMs(blocks[last]))} · ${studies} study block${studies === 1 ? '' : 's'}</span></h3>
          <div class="st-tiles">${g.ks.map(tile)}</div></section>`;
    });
    let detail = '';
    if (sel >= 0 && sel < blocks.length) {
      const b = blocks[sel], st = started ? (sel < run.i ? 'done' : sel === run.i && run.state !== 'done' ? 'cur' : '') : '';
      const late = dl && starts[sel] >= dl;
      detail = html`<div class="st-detail"><div class="stack" style="gap:2px"><b>Block ${sel + 1} · ${C.rowName(b)}</b>
          <span class="soft">${C.shortLen(b.m)} · planned ${C.clock12(starts[sel])} – ${C.clock12(starts[sel] + blockMs(b))}${st === 'done' ? ' · done' : st === 'cur' ? ' · running now' : ''}</span>
          ${late ? html`<span class="st-late">Starts after the ${C.clock12(dl)} finish time, so it won't run today.</span>` : ''}</div>
          ${started && C.canJump(run) && st !== 'cur' ? html`<button type="button" class="btn sm" data-act="go">${st === 'done' ? 'Go back to this block' : 'Start from this block'}</button>` : ''}</div>`;
    }
    return html`${head}<p class="help">${started && C.canJump(run) ? 'Click a block to see it and start from it.' : 'Click a block to see its details.'}</p>${rows}${detail}`;
  };
  const w = openWindow({title: 'All blocks', sub: 'The plan with its clock times, and where you are.', body: body()});
  const draw = () => { const b = body(); if (String(b) !== key) { key = String(b); setHtml(w.body, b); } };
  key = String(body());
  w.body.addEventListener('click', e => {
    const t = e.target.closest('[data-k]');
    if (t) { sel = +t.dataset.k === sel ? -1 : +t.dataset.k; draw(); return; }
    const a = e.target.closest('[data-act]');
    if (!a) return;
    const run = Study.run;
    if (a.dataset.act === 'catch-up') { const s = C.studySchedule(run, now()); Study.jump(s.p, s.pAcc); }
    if (a.dataset.act === 'go') { const k = sel; sel = -1; Study.jump(k, run.lastSkip && run.lastSkip.from === k ? run.lastSkip.acc : 0); }
    draw();
  });
  const off = Study.subscribe(what => { if (what === 'tick' || what === 'move') draw(); });
  const old = w.close;
  w.close = r => { off(); old(r); };
  w.el.addEventListener('click', e => { if (e.target.closest('[data-close]')) off(); });
}

/* ---------- the screen ---------- */

screen({
  path: '/study', tab: 'study', title: 'Study',
  async render(ctx) {
    if (!Study.loaded) await Study.load();
    ctx.S = {open: -1, planName: ''};
    return html`<div class="wrap study">
  <div class="st-head"><h1>Study</h1><p class="lead">Plan your day in sessions with short breaks. The bells ring on any screen.</p></div>
  <div class="st-cols"><div data-part="timer">${timerHtml(studyModel())}</div><div data-part="plan">${planHtml(studyModel(), ctx.S)}</div></div>
</div>`;
  },
  mount(el, ctx) {
    const S = ctx.S;
    const v = C.studyView(Study.setup, Study.run, now());
    S.timerKey = [v.state, v.tone, v.button, v.canPrev, v.canSkip, v.canReset, v.showBreakRow, v.startOff, !!v.hint].join('|');
    S.metaKey = String(metaHtml(studyModel()));
    let wasLocked = C.studyLocked(Study.run);
    S.off = Study.subscribe(what => {
      if (what === 'tick') { patchTimer(el, S); return; }
      drawTimer(el, S);
      const locked = C.studyLocked(Study.run);
      if (what !== 'move' || locked !== wasLocked) { wasLocked = locked; drawPlan(el, S); }
    });
    // The plan's clock times follow the clock while nothing runs.
    S.clock = setInterval(() => { if (!C.studyLocked(Study.run) && !el.querySelector('.st-plan :focus, details[open]')) drawPlan(el, S); }, 30000);

    const sessOf = node => {
      const ed = node.closest('[data-sess]');
      if (!ed) return null;
      const k = ed.dataset.sess;
      return k === 'single' ? Study.setup.plan.single : Study.setup.plan.day.sessions[+k.slice(1)];
    };
    const changed = () => { Study.changed(); };

    on(el, 'click', '[data-act]', async (e, b) => {
      const a = b.dataset.act, run = Study.run;
      if (a === 'main') {
        const st = run ? run.state : 'idle', cur = run && run.blocks[run.i];
        if (st === 'waiting') Study.beginNow();
        else if (st === 'interrupt' || (st === 'running' && cur && cur.k === 'main')) Study.back();
        else if (st === 'running') Study.pause();
        else {
          const r = Study.start(false);
          if (r.over) {
            const dl = C.deadlineFrom(Study.setup.plan, now());
            const ans = await confirmWindow({title: 'The plan runs past your finish time',
              text: `If you start now, the plan ends at ${C.clock12(dl + r.over * 60000)}, ${C.shortLen(r.over)} after ${C.clock12(dl)}. Anything after ${C.clock12(dl)} won't run, because the timer stops then.`,
              ok: `Cut ${C.shortLen(r.over)} from the end`, alt: 'Start anyway', cancel: 'Cancel'});
            if (ans === true) { Study.start(true); Study.cut(r.over); } else if (ans === 'alt') Study.start(true);
          }
        }
      } else if (a === 'skip') Study.skip();
      else if (a === 'prev') Study.prev();
      else if (a === 'nap') Study.nap();
      else if (a === 'other') Study.otherBreak();
      else if (a === 'cut') Study.cut(+b.dataset.min);
      else if (a === 'missed-ok') Study.clearMissed();
      else if (a === 'reset') {
        if (run && run.state !== 'done') {
          const ok = await confirmWindow({title: 'Reset the timer?', text: "Today's progress on this plan is lost. The study time already counted stays on Home.", ok: 'Reset', danger: true});
          if (!ok) return;
        }
        await Study.reset();
      } else if (a === 'sounds') openSounds();
      else if (a === 'blocks') openBlocks();
      else if (a === 'mode') { Study.setup.plan.mode = b.dataset.mode; S.open = -1; changed(); }
      else if (a === 'toggle-sess') { const i = +b.dataset.i; S.open = S.open === i ? -1 : i; drawPlan(el, S); }
      else if (a === 'rm-session') {
        const d = Study.setup.plan.day, i = +b.dataset.i;
        d.sessions.splice(i, 1); d.gaps.splice(Math.min(i, d.gaps.length - 1), 1); S.open = -1; changed();
      } else if (a === 'add-session') {
        const d = Study.setup.plan.day; d.sessions.push({total: 60, subs: C.studyAutoSubs(60)}); S.open = d.sessions.length - 1; changed();
      } else if (a === 'gap-wait') {
        const g = Study.setup.plan.day.gaps[+b.closest('[data-gap]').dataset.gap];
        g.wait = !g.wait; if (g.wait && g.m === 0) g.m = 15; changed();
      } else if (a === 'add-block') {
        const s = sessOf(b), room = C.roomForNew(s);
        if (room < 1) return;
        const last = s.subs[s.subs.length - 1];
        if (last[1] === 0) last[1] = 5;
        s.subs.push([Math.max(1, Math.min(last[0], C.roomForNew(s))), 0]); changed();
      } else if (a === 'rm-block') {
        const s = sessOf(b); s.subs.splice(+b.dataset.i, 1); if (s.subs.length) s.subs[s.subs.length - 1][1] = 0; changed();
      } else if (a === 'auto') { const s = sessOf(b); s.subs = C.studyAutoSubs(s.total); changed(); }
      else if (a === 'save-plan') {
        const input = el.querySelector('[data-f="plan-name"]');
        const name = (input.value || '').trim() || `Plan ${Study.plans.length + 1}`;
        try { await Study.savePlan(name); S.planName = ''; toast(`Saved as "${name}".`); } catch (err) { toast(err.message); }
      } else if (a === 'load-plan') {
        try { await Study.loadPlan(b.dataset.id); S.open = -1; toast('Plan loaded.'); } catch (err) { toast(err.message); }
      } else if (a === 'del-plan') {
        const ok = await confirmWindow({title: `Delete "${b.dataset.name}"?`, text: 'The saved plan goes away. The plan you are using now stays as it is.', ok: 'Delete', danger: true});
        if (!ok) return;
        try { await deleteWithUndo('/api/study/plans/' + encodeURIComponent(b.dataset.id), {text: 'Saved plan deleted.', onUndone: () => Study.refreshPlans()}); await Study.refreshPlans(); } catch (err) { toast(err.message); }
      }
    });

    on(el, 'change', 'input[type="number"]', (e, inp) => {
      const plan = Study.setup.plan, f = inp.dataset.f;
      const clamp = (v, lo, hi, d) => { v = Math.round(+v); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
      if (f === 'gm') { plan.day.gaps[+inp.closest('[data-gap]').dataset.gap].m = clamp(inp.value, 0, 300, 15); changed(); return; }
      const s = sessOf(inp);
      if (!s) return;
      if (f === 'h' || f === 'm') {
        const box = inp.closest('[data-sess]');
        const h = clamp(box.querySelector('[data-f="h"]').value, 0, 12, 1), m = clamp(box.querySelector('[data-f="m"]').value, 0, 59, 0);
        s.total = Math.max(5, Math.min(720, h * 60 + m));
      } else if (f === 's') { const i = +inp.dataset.i; s.subs[i][0] = C.fitValue(s, i, 0, clamp(inp.value, 1, 240, 55), 1); }
      else if (f === 'b') { const i = +inp.dataset.i; s.subs[i][1] = C.fitValue(s, i, 1, clamp(inp.value, 0, 60, 5), 0); }
      changed();
    });
    on(el, 'input', '[data-f="plan-name"]', (e, inp) => { S.planName = inp.value; });
    on(el, 'keydown', '[data-f="plan-name"]', (e) => { if (e.key === 'Enter') { const b = el.querySelector('[data-act="save-plan"]'); if (b) b.click(); } });
    // Time pickers draw when they open.
    el.addEventListener('toggle', e => {
      const d = e.target;
      if (!d.matches || !d.matches('details.st-tdd')) return;
      if (d.hasAttribute('data-locked')) { d.open = false; return; }
      if (!d.open) return;
      const which = d.dataset.time;
      timePop(d.querySelector('.st-tpop'), which, v => {
        if (which === 'end') Study.setup.plan.deadline = v; else Study.setup.plan.startAt = v;
        d.open = false; changed();
        const s = el.querySelector(`details[data-time="${which}"] summary`); if (s) s.focus({preventScroll: true});
      });
    }, true);
  },
  unmount(el, ctx) {
    if (ctx.S.off) ctx.S.off();
    clearInterval(ctx.S.clock);
  },
});
