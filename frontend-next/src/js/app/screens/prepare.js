// Prepare (SETUP-13): two cards, From my notes and Industry interview, each with only its own settings; saved with
// PUT /api/settings as they change (SETUP-12). Notes and resume panels live in 50-notes.js.
// "Practise weak topics" (F10) writes settings (type notes, ask weak, weak {...}) and then opens #/prepare.
{
  const MODES = [
    ['notes', 'From my notes', 'Learn your notes. Questions come only from the notes and chapters you choose, or from your weak topics.', 'Uses: your notes · no role, round or resume'],
    ['industry', 'Industry interview', 'A real interview for a job: the questions a panel asks for your role, experience and round.', 'Uses: your resume, My answers and My stories · no notes'],
  ];
  const ASK = [['notes', 'Topics from my notes'], ['weak', 'Weak topics'], ['both', 'Both']];
  const ROUNDS = [['screening', 'Screening'], ['technical', 'Technical'], ['coding', 'Coding'], ['design', 'System design'], ['managerial', 'Managerial'], ['hr', 'HR'], ['mixed', 'Mixed']];
  const ROUND_NOTES = {
    screening: 'A short first call: your background, your projects and a few basics.',
    technical: 'Concepts and your projects, the way a technical panel asks them.',
    coding: 'A Java problem in the editor, with Run and Submit.',
    managerial: 'Situations and your stories: STAR, decisions, working with people.',
    hr: 'About you, your stories and your plans. No technical questions.',
    mixed: 'About 70% technical first, then about 30% HR.',
  };
  const STYLES = [['friendly', 'Friendly'], ['professional', 'Professional'], ['tough', 'Tough'], ['auto', 'Auto']];
  const STYLE_NOTES = {
    friendly: 'Warm and patient: easy follow-ups, lots of time.',
    professional: 'Like most real panels: polite, to the point, a fair follow-up on every answer.',
    tough: 'Pushes on every answer and asks "why" until it finds the edge of what you know.',
    auto: 'Starts Friendly and gets tougher as your scores rise.',
  };
  const EXPS = [['fresher', 'Fresher (0–1 year)'], ['junior', '1–3 years'], ['mid', '3–5 years'], ['senior', '5+ years']];
  const ASK_NOTES = n => ({
    notes: 'The ' + n.topicsText + ' in the notes you ticked on the left.',
    weak: 'Only the weak topics below. Your notes are used where they cover a topic; a topic they do not cover is asked the way the industry asks it.',
    both: 'The weak topics below first, then the ' + n.topicsText + ' in your ticked notes. Usually one of the two is enough.',
  });
  const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
  const dmy = at => new Date(at).toLocaleDateString('en-GB', {day: 'numeric', month: 'short'});
  const key = (subject, topic) => (subject + '\u0000' + topic).toLowerCase();

  screen({
    path: '/prepare', tab: 'prepare', title: 'Prepare',
    async render(ctx) {
      const [saved, progress, cfg] = await Promise.all([
        api.find('/api/settings'), api.get('/api/progress').catch(() => null), api.get('/api/config').catch(() => null)]);
      const prov = cfg && (cfg.providers || []).find(p => p.id === (cfg.chain || [])[0]) || cfg && (cfg.providers || []).find(p => p.ready);
      ctx.P = {s: C.normalizeSettings(saved), progress, aiName: prov ? prov.name : '', customOpen: false, panels: [], offs: [], timer: 0};
      const m = ctx.P.s.mins;
      ctx.P.customOpen = !C.LENGTHS.includes(m) && !ctx.P.s.untilDone;
      return html`<div class="wrap prep">
  <div class="stack" style="gap:6px"><h1>Prepare</h1><div class="lead" style="margin:0">Two kinds of practice. Pick one: the page shows only what that one needs.</div></div>
  <div class="modes" role="group" aria-label="What do you want to practise?" data-modes></div>
  <div class="prep-cols"><div class="prep-left" data-left></div><section class="prep-right" data-right></section></div>
</div>`;
    },
    mount(el, ctx) {
      const P = ctx.P, S = () => P.s;
      const left = $('[data-left]', el), right = $('[data-right]', el), modes = $('[data-modes]', el);
      const used = () => NotesStore.notes.filter(n => n.use);
      const dctx = () => {
        const u = used(), sections = u.reduce((a, n) => a + chosenFor(n), 0), weak = (S().weak && S().weak.topics.length) || 0;
        const topics = C.untilDoneEstimate(sections).topics;
        return {notes: u.length, sections, topics: sections ? topics : 0, weak, hasResume: !!NotesStore.resume, useResume: !!(NotesStore.resume && NotesStore.resume.use),
          reading: !NotesStore.loaded || NotesStore.pending.some(p => !p.resume)};
      };

      // ---- saving
      const flush = async () => {
        if (!P.timer) return;
        clearTimeout(P.timer); P.timer = 0;
        try { await api.put('/api/settings', S()); } catch (e) { toast(e.message || 'Could not save your settings.'); }
      };
      const save = () => { clearTimeout(P.timer); P.timer = setTimeout(() => { P.timer = 0; api.put('/api/settings', S()).catch(e => toast(e.message || 'Could not save your settings.')); }, 300); };
      const set = (patch, redraw = true) => { P.s = Object.assign({}, S(), patch); save(); if (redraw) drawRight(); else drawDerived(); };

      // ---- the two cards
      const drawModes = () => setHtml(modes, html`${MODES.map(m => html`<button type="button" class="${cls('mode', {on: S().type === m[0]})}" aria-pressed="${S().type === m[0] ? 'true' : 'false'}" data-mode="${m[0]}">
  <span class="mr" aria-hidden="true"></span><span class="mt"><strong>${m[1]}</strong><span>${m[2]}</span><small>${m[3]}</small></span></button>`)}`);

      // ---- left column: notes, or resume and My answers
      const drawLeft = () => {
        P.panels.forEach(p => p.destroy()); P.panels = [];
        if (S().type === 'notes') {
          setHtml(left, html`<div data-notes-panel></div>`);
          P.panels.push(mountNotesPanel($('[data-notes-panel]', left)));
        } else {
          setHtml(left, html`<div data-resume-panel></div>
<section class="box" aria-labelledby="ma" style="gap:10px"><div class="boxh"><h2 id="ma">My answers</h2><span class="sub">Ready answers for questions every interview has</span></div>
  <a class="btn ghost" href="${href('answers')}" style="align-self:flex-start">Open My answers</a></section>`);
          P.panels.push(mountResumePanel($('[data-resume-panel]', left)));
        }
      };

      // ---- right column: the settings
      const optGroup = (k, label, list, cur, extra) => html`<div><div class="lbl">${label}</div>
  <div role="group" aria-label="${label}" class="optrow">${list.map(([v, t]) => html`<button type="button" class="${cls('opt', {on: String(v) === String(cur)})}" aria-pressed="${String(v) === String(cur) ? 'true' : 'false'}" data-opt="${k}:${v}">${t}</button>`)}</div>
  ${extra || ''}</div>`;
      const lenBlock = () => {
        const s = S(), notes = s.type === 'notes';
        const cur = s.untilDone && notes ? 'all' : P.customOpen || !C.LENGTHS.includes(s.mins) ? 'custom' : s.mins;
        const list = C.LENGTHS.map(n => [n, String(n)]).concat([['custom', 'Custom']], notes ? [['all', 'Until all topics are done']] : []);
        return optGroup('len', 'Length (minutes)', list, cur, html`${cur === 'custom' ? html`<label class="custom"><input class="field" type="number" min="1" max="240" value="${s.mins}" data-custom aria-label="Custom length in minutes"><span>minutes · 1 to 240</span></label>` : ''}
  <div data-est></div>`);
      };
      const voiceSelect = () => {
        const s = S(), vs = (window.speechSynthesis ? speechSynthesis.getVoices() : []).filter(v => /^en/i.test(v.lang))
          .sort((a, b) => (/en-IN/i.test(b.lang) - /en-IN/i.test(a.lang)) || a.name.localeCompare(b.name));
        const cur = s.voiceOn ? s.voice : '\u0001off';
        return html`<label><div class="lbl">Voice</div><select class="sel" data-sel="voice"><button type="button" class="sel-btn"><selectedcontent></selectedcontent><span class="chev" aria-hidden="true">▾</span></button>
  <option value="" ${cur === '' ? raw('selected') : ''}>Default · en-IN</option>
  ${vs.map(v => html`<option value="${v.name}" ${cur === v.name ? raw('selected') : ''}>${v.name} · ${v.lang}${v.localService ? '' : ' (online)'}</option>`)}
  ${cur && cur !== '\u0001off' && !vs.some(v => v.name === cur) ? html`<option value="${cur}" selected>${cur}</option>` : ''}
  <option value="\u0001off" ${cur === '\u0001off' ? raw('selected') : ''}>Voice off: read only</option></select></label>`;
      };
      const weakBox = () => {
        const w = S().weak, has = !!(w && w.topics.length);
        const when = w && w.ref && P.progress ? (P.progress.entries.find(e => e.scorecard === w.ref) || {}).at : 0;
        return html`<div class="${cls('fbox', {none: !has})}" role="region" aria-label="Weak topics">
  <div class="fhead"><strong>Weak topics</strong><span>${C.weakFromText(w, when ? dmy(when) : '')}</span></div>
  ${has ? html`<div class="fchips">${w.topics.map((t, i) => html`<span class="fchip"><small>${t.subject} ›</small><span>${t.topic}</span><button type="button" class="fx" data-rm="${i}" aria-label="Remove ${t.topic}">×</button></span>`)}</div>` : ''}
  <div class="fnote">${has ? (S().ask === 'weak' ? 'The interview asks only about ' + (w.topics.length === 1 ? 'this topic.' : 'these topics.') : 'Asked first, before your notes.')
    : 'None chosen yet. Choose them from your weakest subjects and your recent interviews, or press "Practise weak topics" on a scorecard.'}</div>
  <div class="flinks"><button type="button" class="flink" data-act="pick">${has ? 'Change weak topics' : 'Choose weak topics'}</button>${has ? html`<button type="button" class="flink" data-act="clear">Clear</button>` : ''}</div>
</div>`;
      };
      const drawRight = () => {
        const s = S(), notes = s.type === 'notes', d = dctx();
        const topicsText = plural(d.topics, 'topic');
        const focus = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.opt : null;
        const rows = notes ? html`
  <h2>Notes interview settings</h2>
  ${optGroup('ask', 'Ask about', ASK, s.ask, html`<div class="hint">${ASK_NOTES({topicsText})[s.ask]}</div>`)}
  ${s.ask !== 'notes' ? weakBox() : ''}` : html`
  <h2>Industry interview settings</h2>
  <div class="two"><label><div class="lbl">Role</div><input class="field" data-text="role" value="${s.role}" maxlength="80" placeholder="For example: Java Developer"></label>
    <label><div class="lbl">Experience</div><select class="sel" data-sel="exp"><button type="button" class="sel-btn"><selectedcontent></selectedcontent><span class="chev" aria-hidden="true">▾</span></button>${EXPS.map(([v, t]) => html`<option value="${v}" ${s.exp === v ? raw('selected') : ''}>${t}</option>`)}</select></label></div>
  ${optGroup('round', 'Round', ROUNDS, s.round, html`<div class="hint">${s.round === 'design' ? (s.exp === 'fresher' || s.exp === 'junior' ? 'Under 3 years of experience this is low-level design: classes, interfaces and design patterns.' : 'Design a system out loud, with a design notes box: parts, data, scale and trade-offs.') : ROUND_NOTES[s.round]}</div>`)}`;
        const rest = html`
  ${optGroup('style', 'Interviewer', STYLES, s.style, html`<div class="hint">${STYLE_NOTES[s.style]}</div>`)}
  ${lenBlock()}
  ${notes ? '' : html`<label><div class="lbl">Target company <span class="opt-t">(optional)</span></div><input class="field" data-text="company" value="${s.company}" maxlength="80" placeholder="A typical software company in India"></label>`}
  <div class="stack" style="gap:10px">
    ${notes ? html`<label class="chk"><input type="checkbox" data-chk="handsOn" ${s.handsOn ? raw('checked') : ''}><span>Hands-on tasks with a timer <small>small practical tasks on important topics</small></span></label>`
      : html`<label class="chk"><input type="checkbox" data-chk="intro" ${s.intro ? raw('checked') : ''}><span>Start with "Tell me about yourself"</span></label>`}
    <label class="chk"><input type="checkbox" data-chk="practice" ${s.practice ? raw('checked') : ''}><span>Practice mode: feedback after each answer</span></label></div>
  <div class="two">
    <label><div class="lbl">Language</div><select class="sel" data-sel="lang"><button type="button" class="sel-btn"><selectedcontent></selectedcontent><span class="chev" aria-hidden="true">▾</span></button><option value="en" ${s.lang === 'en' ? raw('selected') : ''}>English</option><option value="hinglish" ${s.lang === 'hinglish' ? raw('selected') : ''}>Hinglish</option></select></label>
    ${voiceSelect()}
  </div>
  ${s.lang === 'hinglish' ? html`<div class="hint" style="margin-top:-12px">The interviewer understands Hinglish answers; questions and feedback stay in English.</div>` : ''}
  <div class="row-c start-row" data-start></div>`;
        setHtml(right, html`${rows}${rest}`);
        drawDerived();
        if (focus) { const b = right.querySelector('[data-opt="' + focus.replace(/"/g, '') + '"]'); if (b) b.focus({preventScroll: true}); }
      };
      // the estimate and the Start button follow the notes, the resume and every change
      function drawDerived() {
        const s = S(), d = dctx(), est = C.lengthEstimate(s, d), why = C.startReason(s, d), lab = C.startLabels(s, d);
        const e = $('[data-est]', right), st = $('[data-start]', right);
        if (e) setHtml(e, est ? html`<div class="est">${est}</div>` : html``);
        if (st) setHtml(st, why ? html`<button type="button" class="btn big" disabled>${lab.text}</button><span class="startwarn" role="status">${why}</span>`
          : html`<button type="button" class="btn big" data-act="start">${lab.text}</button><span class="start-note">${lab.note}</span>`);
      }

      // ---- the weak topics window (SETUP-16)
      const openWeakWindow = () => {
        const cand = C.weakCandidates(P.progress || {topics: [], entries: []});
        let sel = ((S().weak || {}).topics || []).map(t => ({subject: t.subject, topic: t.topic})), q = '';
        const listed = new Set([...cand.weakest, ...cand.recent].map(t => key(t.subject, t.topic)));
        const extra = sel.filter(t => !listed.has(key(t.subject, t.topic)));
        const chosen = t => sel.some(x => key(x.subject, x.topic) === key(t.subject, t.topic));
        const hit = t => !q || (t.subject + ' ' + t.topic).toLowerCase().includes(q);
        const full = () => sel.length >= C.WEAK_MAX;
        const row = (t, meta) => html`<label class="frow"><input type="checkbox" data-k="${t.subject}" data-t="${t.topic}" ${chosen(t) ? raw('checked') : ''} ${!chosen(t) && full() ? raw('disabled') : ''} aria-label="${t.subject} › ${t.topic}">
  <span><small>${t.subject} ›</small> ${t.topic}</span><em>${meta}</em></label>`;
        const w = openWindow({
          title: 'Choose weak topics', sub: 'Only your weak topics. At most ' + C.WEAK_MAX + ' at a time.', size: 'small',
          body: html`<input class="field" type="search" data-q aria-label="Search weak topics" placeholder="Search weak topics, for example: join"><div class="fscroll" data-list></div>`,
          foot: html`<span class="fcount" data-count></span><button type="button" class="btn ghost" data-close>Cancel</button><button type="button" class="btn" data-use></button>`,
        });
        const list = $('[data-list]', w.el), count = $('[data-count]', w.el), use = $('[data-use]', w.el);
        const drawList = () => {
          const a = cand.weakest.filter(hit), b = cand.recent.filter(hit), c = extra.filter(hit);
          setHtml(list, html`${a.length ? html`<div class="fgrp">Weakest in your subjects</div>${a.map(t => row(t, t.rating.toFixed(1) + ' of 10'))}` : ''}
  ${b.length ? html`<div class="fgrp">Weak in your recent interviews</div>${b.map(t => row(t, t.score10.toFixed(1) + ' of 10 · ' + dmy(t.at)))}` : ''}
  ${c.length ? html`<div class="fgrp">Already chosen</div>${c.map(t => row(t, ''))}` : ''}
  ${!a.length && !b.length && !c.length ? html`<div class="empty"><strong>${q ? 'No topic matches "' + q + '".' : 'No weak topics yet'}</strong><span>${q ? '' : 'Weak topics show here after a few interviews, when a topic scores under 5 of 10.'}</span></div>` : ''}`);
          count.textContent = sel.length ? plural(sel.length, 'weak topic') + ' chosen' : 'Tick one or more weak topics';
          use.textContent = sel.length ? 'Use ' + plural(sel.length, 'topic') : (S().weak ? 'Use none' : 'Close');
        };
        on(list, 'change', 'input[type=checkbox]', (e, inp) => {
          const t = {subject: inp.dataset.k, topic: inp.dataset.t};
          sel = inp.checked ? sel.concat([t]) : sel.filter(x => key(x.subject, x.topic) !== key(t.subject, t.topic));
          drawList();
        });
        $('[data-q]', w.el).addEventListener('input', e => { q = e.target.value.trim().toLowerCase(); drawList(); });
        use.addEventListener('click', () => {
          const old = (S().weak || {}).topics || [], same = sel.length === old.length && sel.every(t => old.some(o => key(o.subject, o.topic) === key(t.subject, t.topic)));
          set({weak: sel.length ? (same ? S().weak : {from: 'chosen', ref: null, topics: sel}) : null});
          w.close();
        });
        drawList();
      };

      // ---- events
      const offs = P.offs;
      offs.push(
        on(el, 'click', '[data-mode]', (e, b) => { if (S().type !== b.dataset.mode) { set({type: b.dataset.mode}, false); drawModes(); drawLeft(); drawRight(); } }),
        on(el, 'click', '[data-opt]', (e, b) => {
          const [k, v] = [b.dataset.opt.slice(0, b.dataset.opt.indexOf(':')), b.dataset.opt.slice(b.dataset.opt.indexOf(':') + 1)];
          if (k === 'len') {
            if (v === 'all') { P.customOpen = false; set({untilDone: true}); }
            else if (v === 'custom') { P.customOpen = true; set({untilDone: false}); }
            else { P.customOpen = false; set({untilDone: false, mins: Number(v)}); }
          } else set({[k]: v});
        }),
        on(el, 'click', '[data-rm]', (e, b) => {
          const t = S().weak.topics.filter((x, i) => i !== Number(b.dataset.rm));
          set({weak: t.length ? Object.assign({}, S().weak, {topics: t}) : null});
        }),
        on(el, 'click', '[data-act=pick]', openWeakWindow),
        on(el, 'click', '[data-act=clear]', () => set({weak: null, ask: S().ask === 'both' ? 'notes' : S().ask})),
        on(el, 'click', '[data-act=start]', async () => { await flush(); await api.put('/api/settings', S()).catch(() => {}); navigate('#/interview?start=1'); }),
        on(el, 'input', '[data-text]', (e, i) => set({[i.dataset.text]: i.value}, false)),
        on(el, 'input', '[data-custom]', (e, i) => { const n = parseInt(i.value, 10); if (n >= 1 && n <= 240) set({mins: n}, false); }),
        on(el, 'change', '[data-custom]', (e, i) => { const n = Math.max(1, Math.min(240, parseInt(i.value, 10) || S().mins)); i.value = n; set({mins: n}, false); }),
        on(el, 'change', '[data-chk]', (e, i) => set({[i.dataset.chk]: i.checked}, false)),
        on(el, 'change', '[data-sel]', (e, i) => {
          const k = i.dataset.sel;
          if (k === 'voice') set(i.value === '\u0001off' ? {voiceOn: false} : {voiceOn: true, voice: i.value}, false);
          else set({[k]: i.value});
        }),
      );
      const sub = () => { if (document.body.contains(right)) drawDerived(); };
      NotesStore.subs.add(sub); P.sub = sub;
      if (window.speechSynthesis) { P.voices = () => { if (!right.contains(document.activeElement)) drawRight(); }; speechSynthesis.addEventListener('voiceschanged', P.voices); }
      drawModes(); drawLeft(); drawRight();
    },
    async unmount(el, ctx) {
      const P = ctx.P;
      if (!P) return;
      P.panels.forEach(p => p.destroy()); P.offs.forEach(f => f());
      NotesStore.subs.delete(P.sub);
      if (P.voices) speechSynthesis.removeEventListener('voiceschanged', P.voices);
      if (P.timer) { clearTimeout(P.timer); P.timer = 0; api.put('/api/settings', P.s).catch(() => {}); }
    },
  });
}
