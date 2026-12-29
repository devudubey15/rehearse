// The templates of home.screen.js: functions that turn data into html`` and touch nothing else
// (no DOM, no network, no timers). The screen draws them and handles the clicks.
import * as C from '../../logic.js';
import {html, raw} from '../../shared/util.js';
import {longDate} from '../../shared/ui.js';

export const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');

export const arrow = raw('<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>');

export const chevL = raw('<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>');

export const chevR = raw('<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>');

export const closeX = raw('<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>');

/* ---------- pieces ---------- */

export function tileHtml(t, act, label, ariaWhat) {
  const sp = t.has ? C.sparkline(t.points.map(p => p.v)) : null;
  const aria = t.has ? label + ' ' + t.text + ' out of 10' + (t.n > 1 ? ', ' + t.trend.replace(/^[▲▼=] ?/, (m) => m[0] === '▲' ? 'up ' : m[0] === '▼' ? 'down ' : '') : '') + '. ' + ariaWhat : label;
  if (!t.has) return html`<div class="tile tbig"><span class="thead"><span class="tlabel">${label}</span><span class="tvrow"><span class="tval">—</span></span><span class="ttrend">After your first interview</span></span></div>`;
  return html`<button type="button" class="tile tl tbig" data-act="${act}" aria-label="${aria}">
      <span class="thead"><span class="tlabel">${label} <span class="tchev" aria-hidden="true">›</span></span>
        <span class="tvrow"><span class="tval">${t.text}<small> / 10</small></span><span class="ttrend ${t.dir}">${t.trend}</span></span></span>
      <svg class="spark" width="100%" viewBox="0 0 360 76" role="img" aria-label="${label} over ${plural(t.n, 'interview')}">
        ${sp.dots.length > 1 ? raw('<polyline class="draw" pathLength="1" fill="none" stroke="var(--chart)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" points="' + sp.points + '"/>') : ''}
        ${sp.dots.length ? raw('<circle class="pt" cx="' + sp.last.x + '" cy="' + sp.last.y + '" r="5" fill="var(--chart)" stroke="var(--chart-ring)" stroke-width="2"/>') : ''}
      </svg>
      <span class="taxis" aria-hidden="true"><span>${t.n > 1 ? C.dayLabel(t.first.at, Date.now()) : ''}</span><span>${t.n > 1 ? 'Today' : ''}</span></span></button>`;
}

export function calendarHtml(S) {
  const g = S.grid;
  const atEnd = S.cal.year === S.nowY && S.cal.month === S.nowM;
  const atStart = S.cal.year * 12 + S.cal.month <= S.minIdx;
  const prev = C.shiftMonth(S.cal.year, S.cal.month, -1), next = C.shiftMonth(S.cal.year, S.cal.month, 1);
  const none = S.empty;
  return html`<div class="calb" data-cal>
      <div class="mhead"><button type="button" class="icon mnav" data-act="cal-prev" ${atStart ? 'disabled' : ''} aria-label="${atStart ? 'Previous month' : 'Previous month: ' + C.monthTitle(prev.year, prev.month).split(' ')[0]}">${chevL}</button>
        <h3 id="cal" aria-live="polite">${g.title}</h3>
        <button type="button" class="icon mnav" data-act="cal-next" ${atEnd ? 'disabled' : ''} aria-label="${atEnd ? 'Next month' : 'Next month: ' + C.monthTitle(next.year, next.month).split(' ')[0]}">${chevR}</button></div>
      <div class="calg" role="group" aria-labelledby="cal">
        ${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => html`<b aria-hidden="true">${d}</b>`)}
        ${g.cells.map(c => !c.n && c.n !== 0 ? html`<span></span>`
        : c.href ? html`<a class="${c.cls}" href="${c.href}" aria-label="${c.label}" data-tip="${c.tip}">${c.n}</a>`
        : html`<span class="${c.cls}" data-tip="${c.tip}" ${c.tip ? html`aria-label="${c.label}"` : ''}>${c.n}</span>`)}
      </div>
      <div class="legend">
        <span><i class="lg on"></i>Interview</span>
        <span><i class="lg fx"></i>Other practice</span>
        ${g.hasToday ? html`<span><i class="lg td"></i>Today</span>` : ''}
      </div>
      ${none ? html`<div class="calnote">No practice days yet. Each day you do an interview, fix your mistakes, revise or explain is filled in here.</div>`
      : html`<div class="sstats">${g.figures.map(f => html`<span><b>${f.value}</b>${f.label}</span>`)}</div>`}
    </div>`;
}

