// Drives a hands-on task (From my notes) and a low-level System design round (F23) in headless Chrome against the night
// test server: the task is made when the topic starts and shown on the interviewer's "problem" move, runs in the coding editor
// with its own timer, the design round has the problem, the steps and the notes box. The sandbox cannot start in the night
// session, so /api/run/java is answered here. The AI is faked in the page, so no AI is used. Run on a fresh, seeded server:
//   ~/rehearse-front-night/serve.sh start --fresh && node frontend/tests/e2e/seed.mjs
//   node frontend/tests/e2e/handson-flow.mjs <out-dir> [--url http://127.0.0.1:42017/]
import {spawn, execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
const ui = args.indexOf('--url');
const URL_ = (ui >= 0 ? args.splice(ui, 2)[1] : 'http://127.0.0.1:42017/').replace(/\/?$/, '/');
const [OUT] = args;
if (!OUT) { console.error('usage: node handson-flow.mjs <out-dir> [--url …]'); process.exit(2); }
fs.mkdirSync(OUT, {recursive: true});
const sleep = ms => new Promise(r => setTimeout(r, ms));
const TOKEN = execFileSync(path.join(os.homedir(), 'rehearse-front-night/serve.sh'), ['token']).toString().trim();
const get = async p => { const r = await fetch(URL_ + p.replace(/^\//, ''), {headers: {'X-MI-Token': TOKEN}}); return r.status === 204 ? null : r.json(); };

const port = 9600 + Math.floor(Math.random() * 300);
const profile = path.join(os.homedir(), 'rehearse-front-night/scratch/chrome-f23');
const chrome = spawn('google-chrome', ['--headless=new', '--mute-audio', '--remote-debugging-port=' + port, '--user-data-dir=' + profile, '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars', 'about:blank'], {stdio: 'ignore'});
const problems = [], checks = [];
let ws, seq = 0;
const pending = new Map();
const ok = (cond, what, extra) => { checks.push((cond ? 'ok   ' : 'FAIL ') + what + (cond || extra === undefined ? '' : ' → ' + JSON.stringify(extra))); if (!cond) problems.push('check failed: ' + what); };

const CONFIG = {providers: [
  {id: 'gemini', account: 'gemini', name: 'Google Gemini', ready: true, vision: true, models: {fast: 'g-fast', main: 'g-main', best: 'g-best'}},
  {id: 'groq', account: 'groq', name: 'Groq', ready: true, vision: false, models: {fast: 'q-fast', main: 'q-main', best: 'q-best'}},
], chain: ['gemini', 'groq']};







const FAKE = `(() => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const A = window.__ai = window.__ai || {log: [], turns: [], task: null, plan: null};
  const api = Rehearse.api;
  const allowed = p => { const i = p.lastIndexOf('Your possible moves this turn:'); return [...p.slice(i).matchAll(/^- ([a-z_]+):/gm)].map(m => m[1]); };
  function piece(p) {
    const conv = (p.split('The conversation of this part:')[1] || '').split('\\nInstructions')[0].trim().split('\\n');
    let lastQ = ''; const qs = [];
    for (const l of conv) { if (l.startsWith('Interviewer: ')) lastQ = l.slice(13); else if (l.startsWith('Candidate')) qs.push({q: lastQ, said: l.replace(/^Candidate[^:]*: /, '')}); }
    const title = (p.match(/The part: topic "([^"]+)"/) || [])[1] || 'Introduction';
    const o = {title, subject: 'Java', score: 7, note: 'Solid.', learn: [], questions: qs.map(x => ({q: x.q, gist: 'g', said: x.said.slice(0, 60), score: 4, missed: [], better: 'b', revise: 'r', explain: null, star: null, english: [], hindi: []}))};
    if (p.includes('handsNote')) o.handsNote = {correct: true, clean: 'Short and readable.', missed: 'Sorting of the names.', answers: 'Knew the empty case.', score: 8};
    if (p.includes('designNote')) o.designNote = {parts: [{name: 'Requirements asked', score: 4, note: 'Asked about limits and scope.'}, {name: 'Entities and classes', score: 3, note: 'Book, Copy, Member, Loan.'}, {name: 'Design patterns', score: 2, note: 'Strategy named, not needed everywhere.'}], outline: 'Book 1-* Copy\\nMember <|-- Student, Teacher\\ninterface FinePolicy (Strategy)'};
    return o;
  }
  api.chat = async req => {
    const p = req.prompt || '';
    const kind = /account of one part/.test(p) ? 'piece' : /Now put it together/.test(p) ? 'final' : /preparing the private (question )?plan/.test(p) ? 'plan' : /The next part of the interview starts now/.test(p) ? 'points' : /Make ONE small hands-on task/.test(p) ? 'task' : 'turn';
    A.log.push({kind, prompt: p, at: Date.now()});
    let text;
    if (kind === 'plan') text = JSON.stringify(A.plan);
    else if (kind === 'points') text = JSON.stringify({points: ['groupingBy collects into a map']});
    else if (kind === 'task') text = JSON.stringify(A.task);
    else if (kind === 'piece') text = JSON.stringify(piece(p));
    else if (kind === 'final') text = JSON.stringify({overall: 6.2, verdict: 'Lean hire', summary: 'Good.', strengths: ['Clean code'], improve: ['Say the tricky cases'], top3: [], nextSteps: ['More streams'], communicationNotes: 'Fine.', english: {score: 6, phrases: [], flow: {}}, yourQuestions: ''});
    else {
      const step = A.turns.shift() || {move: 'followup', say: 'Okay. Tell me more.'};
      const al = allowed(p), move = al.includes(step.move) ? step.move : al[0];
      A.moves = (A.moves || []).concat([{want: step.move, got: move, al}]);
      text = JSON.stringify(Object.assign({score: null, verdict: 'n/a', missed: '', note: '', move}, step.meta || {})) + '\\nSAY: ' + step.say;
    }
    if (req.onText) req.onText({text});
    return {text, provider: req.provider, model: 'fake', id: 'fake'};
  };
  return true;
})()`;

// The sandbox cannot start inside the night session: Run, Submit and the reference check are answered here in the shape
// of docs/api/10-code-runs.md. The reference solution fails test t4 on purpose (its test is dropped, HANDS-04); code with
// BUG in it gives a wrong answer on the second test.
const fakeJava = b => {
  const bug = /BUG/.test(b.code || '');
  const tests = (b.tests || []).map(t => {
    const wrong = b.mode === 'reference' ? t.id === 't4' : bug && t.id === 't2';
    return wrong ? {id: t.id, status: 'wrong', output: 'X=[B, A]\n', ms: 3} : {id: t.id, status: 'pass', output: t.expected, ms: 3};
  });
  return {compile: {ok: true, ms: 100, errors: []}, tests, passed: tests.filter(t => t.status === 'pass').length, total: tests.length, complexity: null};
};
const TASK = {title: 'Group employees by department', statement: 'The first line holds n. Then n lines follow, each with a name and a department.\n\nPrint every department in A to Z order with the names in it in A to Z order, like in the example.', language: 'java', minutes: 10,
  example: {input: '2\nKabir QA\nAsha Dev', output: 'Dev=[Asha]\nQA=[Kabir]'}, starter: 'import java.util.*;\npublic class Main {\n    public static void main(String[] args) {\n        // TODO\n    }\n}', checker: 'tokens',
  tests: [{input: '2\nKabir QA\nAsha Dev', expected: 'Dev=[Asha]\nQA=[Kabir]'}, {input: '2\nRavi QA\nAsha QA', expected: 'QA=[Asha, Ravi]'}, {input: '1\nZoya HR', expected: 'HR=[Zoya]'}, {input: '3\nA X\nB X\nC Y', expected: 'X=[A, B]\nY=[C]'}, {input: '0', expected: 'none'}],
  reference: {code: 'import java.util.*;\npublic class Main { public static void main(String[] a) { /* group, sort, print */ } }', explanation: 'Group with groupingBy into a TreeMap, then sort each list.'}};
const setCode = text => `(() => { const t = document.querySelector('#cd-ta'); t.value = ${JSON.stringify(text)}; t.dispatchEvent(new Event('input', {bubbles: true})); return true; })()`;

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
      else if (/\/api\/run\/status/.test(u)) json(p.requestId, globalThis.NO_SANDBOX ? {sandbox: false, java: true, javac: true, sql: false, reason: 'bubblewrap is not installed', install: 'sudo apt install bubblewrap'} : {sandbox: true, java: true, javac: true, sql: true, reason: null, install: null});
      else if (/\/api\/run\/java/.test(u)) json(p.requestId, fakeJava(JSON.parse(p.request.postData || '{}')));
      else if (/\/api\/models/.test(u)) json(p.requestId, {models: ['g-fast'], info: {'g-fast': {context: 32768}}});
      else if (/\/api\/chat/.test(u)) { problems.push('a real /api/chat call: ' + u); send('Fetch.fulfillRequest', {requestId: p.requestId, responseCode: 400, responseHeaders: [{name: 'Content-Type', value: 'application/json'}], body: Buffer.from(JSON.stringify({code: 'no_key', message: 'Blocked by the test.'})).toString('base64')}); }
      else send('Fetch.continueRequest', {requestId: p.requestId});
      return;
    }
    if (msg.method === 'Runtime.exceptionThrown') problems.push('exception: ' + (p.exceptionDetails.exception?.description || p.exceptionDetails.text));
    if (msg.method === 'Runtime.consoleAPICalled' && p.type === 'error') problems.push('console.error: ' + p.args.map(a => a.value ?? a.description).join(' '));
    const w409 = msg.method === 'Log.entryAdded' && /api\/window/.test(p.entry.url || '') && /409/.test(p.entry.text);
    if (msg.method === 'Log.entryAdded' && !w409 && p.entry.level === 'error') problems.push('log: ' + p.entry.text + ' ' + (p.entry.url || ''));
  };
  const ev = async expr => { const r = await send('Runtime.evaluate', {expression: expr, awaitPromise: true, returnByValue: true}); if (r.exceptionDetails) throw new Error(expr.slice(0, 80) + ' -> ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text)); return r.result.value; };
  const waitFor = async (expr, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ev(expr)) return true; await sleep(80); } return false; };
  const shot = async name => fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from((await send('Page.captureScreenshot', {format: 'png'})).data, 'base64'));
  const size = (w, h) => send('Emulation.setDeviceMetricsOverride', {width: w, height: h, deviceScaleFactor: 1, mobile: false});
  const click = sel => ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) throw new Error('no ' + ${JSON.stringify(sel)}); e.click(); return true; })()`);
  const phase = () => ev(`Rehearse.Live.L && Rehearse.Live.L.phase`);
  const answer = async text => {
    await waitFor(`Rehearse.Live.L && Rehearse.Live.L.phase === 'answer' && !document.querySelector('#ans').disabled`);
    await ev(`document.querySelector('#ans').focus(), true`);
    await send('Input.insertText', {text});
    await send('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r'});
    await send('Input.dispatchKeyEvent', {type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13});
  };
  const queue = items => ev(`(window.__ai.turns.push(...${JSON.stringify(items)}), true)`);
  const dialogOk = async () => { await waitFor(`!!document.querySelector('.win [data-ok]')`); await click('.win [data-ok]'); await sleep(250); };
  const noSideways = async what => ok(await ev(`document.documentElement.scrollWidth <= innerWidth`), 'no sideways scroll: ' + what);
  const takeOver = async () => { if (await waitFor(`!!document.querySelector('[data-act=take-over]') || (window.Rehearse && Rehearse.api.writer === true)`, 8000) && await ev(`!!document.querySelector('[data-act=take-over]')`)) await click('[data-act=take-over]'); await waitFor(`Rehearse.api.writer === true`); };

  await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable');
  await send('Fetch.enable', {patterns: ['config', 'models*', 'chat*', 'run/status*', 'run/java*'].map(x => ({urlPattern: '*/api/' + x, requestStage: 'Request'}))});
  await size(1280, 800);
  await send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-motion', value: 'reduce'}]});
  await send('Page.navigate', {url: URL_ + '#/home'});
  await takeOver();
  await ev(FAKE);
  const plan = (topics) => ev(`(window.__ai.plan = ${JSON.stringify({interviewer: {name: 'Neha Sharma', title: 'Senior Software Engineer'}, topics})}, true)`);
  const task = t => ev(`(window.__ai.task = ${JSON.stringify(t)}, true)`);
  const startNotes = async () => {
    await plan([{title: 'Topic A', subject: 'Java', part: 'tech', kind: 'talk', sections: ['c1'], questions: ['What is a HashMap?'], keyPoints: ['buckets']}, {title: 'Streams and lambdas', subject: 'Java', part: 'tech', kind: 'talk', sections: ['c2'], handsOn: true}]);
    await ev(`Rehearse.api.put('/api/settings', {type: 'notes', ask: 'notes', mins: 45, handsOn: true, practice: false, style: 'friendly', speed: 'fast', voiceOn: false}).then(() => true)`);
    await queue([{move: 'next_topic', say: 'Hello. Let us start. What is a HashMap?'}]);
    await ev(`Rehearse.navigate('#/interview?start=1'), true`);
    ok(await waitFor(`Rehearse.Live.L && Rehearse.Live.L.phase === 'answer'`, 15000), 'the plan is made and the interviewer asks first');
  };

  // ---------- 1. A hands-on task (HANDS-01 … HANDS-05) ----------
  await task(TASK);
  await startNotes();
  const planPrompt = await ev(`window.__ai.log.filter(x => x.kind === 'plan').pop().prompt`);
  ok(/handsOn: true for at most 1 important topic/.test(planPrompt), 'the plan prompt allows one hands-on topic (HANDS-01)');
  ok(await ev(`!document.querySelector('.iv-cd')`), 'the normal layout shows first');
  await queue([{move: 'next_topic', say: 'Good. Now streams. How would you group a list of employees by department?'}]);
  await answer('A HashMap keeps key value pairs in buckets.');
  ok(await waitFor(`Rehearse.Live.L.iv.state.topic === 1 && Rehearse.Live.L.phase === 'answer'`, 8000), 'the interviewer moves to the streams topic');
  ok(await ev(`!window.__ai.log.some(x => x.kind === 'task')`), 'no task is made before the topic needs it');
  await queue([{move: 'problem', say: 'Here is a small task. Take about ten minutes, and ask me if anything is unclear.'}]);
  await answer('I would use the groupingBy collector with a TreeMap.');
  ok(await waitFor(`!!document.querySelector('.iv-cd.iv-hands [data-r=cd-problem] .cd-title')`, 10000), 'the task and the editor show when the interviewer gives it');
  const tp0 = await ev(`window.__ai.log.filter(x => x.kind === 'task')`);
  ok(tp0.length === 1 && /Streams and lambdas/.test(tp0[0].prompt) && /Make ONE small hands-on task/.test(tp0[0].prompt), 'the task was made once, from the topic (HANDS-02)');
  const turnP = await ev(`window.__ai.log.filter(x => x.kind === 'turn').pop().prompt`);
  ok(/you will give soon/.test(turnP) && /A correct solution \(private\)/.test(turnP), 'the interviewer knew the task and its private solution before giving it');
  const h = await ev(`Rehearse.Live.L.iv.handsOn`);
  const t1 = h.tasks[1];
  ok(t1.id === 'h2' && t1.runnable && t1.tests.length === 4 && t1.tests.filter(x => x.hidden).length === 2 && t1.dropped === 1, 'the wrong test was dropped by the reference check; 2 sample and 2 hidden tests remain (HANDS-04)', t1.tests.map(x => x.id));
  ok(await ev(`document.querySelector('.cd-title').textContent`) === 'Group employees by department', 'the task title');
  ok(/Dev=\[Asha\]/.test(await ev(`document.querySelector('.cd-prob').innerText`)), 'the example shows');
  ok(/About 10 minutes/.test(await ev(`document.querySelector('.cd-prob').innerText`)), 'and how long it takes');
  ok(!/groupingBy into a TreeMap/.test(await ev(`document.body.innerText`)), 'the reference solution is not on screen');
  ok(/From my notes.*Covered \d+ of \d+ points · .*Hands-on task/.test(await ev(`document.querySelector('[data-r=cd-bar]').innerText`)), 'the bar says how many points are covered, and the part');
  const tclock = await ev(`document.querySelector('[data-r=task-clock]').textContent`);
  ok(/^Task \d{1,2}:\d\d \/ 10:00$/.test(tclock), 'the task has its own timer', tclock);
  ok(await ev(`document.querySelector('#cd-ta').value.includes('TODO')`), 'the editor starts with the starter code');
  ok(await ev(`document.querySelector('[data-r=cd-sandbox]').textContent`) === 'Sandbox on', 'the sandbox is on');
  await shot('01-task-light');
  await noSideways('task 1280');

  // Run: one sample fails with BUG
  await ev(setCode('// BUG\npublic class Main {}'));
  await click('[data-act=cd-run]');
  ok(await waitFor(`!!document.querySelector('.cd-res .cd-tab.fail')`, 8000), 'Run marks the failed sample test');
  ok(/1 of 2 sample tests passed/.test(await ev(`document.querySelector('.cd-res').innerText`)), 'with the count');
  const it1 = await ev(`Rehearse.Live.codingItem()`);
  ok(it1.runs === 1 && it1.startedMs !== null && it1.timeUp === false, 'the run is kept with the task item');
  // A reload in the middle of the task: the task, the code, the run and the clock are back (INT-19, HANDS-02)
  await ev(`Rehearse.Live.flushCode().then(() => Rehearse.Live.saved()).then(() => true)`);
  const boot = await send('Page.addScriptToEvaluateOnNewDocument', {source: `(() => { let R; Object.defineProperty(window, 'Rehearse', {configurable: true, get: () => R, set: v => { R = v; ${FAKE}; }}); })()`});
  const tb = await ev(`({q: Rehearse.Live.L.shown, st: Rehearse.Live.L.iv.state.problemTopics, started: Rehearse.Live.codingItem().startedMs, n: Rehearse.Live.L.turns.length})`);
  const reload = async () => { await send('Page.reload'); await sleep(300); return waitFor(`window.Rehearse && Rehearse.Live && Rehearse.Live.L && Rehearse.Live.L.phase === 'answer' && !!document.querySelector('.iv-cd.iv-hands .cd-title') && !!document.querySelector('#cd-ta')`, 15000); };
  ok(await reload(), 'after a reload in the middle of the task the task and the editor are back');
  const ta = await ev(`({q: Rehearse.Live.L.shown, st: Rehearse.Live.L.iv.state.problemTopics, started: Rehearse.Live.codingItem().startedMs, n: Rehearse.Live.L.turns.length, code: document.querySelector('#cd-ta').value, runs: Rehearse.Live.codingItem().runs, point: Rehearse.Live.L.iv.state.point, title: document.querySelector('.cd-title').textContent, tests: Rehearse.Live.L.iv.handsOn.tasks[1].tests.length, clock: document.querySelector('[data-r=task-clock]').textContent})`);
  ok(ta.q === tb.q && ta.n === tb.n && ta.started === tb.started && ta.st.join() === '1' && ta.point === null, 'the same question, and the task clock goes on', {tb, ta});
  ok(ta.code.includes('// BUG') && ta.runs === 1 && ta.tests === 4 && ta.title === 'Group employees by department' && /^Task \d{1,2}:\d\d \/ 10:00$/.test(ta.clock), 'with the typed code, the run and the tests', ta);
  ok(await ev(`window.__ai.log.length`) === 0, 'and the task is not made again');
  await task(TASK);
  // Submit a good solution: the interviewer asks about it (HANDS-05)
  await ev(setCode('public class Main { /* groupingBy */ }'));
  await queue([{move: 'followup', say: 'Why did you use groupingBy here?'}]);
  await click('[data-act=cd-submit]');
  ok(await waitFor(`Rehearse.Live.L.turns.filter(t => t.isCode).length === 1 && Rehearse.Live.L.phase === 'answer'`, 10000), 'Submit adds a line and the interviewer asks about the code');
  ok(/4 of 4|2 of 2/.test(await ev(`document.querySelector('.cd-res').innerText`)) && /hidden tests passed/.test(await ev(`document.querySelector('.cd-res').innerText`)), 'Submit says how many hidden tests passed');
  const sp = await ev(`window.__ai.log.filter(x => x.kind === 'turn').pop().prompt`);
  ok(/just pressed Submit/.test(sp) && /public class Main \{ \/\* groupingBy/.test(sp), 'the interviewer sees the code and the result');
  const it2 = await ev(`Rehearse.Live.codingItem()`);
  ok(it2.submit && it2.endedMs !== null, 'the item has the submit and the time taken');
  await shot('02-submitted-light');
  // A reload while the interviewer thinks about the Submit: it is still asked as a Submit
  const lastQ = await ev(`Rehearse.Live.L.shown`);
  await ev(`(() => { const L = Rehearse.Live.L; const t = L.turns.pop(); window.__lost = t; return true; })()`);
  const all = await get('/api/interview');
  ok(all.turns[all.turns.length - 2].isCode === true, 'the Submit line is saved as a turn');
  await ev(`Rehearse.api.put('/api/interview/turns/' + ${all.turns.length - 1}, {interview: Rehearse.Live.L.iv.id, who: 'me', at: Date.now(), via: 'typed', isCode: true, phase: 'topics', topic: 1, seconds: 1, words: 9, text: ${JSON.stringify(all.turns[all.turns.length - 2].text)}}).then(() => true)`);
  ok(await reload(), 'the interview is back after a reload while the reply was on its way');
  const rp = await ev(`window.__ai.log.filter(x => x.kind === 'turn').map(x => x.prompt)`);
  ok(rp.length === 1 && /just pressed Submit/.test(rp[0]), 'and the interviewer still asks about the submitted code', {n: rp.length, lastQ});
  await task(TASK);
  await send('Page.removeScriptToEvaluateOnNewDocument', {identifier: boot.identifier});
  // Time is up: the interviewer stops politely (HANDS-03)
  await ev(`(() => { const it = Rehearse.Live.codingItem(); it.timeUp = false; it.endedMs = null; it.startedMs = Rehearse.Live.activeMs() - 11 * 60000; return true; })()`);
  await queue([{move: 'followup', say: 'Let us stop here. What happens if the list is empty?'}]);
  ok(await waitFor(`Rehearse.Live.codingItem().timeUp === true`, 6000), 'when the time is up the task is marked');
  ok(await waitFor(`Rehearse.Live.L.phase === 'answer' && Rehearse.Live.L.turns[Rehearse.Live.L.turns.length - 1].text.startsWith('Let us stop here')`, 8000), 'and the interviewer stops the task and asks about the code');
  const tp = await ev(`window.__ai.log.filter(x => x.kind === 'turn').pop().prompt`);
  ok(/time for the task is over/.test(tp), 'the interviewer was told the time is over');
  ok(await ev(`document.querySelector('[data-r=task-clock]').classList.contains('over')`), 'the timer shows it');
  await answer('It returns an empty map, because there is nothing to group.');
  await waitFor(`Rehearse.Live.L.phase === 'answer'`, 8000);
  await click('.iv-tools [data-act=end]'); await dialogOk();
  ok(await waitFor(`location.hash.startsWith('#/reports/')`, 40000), 'the scorecard is built and opens');
  const id1 = (await ev(`location.hash`)).split('/').pop().split('?')[0];
  const sc1 = await get('/api/scorecards/' + id1);
  const ho = sc1.evaluation.handsOn;
  ok(ho.length === 1 && ho[0].task === 'Group employees by department' && ho[0].topic === 'Streams and lambdas', 'one hands-on entry', ho);
  ok(ho[0].tests && ho[0].tests.sample[0] === 2 && ho[0].tests.hidden && ho[0].tests.hidden[1] === 2, 'with the sample and hidden test counts', ho[0].tests);
  ok(ho[0].minutes.given === 10 && ho[0].minutes.taken !== null, 'minutes given and taken');
  ok(ho[0].correct === true && ho[0].score === 8 && ho[0].clean === 'Short and readable.' && ho[0].answers === 'Knew the empty case.', 'and the AI\'s account of the code and the answers');
  ok(/groupingBy into a TreeMap/.test(ho[0].reference.explanation) && /group, sort/.test(ho[0].reference.code), 'the reference solution and its explanation are saved');
  ok((sc1.problems || []).some(p => p.kind === 'hands_on' && !p.tests && !p.reference), 'a copy of the task is kept without tests and solution', (sc1.problems || []).map(p => p.id));
  const pp = await ev(`window.__ai.log.filter(x => x.kind === 'piece').map(x => x.prompt).find(p => /handsNote/.test(p))`);
  ok(/groupingBy/.test(pp) && /correct solution/.test(pp) === false, 'the scorecard prompt has the final code and the result (the solution only when it cannot be run)');
  await waitFor(`!!document.querySelector('.secs')`, 8000);
  ok(await ev(`[...document.querySelectorAll('.secs summary, .secs button')].some(x => /Hands-on task/.test(x.textContent))`), 'the scorecard screen has a Hands-on task section');
  await ev(`[...document.querySelectorAll('.secs button, .secs summary')].find(x => /Hands-on task/.test(x.textContent)).click(), true`);
  await sleep(400);
  const scr = await ev(`document.querySelector('.secs').innerText`);
  ok(/tests/i.test(scr) && /Short and readable/.test(scr) && /Knew the empty case/.test(scr), 'its details show the tests and the account', scr.slice(0, 300));
  await shot('03-task-scorecard');

  // ---------- 2. A task that cannot be run (HANDS-04) ----------
  await task({title: 'Write a Dockerfile', statement: 'Write a Dockerfile for a Java 17 app whose jar is app.jar. It listens on port 8080.', language: 'text', minutes: 8, example: null, starter: '', tests: [], reference: {code: 'FROM eclipse-temurin:17\nCOPY app.jar /app.jar\nEXPOSE 8080\nCMD ["java","-jar","/app.jar"]', explanation: 'A small base image, copy the jar, open the port, run it.'}});
  await startNotes();
  await queue([{move: 'next_topic', say: 'Good. Now Docker. Which instruction sets the start command?'}]);
  await answer('A HashMap stores entries.');
  await waitFor(`Rehearse.Live.L.iv.state.topic === 1 && Rehearse.Live.L.phase === 'answer'`, 8000);
  await queue([{move: 'problem', say: 'Here is a small task, about eight minutes.'}]);
  await answer('CMD sets the command.');
  ok(await waitFor(`!!document.querySelector('.iv-hands .cd-title')`, 10000), 'the written task shows');
  ok(await ev(`document.querySelector('[data-r=cd-sandbox]').textContent`) === 'Written only', 'the bar says it is only written');
  ok(await ev(`document.querySelector('.cd-toolr').hidden`), 'Run and Submit are not shown for a written task');
  ok(/Nothing runs here/.test(await ev(`document.querySelector('.cd-res').innerText`)), 'and the editor says why');
  ok(await ev(`document.querySelector('[data-r=cd-file]').textContent`) === 'Answer · not run', 'the editor is a plain answer box');
  const h2 = await ev(`Rehearse.Live.L.iv.handsOn.tasks[1]`);
  ok(h2.runnable === false && h2.tests.length === 0, 'a written task has no tests');
  await shot('04-written-task');
  await click('.iv-tools [data-act=end]'); await dialogOk();
  await waitFor(`location.hash.startsWith('#/reports/')`, 40000);

  // ---------- 3. A low-level design round (SD-01 … SD-05) ----------
  const DESIGN = {statement: 'A college library lends books to its members. Design the classes and interfaces for it.', facts: ['A member borrows at most 3 books at a time', 'A loan is 14 days, a late return pays Rs 5 a day', 'Buying books and e-books are out of scope'], change: 'Now a member can join a waiting list when every copy is out.', concurrency: 'Two members try to take the last copy at the same time.'};
  await plan([{title: 'Design a library system', subject: 'System design', part: 'tech', kind: 'design', questions: ['Where will you start?'], keyPoints: ['entities'], design: DESIGN}]);
  await ev(`Rehearse.api.put('/api/settings', {type: 'industry', role: 'Java Developer', exp: 'junior', round: 'design', style: 'professional', mins: 30, practice: false, intro: false, speed: 'fast', voiceOn: false, company: ''}).then(() => true)`);
  await queue([{move: 'next_topic', say: 'Welcome. Today we design a library system. Where will you start?'}]);
  await ev(`Rehearse.navigate('#/interview?start=1'), true`);
  ok(await waitFor(`Rehearse.Live.L && Rehearse.Live.L.phase === 'answer'`, 15000), 'the design interview starts');
  const dPlan = await ev(`window.__ai.log.filter(x => x.kind === 'plan').pop().prompt`);
  ok(/low-level design problem/.test(dPlan) && /"design": \{"statement"/.test(dPlan) && /fixed now so the story stays the same/.test(dPlan), 'the plan prompt asks for the design problem and its fixed facts (SD-02)');
  ok(await waitFor(`!!document.querySelector('.iv-cd.iv-sd [data-r=cd-problem] .cd-title')`, 8000), 'the design layout shows: problem and notes box');
  ok(await ev(`document.querySelector('.cd-title').textContent`) === 'Design a library system', 'the problem title');
  ok(/Low-level design, because you have under 3 years/.test(await ev(`document.querySelector('.sd-kind').textContent`)), 'a note says why it is low-level design (SD-01)');
  ok(await ev(`document.querySelectorAll('.round li').length`) === 5 && await ev(`document.querySelector('.round li.now').innerText`).then(x => /Ask about the requirements/.test(x)), 'five steps, the first one is now (SD-05)');
  ok(await ev(`getComputedStyle(document.querySelector('.cd-toolr')).display === 'none' && getComputedStyle(document.querySelector('.cd-gut')).display === 'none'`), 'no Run and Submit and no line numbers in the notes box');
  ok(await ev(`document.querySelector('[data-r=cd-file]').textContent`) === 'Design notes', 'the box is called Design notes');
  ok(/System design round.*Low-level design.*Neha Sharma/.test(await ev(`document.querySelector('[data-r=cd-bar]').innerText`)), 'the bar names the round');
  ok(!/Facts|Rs 5 a day/.test(await ev(`document.body.innerText`)), 'the facts only the interviewer knows are not on screen');
  await ev(setCode('Requirements\n- Members borrow and return books, at most 3 at a time\n- A loan is 14 days\nclass Book { String isbn; List<Copy> copies; }\nclass Copy { String id; Book book; }'));
  await queue([{move: 'followup', meta: {step: 3}, say: 'Good. Why is Copy a separate class from Book?'}]);
  await answer('First I would ask: how many books can a member take, and what happens on a late return?');
  ok(await waitFor(`Rehearse.Live.L.phase === 'answer' && Rehearse.Live.L.iv.state.designStep === 3`, 8000), 'the interviewer says it is in step 3');
  ok(await ev(`document.querySelectorAll('.round li.done').length`) === 2 && /Classes, fields and relations/.test(await ev(`document.querySelector('.round li.now').innerText`)), 'the steps show two done and the third now');
  const dp = await ev(`window.__ai.log.filter(x => x.kind === 'turn').pop().prompt`);
  ok(/class Book \{ String isbn/.test(dp), 'the design notes go to the AI on every turn (SD-03)');
  ok(/A member borrows at most 3 books/.test(dp) && /Now a member can join a waiting list/.test(dp), 'with the fixed facts and the change from the plan (SD-02)');
  ok(/LOW-LEVEL design/.test(dp) && /Scale and server questions do not come up/.test(dp), 'low-level design rules, no scale questions (SD-05)');
  ok(/"step": 1-5/.test(dp) && /"change": true/.test(dp), 'the reply format has step and change');
  await queue([{move: 'challenge', meta: {step: 3, change: true}, say: 'Now one change. A member can join a waiting list when every copy is out. What changes in your classes?'}]);
  await answer('Because a book can have many copies, and each copy is lent separately.');
  ok(await waitFor(`Rehearse.Live.L.phase === 'answer' && Rehearse.Live.L.iv.state.designChange === true`, 8000), 'the change is brought once and remembered');
  await queue([{move: 'followup', say: 'Which design pattern would you use for the fine, and why?'}]);
  await answer('I would add a WaitingList class that keeps members in order.');
  await waitFor(`Rehearse.Live.L.phase === 'answer'`, 8000);
  const dp2 = await ev(`window.__ai.log.filter(x => x.kind === 'turn').pop().prompt`);
  ok(/The change was already brought/.test(dp2), 'the interviewer is told the change is done');
  await shot('05-design-light');
  await noSideways('design 1280');
  // The notes are saved with the interview and come back after a reload (SD-03)
  await ev(`Rehearse.Live.flushCode()`);
  await ev(`Rehearse.Live.saved()`);
  const saved = await get('/api/interview');
  ok(saved && saved.editor && /class Copy \{ String id/.test(saved.editor.designNotes || ''), 'the notes are saved in the interview file', saved && saved.editor);
  await send('Page.reload');
  await takeOver();
  await ev(FAKE);
  ok(await waitFor(`Rehearse.Live.L && Rehearse.Live.L.iv && Rehearse.Live.L.phase === 'answer'`, 20000), 'the interview comes back after a reload');
  ok(await waitFor(`!!document.querySelector('#cd-ta') && document.querySelector('#cd-ta').value.includes('class Copy { String id')`, 8000), 'with the notes in the box');
  ok(await ev(`Rehearse.Live.L.iv.state.designStep`) === 3 && await ev(`document.querySelectorAll('.round li.done').length`) === 2, 'and the steps where they were');
  await ev(`window.__ai.plan = ${JSON.stringify({interviewer: {name: 'Neha Sharma', title: 'x'}, topics: []})}`);
  await size(1024, 700);
  await sleep(300);
  await noSideways('design 1024');
  await shot('06-design-1024');
  await size(1280, 800);
  await ev(`document.documentElement.classList.add('th-dark'), true`);
  await sleep(200);
  await shot('07-design-dark');
  await click('.iv-tools [data-act=end]'); await dialogOk();
  ok(await waitFor(`location.hash.startsWith('#/reports/')`, 40000), 'the design scorecard is built and opens');
  const id3 = (await ev(`location.hash`)).split('/').pop().split('?')[0];
  const sc3 = await get('/api/scorecards/' + id3);
  const dz = sc3.evaluation.design;
  ok(dz && dz.kind === 'lld' && dz.parts.length === 3 && /FinePolicy/.test(dz.outline), 'the scorecard has the design account and the outline of a good design', dz);
  const dpiece = await ev(`window.__ai.log.filter(x => x.kind === 'piece').map(x => x.prompt).find(p => /designNote/.test(p))`);
  ok(/class Copy \{ String id/.test(dpiece || '') && /One clear job per class/.test(dpiece || ''), 'the scorecard prompt has the final notes and the low-level design parts');
  await waitFor(`!!document.querySelector('.secs')`, 8000);
  ok(await ev(`[...document.querySelectorAll('.secs summary, .secs button')].some(x => /System design/.test(x.textContent))`), 'the scorecard screen has a System design section');
  await ev(`[...document.querySelectorAll('.secs button, .secs summary')].find(x => /System design/.test(x.textContent)).click(), true`);
  await sleep(400);
  const dscr = await ev(`document.querySelector('.secs').innerText`);
  ok(/Requirements asked/.test(dscr) && /outline of a good design/i.test(dscr), 'its details show the parts and the outline', dscr.slice(0, 300));
  await shot('08-design-scorecard');
} catch (e) {
  problems.push('script: ' + (e && e.stack || e));
} finally {
  try { ws && ws.close(); } catch (e) { /* closed */ }
  chrome.kill();
}
console.log(checks.join('\n'));
console.log(problems.length ? '\nPROBLEMS:\n' + problems.join('\n') : '\nall good');
process.exit(problems.length ? 1 : 0);
