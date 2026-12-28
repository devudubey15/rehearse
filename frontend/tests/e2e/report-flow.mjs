// Drives building and saving the scorecard (F9) in headless Chrome against the night test server, with a fake AI
// in the page (api.chat replaced before the app starts, /api/config and /api/models stubbed), so no AI is used.
// Run after a fresh seed (it needs the seed's past scorecards for "Since last time"):
//   ~/rehearse-front-night/serve.sh start --fresh && node frontend/tests/e2e/seed.mjs
//   node frontend/tests/e2e/report-flow.mjs <out-dir> [--url http://127.0.0.1:42017/]
// Checks: the figures at once, one call per topic then a final call (AI-30), each piece saved at once, a failed piece
// with Try again (SCORE-06), a reload that goes on without building finished pieces again, POST /api/scorecards and
// what it changes (summary, revision ≤ 3, Progress, the ongoing interview gone), the Scorecard route, a From my notes
// interview (notes in the piece, coverage, possible mistakes), a scorecard finished on another screen, and
// an interview ended before any answer.
import {spawn, execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
const ui = args.indexOf('--url');
const URL_ = (ui >= 0 ? args.splice(ui, 2)[1] : 'http://127.0.0.1:42017/').replace(/\/?$/, '/');
const [OUT] = args;
if (!OUT) { console.error('usage: node report-flow.mjs <out-dir> [--url …]'); process.exit(2); }
fs.mkdirSync(OUT, {recursive: true});
const sleep = ms => new Promise(r => setTimeout(r, ms));
const TOKEN = execFileSync(path.join(os.homedir(), 'rehearse-front-night/serve.sh'), ['token']).toString().trim();
const get = async p => { const r = await fetch(URL_ + p.replace(/^\//, ''), {headers: {'X-MI-Token': TOKEN}}); return r.status === 204 ? null : r.json(); };

const port = 9600 + Math.floor(Math.random() * 300);
const profile = path.join(os.homedir(), 'rehearse-front-night/scratch/chrome-f9');
const chrome = spawn('google-chrome', ['--headless=new', '--mute-audio', '--remote-debugging-port=' + port, '--user-data-dir=' + profile, '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars', 'about:blank'], {stdio: 'ignore'});
const problems = [], checks = [];
let ws, seq = 0;
const pending = new Map();
const ok = (cond, what, extra) => { checks.push((cond ? 'ok   ' : 'FAIL ') + what + (cond || extra === undefined ? '' : ' → ' + JSON.stringify(extra))); if (!cond) problems.push('check failed: ' + what); };

const CONFIG = {providers: [
  {id: 'gemini', account: 'gemini', name: 'Google Gemini', ready: true, vision: true, models: {fast: 'g-fast', main: 'g-main', best: 'g-best'}},
  {id: 'groq', account: 'groq', name: 'Groq', ready: true, vision: false, models: {fast: 'q-fast', main: 'q-main', best: 'q-best'}},
], chain: ['gemini', 'groq']};

// The fake AI. It is put in place on every new document, as soon as the app sets window.Rehearse, so a reload in the
// middle of building is answered too. Settings live in sessionStorage (__fake): {planText, turns: [...], fail: {kind: n},
// scores: {title: 0–5}, notesIssue: {title, ...}, delay: {kind: ms}}. Every call is logged in sessionStorage __log.
const FAKE = `(() => {
  const S = k => { try { return JSON.parse(sessionStorage.getItem(k) || 'null'); } catch (e) { return null; } };
  const W = (k, v) => sessionStorage.setItem(k, JSON.stringify(v));
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const allowed = p => { const i = p.lastIndexOf('Your possible moves this turn:'); return [...p.slice(i).matchAll(/^- ([a-z_]+):/gm)].map(m => m[1]); };
  function piece(p, f) {
    const conv = (p.split('The conversation of this part:')[1] || '').split('\\nInstructions')[0].trim().split('\\n');
    let lastQ = ''; const qs = [];
    for (const l of conv) { if (l.startsWith('Interviewer: ')) lastQ = l.slice(13); else if (l.startsWith('Candidate')) qs.push({q: lastQ, skip: l.includes('[skipped]'), said: l.replace(/^Candidate[^:]*: /, '')}); }
    const title = (p.match(/The part: topic "([^"]+)"/) || [])[1] || 'Introduction';
    const sc = (f.scores || {})[title] ?? 3;
    const ni = f.notesIssue && f.notesIssue.title === title ? {section: f.notesIssue.section, notesSay: 'A HashMap is synchronized.', correct: 'A HashMap is not synchronized; use ConcurrentHashMap.', since: '', sure: true} : null;
    return {title, subject: title === 'Introduction' ? 'HR' : 'Java', score: sc * 2, note: 'Note on ' + title + '.',
      questions: qs.map((x, i) => ({q: x.q, gist: 'What you said, short.', said: x.said.slice(0, 80), score: x.skip ? 0 : sc, missed: x.skip ? ['the whole answer'] : ['equals() is checked after the hash'],
        better: 'A strong short answer.', revise: 'Revise ' + title,
        explain: x.skip ? null : {score: sc <= 2 ? 2 : 4, checks: {answerFirst: sc > 2, order: true, example: false, length: true, close: false, onQuestion: true}, fix: 'Start with the answer.', better: sc <= 2 ? {parts: [{label: 'Answer', text: 'It hashes the key.'}, {label: 'Reason', text: 'So it finds the bucket fast.'}], changes: ['answer first']} : null},
        star: null, english: x.skip ? [] : [{said: 'I am using it in my project last year', better: 'I used it in my project last year', why: 'Finished work is told in the past.', pattern: 'past_tense_projects'}],
        hindi: [], notesIssue: i === 0 ? ni : null})),
      learn: qs.map((x, i) => ({x, i})).filter(({x}) => x.skip || sc <= 2).map(({i}) => ({kind: 'question', question: i, explanation: 'The right answer in a few plain lines.', example: 'For example…', model: 'The model answer.'}))};
  }
  function install(R) {
    const api = R.api;
    api.chat = async req => {
      const p = req.prompt || '', f = S('__fake') || {};
      const kind = /account of one part/.test(p) ? 'piece' : /Now put it together/.test(p) ? 'final' : /preparing the private (question )?plan/.test(p) ? 'plan' : /The next part of the interview starts now/.test(p) ? 'points' : 'turn';
      const log = S('__log') || [];
      log.push({kind, provider: req.provider, tier: req.tier, title: kind === 'piece' ? ((p.match(/The part: topic "([^"]+)"/) || [])[1] || 'Introduction') : null, notes: p.includes('<notes>'), at: Date.now()});
      W('__log', log);
      if (f.delay && f.delay[kind]) await sleep(f.delay[kind]);
      const f2 = S('__fake') || {};
      if (f2.fail && f2.fail[kind] > 0) { const e = new Error('The fake AI failed on purpose.'); e.code = 'upstream_error'; e.reason = 'server'; throw e; }
      let text;
      if (kind === 'plan') text = f.planText;
      else if (kind === 'points') text = JSON.stringify({points: ['hashing', 'buckets']});
      else if (kind === 'piece') text = 'Here it is:\\n' + JSON.stringify(piece(p, f));
      else if (kind === 'final') text = JSON.stringify({overall: 4.6, verdict: 'Lean no hire', summary: 'You know the basics but missed key points.', strengths: ['Clear introduction'], improve: ['Say how equals() is used', 'Practise joins', 'Answer first', 'Fourth'], top3: [], nextSteps: ['Revise HashMap'], communicationNotes: 'Calm.', english: {score: 5.5, phrases: ['The short answer is…'], flow: {fillers: 'Few.'}}, yourQuestions: ''});
      else {
        const turns = f.turns || [];
        const step = turns.shift() || {move: 'followup', say: 'Tell me more about that.'};
        W('__fake', Object.assign(f, {turns}));
        const al = allowed(p), move = al.includes(step.move) ? step.move : al[0];
        text = JSON.stringify({score: null, verdict: 'n/a', missed: '', note: '', move}) + '\\nSAY: ' + step.say;
      }
      if (req.onText) req.onText({text});
      return {text, provider: req.provider, model: 'fake-' + req.provider, id: 'fake'};
    };
  }
  let R;
  Object.defineProperty(window, 'Rehearse', {configurable: true, get: () => R, set: v => { R = v; install(v); }});
})()`;

try {
  let wsUrl;
  for (let i = 0; i < 60 && !wsUrl; i++) {
    try { wsUrl = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t => t.type === 'page')?.webSocketDebuggerUrl; } catch (e) { /* not up yet */ }
    if (!wsUrl) await sleep(200);
  }
  ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pending.set(id, {res, rej}); ws.send(JSON.stringify({id, method, params})); });
  const json = (requestId, obj) => send('Fetch.fulfillRequest', {requestId, responseCode: 200, responseHeaders: [{name: 'Content-Type', value: 'application/json'}], body: Buffer.from(JSON.stringify(obj)).toString('base64')});
  ws.onmessage = m => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) { const p = pending.get(msg.id); pending.delete(msg.id); msg.error ? p.rej(new Error(msg.error.message)) : p.res(msg.result); return; }
    const p = msg.params || {};
    if (msg.method === 'Fetch.requestPaused') {
      const u = p.request.url;
      if (/\/api\/config$/.test(u)) json(p.requestId, CONFIG);
      else if (/\/api\/models/.test(u)) json(p.requestId, {models: ['g-fast'], info: {'g-fast': {context: 32768}}});
      else if (/\/api\/chat/.test(u)) { problems.push('a real /api/chat call: ' + u); send('Fetch.fulfillRequest', {requestId: p.requestId, responseCode: 400, responseHeaders: [{name: 'Content-Type', value: 'application/json'}], body: Buffer.from(JSON.stringify({code: 'no_key', message: 'Blocked by the test.'})).toString('base64')}); }
      else send('Fetch.continueRequest', {requestId: p.requestId});
      return;
    }
    if (msg.method === 'Runtime.exceptionThrown') problems.push('exception: ' + (p.exceptionDetails.exception?.description || p.exceptionDetails.text));
    if (msg.method === 'Runtime.consoleAPICalled' && p.type === 'error' && !p.args.some(a => /failed on purpose/.test(a.description || a.value || ''))) problems.push('console.error: ' + p.args.map(a => a.value ?? a.description).join(' '));
    const w409 = msg.method === 'Log.entryAdded' && /api\/window/.test(p.entry.url || '') && /409/.test(p.entry.text);
    if (msg.method === 'Log.entryAdded' && !w409 && p.entry.level === 'error') problems.push('log: ' + p.entry.text + ' ' + (p.entry.url || ''));
  };
  const ev = async expr => { const r = await send('Runtime.evaluate', {expression: expr, awaitPromise: true, returnByValue: true}); if (r.exceptionDetails) throw new Error(expr.slice(0, 80) + ' -> ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text)); return r.result.value; };
  const waitFor = async (expr, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ev(expr)) return true; await sleep(80); } return false; };
  const shot = async name => fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from((await send('Page.captureScreenshot', {format: 'png'})).data, 'base64'));
  const size = (w, h) => send('Emulation.setDeviceMetricsOverride', {width: w, height: h, deviceScaleFactor: 1, mobile: false});
  /** The screen at both sizes, light and dark, and nothing wider than the window. */
  const looks = async name => {
    for (const [w, h] of [[1280, 800], [1024, 700]]) for (const dark of [false, true]) {
      await size(w, h);
      await ev(`(document.documentElement.classList.toggle('th-dark', ${dark}), true)`);
      await sleep(350);
      await shot(name + '-' + (dark ? 'dark' : 'light') + '-' + w);
      ok(await ev(`document.documentElement.scrollWidth <= window.innerWidth`), name + ' fits ' + w + (dark ? ' dark' : ' light'));
    }
    await size(1280, 800); await ev(`(document.documentElement.classList.remove('th-dark'), true)`);
  };
  const click = sel => ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) throw new Error('no ' + ${JSON.stringify(sel)}); e.click(); return true; })()`);
  const answer = async text => {
    if (!await waitFor(`Rehearse.Live.L && Rehearse.Live.L.phase === 'answer' && !!document.querySelector('#ans') && !document.querySelector('#ans').disabled`)) throw new Error('no answer box for: ' + text);
    await ev(`document.querySelector('#ans').focus(), true`);
    await send('Input.insertText', {text});
    await send('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r'});
    await send('Input.dispatchKeyEvent', {type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13});
    await waitFor(`Rehearse.Live.L && Rehearse.Live.L.phase !== 'answer'`, 3000);
  };
  const fake = obj => ev(`(sessionStorage.setItem('__fake', JSON.stringify(Object.assign(JSON.parse(sessionStorage.getItem('__fake') || '{}'), ${JSON.stringify(obj)}))), true)`);
  const log = () => ev(`JSON.parse(sessionStorage.getItem('__log') || '[]')`);
  const clearLog = () => ev(`(sessionStorage.removeItem('__log'), true)`);
  const dialogOk = async () => { await waitFor(`!!document.querySelector('.win [data-ok]')`); await click('.win [data-ok]'); await sleep(250); };
  const noSideways = async what => ok(await ev(`document.documentElement.scrollWidth <= innerWidth`), 'no sideways scroll: ' + what);
  const takeOver = async () => { if (await waitFor(`!!document.querySelector('[data-act=take-over]') || (window.Rehearse && Rehearse.api.writer === true)`, 8000) && await ev(`!!document.querySelector('[data-act=take-over]')`)) await click('[data-act=take-over]'); await waitFor(`Rehearse.api.writer === true`); };
  const endNow = async () => { await waitFor(`!!document.querySelector('.iv-tools [data-act=end]') && !document.querySelector('.iv-tools [data-act=end]').disabled`, 5000); await click('.iv-tools [data-act=end]'); await dialogOk(); };
  const steps = () => ev(`[...document.querySelectorAll('.ivr-steps li')].map(li => li.className.replace('ivr-', '') + ':' + li.textContent.replace(/\\s*\\((done|in progress|not done|waiting)\\)\\s*$/, '').trim())`);

  await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', {source: FAKE});
  await send('Fetch.enable', {patterns: [{urlPattern: '*/api/config', requestStage: 'Request'}, {urlPattern: '*/api/models*', requestStage: 'Request'}, {urlPattern: '*/api/chat*', requestStage: 'Request'}]});
  await size(1280, 800);
  await send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-motion', value: 'reduce'}]});
  await send('Page.navigate', {url: URL_ + '#/home'});
  await takeOver();
  const before = await get('/api/scorecards');
  const revBefore = (await get('/api/revision?view=all')).items.length;

  // 1. An Industry interview: introduction, one topic answered weakly, one skipped, then End
  await fake({planText: JSON.stringify({interviewer: {name: 'Neha Sharma', title: 'Senior Software Engineer'}, topics: [
    {title: 'Collections', subject: 'Java', questions: ['How does a HashMap find a key?'], keyPoints: ['hashCode', 'equals', 'buckets']},
    {title: 'SQL joins', subject: 'DBMS', questions: ['Which join keeps every customer?'], keyPoints: ['LEFT JOIN']},
    {title: 'Exceptions', subject: 'Java', questions: ['Checked or unchecked: when?'], keyPoints: ['recoverable']}]}),
    turns: [{move: 'intro', say: 'Hi, I am Neha. Could you briefly introduce yourself?'}, {move: 'next_topic', say: 'How does a HashMap find a key?'},
      {move: 'followup', say: 'What if two keys have the same hash?'}, {move: 'next_topic', say: 'Which join keeps every customer?'}, {move: 'next_topic', say: 'Checked or unchecked exceptions: when do you use each?'}],
    scores: {Introduction: 4, Collections: 1, 'SQL joins': 3}, fail: {piece: 0, final: 0}});
  await ev(`Rehearse.api.put('/api/settings', {type: 'industry', role: 'Java Developer', exp: 'fresher', round: 'technical', style: 'professional', mins: 10, practice: false, intro: true, speed: 'fast', voiceOn: false, company: ''}).then(() => true)`);
  await ev(`Rehearse.navigate('#/interview?start=1'), true`);
  await answer('I am a Java developer. I am using Spring Boot in my project last year, and I built a chat app.');
  await answer('It uses the hash code to find the bucket.');
  await answer('I am not sure, maybe it replaces the old one.');
  await waitFor(`Rehearse.Live.L.phase === 'answer'`);
  await click('[data-act=skip]');
  await waitFor(`Rehearse.Live.L.phase === 'answer' && Rehearse.Live.L.turns.length >= 8`, 5000);
  const ivId = await ev(`Rehearse.Live.L.iv.id`);
  // the piece for SQL joins fails on both AIs once, then the final call once
  await fake({fail: {piece: 0, final: 0}, delay: {piece: 400}});
  await clearLog();
  await endNow();
  ok(await waitFor(`!!document.querySelector('.ivr')`, 3000), 'End opens "Building your scorecard"');
  ok(await ev(`document.querySelector('.ivr h1').textContent === 'Building your scorecard'`), 'the heading says it is being built');
  const figs = await ev(`[...document.querySelectorAll('.ivr-dl dt')].map(d => d.textContent)`);
  ok(figs.join('|') === 'Answers|Talk time|Filler words|Spoken', 'the figures show at once, without AI (SCORE-05)', figs);
  ok(await ev(`document.querySelector('.ivr-dl dd b').textContent === '4'`), 'it counts 4 answers (the skip too)');
  ok(await waitFor(`[...document.querySelectorAll('.ivr-steps li')].some(li => li.className === 'ivr-doing')`, 3000), 'a step shows as in progress');
  await shot('01-building');
  // the SQL joins piece (it waits 400 ms before answering) fails on every AI
  await waitFor(`!!Rehearse.Live.L && !!Rehearse.Live.L.parts['topic-0']`, 8000);
  await fake({fail: {piece: 1, final: 0}});
  ok(await waitFor(`!!document.querySelector('.ivr-fail')`, 8000), 'a piece failing on every AI shows the failure (SCORE-06)');
  const st1 = (await steps()).map(x => x.replace(/:[✓!○]/, ':'));
  ok(st1[0] === 'done:Your figures: talk time, pauses, filler words · no AI' && st1[1] === 'done:Topic 1 of 3 · Introduction8/10' && st1[2] === 'done:Topic 2 of 3 · Collections2/10' && st1[3] === 'failed:Not scored yet: topic 3 of 3 · SQL joins' && st1[4].startsWith('todo:Score, verdict'), 'finished pieces show with their score, the failed one says so (SCORE-17)', st1);
  const fbtn = await ev(`[...document.querySelectorAll('.ivr-fail .btn')].map(b => b.textContent)`);
  ok(fbtn.join('|') === 'Try again|Later: go to Home|Discard the interview', 'the failure offers Try again, Later and Discard', fbtn);
  let doc = await get('/api/interview');
  ok(doc && doc.status === 'reporting' && Object.keys(doc.parts).sort().join(',') === 'opening,topic-0', 'the finished pieces are saved on the interview at once (AI-30)', doc && Object.keys(doc.parts));
  ok(doc.parts['topic-0'].questions.length === 2 && doc.parts['topic-0'].questions[0].explain.seconds > 0, 'a saved piece has its questions and the answer time');
  await shot('02-failed-light-1280');
  await noSideways('failed 1280');
  await ev(`document.documentElement.classList.add('th-dark'), true`); await sleep(150);
  await shot('03-failed-dark-1280');
  await size(1024, 700); await sleep(250);
  await shot('04-failed-dark-1024');
  await noSideways('failed 1024');
  await ev(`document.documentElement.classList.remove('th-dark'), true`); await sleep(150);
  await shot('05-failed-light-1024');
  await size(1280, 800);

  // 2. Try again goes on with the failed piece only; the final call fails once
  await fake({fail: {piece: 0, final: 1}});
  await clearLog();
  await click('.ivr-fail [data-act=retry]');
  ok(await waitFor(`!!document.querySelector('.ivr-fail') && [...document.querySelectorAll('.ivr-steps li')].pop().className === 'ivr-failed'`, 8000), 'Try again scores the failed piece, then the final call fails');
  let l = await log();
  ok(l.filter(x => x.kind === 'piece').map(x => x.title).join(',') === 'SQL joins' && l.filter(x => x.kind === 'final').length >= 1, 'Try again builds only the missing piece (finished ones are kept)', l.map(x => x.kind + ':' + x.title));
  await shot('06-final-failed');

  // 3. A reload: it goes on by itself, with only the final call
  await fake({fail: {piece: 0, final: 0}, delay: {final: 600}});   // the next load succeeds
  await clearLog();
  await send('Page.reload');
  await takeOver();
  ok(await waitFor(`!!document.querySelector('.ivr')`, 6000), 'after a reload the building screen comes back');
  ok(await waitFor(`location.hash === '#/reports/' + ${JSON.stringify(ivId)}`, 10000), 'when it is saved, the Scorecard opens (#/reports/<id>)');
  l = await log();
  ok(l.map(x => x.kind).join(',') === 'final', 'after the reload only the final call is made', l.map(x => x.kind));
  await shot('07-saved');

  // 4. What the server has now
  const sc = await get('/api/scorecards/' + ivId);
  ok(sc && sc.id === ivId, 'GET /api/scorecards/{id} has the scorecard');
  const e = sc.evaluation;
  ok(e.overall === 4.6 && e.verdict === 'Lean no hire', 'overall and verdict from the final call', [e.overall, e.verdict]);
  ok(e.topics.map(t => t.title).join(',') === 'Introduction,Collections,SQL joins', 'one topic per piece, in order', e.topics.map(t => t.title));
  ok(e.questions.length === 4 && e.questions.map(q => q.n).join(',') === '0,1,2,3', 'questions numbered across pieces', e.questions.map(q => q.n));
  ok(e.top3.length === 3 && e.top3[0] === 'Say how equals() is used', 'Top 3 falls back to the first three things to improve');
  ok(e.communication.habits.some(h => h.id === 'example'), 'habits are counted (SCORE-22)', e.communication.habits);
  ok(e.english.corrections.length === 1 && e.english.corrections[0].count === 3, 'English corrections merged with a count', e.english.corrections);
  ok(typeof sc.sinceLast === 'string' && sc.sinceLast.startsWith('Since'), '"Since last time" from the seeded scorecards (SCORE-15)', sc.sinceLast);
  ok(sc.ai.length === 1 && sc.ai[0].provider === 'gemini' && sc.ai[0].calls === 10, 'the AI used (plan, 5 turns, 3 pieces, final; failed calls not counted) and its calls (AI-19)', sc.ai);
  ok(sc.minutes >= 1 && sc.turns.length === 9 && sc.turns.every(t => !t.fixed), 'minutes and the whole transcript', [sc.minutes, sc.turns.length]);
  ok(sc.settings.round === 'technical' && sc.interviewer.name === 'Neha Sharma', 'a copy of the settings and the interviewer');
  ok((await get('/api/interview')) === null, 'the ongoing interview is gone (INT-19)');
  const after = await get('/api/scorecards');
  ok(after.scorecards.length === before.scorecards.length + 1 && after.scorecards[0].id === ivId && after.scorecards[0].overall === 4.6, 'the list has it first');
  const rev = (await get('/api/revision?view=all')).items.filter(r => r.from === ivId);
  ok(rev.length === 3 && rev.every(r => r.addedBy === 'auto'), 'at most 3 weak questions go to revision, added by the app (DAILY-10)', rev.map(r => [r.fromQuestion, r.addedBy]));
  ok((await get('/api/revision?view=all')).items.length === revBefore + 3, 'nothing else was added to revision');
  const prog = await get('/api/progress');
  ok(prog.entries.some(x => x.scorecard === ivId && x.questions.length === 4), 'Progress has its entry');
  ok(await ev(`!Rehearse.Live.L`), 'the page forgot the interview');

  // 5. From my notes: the piece gets the topic's notes; coverage and a possible mistake are saved
  const notes = (await get('/api/notes')).notes.filter(n => n.use !== false && !n.isResume);
  const firstNote = notes[0];
  const secs = (await get('/api/notes/' + firstNote.id + '/sections')).sections.filter(x => x.use !== false && x.characters > 0);
  await fake({planText: JSON.stringify({interviewer: {name: 'Kavya Iyer', title: 'Tech Lead'}, topics: [{title: 'Topic A', subject: 'Java', sections: ['c1', 'c2']}, {title: 'Topic B', subject: 'Java', sections: ['c3']}]}),
    turns: [{move: 'next_topic', say: 'Hello, I am Kavya. Suppose a lookup gets slow in production. What would you look at first?'}, {move: 'next_point', say: 'What are the buckets for?'},
      {move: 'next_topic', say: 'Good. Now, where would you use this in a real service?'}, {move: 'followup', say: 'Why there?'}],
    scores: {[secs[0].title]: 2}, notesIssue: {title: secs[0].title, section: secs[0].title}, fail: {}, delay: {final: 1500}});
  await ev(`Rehearse.api.put('/api/settings', {type: 'notes', ask: 'notes', mins: 10, practice: false, style: 'friendly', speed: 'fast', voiceOn: false}).then(() => true)`);
  await clearLog();
  await ev(`Rehearse.navigate('#/interview?start=1'), true`);
  await answer('I would look at the hash function first, because many keys could land in one bucket.');
  await answer('They hold the entries whose keys have the same index.');
  await answer('In a cache that is read on every request.');
  await waitFor(`Rehearse.Live.L.phase === 'answer'`);
  const nid = await ev(`Rehearse.Live.L.iv.id`);
  await endNow();
  await waitFor(`!!Rehearse.Live.L && Rehearse.Live.L.rep && Rehearse.Live.L.rep.doing === 'final'`, 8000);
  ok(/Part 1 of 2 · .*Part 2 of 2 · /.test(await ev(`document.querySelector('.ivr-steps').textContent`)), 'a notes interview is scored part by part (SCORE-28)');
  await shot('08-notes-building');
  // 6. Leave while it builds: a toast says when it is ready
  await ev(`Rehearse.navigate('#/home'), true`);
  ok(await waitFor(`[...document.querySelectorAll('.toast')].some(t => t.textContent.includes('Your scorecard is ready.') && t.textContent.includes('Open it'))`, 8000), 'a scorecard finished on another screen shows a toast with Open it');
  await shot('08-ready-toast');
  l = await log();
  ok(l.some(x => x.kind === 'piece' && x.title === secs[0].title && x.notes), 'the piece gets its part\'s notes (From my notes)', l.map(x => x.kind + ':' + x.title + ':' + x.notes));
  const nsc = await get('/api/scorecards/' + nid);
  ok(nsc && nsc.settings.type === 'notes' && nsc.evaluation.questions[0].sections.length === 1, 'the notes scorecard is saved, its questions point at sections');
  const ne = nsc.evaluation;
  ok(ne.topics.length === 1 && ne.topics[0].title === 'Topic A' && ne.questions.length === 3 && ne.questions.every(q => q.topic === 'Topic A'), 'two parts of one topic are one topic with one score (SCORE-28)', [ne.topics, ne.questions.map(q => q.topic)]);
  const np = await get('/api/progress'), nEntry = np.entries.find(x => x.scorecard === nid);
  ok(new Set(nEntry.questions.map(q => q.topic)).size === 1 && np.topics.filter(t => t.name === 'Topic A').length === 1, 'and one topic in Progress (PROG-02)', nEntry.questions);
  const cov = await get('/api/coverage?note=' + firstNote.id);
  const covStr = JSON.stringify(cov);
  ok(covStr.includes(secs[0].id), 'coverage of the asked section is saved (NOTE-18)', covStr.slice(0, 300));
  const note = await get('/api/notes/' + firstNote.id);
  ok((note.issues || []).some(i => i.scorecard === nid && i.section === secs[0].title), 'the possible mistake in the notes is saved (SCORE-14)', note.issues);
  await ev(`(() => { const t = [...document.querySelectorAll('.toast')].find(t => t.textContent.includes('Open it')); t.querySelector('button').click(); return true; })()`);
  ok(await waitFor(`location.hash === '#/reports/' + ${JSON.stringify(nid)}`, 3000), 'Open it opens that scorecard');
  await waitFor(`!!document.querySelector('.scr-main')`, 5000);
  await looks('08-notes-scorecard');
  await click('[data-act=sec][data-k=qs]');
  await ev(`document.querySelector('#sec-qs').scrollIntoView(), true`);
  await looks('08-notes-questions');

  // 7. Ended before any answer: no scorecard, Discard
  await fake({planText: JSON.stringify({interviewer: {name: 'Neha Sharma', title: 'Engineer'}, topics: [{title: 'Collections', subject: 'Java', questions: ['Q?'], keyPoints: []}]}),
    turns: [{move: 'intro', say: 'Hi, I am Neha. Could you briefly introduce yourself?'}], fail: {}, delay: {}});
  await ev(`Rehearse.api.put('/api/settings', {type: 'industry', role: 'Java Developer', exp: 'fresher', round: 'technical', style: 'professional', mins: 10, practice: false, intro: true, speed: 'fast', voiceOn: false, company: ''}).then(() => true)`);
  await clearLog();
  await ev(`Rehearse.navigate('#/interview?start=1'), true`);
  await waitFor(`Rehearse.Live.L && Rehearse.Live.L.phase === 'answer'`, 6000);
  await endNow();
  ok(await waitFor(`!!document.querySelector('.ivr') && document.querySelector('.ivr h1').textContent === 'No scorecard for this interview'`, 4000), 'ended before any answer: "No scorecard for this interview"');
  ok((await log()).every(x => x.kind !== 'piece' && x.kind !== 'final'), 'no AI call for an interview without answers');
  await shot('09-nothing');
  await noSideways('nothing');
  await click('.ivr [data-act=discard]'); await dialogOk();
  ok(await waitFor(`!!document.querySelector('.empty') && document.querySelector('.empty strong').textContent === 'No interview is running'`, 5000), 'Discard leaves the empty Interview screen');
  ok((await get('/api/interview')) === null, 'nothing is ongoing on the server');
  const usage = await get('/api/ai/usage');
  // Each provider's own count; limit.requests is the provider's published limit, not a request.
  ok(usage && usage.providers.every(p => !p.requests && !p.tokens), 'no real AI request was counted', usage);
} catch (e) {
  problems.push('script: ' + (e && e.stack || e));
} finally {
  try { ws && ws.close(); } catch (e) { /* closed */ }
  chrome.kill();
}
console.log(checks.join('\n'));
console.log(problems.length ? '\nPROBLEMS:\n' + problems.join('\n') : '\nall good');
process.exit(problems.length ? 1 : 0);