export function streakHtml(S) {
  const st = C.streakLine(S.streak), wk = C.weekRow(S.week, S.todayKey);
  return html`<section class="tile streak" aria-labelledby="stk">
      <div><h2 id="stk" class="tlabel">Streak</h2><span class="tval">${st.value}<small>${st.unit}</small></span>
        <span class="ttrend">${st.note || C.weekLine(wk)}</span></div>
      <div class="wk" role="img" aria-label="${C.weekLine(wk)}">${wk.map(d => html`<span>${d.letter}<i class="${d.today ? 'td' : d.on ? 'on' : ''}"></i></span>`)}</div>
      ${calendarHtml(S)}
      <div class="snote">Missed a day? No problem. Just start again the next day.</div></section>`;
}

export function ticks(step) {
  return html`<span class="st" role="img" aria-label="${step} of 3 steps done">${[0, 1, 2].map(i => html`<i class="${i < step ? 'ok' : ''}">${i < step ? '✓' : ''}</i>`)}</span>`;
}

export function infoBox(S) {
  const i = S.info;
  if (!i) return '';
  const meta = C.REVISION_INFO[i.k], n = S.summary[i.k === 'due' ? 'dueToday' : i.k === 'pend' ? 'pending' : 'learned'];
  return html`<div id="rv-explain" class="rvx" role="dialog" aria-labelledby="rvx-t" data-k="${i.k}">
      <div class="rvx-head"><h3 id="rvx-t" class="rvx-title">${n} ${meta.title}</h3><button type="button" class="icon rvx-x" data-act="rv-close" aria-label="Close">${closeX}</button></div>
      <p class="rvx-lead">${meta.lead}</p>
      ${i.item ? html`<div class="rvx-ex">For example: <strong>${i.item.question}</strong></div>
        <ol class="rvx-path" aria-label="How this item moves">${C.revisionPath(i.item, S.todayKey).map(p => html`<li class="rvx-${p.state}"><b>${p.top}</b><span>${p.sub}</span><span class="rvx-d">${p.date}</span></li>`)}</ol>` : ''}
      <div class="rvx-foot">A good answer moves an item one step. A wrong answer sends it back to Try 1, the next day.</div></div>`;
}

export function focusHtml(S) {
  const f = S.focus;
  return html`<div class="focus">
      <div class="rv-dh"><h3>Today's focus</h3><span class="help">Explain as in an interview, get one fix, then try again with it</span></div>
      <ul class="pl"><li><span class="pn">${f.habit.label}<small>${f.habit.line}</small></span></li>
        ${f.patterns.map(p => html`<li><span class="pn">${p.label}<small>${p.lately}</small></span></li>`)}</ul>
      <button type="button" class="lnk" data-act="open-patterns">All English patterns · ${S.pat.patterns} ${S.pat.patterns === 1 ? 'pattern' : 'patterns'} · ${S.pat.fresh} not yet</button></div>`;
}

