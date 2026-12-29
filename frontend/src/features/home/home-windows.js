// The windows behind Home's tiles (PROG-03, PROG-09): Overall score, Speaking and Subjects.
// HomeWindows.score(S) / .speaking(S) / .subjects(S, {onChange}). S is Home's state (S.progress). Each opens one window.
import * as C from '../../logic.js';
import {setHtml, on, html, raw} from '../../shared/util.js';
import {api} from '../../shared/api.js';
import {toast, openWindow, confirmWindow} from '../../shared/ui.js';

export const HomeWindows = (() => {
  /* ---------- the big chart ---------- */

  function chartSvg(m, title) {
    const grid = m.ticks.map(t => html`<line x1="${m.left}" x2="${m.right}" y1="${t.y}" y2="${t.y}" stroke="var(--hairline)" stroke-width="1"/>`);
    const yl = m.tickLabels.map(t => html`<text x="${m.left - 8}" y="${t.y}" text-anchor="end" font-size="12" fill="var(--text-3)" dominant-baseline="middle">${t.v}</text>`);
    const xl = m.xlabels.map(t => html`<text x="${t.x}" y="${m.h - 14}" text-anchor="middle" font-size="12" fill="var(--text-3)">${t.text}</text>`);
    const dots = m.points.map(p => html`<a class="pt" href="${'#/reports/' + p.scorecard}" aria-label="${p.label}">
      <circle cx="${p.x}" cy="${p.y}" r="16" fill="transparent"/>
      <circle class="dot" cx="${p.x}" cy="${p.y}" r="5" fill="var(--chart)" stroke="var(--chart-ring)" stroke-width="2"/>
      <g class="tt"><rect x="${p.box.x}" y="${p.box.y}" width="${p.box.w}" height="${p.box.h}" rx="10" fill="var(--tip-bg)"/>
        <text x="${p.box.x + 12}" y="${p.box.y + 19}" font-size="13" fill="var(--tip-fg)" font-weight="600">${p.day + (p.round ? ' · ' + p.round : '')}</text>
        <text x="${p.box.x + 12}" y="${p.box.y + 35}" font-size="13" fill="var(--tip-sub)">${C.fmtScore(p.v)} / 10</text>
        <text x="${p.box.x + 12}" y="${p.box.y + 50}" font-size="12" fill="var(--tip-sub)" font-weight="600">Open scorecard ›</text></g></a>`);
    const first = m.first, last = m.last;
    return html`<svg class="hw-chart" viewBox="0 0 ${m.w} ${m.h}" width="100%" role="img" aria-label="${title}" style="aspect-ratio:${m.w} / ${m.h}">
      <title>${title}</title>
      ${grid}${yl}
      <line x1="${m.left}" x2="${m.right}" y1="${m.strongY}" y2="${m.strongY}" stroke="var(--text-3)" stroke-width="1.5" stroke-dasharray="6 4"/>
      <text x="${m.right + 6}" y="${m.strongY}" font-size="13" font-weight="600" fill="var(--text-2)" dominant-baseline="middle">Strong · ${C.STRONG}</text>
      ${xl}
      ${m.points.length > 1 ? html`<polyline class="draw" pathLength="1" points="${m.poly}" fill="none" stroke="var(--chart)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>` : ''}
      ${m.points.length > 1 ? html`<text x="${first.x}" y="${first.y + 22}" text-anchor="middle" font-size="13" font-weight="600" fill="var(--text-2)">${C.fmtScore(first.v)}</text>` : ''}
      <text x="${last.x + 12}" y="${last.y - 12}" font-size="15" font-weight="700" fill="var(--ink)" text-anchor="${last.x > m.right - 40 ? 'end' : 'start'}">${C.fmtScore(last.v)}</text>
      ${dots}</svg>`;
  }

  const statsHtml = s => html`<div class="hw-stats">
    <div class="hw-stat"><b>${s.now} <small>/ 10</small></b><span>Now · ${s.nowDay}</span></div>
    <div class="hw-stat"><b>${s.change}</b><span>${s.changeNote}</span></div>
    <div class="hw-stat"><b>${s.togo}</b><span>${s.togoNote}</span></div></div>`;

  const listHtml = (rows, speaking) => html`<div><h3 class="hw-h">All interviews <span class="hw-sub">· newest first</span></h3>
    <div class="hw-list" role="list">
      ${speaking ? html`<div class="irow erow hw-head" aria-hidden="true"><span>Date</span><span>Round</span><span class="r">English</span><span class="r">Fillers / min</span><span class="r">Pause</span><span class="r">Words / min</span><span></span></div>` : ''}
      ${rows.map(r => speaking
        ? html`<a class="irow erow" role="listitem" href="${'#/reports/' + r.scorecard}"><strong>${r.day}</strong><span>${r.main}${r.sub ? html` <span class="mute">· ${r.sub}</span>` : ''}</span><strong class="r">${r.score}</strong><span class="r">${r.fillers}</span><span class="r">${r.pause}</span><span class="r">${r.wpm}</span><span class="mute" aria-hidden="true">›</span></a>`
        : html`<a class="irow" role="listitem" href="${'#/reports/' + r.scorecard}"><strong>${r.day}</strong><span>${r.main}${r.sub ? html` <span class="mute">· ${r.sub}</span>` : ''}</span><strong class="r">${r.score}</strong><span class="r ${r.dir}">${r.delta ? html`<span class="${r.dir === 'down' ? 'dn' : ''}">${r.delta}</span>` : ''}</span><span class="mute" aria-hidden="true">›</span></a>`)}
    </div></div>`;

  function open(opts) {
    const w = openWindow(opts);
    w.el.addEventListener('click', e => { if (e.target.closest('a[href^="#/reports/"]')) w.close(); });   // the page opens the scorecard
    return w;
  }

  function score(S) {
    const entries = S.progress.entries || [], m = C.scoreChart(entries, 'overall'), st = C.scoreStats(entries, 'overall');
    if (!m) return;
    const title = 'Overall score in each of the last ' + m.points.length + ' interviews, from ' + C.fmtScore(m.first.v) + ' on ' + m.first.day + ' to ' + C.fmtScore(m.last.v) + ' on ' + m.last.day + '. Strong starts at ' + C.STRONG + '.';
    return open({title: 'Overall score', sub: 'Each dot is one interview. Click a dot or a row to open its scorecard.',
      body: html`${statsHtml(st)}${chartSvg(m, title)}${listHtml(C.interviewRows(entries, 'overall'), false)}`});
  }

  function speaking(S) {
    const entries = S.progress.entries || [], m = C.scoreChart(entries, 'english', {h: 300}), st = C.scoreStats(entries, 'english');
    if (!m) return;
    const title = 'English score in each of the last ' + m.points.length + ' interviews, from ' + C.fmtScore(m.first.v) + ' on ' + m.first.day + ' to ' + C.fmtScore(m.last.v) + ' on ' + m.last.day + '. Strong starts at ' + C.STRONG + '.';
    const figs = C.speakingFigures(entries), conf = C.confidenceLine(entries);
    return open({title: 'Speaking', sub: 'How your spoken English changed. Each dot is one interview. Click a dot or a row to open its scorecard.',
      body: html`${statsHtml(st)}${chartSvg(m, title)}
        <div><h3 class="hw-h">How you speak</h3>
          <div class="hw-figs">${figs.map(f => html`<div class="hw-fig"><strong>${f.title}</strong><span class="hw-note">${f.text}${f.hint}</span>
            ${f.chart ? html`<svg viewBox="0 0 ${f.chart.w} ${f.chart.h}" width="100%" role="img" aria-label="${f.alt}" style="aspect-ratio:${f.chart.w} / ${f.chart.h}"><title>${f.alt}</title>
              <polyline class="draw" pathLength="1" points="${f.chart.poly}" fill="none" stroke="var(--chart)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
              <line x1="0" x2="${f.chart.w}" y1="${f.chart.h - 1}" y2="${f.chart.h - 1}" stroke="var(--line)" stroke-width="1"/>
              <circle cx="${f.chart.last.x}" cy="${f.chart.last.y}" r="4.5" fill="var(--chart)" stroke="var(--chart-ring)" stroke-width="2"/></svg>
            <span class="hw-axis" aria-hidden="true"><span>${f.from}</span><span>${f.to}</span></span>` : html`<span class="hw-note">A chart shows after two interviews.</span>`}</div>`)}</div>
          ${conf ? html`<p class="hw-conf">Confidence (estimate): <strong>${conf.level}</strong>${conf.tail}</p>` : ''}</div>
        ${listHtml(C.interviewRows(entries, 'english'), true)}`});
  }

  /* ---------- Subjects ---------- */

  const PENCIL = raw('<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></svg>');

  function subjects(S, {onChange} = {}) {
    let model = C.subjectsModel(S.progress), changed = false;
    const openSubs = new Set();
    const firstWeak = model.find(s => s.hasRating);
    if (firstWeak) openSubs.add(firstWeak.name);        // the weakest subject opens first (PROG-05)
    let renaming = null, msg = null, dragId = null;
    const cov = C.topicsCovered(S.progress);

    const topicRow = t => html`<div class="row trow2" data-tid="${t.id}" draggable="${renaming === t.id ? 'false' : 'true'}" title="${t.name}">
      <span class="tname">${renaming === t.id
        ? html`<input class="rn-in" data-rn="${t.id}" aria-label="${'New name for ' + t.name}" autocomplete="off" spellcheck="false" maxlength="80" value="${t.name}">`
        : html`<span>${t.name}</span>${t.little ? html`<span class="ld">little data</span>` : ''}<button type="button" class="rn-b" data-act="rename" data-tid="${t.id}" aria-label="${'Rename ' + t.name}">${PENCIL}</button>`}</span>
      <span class="bar ${t.status === 'weak' ? 'bw' : ''}" aria-hidden="true">${t.rating !== null ? html`<span style="width:${t.pct}%"></span>` : ''}</span>
      <span>${t.rating === null ? '–' : (Math.round(t.rating * 10) / 10).toFixed(1)}</span>
      <span class="st2 ${t.status === 'none' ? 'lu' : ''}"><span class="ar" aria-hidden="true">${t.arrow}</span>${t.label}${t.trend ? html`<span class="sr-only">${t.trend === 'up' ? ', going up' : t.trend === 'down' ? ', going down' : ', steady'}</span>` : ''}</span></div>`;

    const body = () => html`<section aria-label="Subjects" class="hw-subj">
      <div class="row srh" aria-hidden="true"><span>Subject</span><span>Rating</span><span></span><span>Topics · status</span></div>
      <div class="slist">${model.map(s => html`<div class="row subj" data-sid="${s.name}">
        <span class="sname"><button type="button" class="chevb" data-act="toggle" data-sid="${s.name}" aria-expanded="${openSubs.has(s.name) ? 'true' : 'false'}" aria-label="${(openSubs.has(s.name) ? 'Hide' : 'Show') + ' the topics of ' + s.name}"><span class="chev" aria-hidden="true">›</span></button>
          <button type="button" class="nm nmb" tabindex="-1" data-act="toggle" data-sid="${s.name}">${s.name}</button></span>
        <span class="bar" aria-hidden="true">${s.hasRating ? html`<span style="width:${s.pct}%"></span>` : ''}</span>
        <span>${s.rText}</span><span class="tested">${s.label}</span></div>
        <div class="tw ${openSubs.has(s.name) ? 'open' : ''}" data-sid="${s.name}"><div class="tw-in"><div class="topics ${s.topics.length ? '' : 'notop'}">${s.topics.map(topicRow)}</div></div></div>`)}</div>
      ${model.length ? '' : html`<p class="soft">No topics yet. They appear after your first interview.</p>`}</section>`;

    const foot = () => (msg ? html`<div class="estatus" role="status">${msg.text}${msg.undo ? html`<button type="button" class="btn ghost sm" data-act="undo">Undo</button>` : ''}</div>` : '');
    const sub = 'Based on ' + cov.interviews + ' interview' + (cov.interviews === 1 ? '' : 's') + (cov.since ? ' since ' + cov.since : '') + '. Click the arrow next to a subject to see its topics. To move a topic, drag it: a row of subjects appears at the bottom, drop it on one. Drop it on another topic to merge them. Use the pencil to rename a topic.';
    const w = open({title: 'Topics covered', sub, size: 'ewin', body: body(), foot: foot(), onClose: () => { if (changed && onChange) onChange(); }});
    const winEl = w.el.querySelector('.win'), bodyEl = w.body;
    let footEl = w.el.querySelector('.win-foot');
    const paint = (keepScroll = true) => {
      const top = bodyEl.scrollTop;
      setHtml(bodyEl, body());
      if (keepScroll) bodyEl.scrollTop = top;
      if (msg) {
        if (!footEl) { footEl = document.createElement('div'); footEl.className = 'win-foot'; winEl.appendChild(footEl); }
        setHtml(footEl, foot());
      } else if (footEl) { footEl.remove(); footEl = null; }
      if (renaming) { const i = bodyEl.querySelector('input[data-rn]'); if (i) { i.focus(); i.select(); } }
    };
    const find = id => { for (const s of model) for (const t of s.topics) if (t.id === id) return t; return null; };
    const reload = async () => {
      S.progress = await api.get('/api/progress');
      model = C.subjectsModel(S.progress); changed = true; S.cov = C.topicsCovered(S.progress);
    };
    let lastUndo = null;
    const say = (text, undo) => { msg = {text, undo: !!undo}; lastUndo = undo || null; };
    const fail = e => { msg = {text: (e && e.message) || 'This did not work. Try again.'}; lastUndo = null; };

    async function doRename(id, name) {
      const t = find(id); renaming = null;
      name = String(name || '').trim();
      if (!t || !name || name === t.name) { paint(); return; }
      try {
        await api.patch('/api/topics/' + encodeURIComponent(id), {name});
        const old = t.name, sid = id;
        await reload();
        say('Renamed “' + old + '” to “' + name + '”.', async () => { await api.patch('/api/topics/' + encodeURIComponent(sid), {name: old}); await reload(); say('Renamed back to “' + old + '”.'); });
      } catch (e) {
        fail(e.code === 'conflict' || e.status === 409 ? Object.assign(new Error('A topic with this name already exists. Merge them instead: drag this topic onto it.'), {}) : e);
      }
      paint();
    }

    async function doMove(id, subject) {
      const t = find(id);
      if (!t || t.subject === subject) return;
      const was = t.subject;
      try {
        await api.patch('/api/topics/' + encodeURIComponent(id), {subject});
        await reload(); openSubs.add(subject);
        say('Moved “' + t.name + '” to ' + subject + '.', async () => { await api.patch('/api/topics/' + encodeURIComponent(id), {subject: was}); await reload(); say('Moved “' + t.name + '” back to ' + was + '.'); });
      } catch (e) { fail(e); }
      paint();
    }

    async function doMerge(id, intoId) {
      const a = find(id), b = find(intoId);
      if (!a || !b || a === b) return;
      const ok = await confirmWindow({title: 'Merge these topics?', text: '“' + a.name + '” will be merged into “' + b.name + '”. Every score of “' + a.name + '” will count for “' + b.name + '”. This cannot be undone.', ok: 'Merge'});
      if (!ok) return;
      try {
        await api.post('/api/topics/' + encodeURIComponent(id) + '/merge', {into: intoId});
        await reload(); say('Merged “' + a.name + '” into “' + b.name + '”.');
      } catch (e) { fail(e); }
      paint();
    }

    // Clicks: open or close a subject, the pencil, Undo.
    on(w.el, 'click', '[data-act]', async (e, b) => {
      const act = b.dataset.act;
      if (act === 'toggle') {
        const sid = b.dataset.sid;
        if (openSubs.has(sid)) openSubs.delete(sid); else openSubs.add(sid);
        const open = openSubs.has(sid);
        for (const el of w.el.querySelectorAll('.tw')) if (el.dataset.sid === sid) el.classList.toggle('open', open);
        for (const el of w.el.querySelectorAll('.chevb')) if (el.dataset.sid === sid) { el.setAttribute('aria-expanded', open ? 'true' : 'false'); el.setAttribute('aria-label', (open ? 'Hide' : 'Show') + ' the topics of ' + sid); }
      } else if (act === 'rename') {
        renaming = b.dataset.tid; paint();
      } else if (act === 'undo') {
        const f = lastUndo; lastUndo = null; msg = null;
        if (f) { try { await f(); } catch (err) { fail(err); } }
        paint();
      }
    });
    // Rename: Enter saves, Escape cancels (and does not close the window), leaving the box saves.
    w.el.addEventListener('keydown', e => {
      const inp = e.target.closest && e.target.closest('input[data-rn]');
      if (!inp) return;
      if (e.key === 'Enter') { e.preventDefault(); inp.dataset.done = '1'; doRename(inp.dataset.rn, inp.value); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); inp.dataset.done = '1'; renaming = null; paint(); }
    }, true);
    w.el.addEventListener('focusout', e => {
      const inp = e.target.closest && e.target.closest('input[data-rn]');
      if (inp && !inp.dataset.done && renaming === inp.dataset.rn) { inp.dataset.done = '1'; doRename(inp.dataset.rn, inp.value); }
    });

    // Drag a topic: a row of subjects shows at the bottom; drop on one to move, on another topic to merge.
    let bar = null;
    const hideBar = () => { if (bar) { bar.remove(); bar = null; } w.el.querySelectorAll('.dropt,.dragging').forEach(n => n.classList.remove('dropt', 'dragging')); dragId = null; };
    w.el.addEventListener('dragstart', e => {
      const row = e.target.closest && e.target.closest('.trow2[data-tid]');
      if (!row || renaming) { return; }
      dragId = row.dataset.tid; row.classList.add('dragging');
      if (e.dataTransfer) { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragId); }
      const t = find(dragId); if (!t) return;
      bar = document.createElement('div'); bar.className = 'dragbar';
      setHtml(bar, html`<span>Drop “${t.name}” on a subject to move it:</span>${model.filter(s => s.name !== t.subject).map(s => html`<button type="button" class="dchip" tabindex="-1" data-drop-sub="${s.name}">${s.name}</button>`)}`);
      winEl.appendChild(bar);
    });
    w.el.addEventListener('dragend', hideBar);
    w.el.addEventListener('dragover', e => {
      if (!dragId) return;
      const target = e.target.closest && e.target.closest('[data-drop-sub], .trow2[data-tid]');
      w.el.querySelectorAll('.dropt').forEach(n => n.classList.remove('dropt'));
      if (!target) return;
      const tid = target.dataset.tid;
      if (tid && tid === dragId) return;
      e.preventDefault(); target.classList.add('dropt');
    });
    w.el.addEventListener('drop', e => {
      if (!dragId) return;
      const id = dragId, chip = e.target.closest && e.target.closest('[data-drop-sub]'), row = e.target.closest && e.target.closest('.trow2[data-tid]');
      const subRow = e.target.closest && e.target.closest('.subj[data-sid]');
      e.preventDefault(); hideBar();
      if (chip) doMove(id, chip.dataset.dropSub);
      else if (subRow) doMove(id, subRow.dataset.sid);
      else if (row && row.dataset.tid !== id) {
        const a = find(id), b = find(row.dataset.tid);
        if (a && b && a.subject !== b.subject) { say('Topics of different subjects cannot be merged. Move “' + a.name + '” to ' + b.subject + ' first.'); paint(); }
        else doMerge(id, row.dataset.tid);
      }
    });
    return w;
  }

  // ---------- English patterns (DAILY-17) ----------

  /**
   * The window: patterns (5 or more samples, the most seen lately first), then "Not patterns yet" ("2 of 5 samples"), then "Not a mistake".
   * A row opens: the rule, the right pattern, every sample, and the wrong count per session. opts: {onChange}.
   */
  async function patterns(opts) {
    const o = opts || {};
    let list = [];
    try { list = ((await api.get('/api/english/patterns', {query: {status: 'all'}})) || {}).patterns || []; }
    catch (e) { toast((e && e.message) || 'Could not read your English patterns.'); return; }
    let msg = null, timer = 0, changed = false, lastId = null;
    const opened = new Set(), details = {};
    const group = () => C.patternGroups(list);
    const chartHtml = (id, label) => {
      const d = details[id], m = d && d.chart ? C.miniChart(d.chart, 360, 90) : null;
      if (!d) return '';
      if (!m) return html`<p class="pr">A chart shows after two sessions.</p>`;
      const alt = label + ': wrong ' + d.chart.join(', ') + ' in your last ' + d.chart.length + ' sessions, oldest first.';
      return html`<div class="pc"><span class="pc-k">Wrong, in each interview or practice (oldest first)</span><svg viewBox="0 0 ${m.w} ${m.h}" width="100%" role="img" aria-label="${alt}" style="aspect-ratio:${m.w} / ${m.h}"><title>${alt}</title>
        <polyline points="${m.poly}" fill="none" stroke="var(--chart)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
        <circle cx="${m.last.x}" cy="${m.last.y}" r="4.5" fill="var(--chart)" stroke="var(--chart-ring)" stroke-width="2"/></svg><span class="pc-k">${C.chartWords(d.chart)}</span></div>`;
    };
    const detailHtml = p => {
      const d = details[p.id];
      return html`<div class="pd"><div class="pd-b"><span class="pc-k">The rule</span><span>${p.rule}</span></div>
        ${p.frame ? html`<div class="pd-b"><span class="pc-k">The right pattern</span><strong>${p.frame}</strong></div>` : ''}
        ${!d ? html`<p class="pr">Loading your samples…</p>` : d.error ? html`<p class="pr">${d.error}</p>` : html`
          <div class="pd-b"><span class="pc-k">Your sentences, said the right way · ${d.samples.length}</span>
            <ul class="psm">${d.samples.map(x => html`<li><div class="pe"><span>You said: “${x.said}”</span><span>${x.better}</span></div>
              ${x.why ? html`<div class="pw">${x.why}</div>` : ''}
              <div class="pq">${x.q ? html`“${x.q}” · ` : 'Question not recorded · '}${x.where}${x.date ? ' · ' + x.date : ''}${x.href ? html` · <a href="${x.href}" data-close>Scorecard</a>` : ''}</div></li>`)}</ul></div>
          ${chartHtml(p.id, p.label)}`}
        <div class="pf"><button type="button" class="btn ghost sm" data-hide="${p.id}" aria-label="${'Not a mistake: hide ' + p.label}">Hide: not a mistake</button></div></div>`;
    };
    const row = p => {
      const on = opened.has(p.id);
      return html`<li class="pat${on ? ' on' : ''}"><button type="button" class="ph" data-open="${p.id}" aria-expanded="${on ? 'true' : 'false'}">
          <strong>${p.label}</strong><span>${p.level === 'pattern' ? p.lately : p.progress}</span><i class="chev" aria-hidden="true"></i></button>
        ${on ? detailHtml(p) : (p.said ? html`<div class="pe"><span>You said: “${p.said}”</span><span>${p.better}</span></div>` : '')}</li>`;
    };
    const body = () => {
      const g = group();
      return html`<section class="pgrp" aria-labelledby="pt-a"><h3 id="pt-a">Your patterns · ${g.patterns.length}</h3>
        <p class="pr">Mistakes you made in 5 or more sentences. The one you made most lately is first.</p>
        ${g.patterns.length ? html`<ul class="pats">${g.patterns.map(row)}</ul>`
          : html`<p class="pr">No pattern yet. A mistake becomes a pattern when it shows in 5 of your sentences, from interviews and explain practice.</p>`}</section>
        ${g.fresh.length ? html`<section class="pgrp" aria-labelledby="pt-n"><h3 id="pt-n">Not patterns yet · ${g.fresh.length}</h3>
          <p class="pr">These came up fewer than 5 times. They are kept, and become patterns at 5 samples.</p><ul class="pats">${g.fresh.map(row)}</ul></section>` : ''}
        ${g.hidden.length ? html`<section class="pgrp" aria-labelledby="pt-h"><h3 id="pt-h">Not a mistake · ${g.hidden.length}</h3><div class="pr">Still counted, but never shown in your patterns or in today's focus.</div>
          <ul class="plite">${g.hidden.map(p => html`<li><span>${p.label}<small>${p.rule}</small></span><button type="button" class="btn ghost sm" data-show="${p.id}">Show again</button></li>`)}</ul></section>` : ''}`;
    };
    const foot = () => html`<div class="estatus" role="status">${msg ? msg.text : ''}${msg && msg.undo ? html`<button type="button" class="btn ghost sm" data-undo>Undo</button>` : ''}</div><button type="button" class="btn" data-close>Done</button>`;
    const w = openWindow({
      title: 'English patterns', sub: 'Mistakes that keep coming up while you explain. Open one to see the right pattern and every sentence of yours.',
      body: body(), foot: foot(), onClose: () => { clearTimeout(timer); if (changed && o.onChange) o.onChange(); },
    });
    const paint = () => { setHtml(w.body, body()); const f = w.el.querySelector('.win-foot'); if (f) setHtml(f, foot()); };
    async function setHidden(id, hidden, undo) {
      const p = list.find(x => x.id === id);
      try {
        const r = await api.put('/api/english/patterns/' + encodeURIComponent(id), {hidden});
        if (r) list = list.map(x => (x.id === id ? r : x));
        changed = true;
        clearTimeout(timer);
        msg = hidden ? {text: '“' + (p ? p.label : id) + '” is hidden from your patterns and today\'s focus.', undo: true} : {text: undo ? 'Undone.' : '“' + (p ? p.label : id) + '” is active again.', undo: false};
        timer = setTimeout(() => { msg = null; if (!w.el.isConnected) return; paint(); }, hidden ? 10000 : 4000);
        lastId = hidden ? id : null;
      } catch (e) { msg = {text: (e && e.message) || 'This did not work. Try again.'}; }
      paint();
    }
    async function toggle(id) {
      if (opened.has(id)) { opened.delete(id); paint(); return; }
      opened.add(id); paint();
      if (details[id]) return;
      try { details[id] = C.patternDetail(await api.get('/api/english/patterns/' + encodeURIComponent(id))); }
      catch (e) { details[id] = {error: (e && e.message) || 'Could not read the samples.'}; }
      paint();
    }
    on(w.el, 'click', '[data-open],[data-hide],[data-show],[data-undo]', (e, b) => {
      if (b.dataset.open) toggle(b.dataset.open);
      else if (b.dataset.hide) setHidden(b.dataset.hide, true);
      else if (b.dataset.show) setHidden(b.dataset.show, false);
      else if (lastId) setHidden(lastId, false, true);
    });
    return w;
  }

  return {score, speaking, subjects, patterns};
})();
