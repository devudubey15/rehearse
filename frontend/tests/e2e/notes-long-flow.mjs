// A From my notes interview from a file upload to the scorecard, on 3,000+ words of notes (fixtures/long-notes*),
// in headless Chrome against the night test server, with a fake AI in the page (api.chat replaced, /api/config and
// /api/models stubbed), so no AI is used. Run on an empty scratch server:
//   ~/rehearse-front-night/serve.sh start --fresh
//   node frontend/tests/e2e/notes-long-flow.mjs <out-dir> [--url http://127.0.0.1:42017/]
// Checks (NOTE-23, NOTE-24, INT-38, SCORE-28): every part of the text has its points asked (or covered by another
// answer) before the wrap-up, also with an AI that wants to stop early or gets wrong answers; the turn prompt stays
// small; End early scores only what was asked, and the next interview starts from the start of the notes again.
import {spawn, execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const args = process.argv.slice(2);
const ui = args.indexOf('--url');
const URL_ = (ui >= 0 ? args.splice(ui, 2)[1] : 'http://127.0.0.1:42017/').replace(/\/?$/, '/');
const [OUT] = args;
if (!OUT) { console.error('usage: node notes-long-flow.mjs <out-dir> [--url …]'); process.exit(2); }
fs.mkdirSync(OUT, {recursive: true});
const FIX = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const FILES = ['long-notes.md', 'long-notes-web.txt'].map(f => path.join(FIX, f));
const WORDS = FILES.reduce((n, f) => n + fs.readFileSync(f, 'utf8').split(/\s+/).filter(Boolean).length, 0);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const TOKEN = execFileSync(path.join(os.homedir(), 'rehearse-front-night/serve.sh'), ['token']).toString().trim();
const get = async p => { const r = await fetch(URL_ + p.replace(/^\//, ''), {headers: {'X-MI-Token': TOKEN}}); return r.status === 204 ? null : r.json(); };

const port = 9600 + Math.floor(Math.random() * 300);
const profile = path.join(os.homedir(), 'rehearse-front-night/scratch/chrome-long');
const chrome = spawn('google-chrome', ['--headless=new', '--mute-audio', '--remote-debugging-port=' + port, '--user-data-dir=' + profile, '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars', 'about:blank'], {stdio: 'ignore'});
const problems = [], checks = [];
let ws, seq = 0;
const pending = new Map();
const ok = (cond, what, extra) => { checks.push((cond ? 'ok   ' : 'FAIL ') + what + (cond || extra === undefined ? '' : ' → ' + JSON.stringify(extra))); if (!cond) problems.push('check failed: ' + what); };

const CONFIG = {providers: [
  {id: 'gemini', account: 'gemini', name: 'Google Gemini', ready: true, vision: true, models: {fast: 'g-fast', main: 'g-main', best: 'g-best'}},
], chain: ['gemini']};

// The fake AI. A point is judged by turn number, so the run mixes good answers, weak ones, an eager AI that asks for the
// wrap-up at once, and one answer that explains two points. It only says which move it wants; the app decides.
const FAKE = `(() => {
  const A = window.__ai = window.__ai || {log: [], n: 0};
  const allowed = p => { const i = p.lastIndexOf('Your possible moves this turn:'); return [...p.slice(i).matchAll(/^- ([a-z_]+):/gm)].map(m => m[1]); };
  const piece = p => {
    const conv = (p.split('The conversation of this part:')[1] || '').split('\\nInstructions')[0].trim().split('\\n');
    let lastQ = ''; const qs = [];
    for (const l of conv) { if (l.startsWith('Interviewer: ')) lastQ = l.slice(13); else if (l.startsWith('Candidate')) qs.push({q: lastQ, skip: l.includes('[skipped]')}); }
    const title = (p.match(/The part: topic "([^"]+)"/) || [])[1] || 'Introduction';
    return {title, subject: 'Java', score: 6, note: 'Note on ' + title + '.', questions: qs.map(x => ({q: x.q, gist: 'What you said.', said: 'What you said.', score: x.skip ? 0 : 3,
      missed: [], better: 'A strong short answer.', revise: 'Revise ' + title, explain: null, star: null, english: [], hindi: [], notesIssue: null})), learn: []};
  };
  const install = R => {
    R.api.chat = async req => {
      const p = req.prompt || '';
      const kind = /account of one part/.test(p) ? 'piece' : /Now put it together/.test(p) ? 'final' : /preparing the private (question )?plan/.test(p) ? 'plan' : /The next part of the interview starts now/.test(p) ? 'points' : 'turn';
      A.log.push({kind, len: p.length, prompt: p});
      let text;
      if (kind === 'plan') {
        const ids = [...p.matchAll(/\\[(c\\d+|g\\d+)\\]/g)].map(m => m[1]);   // the AI names only some sections: the rest are still parts
        text = JSON.stringify({interviewer: {name: 'Kavya Iyer', title: 'Tech Lead'}, topics: [{title: 'Java basics', subject: 'Java', sections: ids.slice(0, Math.ceil(ids.length / 2))}]});
      } else if (kind === 'points') {
        const n = Number((p.match(/about (\\d+) here/) || [])[1]) || 3, k = A.log.filter(x => x.kind === 'points').length;
        text = JSON.stringify({points: Array.from({length: n}, (_, i) => 'Fact ' + k + '.' + (i + 1) + ' of the part')});
      } else if (kind === 'piece') text = JSON.stringify(piece(p));
      else if (kind === 'final') text = JSON.stringify({overall: 6, verdict: 'Lean hire', summary: 'You covered the notes.', strengths: ['Clear'], improve: ['Examples'], top3: ['Examples'], nextSteps: ['Revise'], communicationNotes: 'Calm.', english: {score: 6, phrases: [], flow: {fillers: 'Few.'}}, yourQuestions: ''});
      else {
        const al = allowed(p), c = A.n++;
        const cur = (p.match(/asking about (p\\d+)/) || [])[1], open = ((p.match(/still open after it: ([p\\d, ]+)/) || [])[1] || '').match(/p\\d+/g) || [];
        const beat = [{move: 'wrap_up', score: 4, covers: [cur]}, {move: 'followup', score: 2, covers: []}, {move: 'wrap_up', score: 4, covers: [cur]},
          {move: 'next_point', score: 4, covers: [cur, open[0]]}, {move: 'followup', score: 1, covers: []}, {move: 'next_topic', score: 1, covers: []}][c % 6];
        const move = al.includes('end') ? 'end' : al.includes(beat.move) ? beat.move : al.includes('next_topic') && c === 0 ? 'next_topic' : beat.move;
        text = JSON.stringify({score: c ? beat.score : null, verdict: c ? (beat.score >= 3 ? 'correct' : 'wrong') : 'n/a', missed: '', note: c ? 'Note ' + c : '', covers: c ? beat.covers.filter(Boolean) : [], move}) + '\\nSAY: Question ' + c + ', please go on.';
      }
      if (req.onText) req.onText({text});
      return {text, provider: req.provider, model: 'fake-' + req.provider, id: 'fake'};
    };
  };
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
      else { problems.push('a real /api/chat call: ' + u); send('Fetch.fulfillRequest', {requestId: p.requestId, responseCode: 400, responseHeaders: [{name: 'Content-Type', value: 'application/json'}], body: Buffer.from(JSON.stringify({code: 'no_key', message: 'Blocked by the test.'})).toString('base64')}); }
      return;
    }
    if (msg.method === 'Runtime.exceptionThrown') problems.push('exception: ' + (p.exceptionDetails.exception?.description || p.exceptionDetails.text));
    if (msg.method === 'Runtime.consoleAPICalled' && p.type === 'error') problems.push('console.error: ' + p.args.map(a => a.value ?? a.description).join(' '));
    const w409 = msg.method === 'Log.entryAdded' && /api\/window/.test(p.entry.url || '') && /409/.test(p.entry.text);
    if (msg.method === 'Log.entryAdded' && !w409 && p.entry.level === 'error') problems.push('log: ' + p.entry.text + ' ' + (p.entry.url || ''));
  };
  const ev = async expr => { const r = await send('Runtime.evaluate', {expression: expr, awaitPromise: true, returnByValue: true}); if (r.exceptionDetails) throw new Error(expr.slice(0, 80) + ' -> ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text)); return r.result.value; };
  const waitFor = async (expr, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ev(expr)) return true; await sleep(40); } return false; };
  const shot = async name => fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from((await send('Page.captureScreenshot', {format: 'png'})).data, 'base64'));
  const size = (w, h) => send('Emulation.setDeviceMetricsOverride', {width: w, height: h, deviceScaleFactor: 1, mobile: false});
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
  const phase = () => ev(`(Rehearse.Live && Rehearse.Live.L && Rehearse.Live.L.phase) || null`);
  const dialogOk = async () => { await waitFor(`!!document.querySelector('.win [data-ok]')`); await click('.win [data-ok]'); await sleep(250); };
  /** Types an answer and waits for the interviewer's next line. */
  const answer = async text => {
    const n = await ev(`Rehearse.Live.L.turns.length`);
    await ev(`(() => { const a = document.querySelector('#ans'); a.value = ''; a.focus(); return true; })()`);
    await send('Input.insertText', {text});
    await send('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r'});
    await send('Input.dispatchKeyEvent', {type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13});
    if (!await waitFor(`Rehearse.Live.L.turns.length >= ${n + 2} && (Rehearse.Live.L.phase === 'answer' || Rehearse.Live.L.phase === 'done')`, 8000)) throw new Error('no reply after turn ' + n + ', phase ' + await phase());
  };
  const begin = async () => {
    await ev(`Rehearse.navigate('#/interview?start=1'), true`);
    if (!await waitFor(`Rehearse.Live.L && Rehearse.Live.L.phase === 'answer' && !!document.querySelector('#ans')`, 15000)) throw new Error('the interview did not start: ' + await phase());
  };
  const finishScorecard = async id => ok(await waitFor(`location.hash === '#/reports/' + ${JSON.stringify(id)} && !!document.querySelector('.scr-main')`, 30000), 'the scorecard is built and opens', await ev(`location.hash + ' ' + (document.querySelector('.ivr') || {}).textContent`));

  await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable'); await send('DOM.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', {source: FAKE});
  await send('Fetch.enable', {patterns: [{urlPattern: '*/api/config', requestStage: 'Request'}, {urlPattern: '*/api/models*', requestStage: 'Request'}, {urlPattern: '*/api/chat*', requestStage: 'Request'}]});
  await size(1280, 800);
  await send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-motion', value: 'reduce'}]});
  await send('Page.navigate', {url: URL_ + '#/home'});
  if (await waitFor(`!!document.querySelector('[data-act=take-over]') || (window.Rehearse && Rehearse.api.writer === true)`, 8000) && await ev(`!!document.querySelector('[data-act=take-over]')`)) await click('[data-act=take-over]');
  await waitFor(`Rehearse.api.writer === true`);
  await ev(`Rehearse.api.patch('/api/app-state', {firstRunDone: true}).then(() => true)`);
  await ev(`Rehearse.api.put('/api/settings', {type: 'notes', ask: 'notes', mins: 10, practice: false, style: 'friendly', speed: 'fast', voiceOn: false, handsOn: false}).then(() => true)`);

  // 1. Upload the two files on Prepare
  await ev(`Rehearse.navigate('#/prepare'), true`);
  await waitFor(`!!document.querySelector('[data-notes-input]')`);
  for (let i = 0; ; i++) {
    try {
      const {root} = await send('DOM.getDocument', {depth: 0});
      const {nodeId} = await send('DOM.querySelector', {nodeId: root.nodeId, selector: '[data-notes-input]'});
      await send('DOM.setFileInputFiles', {nodeId, files: FILES});
      break;
    } catch (e) {   // the screen was drawn again between the two calls: the node id is old
      if (i >= 4) throw e;
      await sleep(200);
    }
  }
  let notes = [];
  for (let i = 0; i < 100 && notes.length < 2; i++) { await sleep(150); notes = (await get('/api/notes')).notes; }
  ok(WORDS >= 3000 && notes.length === 2, 'two files with ' + WORDS + ' words are added', notes.map(n => n.name));
  const secs = [];
  for (const n of notes.sort((a, b) => a.name < b.name ? 1 : -1)) secs.push(...(await get('/api/notes/' + n.id + '/sections')).sections.filter(x => x.characters > 0 && x.use !== false).map(x => ({...x, note: n.id})));
  ok(await waitFor(`/About .* \\(\\d+ points\\)/.test(document.querySelector('#view').textContent)`, 8000), 'Prepare says how long it takes, with the points (SETUP-14)');
  await shot('01-prepare');

  // 2. The whole interview, to the goodbye
  await begin();
  let answers = 0, skipped = false;
  const stages = [];
  while (await phase() === 'answer' && answers < 250) {
    if (answers === 4 && !skipped) {
      skipped = true;
      const n = await ev(`Rehearse.Live.L.turns.length`);
      await click('[data-act=skip]');
      await waitFor(`Rehearse.Live.L.turns.length >= ${n + 2} && Rehearse.Live.L.phase === 'answer'`, 8000);
    } else await answer('I would explain it like this, with one example from my own project.');
    answers++;
    if (answers % 10 === 0) stages.push(await ev(`document.querySelector('[data-r=stage]').textContent`));
    if (answers === 20) await looks('02-middle');
  }
  ok(await phase() === 'done', 'the interview ends by itself after the wrap-up', {answers, phase: await phase()});
  await looks('03-done');
  const all = await ev(`(() => { const iv = Rehearse.Live.L.iv; return {plan: iv.plan, st: iv.state, turns: Rehearse.Live.L.turns}; })()`);
  const parts = all.plan.topics;
  ok(all.plan.by === 'points' && parts.length >= 8, 'the text is cut into parts (NOTE-23)', parts.length);
  ok(secs.every(s => parts.some(t => t.sections[0])) && new Set(parts.map(t => t.sections[0])).size === secs.length, 'every section with text is in a part', {sections: secs.length, parts: new Set(parts.map(t => t.sections[0])).size});
  const big = parts.filter(t => t.words >= 650);   // 300–500, and a last piece under 150 joins the part before
  ok(!big.length, 'every part is about 300–500 words, never 650 or more', big.map(t => t.title + ' ' + t.words));
  const sizes = {};
  parts.forEach(t => { sizes[t.sections[0]] = (sizes[t.sections[0]] || []).concat([t.range]); });
  ok(Object.values(sizes).every(r => r[0][0] === 0 && r.every((x, i) => !i || x[0] === r[i - 1][1])), 'the parts of a section join from its first character with no gap');
  // Every point is asked, or was explained inside another answer, before the wrap-up.
  const wrap = all.turns.findIndex(t => t.who === 'ai' && t.move === 'wrap_up');
  ok(wrap > 0 && all.turns.slice(wrap + 1).every(t => t.who !== 'ai' || ['answer_question', 'end'].includes(t.move)), 'one wrap-up, at the end', wrap);
  const before = all.turns.slice(0, wrap).filter(t => t.who === 'ai' && t.point);
  const asked = new Set(before.map(t => t.topic + ':' + t.point));
  const lost = [], unasked = [];
  let total = 0, missed = 0;
  parts.forEach((t, i) => {
    if (!t.points) return lost.push(i + ' has no points');
    t.points.forEach(p => {
      total++;
      const d = (all.st.points[i] || {})[p.id];
      if (!d) lost.push(i + ':' + p.id);
      else if (d.state === 'missed') { missed++; if (!asked.has(i + ':' + p.id)) lost.push(i + ':' + p.id + ' missed without a question'); }
      else if (!asked.has(i + ':' + p.id)) unasked.push(i + ':' + p.id);
    });
  });
  ok(!lost.length, 'every point of every part is asked or covered before the wrap-up', lost);
  // Not asked only when an earlier answer of the same part explained it (the agreed point 2).
  ok(unasked.every(k => { const [i, p] = k.split(':'); const d = all.st.points[i][p]; return all.turns[d.turn] && all.turns[d.turn].who === 'me' && all.turns[d.turn].judgement.covers.includes(p); }), 'a point that was not asked was explained inside another answer', unasked);
  ok(unasked.length < total / 3 && missed > 0, 'the run had asked, covered-elsewhere and missed points', {total, asked: asked.size, elsewhere: unasked.length, missed});
  const order = before.map(t => t.topic);
  ok(order.every((t, i) => !i || t >= order[i - 1]) && new Set(order).size === parts.length, 'the parts come in the notes\' order, none passed over');
  const perPoint = {};
  before.forEach(t => { perPoint[t.topic + ':' + t.point] = (perPoint[t.topic + ':' + t.point] || 0) + 1; });
  ok(Math.max(...Object.values(perPoint)) <= 5, 'no point is asked again and again (3 follow-ups)', Math.max(...Object.values(perPoint)));
  const cov = await ev(`RehearseCore.pointsProgress(Rehearse.Live.L.iv.plan, Rehearse.Live.L.iv.state)`);
  ok(cov.done === total && cov.total === total, 'the screen counts every point', cov);
  const log = await ev(`window.__ai.log.map(x => ({kind: x.kind, len: x.len}))`);
  const longest = Math.max(...log.filter(x => x.kind === 'turn').map(x => x.len));
  ok(log.filter(x => x.kind === 'points').length === parts.length, 'one points call per part (NOTE-24)', log.filter(x => x.kind === 'points').length);
  ok(longest < 16000, 'the turn prompt stays small to the end (AI-28)', longest);
  console.log('INFO words ' + WORDS + ', parts ' + parts.length + ', points ' + total + ', answers ' + answers + ', longest turn prompt ' + longest + ' chars');

  // 3. Its scorecard
  const id = await ev(`Rehearse.Live.L.iv.id`);
  await click('[data-act=finish]');
  await finishScorecard(id);
  const sc = await get('/api/scorecards/' + id);
  const names = [...new Set(parts.map(t => t.topic))];
  ok(sc.evaluation.topics.length === names.length, 'the parts of one topic are one topic (SCORE-28)', [sc.evaluation.topics.map(t => t.title), names]);
  ok(sc.turns.length === all.turns.length && sc.evaluation.questions.length >= answers - 2, 'the whole long transcript and its questions are saved', [sc.turns.length, sc.evaluation.questions.length]);
  const covered = async () => JSON.stringify(await Promise.all(notes.map(n => get('/api/coverage?note=' + n.id))));
  const c1 = await covered();
  ok(secs.every(s => c1.includes(s.id)), 'every section is in the coverage (NOTE-18)', secs.filter(s => !c1.includes(s.id)).map(s => s.title));
  await looks('04-scorecard');

  // 4. End early: only what was asked is scored, and the next interview starts from the start of the notes
  await begin();
  for (let i = 0; i < 5; i++) await answer('A short answer with one example.');
  const early = await ev(`(() => { const L = Rehearse.Live.L; return {id: L.iv.id, topic: L.iv.state.topic, p: RehearseCore.pointsProgress(L.iv.plan, L.iv.state), first: L.iv.plan.topics[0].title, asked: [...new Set(L.turns.filter(t => t.who === 'ai' && t.topic >= 0).map(t => t.topic))]}; })()`);
  ok(early.p.done > 0 && early.p.done < early.p.total, 'the interview is in the middle', early.p);
  await click('.iv-tools [data-act=end]');
  await waitFor(`!!document.querySelector('.win [data-ok]')`);
  ok((await ev(`document.querySelector('.win').textContent`)).includes('You have covered ' + early.p.done + ' of ' + early.p.total + ' points'), 'End says how many points are left');
  await dialogOk();
  await finishScorecard(early.id);
  const se = await get('/api/scorecards/' + early.id);
  ok(se.evaluation.questions.length === 5 && se.evaluation.topics.length <= early.asked.length, 'the scorecard covers only what was asked', [se.evaluation.questions.length, se.evaluation.topics.length, early.asked.length]);
  await begin();
  const next = await ev(`(() => { const L = Rehearse.Live.L; return {topic: L.iv.state.topic, point: L.iv.state.point, first: L.iv.plan.topics[0].title, done: RehearseCore.pointsProgress(L.iv.plan, L.iv.state).done}; })()`);
  ok(next.topic === 0 && next.point === 'p1' && next.done === 0 && next.first === early.first, 'the next interview starts again at the first part (no "continue where you left")', next);
  await click('.iv-tools [data-act=end]');
  await waitFor(`!!document.querySelector('.win [data-alt]')`);
  await click('.win [data-alt]');
  ok(await waitFor(`location.hash === '#/home'`, 5000) && (await get('/api/interview')) === null, 'End without a scorecard leaves nothing running');
  const usage = await get('/api/ai/usage');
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
