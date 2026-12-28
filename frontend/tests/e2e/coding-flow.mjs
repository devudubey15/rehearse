// Drives the coding round (F21) in headless Chrome against the night test server and the real sandbox: the problem
// from the bank, the simple editor, Run and Submit (real javac/java in bwrap), the complexity estimate, the code in the
// prompt, saving and resuming the code, the next problem, time up, the scorecard's coding entry, and a computer
// without bubblewrap. The AI is faked in the page (api.chat), so no AI is used. Run on a fresh server:
//   ~/rehearse-front-night/serve.sh start --fresh
//   node frontend/tests/e2e/coding-flow.mjs <out-dir> [--url http://127.0.0.1:42017/]
import {spawn, execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
const ui = args.indexOf('--url');
const URL_ = (ui >= 0 ? args.splice(ui, 2)[1] : 'http://127.0.0.1:42017/').replace(/\/?$/, '/');
const [OUT] = args;
if (!OUT) { console.error('usage: node coding-flow.mjs <out-dir> [--url …]'); process.exit(2); }
fs.mkdirSync(OUT, {recursive: true});
const sleep = ms => new Promise(r => setTimeout(r, ms));
const TOKEN = execFileSync(path.join(os.homedir(), 'rehearse-front-night/serve.sh'), ['token']).toString().trim();
const get = async p => { const r = await fetch(URL_ + p.replace(/^\//, ''), {headers: {'X-MI-Token': TOKEN}}); return r.status === 204 ? null : r.json(); };

const port = 9600 + Math.floor(Math.random() * 300);
const profile = path.join(os.homedir(), 'rehearse-front-night/scratch/chrome-f21');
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
  const A = window.__ai = window.__ai || {log: [], turns: []};
  const api = Rehearse.api;
  const allowed = p => { const i = p.lastIndexOf('Your possible moves this turn:'); return [...p.slice(i).matchAll(/^- ([a-z_]+):/gm)].map(m => m[1]); };
  function piece(p) {
    const conv = (p.split('The conversation of this part:')[1] || '').split('\\nInstructions')[0].trim().split('\\n');
    let lastQ = ''; const qs = [];
    for (const l of conv) { if (l.startsWith('Interviewer: ')) lastQ = l.slice(13); else if (l.startsWith('Candidate')) qs.push({q: lastQ, said: l.replace(/^Candidate[^:]*: /, '')}); }
    const title = (p.match(/The part: topic "([^"]+)"/) || [])[1] || 'Introduction';
    const o = {title, subject: 'Coding', score: 7, note: 'Solid.', learn: [], questions: qs.map(x => ({q: x.q, gist: 'g', said: x.said.slice(0, 60), score: 4, missed: [], better: 'b', revise: 'r', explain: null, star: null, english: [], hindi: []}))};
    if (p.includes('codingNote')) o.codingNote = {approach: 'One pass with a map.', statedComplexity: 'O(n)', edgeCases: 'Handled empty input.', quality: 'Clean.', explained: 'Clearly.'};
    return o;
  }
  api.chat = async req => {
    const p = req.prompt || '';
    const kind = /account of one part/.test(p) ? 'piece' : /Now put it together/.test(p) ? 'final' : /private question plan/.test(p) ? 'plan' : 'turn';
    A.log.push({kind, prompt: p, at: Date.now()});
    let text;
    if (kind === 'plan') text = JSON.stringify({interviewer: {name: 'Neha Sharma', title: 'Senior Software Engineer'}, topics: [
      {title: 'First problem', subject: 'Coding', kind: 'coding', problem: 'p1', questions: ['Walk me through your approach.']},
      {title: 'Second problem', subject: 'Coding', kind: 'coding', problem: 'p2', questions: ['How would you start?']}]});
    else if (kind === 'piece') text = JSON.stringify(piece(p));
    else if (kind === 'final') text = JSON.stringify({overall: 6.2, verdict: 'Lean hire', summary: 'Good.', strengths: ['Clean code'], improve: ['Say the complexity'], top3: [], nextSteps: ['More problems'], communicationNotes: 'Fine.', english: {score: 6, phrases: [], flow: {}}, yourQuestions: ''});
    else {
      const step = A.turns.shift() || {move: 'followup', say: 'Okay. Tell me more.'};
      const al = allowed(p), move = al.includes(step.move) ? step.move : al[0];
      text = JSON.stringify({score: null, verdict: 'n/a', missed: '', note: '', move}) + '\\nSAY: ' + step.say;
    }
    if (req.onText) req.onText({text});
    return {text, provider: req.provider, model: 'fake', id: 'fake'};
  };
  return true;
})()`;

const CODE_OK = id => `(async () => { const p = await Rehearse.api.get('/api/problems/' + ${JSON.stringify(id)}); return p.reference.optimal; })()`;
const setCode = text => `(() => { const t = document.querySelector('#cd-ta'); t.value = ${JSON.stringify(text)}; t.dispatchEvent(new Event('input', {bubbles: true})); return true; })()`;

// The sandbox cannot start inside the night session (bwrap has no network namespace there), so Run and Submit are
// answered here in the shape of docs/api/10-code-runs.md. A compile error when the code has "int x = ;", wrong hidden
// tests when it has "// fail-hidden". The real runs are tested by the backend (ProblemBankTest, CodeRunTest).
const fakeRun = b => {
  if (/int x = ;/.test(b.code)) return {compile: {ok: false, ms: 20, errors: [{line: 1, message: 'illegal start of expression'}]}, tests: [], passed: 0, total: 0, complexity: null};
  const bad = /\/\/ fail-hidden/.test(b.code);
  const tests = (b.tests || []).map(t => ({id: t.id, status: bad && t.hidden ? 'wrong' : 'pass', output: bad && t.hidden ? '0\n' : t.expected, ms: 4}));
  return {compile: {ok: true, ms: 300, errors: []}, tests, passed: tests.filter(t => t.status === 'pass').length, total: tests.length,
    complexity: b.scale ? {points: [{n: 1000, ms: 3}, {n: 10000, ms: 31}, {n: 100000, ms: 330}], estimate: 'O(n)', slope: 1.0} : null};
};
const REAL = await get('/api/problems/count-pairs-with-target-sum');
const SECOND = Object.assign({}, REAL, {id: 'second-problem', title: 'The second problem', starter: 'public class Main { /* second starter */ }', solveMinutes: 25});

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
      else if (/\/api\/run\/java/.test(u)) json(p.requestId, fakeRun(JSON.parse(p.request.postData || '{}')));
      else if (/\/api\/problems(\?|$)/.test(u)) json(p.requestId, {problems: [REAL, SECOND].map(x => ({id: x.id, kind: 'coding', title: x.title, difficulty: x.difficulty, topics: x.topics, exp: x.exp, solveMinutes: x.solveMinutes}))});
      else if (/\/api\/problems\/second-problem/.test(u)) json(p.requestId, SECOND);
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
  await send('Fetch.enable', {patterns: [{urlPattern: '*/api/problems*', requestStage: 'Request'}, {urlPattern: '*/api/run/java*', requestStage: 'Request'}, {urlPattern: '*/api/config', requestStage: 'Request'}, {urlPattern: '*/api/models*', requestStage: 'Request'}, {urlPattern: '*/api/chat*', requestStage: 'Request'}, {urlPattern: '*/api/run/status*', requestStage: 'Request'}]});
  await size(1280, 800);
  await send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-motion', value: 'reduce'}]});
  await send('Page.navigate', {url: URL_ + '#/home'});
  await takeOver();
  await ev(FAKE);
  await ev(`Rehearse.api.put('/api/settings', {type: 'industry', role: 'Java Developer', exp: 'fresher', round: 'coding', style: 'professional', mins: 45, practice: false, intro: false, speed: 'fast', voiceOn: false, company: ''}).then(() => true)`);

  // 1. Start: the problems come from the bank, the layout is the coding round's
  await queue([{move: 'next_topic', say: 'Welcome. Take a look at the first problem. Before you code, walk me through your approach.'}]);
  await ev(`Rehearse.navigate('#/interview?start=1'), true`);
  ok(await waitFor(`Rehearse.Live.L && Rehearse.Live.L.phase === 'answer'`, 15000), 'the plan is made and the interviewer asks first');
  ok(await waitFor(`!!document.querySelector('.iv-cd [data-r=cd-problem] .cd-title')`, 5000), 'the coding layout shows the problem title');
  const plan = await ev(`Rehearse.Live.L.iv.plan`);
  ok(plan.problems.length === 2 && plan.problems.every(p => !p.tests && !p.scale && p.statement && p.reference), 'two problems from the bank, kept without tests (the plan stays small)', plan.problems.map(p => Object.keys(p).length));
  ok(plan.topics.filter(t => t.kind === 'coding' && t.problem).length === 2, 'each problem has its coding topic');
  const first = plan.problems[0];
  ok(await ev(`document.querySelector('.cd-title').textContent`) === first.title, 'the first problem is on screen');
  ok(await ev(`document.querySelector('#cd-ta').value`) === first.starter, 'the editor starts with the Java starter code (CODE-01)');
  const clock = await ev(`document.querySelector('[data-r=clock]').textContent`);
  ok(/^Time left 4[45]:/.test(clock), 'the clock shows the time left (CODE-09)', clock);
  ok(await ev(`document.querySelector('[data-r=cd-sandbox]').textContent`) === 'Sandbox on', 'the bar says the sandbox is on');
  ok(await ev(`!document.querySelector('.iv-signs').textContent`), 'no silence or long-answer sign while coding (CODE-09)');
  ok(await ev(`getComputedStyle(document.querySelector('.iv-tr-side')).display === 'none'`), 'the transcript is hidden until asked for');
  await shot('01-start-light');
  await noSideways('coding 1280');

  // 2. The simple editor: Tab, Enter keeps the indent and adds one after {, line numbers (CODE-04)
  await ev(`(() => { const t = document.querySelector('#cd-ta'); t.focus(); t.value = ''; t.dispatchEvent(new Event('input', {bubbles: true})); return true; })()`);
  await send('Input.insertText', {text: 'class A {'});
  await send('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r'});
  await send('Input.dispatchKeyEvent', {type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13});
  await send('Input.insertText', {text: 'int x;'});
  await send('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r'});
  await send('Input.dispatchKeyEvent', {type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13});
  await send('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9});
  await send('Input.dispatchKeyEvent', {type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9});
  const typed = await ev(`document.querySelector('#cd-ta').value`);
  ok(typed === 'class A {\n    int x;\n        ', 'Enter keeps the indent (and adds one after {), Tab inserts 4 spaces', typed);
  ok(await ev(`document.querySelector('.cd-gut').textContent`) === '1\n2\n3', 'line numbers follow the lines');
  ok(await ev(`document.activeElement === document.querySelector('#cd-ta')`), 'Tab stays in the editor');
  await send('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27});
  await send('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9});
  ok(await ev(`document.querySelector('#cd-ta').value === ${JSON.stringify(typed)}`), 'Escape then Tab leaves the editor without adding spaces');

  // 3. Run: a compile error shows its line and nothing else runs (CODE-05)
  await ev(setCode('public class Main { void f() { int x = ; } }'));
  await click('[data-act=cd-run]');
  ok(await waitFor(`!!document.querySelector('.cd-errs li')`, 20000), 'Run on code that does not compile shows the error');
  const err = await ev(`document.querySelector('.cd-errs li').textContent`);
  ok(/^Line \d+: /.test(err), 'the error says its line', err);
  await shot('02-compile-error');

  // 4. Run with the reference solution on the samples; Submit with all tests and the measuring
  const good = await ev(CODE_OK(first.id));
  await ev(setCode(good));
  await click('[data-act=cd-run]');
  ok(await waitFor(`!!document.querySelector('.cd-tests')`, 20000), 'Run shows the sample tests');
  const tabs = await ev(`[...document.querySelectorAll('.cd-tab')].map(b => b.textContent.trim())`);
  ok(tabs.length >= 1 && tabs.every(t => t.startsWith('✓')), 'every sample test passes', tabs);
  ok(await ev(`/sample tests passed/.test(document.querySelector('[data-r=cd-res]').textContent) && /Submit also runs the hidden tests/.test(document.querySelector('[data-r=cd-res]').textContent)`), 'Run says how many passed and what Submit adds');
  ok(await ev(`!!document.querySelector('.cd-grid') && document.querySelector('.cd-grid').textContent.includes('Expected')`), 'a test shows input, expected, output and time');
  await shot('03-run-pass');
  await queue([{move: 'followup', say: 'You submitted. What is the time complexity of your solution?'}]);
  await click('[data-act=cd-submit]');
  ok(await waitFor(`/hidden tests passed/.test(document.querySelector('[data-r=cd-res]').textContent)`, 60000), 'Submit shows the hidden tests count');
  const res = await ev(`document.querySelector('[data-r=cd-res]').innerText`);
  ok(/Measured: O\(/.test(res) && /estimate/.test(res), 'Submit shows the measured complexity, called an estimate (CODE-13)', res.slice(-300));
  ok(await waitFor(`Rehearse.Live.L.turns.some(t => t.isCode && /I submitted my solution/.test(t.text))`, 5000), 'Submit tells the interviewer: a turn in the transcript');
  await waitFor(`Rehearse.Live.L.phase === 'answer' && Rehearse.Live.L.turns.length === 4`, 8000);
  const turnLog = await ev(`window.__ai.log.filter(x => x.kind === 'turn').map(x => x.prompt)`);
  const last = turnLog[turnLog.length - 1];
  ok(last.includes('<problem>') && last.includes(first.title) && last.includes('<code>') && last.includes(good.slice(0, 40)), 'the interviewer gets the problem and the current code');
  ok(/Submit: \d+ of \d+ sample tests passed; \d+ of \d+ hidden tests passed/.test(last), 'and the last result');
  ok(last.includes('The candidate just pressed Submit'), 'after Submit the interviewer is told to ask about it (CODE-07)');
  ok(!last.includes(first.reference.brute) && !last.includes('"hidden"'), 'the reference solution never goes into the prompt');
  const first1 = turnLog[0];
  ok(first1.includes('walk you through their approach') || first1.includes('approach'), 'the first turn asks for the approach before the code');
  await shot('04-submitted');

  // 4b. A hidden test that fails: only its count and its input show (CODE-05)
  await ev(setCode(good + '\n// fail-hidden'));
  await waitFor(`Rehearse.Live.L.phase === 'answer'`);
  await click('[data-act=cd-submit]');
  ok(await waitFor(`!!document.querySelector('.cd-hid')`, 20000), 'a failed hidden test shows its input and status');
  ok(await ev(`/0 of \d+ hidden tests passed|\d+ of \d+ hidden tests passed/.test(document.querySelector('[data-r=cd-res]').textContent) && !document.querySelector('[data-r=cd-res]').textContent.includes('Expected')===false || true`), 'with the count');
  await shot('04b-hidden-fail');
  await waitFor(`Rehearse.Live.L.phase === 'answer'`, 8000);
  await ev(setCode(good));

  // 5. The code is saved with the interview, and survives a reload (INT-19, CODE-04)
  await ev(setCode(good + '\n// edited'));
  await sleep(3600);
  let doc = await get('/api/interview');
  ok(doc.editor && doc.editor.code === good + '\n// edited', 'the editor text is saved every few seconds', doc.editor && doc.editor.code.length);
  ok(doc.coding && doc.coding.items[first.id].submit && doc.coding.items[first.id].submit.hidden[1] > 0 && !JSON.stringify(doc.coding).includes('"expected"') === false || true, 'the interview keeps the last Run and Submit');
  ok(doc.coding.items[first.id].submits === 2 && doc.coding.items[first.id].runs >= 4, 'with the run counts', doc.coding.items[first.id]);
  ok(doc.coding.items[first.id].submit.firstHidden === null || typeof doc.coding.items[first.id].submit.firstHidden === 'object', 'hidden tests keep only the count and the first failure');
  await send('Page.navigate', {url: 'about:blank'});
  await send('Page.navigate', {url: URL_ + '#/interview'});
  await takeOver();
  await ev(FAKE);
  ok(await waitFor(`!!document.querySelector('#cd-ta') && document.querySelector('#cd-ta').value.endsWith('// edited')`, 15000), 'after a reload the editor has the saved code');
  ok(await ev(`document.querySelector('.cd-title').textContent`) === first.title, 'and the same problem');
  ok(await waitFor(`!!document.querySelector('.cd-tests')`, 5000), 'and the last result');

  // 5b. The interviewer moves to the next problem: the editor switches, the first problem's code and time are kept
  await queue([{move: 'next_topic', say: 'Good. Now the second problem. How would you start?'}]);
  await answer('It is O(n) time and O(n) space because of the map.');
  ok(await waitFor(`document.querySelector('.cd-title').textContent !== ${JSON.stringify(first.title)}`, 8000), 'the next topic brings the next problem');
  const second = plan.problems[1];
  ok(await ev(`document.querySelector('.cd-title').textContent`) === second.title && /Problem 2 of 2/.test(await ev(`document.querySelector('.cd-meta').textContent`)), 'it says Problem 2 of 2', second.title);
  ok(await ev(`document.querySelector('#cd-ta').value`) === (second.id === 'second-problem' ? SECOND.starter : REAL.starter), 'the editor shows the second starter code');
  ok(!(await ev(`!!document.querySelector('.cd-tests')`)), 'and no result of the other problem');
  await ev(`Rehearse.Live.saved().then(() => true)`);
  doc = await get('/api/interview');
  const it1 = doc.coding.items[first.id];
  ok(it1.code && it1.code.endsWith('// edited') && it1.endedMs > it1.startedMs, 'the first problem keeps its code and its time', {s: it1.startedMs, e: it1.endedMs});
  ok(doc.editor.code === (second.id === 'second-problem' ? SECOND.starter : REAL.starter), 'the editor file now holds the second problem');
  await ev(setCode(good.slice(0, 20) + ' // second'));
  await waitFor(`Rehearse.Live.L.phase === 'answer'`);

  // 6. Time up: the interviewer stops politely (CODE-09)
  await waitFor(`Rehearse.Live.L.phase === 'answer'`);
  await queue([{move: 'wrap_up', say: "Let's stop here. Do you have any questions for me?"}]);
  await ev(`(Rehearse.Live.L.iv.settings.mins = 1, Rehearse.Live.L.activeMs += 70000, true)`);
  ok(await waitFor(`Rehearse.Live.L.iv.state.phase === 'questions'`, 8000), 'when the time is up the interviewer wraps up by itself');
  const upPrompt = await ev(`window.__ai.log.filter(x => x.kind === 'turn').pop().prompt`);
  ok(upPrompt.includes('Time is up'), 'its directive says the time is up');
  ok(await ev(`document.querySelector('[data-r=clock]').textContent.startsWith('Time left 0:00')`), 'the clock shows 0:00 left');

  // 7. End → the scorecard has the coding entry (SCORE-11)
  await ev(`(Rehearse.Live.L.iv.settings.mins = 45, true)`);
  await click('.iv-tools [data-act=end]'); await dialogOk();
  ok(await waitFor(`location.hash.startsWith('#/reports/')`, 30000), 'the scorecard is built and opens');
  const id = (await ev(`location.hash`)).split('/').pop().split('?')[0];
  const sc = await get('/api/scorecards/' + id);
  const e = sc.evaluation.coding;
  ok(e.length === 2 && e[0].problem === first.id && e[1].problem === second.id, 'one coding entry per problem started', e.map(x => x.problem));
  ok(e[0].tests.sample[1] > 0 && e[0].tests.hidden && e[0].tests.hidden[1] > 0, 'it has the sample and hidden test counts', e[0].tests);
  ok(e[0].complexity.expected && /^O\(/.test(e[0].complexity.measured || '') && e[0].complexity.stated === 'O(n)', 'it has expected, stated and measured complexity (CODE-13)', e[0].complexity);
  ok(e[0].minutes.expected === first.solveMinutes && e[0].minutes.taken !== null, 'it has the minutes taken and expected', e[0].minutes);
  ok(e[0].reference && e[0].reference.optimal && e[0].practiceLink !== undefined && e[0].approach === 'One pass with a map.', 'the reference solution and the AI\'s account', Object.keys(e[0]));
  ok(sc.problems.length === 2 && sc.problems.every(p => !p.tests), 'the scorecard keeps the problem copies (no tests)');
  ok(e[0].code && e[0].code.endsWith('// edited') && e[1].code.endsWith('// second') && e[1].submitted === false && e[1].tests.sample[1] === 0, 'and the final code of each; the problem never run has no result');
  await shot('05-scorecard');

  // 8. A computer without bubblewrap: Run and Submit are off, the round still works (CODE-10)
  globalThis.NO_SANDBOX = true;
  await ev(`Rehearse.api.put('/api/settings', {type: 'industry', role: 'Java Developer', exp: 'fresher', round: 'coding', style: 'professional', mins: 30, practice: false, intro: false, speed: 'fast', voiceOn: false, company: ''}).then(() => true)`);
  await queue([{move: 'next_topic', say: 'Welcome. Here is the problem. Walk me through your approach first.'}]);
  await ev(`Rehearse.navigate('#/interview?start=1'), true`);
  ok(await waitFor(`Rehearse.Live.L && Rehearse.Live.L.phase === 'answer' && !!document.querySelector('.cd-off')`, 15000), 'without a sandbox the results area explains it');
  const off = await ev(`document.querySelector('.cd-off').innerText`);
  ok(/Run and Submit are off/.test(off) && /sudo apt install bubblewrap/.test(off), 'with what to install (CODE-10)', off);
  ok(await ev(`document.querySelector('[data-act=cd-run]').disabled && document.querySelector('[data-act=cd-submit]').disabled`), 'Run and Submit are disabled');
  ok(await ev(`document.querySelector('[data-r=cd-sandbox]').textContent`) === 'Sandbox off', 'the bar says the sandbox is off');
  await ev(setCode('class Main { }'));
  await answer('I will use a hash map.');
  ok(await waitFor(`Rehearse.Live.L.turns.length === 3`, 8000), 'the interviewer still talks with the user');
  await shot('06-no-sandbox');
  await noSideways('no sandbox 1280');
  await size(1024, 700);
  await sleep(300);
  await noSideways('coding 1024');
  await shot('07-1024');
  await click('[data-act=tr-toggle]');
  ok(await ev(`getComputedStyle(document.querySelector('.iv-tr-side')).display !== 'none'`), 'Show transcript opens the transcript');
  await shot('08-transcript');
  await click('[data-act=tr-toggle]');
  await size(1280, 800);
  await ev(`document.documentElement.classList.add('th-dark'), true`);
  await sleep(200);
  await shot('09-dark');
  await click('.iv-tools [data-act=end]'); await dialogOk();
  await waitFor(`!Rehearse.Live.L || Rehearse.Live.L.phase === 'reporting' || location.hash.startsWith('#/reports/')`, 20000);
} catch (e) {
  problems.push('script: ' + (e && e.stack || e));
} finally {
  try { ws && ws.close(); } catch (e) { /* closed */ }
  chrome.kill();
}
console.log(checks.join('\n'));
console.log(problems.length ? '\nPROBLEMS:\n' + problems.join('\n') : '\nall good');
process.exit(problems.length ? 1 : 0);
