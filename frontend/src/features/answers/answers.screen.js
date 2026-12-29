// My answers and My stories (DAILY-11, DAILY-12, DAILY-16, PROG-11; boards MyAnswers, MyStories): #/answers and #/stories.
// The user tells it in Hinglish, one AI call writes it in simple English (a story may ask up to 3 short questions first),
// then they practise saying it: one small AI call finds which key points and parts came up; time and fillers need no AI.
// The server keeps the items (/api/my-answers). Prompts and replies are in core features/answers/answers.logic.js.
import * as C from '../../logic.js';
import {$, setHtml, on, html, raw, cls} from '../../shared/util.js';
import {api, deleteWithUndo} from '../../shared/api.js';
import {toast, openWindow, confirmWindow} from '../../shared/ui.js';
import {screen} from '../../shared/router.js';
import {AI} from '../ai/ai.js';
import {Voice} from '../voice/voice.js';

const MIC_ICON = raw('<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="12" rx="3"></rect><path d="M5 11a7 7 0 0 0 14 0M12 18v3"></path></svg>');
const BACK_ICON = raw('<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"></path></svg>');
const list = v => (Array.isArray(v) ? v : []);
const itemPath = id => '/api/my-answers/' + encodeURIComponent(id);
const MIN_WORDS = 3;

for (const mode of ['answers', 'stories']) {
  screen({
    path: '/' + mode, tab: 'prepare', title: mode === 'answers' ? 'My answers' : 'My stories',
    async render(ctx) {
      const [mine, settings, resume, prog] = await Promise.all([
        api.get('/api/my-answers'),
        api.get('/api/settings').catch(() => ({})),
        api.find('/api/resume').catch(() => null),
        mode === 'stories' ? api.get('/api/progress').catch(() => null) : null,
      ]);
      let projects = [];
      if (mode === 'answers' && resume) {
        const secs = await api.get('/api/resume/sections').catch(() => ({sections: []}));
        projects = C.resumeProjects(secs.sections);
      }
      // the list leaves the practice tries out, so each item is read in full (a few small files)
      const full = await Promise.all(list(mine.answers).map(a => api.get(itemPath(a.id)).catch(() => a)));
      ctx.S = {mode, saved: full, settings: settings || {}, hasResume: !!resume, projects, entries: (prog && prog.entries) || [],
        cur: null, busy: '', error: '', qs: null, P: null, dead: false, resumeText: null};
      return html`<div class="wrap ma" data-ma></div>`;
    },
    mount(el, ctx) { if (ctx.S) mountAnswers(el, ctx); },
    unmount(ctx) { if (ctx.S) ctx.S.dead = true; if (ctx.offs) for (const f of ctx.offs) f(); Voice.mic.stop(); },
  });
}