export function explainHtml(S) {
  if (S.empty) {
    return html`<section class="card" aria-labelledby="en"><h2 id="en">Explain better</h2>
        <div class="small soft">Explain answers clearly, and fix the English you use while explaining.</div>
        <div class="soft">Works from day one: 3 starter questions. After your first scorecard, it uses your own answers.</div>
        <div><a class="btn" href="#/explain">Start explain practice · about 6 min</a></div>
        <div class="small soft">Today's focus starts after your first scorecard. Until then, useful phrases:</div>
        <ol class="phr">${C.STARTER_PHRASES.map(p => html`<li>${p}</li>`)}</ol></section>`;
  }
  const lp = S.last;
  return html`<section aria-labelledby="en" class="exp">
      <div class="exp-top"><div class="stack" style="gap:12px"><div class="kick">Your English, in how you explain</div><h2 id="en">Explain better</h2></div>
        <div class="estats"><div><b>${S.pat.patterns}</b><span>patterns</span></div><div><b>${S.pat.fresh}</b><span>still new</span></div>
          <div><b>${lp ? lp.last : '–'}</b><span>last practice, out of 5</span></div></div></div>
      ${focusHtml(S)}
      <div class="row-c"><a class="btn big" href="#/explain">Start explain practice · about 6 min</a>
        <span class="small soft">${lp ? html`Last practice, ${lp.when.toLowerCase()}: <strong>${lp.second ? lp.first + ' → ' + lp.second : lp.first}</strong> out of 5${lp.second ? ' after the fix' : ''}.` : 'No explain practice yet. It takes about 6 minutes.'}</span></div>
    </section>`;
}

export function coverageHtml(S) {
  const cv = S.cov;
  if (S.empty) return html`<section class="card" aria-labelledby="tc"><h2 id="tc">Topics covered</h2>
      <div class="empty">After your first interview, the topics you were asked about show here, with a short bar for each subject. See by subject opens their ratings.</div></section>`;
  return html`<div class="tile covs" role="group" aria-label="Topics covered: ${cv.tested} topics tested">
      <span class="covh"><span class="tlabel">Topics covered</span><span class="covv"><span class="covn">${cv.tested}</span><span class="covu">${cv.tested === 1 ? 'topic tested' : 'topics tested'}</span></span>
        <span class="covs2">Based on ${plural(cv.interviews, 'interview')} since ${cv.since}</span></span>
      <span class="covmid">${cv.subjects.filter(g => g.tested > 0).map(g => html`<span class="covchip" title="${g.title}">${g.short}<b>${g.tested}</b></span>`)}</span>
      <button type="button" class="covgo" data-act="open-subjects">See by subject ${arrow}</button></div>`;
}

export function stepsHtml(S) {
  const st = S.steps;
  const item = (i, title, text, link) => {
    const state = st[i].done ? 'done' : st.findIndex(x => !x.done) === i ? 'now' : '';
    return html`<li class="${state}" ${state === 'now' ? 'aria-current="step"' : ''}><span class="s3h"><span class="n" aria-hidden="true">${st[i].done ? '✓' : i + 1}</span><strong>${title}</strong></span>
        <span class="soft">${text}</span>${link}</li>`;
  };
  const open = state => html`<a class="${state === 'now' ? 'btn' : 'btn ghost'} s3a" href="#/prepare">`;
  return html`<section aria-labelledby="fs" class="plane first"><h2 id="fs">Three steps to start</h2>
      <ol class="steps3">
        ${item(0, 'Set up the AI', st[0].done ? 'Done. Main AI: ' + S.mainAi + '.' : 'Rehearse needs one AI to ask questions and judge answers. Free ones work.',
        html`<a class="${st[0].done ? 'small bold s3a' : 'btn s3a'}" href="${st[0].done ? '#/settings/ai' : '#/setup/free'}">${st[0].done ? 'Change in AI settings' : 'Open Free setup'}</a>`)}
        ${item(1, 'Add your resume and notes', 'Your resume as a PDF. Notes are optional: .md, .txt or PDF, or a whole folder.',
        html`<a class="${st[0].done && !st[1].done ? 'btn' : 'btn ghost'} s3a" href="#/prepare">Open Prepare</a>`)}
        ${item(2, 'Start your first interview', '20 minutes, Friendly. The scorecard then tells you what to work on.',
        html`<a class="btn ghost s3a" href="#/prepare">Choose and start</a>`)}
      </ol></section>`;
}

export const info = raw('<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="M12 11v6M12 7.5v.01"/></svg>');

