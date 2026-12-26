// The templates of study.screen.js: functions that turn data into html`` and touch nothing else
// (no DOM, no network, no timers). The screen draws them and handles the clicks.
import * as C from '../../logic.js';
import {html, raw, cls} from '../../shared/util.js';
import {ICON} from '../../shared/ui.js';

export const ICONS = {
  prev: raw('<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>'),
  next: raw('<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>'),
  bell: raw('<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>'),
  grid: raw('<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>'),
  lock: raw('<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>'),
};

export const R = 116;
export const CIRC = 2 * Math.PI * R;

/* ---------- the timer (left) ---------- */

export function timerHtml(m) {
  const st = m.setup, run = m.run, v = C.studyView(st, run, m.now);
  const missed = run && run.missed && run.missed.length && !m.quiet ? C.missedLines(run.missed) : [];
  return html`<section class="card st-timer" data-tone="${v.tone}" aria-label="Timer">
  ${missed.length ? html`<div class="banner st-missed" role="status"><strong>Quiet during the interview</strong>
    <span class="soft">${missed.join('. ')}.</span><div><button type="button" class="btn sm ghost" data-act="missed-ok">Got it</button></div></div>` : ''}
  <div class="st-phase" data-f="phase">${v.phase}</div>
  <div class="st-ringbox">
    <svg class="st-ring" viewBox="0 0 280 280" aria-hidden="true"><circle class="st-track" cx="140" cy="140" r="${R}"/>
      <circle class="st-prog" data-f="ring" cx="140" cy="140" r="${R}" stroke-dasharray="${CIRC.toFixed(2)}" stroke-dashoffset="${(CIRC * (1 - v.frac)).toFixed(2)}" transform="rotate(-90 140 140)"/></svg>
    <div class="st-in"><div class="st-big tabnum" data-f="big" role="timer" aria-live="off">${v.big}</div><div class="st-sub" data-f="sub">${v.sub}</div></div>
  </div>
  <p class="st-hint" data-f="hint" ${v.hint ? '' : 'hidden'}>${v.hint}</p>
  <div class="st-ctrl">
    <button type="button" class="icon st-side" data-act="prev" aria-label="Previous block" ${v.canPrev ? '' : 'disabled'}>${ICONS.prev}<span class="tip" aria-hidden="true">Previous block</span></button>
    <button type="button" class="${cls('btn big st-main', {accent: v.button === 'Start' || v.button === 'Start now' || v.button === 'Resume' || v.button === 'Start again' || v.button === 'Back to study'})}" data-act="main" data-f="button" ${v.startOff ? 'disabled' : ''}>${v.button}</button>
    <button type="button" class="icon st-side" data-act="skip" aria-label="Skip block" ${v.canSkip ? '' : 'disabled'}>${ICONS.next}<span class="tip" aria-hidden="true">Skip block</span></button>
  </div>
  ${v.startOff ? html`<p class="help st-off">A session's blocks are longer than the session. Fix it in the plan to start.</p>` : ''}
  <div class="st-brk" ${v.showBreakRow ? '' : 'hidden'}><span class="soft">Need a break?</span>
    <button type="button" class="btn sm ghost" data-act="nap">Nap · 20 min</button><button type="button" class="btn sm ghost" data-act="other">Other break</button></div>
  <div data-f="meta">${metaHtml(m)}</div>
  <div class="st-foot"><span class="soft" data-f="today">${todayText(m)}</span>
    ${v.canReset ? html`<button type="button" class="btn sm text" data-act="reset">Reset</button>` : ''}</div>
</section>`;
}

export function todayText(md) {
  const m = Math.max(md.studyToday, md.run && md.run.day === md.today ? C.studyMinutes(md.run, md.now) : 0);
  return m > 0 ? `Studied today: ${C.studyTime(m)}${m >= C.STUDY_DAY_MIN ? ' · counts on your streak' : ` · ${C.STUDY_DAY_MIN - m} min more for your streak`}` : `${C.STUDY_DAY_MIN} minutes of study count as a practice day on Home.`;
}

export function metaHtml(md) {
  const m = C.studyMeta(md.setup, md.run, md.now);
  if (!m) return '';
  return html`<dl class="st-meta"><div><dt>${m.aLabel}</dt><dd>${m.aText}</dd></div>
  <div><dt>Ends</dt><dd>${m.ends}${m.note ? html` <span class="${m.ok ? 'st-ok' : 'st-late'}">${m.ok ? '✓ ' : ''}${m.note}</span>` : ''}</dd></div></dl>
  ${m.cut ? html`<button type="button" class="btn sm ghost st-cut" data-act="cut" data-min="${m.cut}" title="Shorten the last study blocks so the day ends by the finish time">Cut ${C.shortLen(m.cut)} from the end</button>` : ''}`;
}

/* ---------- the plan (right) ---------- */

export function planHtml(m, S) {
  const st = m.setup, plan = st.plan, run = m.run, locked = C.studyLocked(run);
  const day = plan.mode === 'day';
  return html`<section class="card st-plan" aria-label="Your plan">
  <div class="st-plan-head"><h2>Your plan</h2>
    <div class="row-c" style="gap:6px">
      <button type="button" class="btn sm ghost" data-act="blocks">${ICONS.grid}All blocks</button>
      <button type="button" class="btn sm ghost" data-act="sounds">${ICONS.bell}Sounds</button>
    </div></div>
  ${locked ? html`<div class="st-lock">${ICONS.lock}<span>The timer is running, so the plan can only be read. Reset the timer to change it.</span></div>` : ''}
  ${locked ? html`<div class="st-kind"><span class="chip dark">${day ? 'Full day' : 'Single session'}</span>${day && m.run.deadline ? html`<span class="soft">Finish by ${C.clock12(m.run.deadline)}</span>` : ''}</div>` : html`<div class="st-mode" role="group" aria-label="Kind of plan">
    <button type="button" class="opt" data-act="mode" data-mode="day" aria-pressed="${day}">Full day</button>
    <button type="button" class="opt" data-act="mode" data-mode="single" aria-pressed="${!day}">Single session</button>
  </div>`}
  ${day ? dayHtml(m, S, locked) : html`<div class="stack" style="gap:10px"><p class="help">One session that starts when you press Start.</p>${sessionHtml(plan.single, 'single', locked)}</div>`}
  ${locked ? '' : savedHtml(m, S)}
</section>`;
}

export function dayHtml(m, S, locked) {
  const plan = m.setup.plan, run = m.run;
  const sum = C.planSummary(m.setup, run, m.now);
  const times = locked ? {} : C.sessionTimes(plan, m.now);
  const n = plan.day.sessions.length;
  return html`<div class="st-times">
    ${timeField('start', 'Start at', plan.startAt ? C.to12(plan.startAt) : C.to12(C.STUDY_DEFAULT_START), plan.startAt ? '' : 'Not chosen: 8:00 AM, or now if later', locked)}
    ${timeField('end', 'Finish by', C.to12(plan.deadline), 'The timer stops then', locked)}
  </div>
  <p class="st-sum">Study <b>${sum.study}</b> · Breaks <b>${sum.breaks}</b> · ${sum.ok ? html`<span class="st-ok">✓ Ends ${sum.ends}</span>` : html`<span class="st-late">Ends ${sum.ends} · ${sum.past}</span>`}</p>
  <div class="st-sessions">
    ${plan.day.sessions.map((s, si) => html`${sessCard(S, s, si, times[si], locked, n)}${si < n - 1 ? gapRow(plan.day.gaps[si], si, locked) : ''}`)}
  </div>
  ${locked || n >= 12 ? '' : html`<div><button type="button" class="btn sm ghost" data-act="add-session">+ Add a session</button></div>`}`;
}

export function savedHtml(m, S) {
  const plans = m.plans;
  return html`<div class="st-saved">
    <span class="lbl">Saved plans</span>
    ${plans.length ? html`<div class="row-c" style="gap:8px">${plans.map(p => html`<span class="st-sp"><button type="button" class="opt" data-act="load-plan" data-id="${p.id}">${p.name}</button><button type="button" class="icon st-sp-x" data-act="del-plan" data-id="${p.id}" data-name="${p.name}" aria-label="Delete saved plan ${p.name}">${ICON.close}</button></span>`)}</div>` : html`<p class="help">Save this plan to use it again another day.</p>`}
    <div class="row-c st-save"><input class="field" data-f="plan-name" maxlength="60" placeholder="Name, such as Normal day" aria-label="Name for this plan" value="${S.planName || ''}"><button type="button" class="btn sm ghost" data-act="save-plan">Save this plan</button></div>
  </div>`;
}

export function timeField(which, label, value, note, locked) {
  return html`<div class="st-tf"><span class="lbl">${label}</span>
    <details class="dd st-tdd" data-time="${which}" ${locked ? 'data-locked' : ''}>
      <summary class="${cls('field st-tbtn', {'is-locked': locked})}" ${locked ? 'tabindex="-1" aria-disabled="true"' : ''}><span>${value}</span><span class="chev" aria-hidden="true">▾</span></summary>
      ${locked ? '' : html`<div class="pop st-tpop" data-pop="${which}"></div>`}
    </details>
    <span class="tiny muted">${note}</span></div>`;
}

export function sessCard(S, s, si, when, locked, n) {
  const open = S.open === si, over = C.planOf(s.subs) > s.total;
  const whenText = when ? ` · ${C.clock12(when[0])}–${C.clock12(when[1])}` : '';
  return html`<div class="${cls('st-sess', {'is-open': open})}">
    <div class="st-sess-head">
      <button type="button" class="st-sess-t" data-act="toggle-sess" data-i="${si}" aria-expanded="${open}"><span class="chev" aria-hidden="true">▾</span>
        <b>Session ${si + 1}</b><span class="soft">${C.shortLen(s.total)} · ${s.subs.length} block${s.subs.length === 1 ? '' : 's'}${whenText}</span>${over ? html`<span class="chip st-over">Over</span>` : ''}</button>
      ${locked || n === 1 ? '' : html`<button type="button" class="btn sm text" data-act="rm-session" data-i="${si}" aria-label="Remove session ${si + 1}">Remove</button>`}
    </div>
    ${open || locked ? sessionHtml(s, 's' + si, locked) : ''}
  </div>`;
}

/** One session's blocks: a plain list while locked (STUDY-07), otherwise the editor (STUDY-04). */
export function sessionHtml(s, key, locked) {
  if (locked) {
    return html`<ol class="st-ro">${s.subs.map(([st, br], i) => html`<li><span class="st-n">${i + 1}</span><span>Study <b>${st} min</b></span>${br > 0 && i < s.subs.length - 1 ? html`<span class="st-ro-b">Stretch ${br} min</span>` : ''}</li>`)}</ol>`;
  }
  const [text, over] = C.fitText(s);
  const room = C.roomForNew(s);
  return html`<div class="st-ed" data-sess="${key}">
    <div class="row-c st-total"><span class="soft">Session length</span>
      <label class="st-num"><input type="number" class="field" data-f="h" min="0" max="12" step="1" value="${Math.floor(s.total / 60)}" aria-label="Hours"><span>h</span></label>
      <label class="st-num"><input type="number" class="field" data-f="m" min="0" max="55" step="5" value="${s.total % 60}" aria-label="Minutes"><span>min</span></label>
      <button type="button" class="btn sm text" data-act="auto">Hourly rule</button>
    </div>
    <p class="${cls('help st-fit', {'st-bad': over})}">${text}</p>
    <ol class="st-subs">${s.subs.map(([st, br], i) => html`<li>
      <span class="st-n">${i + 1}</span>
      <label class="st-num"><input type="number" class="field" data-f="s" data-i="${i}" min="1" max="240" step="5" value="${st}" aria-label="Block ${i + 1}: study minutes"><span>min study</span></label>
      ${i < s.subs.length - 1 ? html`<label class="st-num"><input type="number" class="field" data-f="b" data-i="${i}" min="0" max="60" step="1" value="${br}" aria-label="Block ${i + 1}: stretch minutes"><span>min stretch</span></label>` : html`<span class="tiny muted st-last">no stretch after the last block</span>`}
      ${s.subs.length > 1 ? html`<button type="button" class="btn sm text" data-act="rm-block" data-i="${i}" aria-label="Remove block ${i + 1}">Remove</button>` : ''}
    </li>`)}</ol>
    <div><button type="button" class="btn sm ghost" data-act="add-block" ${room < 1 ? 'disabled' : ''}>+ Add a block</button></div>
  </div>`;
}

export function gapRow(g, i, locked) {
  if (locked) return html`<div class="${cls('st-gap', {'is-wait': g.wait})}"><span>${C.gapLabel(g)}</span></div>`;
  return html`<div class="${cls('st-gap', {'is-wait': g.wait})}" data-gap="${i}">
    <span class="soft">Break</span>
    <label class="st-num"><input type="number" class="field" data-f="gm" min="0" max="300" step="5" value="${g.m}" aria-label="Break after session ${i + 1}, minutes"><span>min</span></label>
    <button type="button" class="sw" role="switch" data-act="gap-wait" aria-checked="${g.wait}"><i></i>Wait for me</button>
    <span class="tiny muted">${g.m === 0 ? 'No break' : g.wait ? 'Waits until you press Back to study' : 'The next session starts by itself'}</span>
  </div>`;
}