function mountAnswers(el, ctx) {
  const S = ctx.S, root = $('[data-ma]', el), offs = ctx.offs = [];
  const stories = S.mode === 'stories';
  const items = () => stories ? C.storyItems(S.saved) : C.answerItems({saved: S.saved, projects: S.projects, company: S.settings.company});
  const current = () => { const all = items(); return all.find(i => i.key === S.cur) || all[0]; };
  const expText = () => C.EXP_LABEL[S.settings.exp] || '';
  const when = Date.now();

  // ---- the page
  function paint() {
    const all = items(), it = all.find(i => i.key === S.cur) || all[0];
    S.cur = it.key;
    const ready = stories ? C.storyReadyLine(all) : C.readyLine(all);
    setHtml(root, html`<a class="ma-back" href="#/prepare">${BACK_ICON}Prepare</a>
<div class="ma-head"><div class="stack" style="gap:10px;max-width:780px">
  <nav class="ma-seg" aria-label="My answers and My stories"><a href="#/answers" ${stories ? '' : raw('class="on" aria-current="page"')}>My answers</a><a href="#/stories" ${stories ? raw('class="on" aria-current="page"') : ''}>My stories</a></nav>
  <h1>${stories ? 'My stories' : 'My answers'}</h1>
  <div class="ma-lead">${stories
  ? 'Real stories from your own work, ready for "Tell me about a time when…". College projects, an internship or a team event count too. Each one is told as Situation, Task, Action, Result and Learning, only from your facts.'
  : 'Ready answers for the questions every interview has. Tell it in Hinglish or broken English, and the app writes it in simple English: only your facts, close to your words, 60–90 seconds when spoken. You do not learn it by heart. Practise saying it in your own words.'}</div></div>
  <div class="ma-ready"><strong data-ready>${ready}</strong></div></div>
${stories ? html`<div class="ma-compswrap" data-comps>${compsHtml()}</div>` : ''}
<div class="ma-cols">${listHtml(all, it)}<section class="ma-panel" aria-labelledby="ma-h" data-panel>${stories ? storyHtml(it) : answerHtml(it, all)}</section></div>`);
  }
  const paintPanel = () => {
    const it = current(), p = $('[data-panel]', root);
    if (!p) { paint(); return; }
    setHtml(p, stories ? storyHtml(it) : answerHtml(it, items()));
    const l = $('[data-list]', root);
    if (l) setHtml(l, listInner(items(), it));
    // the count and the Competencies grid follow every save too, not only a reload
    const r = $('[data-ready]', root), c = $('[data-comps]', root);
    if (r) r.textContent = stories ? C.storyReadyLine(items()) : C.readyLine(items());
    if (c) setHtml(c, compsHtml());
  };

  function compsHtml() {
    const rows = C.competencyRows(items(), S.entries, when);
    return html`<section aria-labelledby="ma-c" class="ma-comps"><div class="ma-comps-h"><h2 id="ma-c">Competencies</h2><span>What HR and Managerial panels check, across all your interviews</span></div>
  <ul class="ma-cgrid">${rows.map(r => html`<li class="${r.story === 'ready' ? '' : 'none'}"><strong>${r.label}</strong><span class="${r.story === 'ready' ? 'w6' : 'w6 bad'}">${r.storyText}</span><span class="m">${r.line}</span></li>`)}</ul></section>`;
  }

  const listInner = (all, it) => html`<h2 id="ma-l">${all.length} ${stories ? 'stories' : 'questions'}</h2>
<ol class="ma-slist">${all.map(x => html`<li><button type="button" data-act="pick" data-key="${x.key}" ${x.key === it.key ? raw('class="cur" aria-current="true"') : ''}>
  <span class="r1"><strong>${x.title}</strong><span class="meta">${x.status}</span></span>
  ${stories ? html`<span class="tags">${list(x.competencies).map(c => html`<span class="tag">${C.competencyShort(c)}</span>`)}</span>` : html`<span class="meta">${x.meta}</span>`}
</button></li>`)}</ol>
${stories ? html`<div class="ma-lnote">One story can serve 2 or 3 competencies. A story without its Action and Result stays a draft.</div>` : html`<div class="ma-add"><div class="ma-lnote">From your resume and experience. Add more below.</div>
  <div class="ma-addrow"><button type="button" class="btn ghost sm" data-act="add-project">Add a project</button>${items().some(i => i.kind === 'career_gap') ? '' : html`<button type="button" class="btn ghost sm" data-act="add-gap">Add career gap</button>`}<button type="button" class="btn ghost sm" data-act="add-own">Add my own question</button></div></div>`}`;
  const listHtml = (all, it) => html`<nav class="ma-list" aria-labelledby="ma-l" data-list>${listInner(all, it)}</nav>`;

  // ---- shared pieces
  const step = (n, title, sub) => html`<div class="ma-step"><span class="stepn">${n}</span><strong>${title}</strong>${sub ? html`<span class="sub">${sub}</span>` : ''}</div>`;
  const errBox = () => S.error ? html`<div class="ma-err" role="alert">${S.error}</div>` : '';
  const keyList = rec => rec && list(rec.keyPoints).length ? html`<div class="ma-keys"><span class="kind">Key points</span><ul>${rec.keyPoints.map(k => html`<li>${k}</li>`)}</ul></div>` : '';
  const needText = (it, hasDraft) => it.needsCompany ? html`Add the company name on <a href="#/prepare">Prepare</a> first, so the answer can name it.` : '';
  const mic = (on, label) => html`<button type="button" class="${cls('btn ghost', {'ma-micon': on})}" data-act="dictate" aria-pressed="${on ? 'true' : 'false'}">${on ? 'Stop listening' : label}</button>`;

  // ---- one answer
  function answerHtml(it, all) {
    const rec = it.rec, draft = S.drafts && S.drafts[it.key] !== undefined ? S.drafts[it.key] : (rec ? rec.draft || '' : '');
    const n = all.findIndex(x => x.key === it.key) + 1, writing = S.busy === 'write', hasAnswer = !!(rec && rec.answer);
    const dictating = S.dictate === it.key;
    return html`<div class="ma-ph"><div class="stack" style="gap:4px"><span class="kind">Answer ${n} of ${all.length} · ${it.status}</span>
  <h2 id="ma-h">${it.title}</h2>${it.also ? html`<span class="ma-also">Also asked as: ${it.also}</span>` : ''}</div>
  ${rec ? html`<button type="button" class="btn ghost sm" data-act="delete">Delete</button>` : ''}</div>
${errBox()}
<div class="ma-block">${step(1, 'What you want to say', 'In your own words. Hinglish is fine. Speak or type.')}
  <textarea class="ma-ta" rows="4" aria-label="What you want to say" data-draft ${writing ? 'disabled' : ''}>${draft}</textarea>
  ${it.needsCompany ? html`<div class="ma-note">${needText(it)}</div>` : ''}
  <div class="ma-btns">${mic(dictating, 'Speak instead')}<button type="button" class="btn" data-act="write" ${writing || it.needsCompany ? 'disabled' : ''}>${writing ? 'Writing…' : hasAnswer ? 'Write it again' : 'Write my answer'}</button>
  ${writing ? html`<span class="ma-wait" role="status">Writing your answer from your own words…</span>` : ''}</div></div>
${hasAnswer ? html`<div class="ma-block">${step(2, 'Your answer', 'About ' + C.spokenText(C.spokenSecs(rec.answer)) + ' when spoken · simple English, only your facts · you can change it')}
  <textarea class="ma-ta big" rows="7" aria-label="Your answer" data-answer>${rec.answer}</textarea>${keyList(rec)}</div>
${practiceHtml(it)}` : ''}`;
  }

  // ---- one story
  function storyHtml(it) {
    const rec = it.rec, draft = S.drafts && S.drafts[it.key] !== undefined ? S.drafts[it.key] : (rec ? rec.draft || '' : '');
    const all = items(), n = all.findIndex(x => x.key === it.key) + 1, writing = S.busy === 'write', hasStory = !!(rec && rec.answer);
    const dictating = S.dictate === it.key, asking = S.qs && S.qs.key === it.key;
    const fu = rec ? list(rec.followUps) : [];
    return html`<div class="ma-ph"><div class="stack" style="gap:4px"><span class="kind">Story ${n} of ${all.length} · ${it.status}</span>
  <h2 id="ma-h">${it.title}</h2>${it.forQs ? html`<span class="ma-also">For: ${it.forQs}</span>` : ''}</div>
  <div class="ma-ptags"><div class="tags">${list(it.competencies).map(c => html`<span class="tag">${C.COMPETENCY_LABEL[c] || c}</span>`)}</div>${rec ? html`<button type="button" class="btn ghost sm" data-act="delete">Delete</button>` : ''}</div></div>
${errBox()}
<div class="ma-block">${step(1, 'What happened', 'In your own words. Hinglish is fine.')}
  <textarea class="ma-ta" rows="3" aria-label="What happened" data-draft ${writing ? 'disabled' : ''}>${draft}</textarea>
  ${asking ? '' : html`<div class="ma-btns">${mic(dictating, 'Speak instead')}<button type="button" class="btn" data-act="write" ${writing ? 'disabled' : ''}>${writing ? 'Writing…' : hasStory ? 'Write it again' : 'Write my story'}</button>
  ${writing ? html`<span class="ma-wait" role="status">Reading your words…</span>` : ''}</div>`}</div>
${asking ? html`<div class="ma-block">${step(2, 'A few questions', 'Only about the parts that were missing, at most 3. Answer in Hinglish if you like.')}
  ${S.qs.list.map((q, i) => html`<div class="qa"><label for="qa${i}" style="font-weight:600">${q}</label><textarea id="qa${i}" class="ma-ta" rows="2" data-qa="${i}" ${writing ? 'disabled' : ''}>${S.qs.answers[i] || ''}</textarea></div>`)}
  <div class="ma-btns"><button type="button" class="btn" data-act="write-story" ${writing ? 'disabled' : ''}>${writing ? 'Writing…' : 'Write my story'}</button>
  <button type="button" class="btn ghost" data-act="skip-qs" ${writing ? 'disabled' : ''}>Skip the questions</button>${writing ? html`<span class="ma-wait" role="status">Writing your story…</span>` : ''}</div></div>`
: fu.length ? html`<div class="ma-block">${step(2, 'A few questions', 'Your replies are kept, so the story can be written again from the same facts')}
  ${fu.map(f => html`<div class="qa"><span style="font-weight:600">${f.q}</span><span style="color:var(--text-2)">${f.a}</span></div>`)}</div>` : ''}
${hasStory ? html`<div class="ma-block">${step(asking ? 3 : fu.length ? 3 : 2, 'Your story', 'About ' + C.spokenText(C.spokenSecs(rec.answer)) + ' when spoken · simple English, only your facts')}
  <ol class="ma-told" aria-label="Your story, part by part">${C.STORY_ORDER.map(p => {
  const t = rec.parts && rec.parts[p];
  return html`<li><span class="lab">${C.PART_LABEL[p]}</span>${t ? html`<span>${t}</span>` : html`<span class="miss">Not told yet. Write it again and add what you did there.</span>`}</li>`;
})}</ol>${keyList(rec)}</div>
${practiceHtml(it)}` : ''}`;
  }

  // ---- practice (DAILY-12): say it in your own words, one small AI call finds the key points that came up
  function practiceHtml(it) {
    const rec = it.rec, P = S.P && S.P.key === it.key ? S.P : null;
    const rows = C.tryRows(rec, when);
    const last = rows[0];
    let body = '';
    if (P && P.phase !== 'result') body = practiceBox(it, P);
    else if (P && P.phase === 'result') body = practiceResult(it, P);
    return html`<div class="ma-prac"><div class="ma-ph" style="align-items:center"><div class="stack" style="gap:2px"><strong style="font-size:17px">${stories && last ? 'Last practice · ' + last.when : 'Practice'}</strong>
  <span class="sub">${stories && last ? last.time + ' · ' + last.hit + ' of ' + last.of + ' key points · ' + last.fillers + ' filler words' : 'Say it in your own words. Key points: one small AI call. Time and filler words: no AI.'}</span></div>
  ${P ? '' : html`<button type="button" class="btn" data-act="practise">Practise saying it</button>`}</div>
  ${body}
  ${stories && last && last.parts && !P ? html`<ul class="ma-checks" aria-label="Parts that came up in your last practice">${C.STORY_ORDER.map(p => last.parts.includes(p)
  ? html`<li><span aria-hidden="true">✓</span><span class="vh">Came up:</span>${C.PART_LABEL[p]}</li>` : html`<li class="no"><span aria-hidden="true">✕</span><span class="vh">Missing:</span>${C.PART_LABEL[p]}</li>`)}</ul>` : ''}
  ${rows.length ? html`<table class="ma-tries"><thead><tr><th scope="col">Try</th><th scope="col">Time</th><th scope="col">Key points</th><th scope="col">Filler words</th></tr></thead><tbody>
  ${rows.slice(0, 8).map(r => html`<tr><td><strong>${r.n}</strong> · ${r.when}</td><td>${r.time}</td><td>${r.hit === r.of ? html`<strong>${r.hit} of ${r.of}</strong>` : html`${r.hit} of ${r.of}${r.missed.length ? ' · missed: ' + r.missed.join('; ') : ''}`}</td><td>${r.fillers}</td></tr>`)}</tbody></table>`
  : P ? '' : html`<div class="ma-note">No tries yet. Press "Practise saying it" and say it once, in your own words.</div>`}</div>`;
  }
  function practiceBox(it, P) {
    const listening = P.phase === 'listen', checking = P.phase === 'check';
    return html`<div class="ma-pbox" role="group" aria-label="Practise saying it">
  <div class="ma-prow"><button type="button" class="${cls('ma-mic', {on: listening})}" data-act="pmic" aria-label="${listening ? 'Stop the mic' : 'Start the mic'}" aria-pressed="${listening ? 'true' : 'false'}" ${checking ? 'disabled' : ''}>${MIC_ICON}</button>
    <div class="stack" style="gap:2px;flex:1;min-width:0"><strong>${listening ? 'Listening… press the mic when you are done.' : checking ? 'Checking the key points…' : 'Say it, or type it below'}</strong>
    <span class="sub" data-heard>${listening ? C.micJoin(P.heard, P.interim) : 'Your own words are fine. The key points are not shown, as in an interview.'}</span></div></div>
  ${P.error ? html`<div class="ma-err" role="alert">${P.error}</div>` : ''}
  ${listening || checking ? '' : html`<textarea class="ma-ta" rows="4" aria-label="Type what you would say" placeholder="Or type it here" data-typed>${P.typed || ''}</textarea>
  <div class="ma-btns"><button type="button" class="btn" data-act="pcheck" ${C.words(P.typed || '') < MIN_WORDS ? 'disabled' : ''}>Check</button><button type="button" class="btn ghost" data-act="pcancel">Cancel</button></div>`}</div>`;
  }
  function practiceResult(it, P) {
    const rec = it.rec, keys = list(rec.keyPoints), r = P.res;
    return html`<div class="ma-pbox" role="status"><strong style="font-size:17px">${r.hit.length} of ${keys.length} key points · ${C.spokenText(r.seconds)} · ${r.fillers} filler ${r.fillers === 1 ? 'word' : 'words'}</strong>
  <ul class="ma-checks" aria-label="Key points">${keys.map((k, i) => r.hit.includes(i)
  ? html`<li><span aria-hidden="true">✓</span><span class="vh">Came up:</span>${k}</li>` : html`<li class="no"><span aria-hidden="true">✕</span><span class="vh">Missing:</span>${k}</li>`)}</ul>
  ${r.parts ? html`<ul class="ma-checks" aria-label="Story parts">${C.STORY_ORDER.map(p => r.parts.includes(p)
  ? html`<li><span aria-hidden="true">✓</span><span class="vh">Came up:</span>${C.PART_LABEL[p]}</li>` : html`<li class="no"><span aria-hidden="true">✕</span><span class="vh">Missing:</span>${C.PART_LABEL[p]}</li>`)}</ul>` : ''}
  <div class="ma-btns"><button type="button" class="btn" data-act="practise">Practise again</button><button type="button" class="btn ghost" data-act="pcancel">Done</button></div></div>`;
  }

  // ---- saving
  const saveErr = e => { S.error = (e && e.message) || 'Could not save.'; };
  function put(rec) {
    const i = S.saved.findIndex(x => x.id === rec.id);
    if (!rec.practice) rec.practice = i >= 0 ? S.saved[i].practice || [] : [];
    if (i >= 0) S.saved[i] = rec; else S.saved.push(rec);
  }
  /**
   * Makes or changes the saved item of a list entry; returns the saved item. Saves run one after another, because a
   * blur (the words box) and a click (Write) can come together and must not make the item twice.
   */
  let queue = Promise.resolve();
  function save(it0, patch) {
    const run = async () => {
      const it = items().find(x => x.key === it0.key) || it0;   // read again: an earlier save may have made it
      let rec;
      if (it.rec) rec = await api.put(itemPath(it.rec.id), patch);
      else {
        const body = Object.assign({question: it.question, kind: it.kind === 'story' ? 'story' : it.kind, project: it.project || null, draft: '', answer: '', keyPoints: []}, patch);
        if (stories) Object.assign(body, {storyKind: it.storyKind, competencies: it.competencies, parts: null, followUps: []}, patch);
        rec = await api.post('/api/my-answers', body);
      }
      put(rec);
      return rec;
    };
    const r = queue.then(run, run);
    queue = r.catch(() => {});
    return r;
  }
  async function resumeFor(it) {
    if (!S.hasResume || (!stories && !['intro', 'project', 'why_change', 'strengths', 'career_gap'].includes(it.kind))) return '';
    if (S.resumeText === null) {
      const secs = await api.get('/api/resume/sections', {query: {text: 1}}).catch(() => ({sections: []}));
      S.resumeText = C.scrubContacts(list(secs.sections).map(x => x.text || '').join('\n\n'));   // PRIV-09
    }
    return S.resumeText;
  }
  const currentDraft = () => { const t = $('[data-draft]', root); return t ? t.value : ''; };

  async function aiJson(prompt, accept) {
    let out = null;
    await AI.run({job: 'answer', speed: 'balanced', prompt, accept: t => !!(out = accept(C.parseJSONLoose(t)))});
    return out;
  }
  const aiFail = e => (e && e.code === 'all_failed') ? (e.message || 'No AI is free right now.') + ' Your words are saved. Try again in a moment.' : ((e && e.message) || 'The AI call did not work.');

  async function writeAnswer() {
    const it = current(), draft = currentDraft().trim();
    if (C.words(draft) < MIN_WORDS && !(S.hasResume && ['intro', 'project'].includes(it.kind))) { S.error = 'Write a few words first, in Hinglish or English. The app uses only your facts.'; paintPanel(); return; }
    S.error = ''; S.busy = 'write'; S.drafts = Object.assign(S.drafts || {}, {[it.key]: draft}); paintPanel();
    try {
      await save(it, {draft});   // the words are kept before the AI is called
      const res = await aiJson(C.buildAnswerPrompt({item: it, draft, exp: expText(), company: S.settings.company, resume: await resumeFor(it)}), C.normalizeAnswer);
      if (S.dead) return;
      await save(it, {draft, answer: res.answer, keyPoints: res.keyPoints});
      S.P = null;
    } catch (e) { if (S.dead) return; S.error = aiFail(e); }
    S.busy = ''; paintPanel();
  }

  async function writeStory(useQs) {
    const it = current(), draft = currentDraft().trim();
    if (C.words(draft) < MIN_WORDS) { S.error = 'Tell what happened first, in a few words. Hinglish is fine.'; paintPanel(); return; }
    S.error = ''; S.busy = 'write'; S.drafts = Object.assign(S.drafts || {}, {[it.key]: draft}); paintPanel();
    try {
      await save(it, {draft});
      const followUps = useQs ? S.qs.list.map((q, i) => ({q, a: (S.qs.answers[i] || '').trim()})).filter(f => f.a) : list(it.rec && it.rec.followUps);
      const allow = !useQs && !followUps.length;
      const res = await aiJson(C.buildStoryPrompt({item: it, draft, followUps, allowQuestions: allow, exp: expText(), resume: await resumeFor(it)}), j => C.normalizeStory(j, allow));
      if (S.dead) return;
      if (res.questions) S.qs = {key: it.key, list: res.questions, answers: []};
      else {
        const comps = res.competencies.length ? res.competencies : it.competencies;
        await save(it, {draft, answer: res.answer, keyPoints: res.keyPoints, parts: res.parts, competencies: comps, followUps});
        S.qs = null; S.P = null;
      }
    } catch (e) { if (S.dead) return; S.error = aiFail(e); }
    S.busy = ''; paintPanel();
  }

  // ---- the mic: dictation into the box (Speak instead) and the practice (VOICE-05: en-IN, one notice the first time, PRIV-05)
  let noticeShown = null;
  async function micAllowed() {
    if (!Voice.mic.supported) { toast('Voice needs Google Chrome. Type instead.'); return false; }
    if (noticeShown === null) noticeShown = !!(await api.get('/api/app-state').catch(() => ({}))).micNoticeShown;
    if (noticeShown) return true;
    if (!await confirmWindow({title: 'Voice and privacy', text: C.MIC_NOTICE, ok: 'Turn the mic on', cancel: 'Not now'})) return false;
    noticeShown = true;
    api.patch('/api/app-state', {micNoticeShown: true}).catch(() => {});
    return true;
  }
  const micError = code => code === 'not-allowed' || code === 'service-not-allowed' ? 'The mic is blocked. Allow the microphone for this app in Chrome, or type.'
    : code === 'network' ? 'Voice needs the internet. Type until it is back.' : 'The mic stopped. Press it again, or type.';
  async function dictate() {
    const it = current();
    if (S.dictate === it.key) { Voice.mic.stop(); S.dictate = null; paintPanel(); return; }
    if (!await micAllowed()) return;
    Voice.cancel();
    const box = $('[data-draft]', root);
    S.dictate = it.key;
    const base = box ? box.value : '';
    let heard = '';
    S.drafts = Object.assign(S.drafts || {}, {[it.key]: base});
    paintPanel();
    Voice.mic.start({
      onHeard: (fin, interim) => {
        if (fin) heard = C.micJoin(heard, fin);
        const t = $('[data-draft]', root);
        const text = C.micJoin(base, C.micJoin(heard, interim || ''));
        S.drafts[it.key] = text;
        if (t) t.value = text;
      },
      onError: code => { if (S.dead) return; S.dictate = null; S.error = micError(code); paintPanel(); },
    });
  }

  const stopMic = () => { if (Voice.mic.on) Voice.mic.stop(); };
  let micAt = 0;
  async function practiseMic() {
    const P = S.P;
    if (!P) return;
    if (P.phase === 'listen') {
      Voice.mic.stop();
      setTimeout(() => { if (S.dead || !S.P || S.P.phase !== 'listen') return; finishListening(); }, 450);
      return;
    }
    if (!await micAllowed()) return;
    Voice.cancel();
    P.heard = ''; P.interim = ''; P.error = ''; P.phase = 'listen'; micAt = performance.now(); paintPanel();
    Voice.mic.start({
      onHeard: (fin, interim) => {
        if (fin) P.heard = C.micJoin(P.heard, fin);
        P.interim = interim || '';
        const h = $('[data-heard]', root); if (h) h.textContent = C.micJoin(P.heard, P.interim);
      },
      onError: code => { if (S.dead || !S.P || S.P.phase !== 'listen') return; P.phase = 'ask'; P.error = micError(code); paintPanel(); },
    });
  }
  function finishListening() {
    const P = S.P, text = C.micJoin(P.heard, P.interim).trim();
    if (!text) { P.phase = 'ask'; P.error = 'I did not hear anything. Press the mic and try again, or type.'; paintPanel(); return; }
    checkTry(text, true, Math.max(1, Math.round((performance.now() - micAt) / 1000)));
  }
  async function checkTry(text, voice, secs) {
    const it = current(), rec = it.rec, P = S.P;
    if (!rec || !P) return;
    P.phase = 'check'; P.error = ''; paintPanel();
    try {
      const check = await aiJson(C.buildTryPrompt({rec, said: text, via: voice ? 'voice' : 'typed'}), j => C.normalizeTry(j, list(rec.keyPoints).length, stories));
      if (S.dead) return;
      const saved = await api.post(itemPath(rec.id) + '/practice', C.tryBody(secs, text, check, stories));
      put(saved);
      P.res = {hit: check.keyPointsHit, parts: stories ? check.partsHit : null, seconds: secs, fillers: C.countFillers(text).total};
      P.phase = 'result';
    } catch (e) {
      if (S.dead || !S.P) return;
      P.phase = 'ask'; P.typed = text; P.error = aiFail(e).replace(' Your words are saved.', ' Your words are kept here.');
    }
    paintPanel();
  }

  // ---- adding questions to My answers
  function addWindow(title, sub, label, make) {
    const w = openWindow({title, sub, size: 'small',
      body: html`<div class="stack" style="gap:8px"><label class="lbl" for="ma-add">${label}</label><input class="field" id="ma-add" maxlength="120" autocomplete="off" data-add></div>`,
      foot: html`<button type="button" class="btn ghost" data-close>Cancel</button><button type="button" class="btn" data-ok>Add</button>`});
    const inp = $('[data-add]', w.el);
    inp.focus({preventScroll: true});
    const go = async () => {
      const v = inp.value.trim();
      if (!v) return;
      w.close();
      try { const rec = await make(v); put(rec); S.cur = null; S.error = ''; S.drafts = {}; S.cur = items().find(i => i.rec && i.rec.id === rec.id).key; S.P = null; paint(); }
      catch (e) { toast((e && e.message) || 'Could not add it.'); }
    };
    $('[data-ok]', w.el).addEventListener('click', go);
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
  }
  const emptyBody = {draft: '', answer: '', keyPoints: []};

  // ---- events
  paint();
  offs.push(on(el, 'click', '[data-act]', async (e, b) => {
    const a = b.dataset.act;
    if (S.busy && a !== 'pick') return;
    if (a === 'pick') {
      stopMic(); S.dictate = null; S.P = null; S.qs = null; S.error = '';
      S.cur = b.dataset.key; paint();
    } else if (a === 'write') { stopMic(); S.dictate = null; if (stories) writeStory(false); else writeAnswer(); }
    else if (a === 'write-story') writeStory(true);
    else if (a === 'skip-qs') { S.qs = null; writeStoryNoQs(); }
    else if (a === 'dictate') dictate();
    else if (a === 'practise') { S.P = {key: current().key, phase: 'ask', typed: '', heard: '', interim: '', error: '', res: null}; paintPanel(); }
    else if (a === 'pcancel') { stopMic(); S.P = null; paintPanel(); }
    else if (a === 'pmic') practiseMic();
    else if (a === 'pcheck') { const t = (S.P.typed || '').trim(); if (t) checkTry(t, false, Math.max(1, Math.round(C.words(t) / 130 * 60))); }
    else if (a === 'delete') {
      const it = current();
      if (!it.rec) return;
      if (!await confirmWindow({title: 'Delete ' + (stories ? 'this story' : 'this answer') + '?', text: '"' + it.title + '" and its practice tries will be deleted. You can undo it for 10 seconds.', ok: 'Delete', danger: true})) return;
      const id = it.rec.id;
      try {
        await deleteWithUndo(itemPath(id), {text: 'Deleted.', onUndone: async () => { const r = await api.get('/api/my-answers').catch(() => null);
          if (r && !S.dead) { S.saved = await Promise.all(list(r.answers).map(a => api.get(itemPath(a.id)).catch(() => a))); paint(); } }});
        S.saved = S.saved.filter(x => x.id !== id); S.P = null; S.drafts = {}; S.qs = null; paint();
      } catch (err) { toast((err && err.message) || 'Could not delete.'); }
    } else if (a === 'add-project') addWindow('Add a project', 'A 2-minute walkthrough of a project from your work or college.', 'Project name',
      name => api.post('/api/my-answers', Object.assign({question: 'Walk me through the project ' + name + '.', kind: 'project', project: name}, emptyBody)));
    else if (a === 'add-gap') api.post('/api/my-answers', Object.assign({question: C.CAREER_GAP.question, kind: 'career_gap', project: null}, emptyBody)).then(rec => { put(rec); S.cur = items().find(i => i.rec && i.rec.id === rec.id).key; S.drafts = {}; paint(); }).catch(err => toast(err.message));
    else if (a === 'add-own') addWindow('Add my own question', 'A question you expect, such as "Why did you leave your last job?".', 'The question',
      q => api.post('/api/my-answers', Object.assign({question: q, kind: 'other', project: null}, emptyBody)));
  }));
  // The skipped questions: write the story with what is known (no more questions).
  async function writeStoryNoQs() { S.qs = {key: current().key, list: [], answers: []}; await writeStory(true); }
  offs.push(on(el, 'input', '[data-draft]', (e, t) => { S.drafts = Object.assign(S.drafts || {}, {[current().key]: t.value}); }));
  offs.push(on(el, 'input', '[data-typed]', (e, t) => {
    S.P.typed = t.value;
    const b = $('[data-act="pcheck"]', root); if (b) b.disabled = C.words(t.value) < MIN_WORDS;
  }));
  offs.push(on(el, 'input', '[data-qa]', (e, t) => { if (S.qs) S.qs.answers[+t.dataset.qa] = t.value; }));
  // The user's words and edited answer are saved when the box loses focus.
  offs.push(on(el, 'change', '[data-draft]', async (e, t) => {
    const it = current(), v = t.value.trim();
    if (S.busy || (!it.rec && !v) || (it.rec && (it.rec.draft || '') === v)) return;
    try { await save(it, {draft: v}); } catch (err) { saveErr(err); }
  }));
  offs.push(on(el, 'change', '[data-answer]', async (e, t) => {
    const it = current(), v = t.value.trim();
    if (!it.rec || !v || it.rec.answer === v) return;
    try { await save(it, {answer: v}); const m = $('.ma-step .sub', t.closest('.ma-block')); if (m) m.textContent = 'About ' + C.spokenText(C.spokenSecs(v)) + ' when spoken · simple English, only your facts · you can change it'; }
    catch (err) { toast((err && err.message) || 'Could not save your change.'); }
  }));
  ctx.Answers = {S, items, paint};
}