export function countBox(S, k, n, label) {
  const open = S.info && S.info.k === k;
  return html`<div class="cnt ${open ? 'on' : ''}"><span class="cnt-n">${n}</span><span class="cnt-l">${label}<button type="button" class="cnt-i" data-act="rv-info" data-k="${k}" aria-label="What does ${label.replace(' ✓', '')} mean?" aria-expanded="${open ? 'true' : 'false'}" aria-controls="rv-explain">${info}</button></span></div>`;
}

export function revisionHtml(S) {
  const sm = S.summary, due = C.dueRows(S.due);
  if (S.empty || (sm.dueToday + sm.pending + sm.learned + (sm.waiting || 0)) === 0) {
    return html`<section aria-labelledby="rv" class="card rev">
        <h2 id="rv">Revision</h2>
        <div class="empty">Nothing to revise yet. After each interview, up to 3 questions you found hard come here, and come back after 1, 3 and 7 days.</div>
        <ol class="howto"><li>An interview adds the questions you found hard.</li><li>The revision session asks them again after 1, 3 and 7 days.</li><li>Three good answers in a row make a question Learned.</li></ol>
      </section>`;
  }
  return html`<section aria-labelledby="rv" class="rev plane">
      <div class="rv-top"><div class="stack" style="gap:12px"><span class="rv-tag">Wrong questions come back here</span><h2 id="rv">Revision</h2></div>
        <div class="rv-counts">${countBox(S, 'due', sm.dueToday, 'due today')}${countBox(S, 'pend', sm.pending, 'pending')}${countBox(S, 'learn', sm.learned, 'learned ✓')}</div></div>
      ${infoBox(S)}
      <div class="rv-due">
        <div class="rv-dh"><h3>Due today</h3><span class="help">3 good answers, after 1, 3 and 7 days, make it Learned</span></div>
        ${due.rows.length ? html`<ul class="rv-list">${due.rows.map(r => html`<li><span class="rv-s">${r.subject}</span><span class="rv-q">${r.question}</span>${ticks(r.step)}</li>`)}</ul>`
        : html`<div class="soft small">Nothing is due today. ${sm.pending ? 'The next question comes back on its own day.' : ''}</div>`}
        <a class="small bold" href="#/revision">${due.more ? 'Open the full revision list · ' + due.more + ' more due today' : 'Open the full revision list'}</a>
      </div>
      ${(() => {
        // the same count as the session (DAILY-15): a due question whose last try waits for the AI is said apart
        const wait = (S.due || []).filter(C.isWaiting).length, w = C.startWords(Math.max(0, sm.dueToday - wait), wait);
        return html`<div class="row-c">${w.button ? html`<a class="btn big" href="#/revision/session">${w.button}</a>`
      : html`<span class="btn big disabled" aria-disabled="true">${wait ? 'Nothing to answer now' : 'Nothing due today'}</span>`}
        <span class="small soft">${w.button ? 'Answer the questions one by one, by speaking or typing.' : 'Come back tomorrow, or open the list to look at what is coming.'}</span>
        ${w.note ? html`<span class="small soft">${w.note}</span>` : sm.waiting ? html`<span class="small soft">${plural(sm.waiting, 'answer')} waiting for the AI check.</span>` : ''}</div>`;
      })()}
    </section>`;
}

export function pageHtml(S) {
  const now = new Date();
  const head = S.empty
    ? html`<div><div class="kicker">${longDate(now)}</div><h1>Welcome. Your first interview is next.</h1><p class="lead">After it, this screen shows what needs work and how far you have come.</p></div>`
    : html`<div><div class="kicker">${longDate(now)}</div><h1>${C.greetingFor(now.getHours())} Here's what needs work.</h1></div>`;
  return html`${head}
      ${S.empty ? stepsHtml(S) : ''}
      <div class="topgrid">
        ${tileHtml(S.score, 'open-score', 'Overall score', 'Open the chart.')}
        ${tileHtml(S.speak, 'open-speaking', 'Speaking', 'Open the charts.')}
        ${streakHtml(S)}
        ${revisionHtml(S)}
      </div>
      ${explainHtml(S)}
      ${coverageHtml(S)}`;
}
