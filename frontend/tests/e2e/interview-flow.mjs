// Drives the live interview (F7) in headless Chrome against the night test server, with a fake AI in the page
// (api.chat is replaced, /api/config and /api/models are stubbed), so no AI is used. Run after a fresh seed:
//   ~/rehearse-front-night/serve.sh start --fresh && node frontend/tests/e2e/seed.mjs
//   node frontend/tests/e2e/interview-flow.mjs <out-dir> [--url http://127.0.0.1:42017/]
// Checks: planning, streaming, the timer not counting AI waits (INT-34), typed answers and Enter, practice feedback,
// Skip, Stop, a backup AI taking over (AI-13, AI-19), a reload in the middle (INT-19), waiting when every AI is
// limited (AI-31), End, the unfinished-interview choice, From my notes parts and points (NOTE-23, NOTE-24, INT-38),
// a reload and a crash in the middle of a part, a notes interview of the earlier kind, the empty screen.
import {spawn, execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
const ui = args.indexOf('--url');
const URL_ = (ui >= 0 ? args.splice(ui, 2)[1] : 'http://127.0.0.1:42017/').replace(/\/?$/, '/');
const [OUT] = args;
if (!OUT) { console.error('usage: node interview-flow.mjs <out-dir> [--url …]'); process.exit(2); }
fs.mkdirSync(OUT, {recursive: true});
const sleep = ms => new Promise(r => setTimeout(r, ms));
const TOKEN = execFileSync(path.join(os.homedir(), 'rehearse-front-night/serve.sh'), ['token']).toString().trim();
const get = async p => { const r = await fetch(URL_ + p.replace(/^\//, ''), {headers: {'X-MI-Token': TOKEN}}); return r.status === 204 ? null : r.json(); };

const port = 9600 + Math.floor(Math.random() * 300);
const profile = path.join(os.homedir(), 'rehearse-front-night/scratch/chrome-f7');
const chrome = spawn('google-chrome', ['--headless=new', '--mute-audio', '--remote-debugging-port=' + port, '--user-data-dir=' + profile, '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars', 'about:blank'], {stdio: 'ignore'});
const problems = [], checks = [];
let ws, seq = 0;
const pending = new Map();
const ok = (cond, what, extra) => { checks.push((cond ? 'ok   ' : 'FAIL ') + what + (cond || extra === undefined ? '' : ' → ' + JSON.stringify(extra))); if (!cond) problems.push('check failed: ' + what); };

const CONFIG = {providers: [
  {id: 'gemini', account: 'gemini', name: 'Google Gemini', ready: true, vision: true, models: {fast: 'g-fast', main: 'g-main', best: 'g-best'}},
  {id: 'groq', account: 'groq', name: 'Groq', ready: true, vision: false, models: {fast: 'q-fast', main: 'q-main', best: 'q-best'}},
], chain: ['gemini', 'groq']};

// The fake AI, installed in the page. __ai.turns is a queue of replies for interviewer turns; each is
// {move, say, meta, delay (ms before the first byte), slow (ms per 6 chars), fail: {provider: error}}.
const FAKE = `(() => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const A = window.__ai = window.__ai || {log: [], turns: []};
  A.plan = A.plan || {delay: 0};
  const api = Rehearse.api;
  const allowed = p => { const i = p.lastIndexOf('Your possible moves this turn:'); return [...p.slice(i).matchAll(/^- ([a-z_]+):/gm)].map(m => m[1]); };
  api.chat = async req => {
    const p = req.prompt || '';
    const kind = /account of one part|Now put it together/.test(p) ? 'report' : /preparing the private (question )?plan/.test(p) ? 'plan' : /The next part of the interview starts now/.test(p) ? 'points' : /Write 3–5 questions for this topic/.test(p) ? 'topic' : 'turn';
    A.log.push({kind, provider: req.provider, tier: req.tier, prompt: p, at: Date.now()});
    if (kind === 'report') { const e = new Error('No scorecard in this test (report-flow.mjs covers it).'); e.code = 'upstream_error'; throw e; }
    let step, text;
    if (kind === 'plan') { step = A.plan; text = A.planText; }
    else if (kind === 'topic') { step = {}; text = JSON.stringify({questions: ['What comes first in it?'], keyPoints: ['the order']}); }
    else if (kind === 'points') { step = {}; const k = A.log.filter(x => x.kind === 'points').length; text = JSON.stringify({points: ['Fact ' + k + 'a', 'Fact ' + k + 'b']}); }
    else {
      step = A.turns[0] || {move: 'followup', say: 'Tell me more about that.'};
      const fail = step.fail && step.fail[req.provider];
      if (fail) { delete step.fail[req.provider]; const e = new Error(fail.message || fail.code); Object.assign(e, fail); if (e.code === 'rate_limited' && e.retryIn) e.retryAt = Date.now() + e.retryIn; throw e; }
      const al = allowed(p), move = al.includes(step.move) ? step.move : al[0];
      text = JSON.stringify(Object.assign({score: null, verdict: 'n/a', missed: '', note: ''}, step.meta || {}, {move})) + '\\nSAY: ' + step.say;
      A.turns.shift();
    }
    if (step.delay) await sleep(step.delay);
    let sent = '';
    const n = step.slow ? 6 : text.length;
    for (let i = 0; i < text.length; i += n) {
      if (req.signal && req.signal.aborted) { const e = new Error('Stopped.'); e.code = 'cancelled'; e.text = sent; throw e; }
      sent = text.slice(0, i + n);
      if (req.onText) req.onText({text: sent});
      if (step.slow) await sleep(step.slow);
    }
    if (req.signal && req.signal.aborted) { const e = new Error('Stopped.'); e.code = 'cancelled'; throw e; }
    return {text: sent, provider: req.provider, model: 'fake-' + req.provider, id: 'fake'};
  };
  return true;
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
    if (msg.method === 'Runtime.consoleAPICalled' && p.type === 'error') problems.push('console.error: ' + p.args.map(a => a.value ?? a.description).join(' '));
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
  await send('Fetch.enable', {patterns: [{urlPattern: '*/api/config', requestStage: 'Request'}, {urlPattern: '*/api/models*', requestStage: 'Request'}, {urlPattern: '*/api/chat*', requestStage: 'Request'}]});
  await size(1280, 800);
  await send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-motion', value: 'reduce'}]});
  await send('Page.navigate', {url: URL_ + '#/home'});
  await takeOver();
  await ev(FAKE);
  await ev(`(window.__ai.planText = JSON.stringify({interviewer: {name: 'Neha Sharma', title: 'Senior Software Engineer'}, topics: [
    {title: 'Collections', subject: 'Java', questions: ['How does a HashMap find a key?'], keyPoints: ['hashCode', 'equals', 'buckets']},
    {title: 'SQL joins', subject: 'DBMS', questions: ['Which join keeps every customer?'], keyPoints: ['LEFT JOIN']},
    {title: 'Exceptions', subject: 'Java', questions: ['Checked or unchecked: when?'], keyPoints: ['recoverable']}]}), window.__ai.plan = {delay: 1500}, true)`);
  await ev(`Rehearse.api.put('/api/settings', {type: 'industry', role: 'Java Developer', exp: 'fresher', round: 'technical', style: 'professional', mins: 10, practice: true, intro: true, speed: 'fast', voiceOn: false, company: ''}).then(() => true)`);

  // 1. Start → planning (timer not running) → the greeting streams
  await queue([{move: 'intro', say: 'Hi, I am Neha Sharma, a senior engineer here. Could you briefly introduce yourself?', slow: 40}]);
  await ev(`Rehearse.navigate('#/interview?start=1'), true`);
  ok(await waitFor(`document.querySelector('[data-r=status]') && document.querySelector('[data-r=status]').textContent.includes('Planning')`, 5000), 'Start shows "Planning your interview…"');
  ok(await ev(`location.hash === '#/interview'`), 'the start flag leaves the address (a reload continues instead of starting again)');
  await shot('01-planning');
  const clock0 = await ev(`document.querySelector('[data-r=clock]').textContent`);
  ok(clock0 === '0:00 / 10:00', 'the clock waits at 0:00 / 10:00 while planning', clock0);
  ok(await waitFor(`Rehearse.Live.L.phase === 'stream'`, 6000), 'the greeting streams');
  ok(await waitFor(`/Today's focus: /.test(document.querySelector('[data-r=focus]').textContent)`, 4000), "the interview shows today's focus small (DAILY-03)");
  ok(await ev(`!!document.querySelector('.qtext .caret') && !!document.querySelector('[data-act=stop]')`), 'streaming shows the caret and Stop');
  await shot('02-stream');
  ok(await waitFor(`Rehearse.Live.L.phase === 'answer'`, 8000), 'then it is the user\'s turn');
  const planPrompt = await ev(`window.__ai.log.find(x => x.kind === 'plan').prompt`);
  ok(await waitFor(`/^Gemini · fake-gemini$/.test(document.querySelector('[data-r=using]').textContent) && !document.querySelector('[data-r=using]').hidden`, 6000), 'the interview screen names the AI and model (AI-19)', await ev(`document.querySelector('[data-r=using]').textContent`));
  ok(planPrompt.includes('<resume>') && !/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/.test(planPrompt), 'the plan gets the resume without its email (PRIV-09)');
  ok(await ev(`window.__ai.log.every(x => x.provider === 'gemini') && window.__ai.log.find(x => x.kind === 'turn').tier === 'quick'`), 'the main AI runs it, turns on the quick tier (speed Fast)');
  ok(await ev(`document.activeElement === document.querySelector('#ans')`), 'the answer box gets the focus');
  let doc = await get('/api/interview');
  ok(doc && doc.status === 'live' && doc.plan.topics.length === 3 && doc.turns.length === 1 && doc.turns[0].who === 'ai', 'saved: state live, the plan, turn 0', doc && {status: doc.status, turns: doc.turns.length});

  // 2. The introduction, Enter sends; the reply waits 1.5 s before its first byte: the timer stays still (INT-34)
  await queue([{move: 'next_topic', say: 'Thanks. Let us start with Java. How does a HashMap find the value for a key?', delay: 1500}]);
  await answer('I am a final-year student. I built a chat app in Java with Spring Boot.');
  ok(await waitFor(`Rehearse.Live.L.phase === 'wait'`, 3000), 'Enter sends; the interviewer is thinking');
  ok(await ev(`document.querySelector('[data-r=status]').textContent === 'Neha is thinking…' && document.querySelector('[data-r=clock]').textContent.endsWith('paused')`), 'thinking shows on the picture, the clock says paused');
  const t1 = await ev(`Rehearse.Live.activeMs()`); await sleep(900); const t2 = await ev(`Rehearse.Live.activeMs()`);
  ok(Math.abs(t2 - t1) < 5, 'the timer does not count while waiting for the AI', [t1, t2]);
  await waitFor(`Rehearse.Live.L.phase === 'answer'`);
  const t3 = await ev(`Rehearse.Live.activeMs()`); await sleep(700); const t4 = await ev(`Rehearse.Live.activeMs()`);
  ok(t4 - t3 > 500, 'it counts again during the user\'s turn', [t3, t4]);
  ok(await ev(`document.querySelector('[data-r=stage]').textContent.startsWith('Topic 1 of 3') && document.querySelectorAll('.dots i.now').length === 1`), 'progress says Topic 1 of 3 with dots');

  // 3. An answer judged in Practice mode → feedback in the transcript (INT-17)
  await queue([{move: 'followup', say: 'You said hashCode. What happens when two keys land in the same bucket?', meta: {score: 3, verdict: 'partial', missed: 'equals() on collisions', note: 'Knows hashCode picks the bucket', fix: 'Start with the answer, then the detail.', english: {said: 'it go to bucket', better: 'it goes to a bucket'}}}]);
  await answer('It uses hashCode to find the bucket and then it go to bucket.');
  ok(await waitFor(`document.querySelectorAll('.ln-fb').length === 1`, 5000), 'practice feedback shows after the judged answer');
  ok(await ev(`document.querySelector('.ln-fb b').textContent === 'Practice feedback · 3 / 5' && document.querySelector('.ln-fb').textContent.includes('"it go to bucket" → "it goes to a bucket"')`), 'feedback has the score and the English fix');
  await waitFor(`Rehearse.Live.L.phase === 'answer'`);
  await shot('03-answer-light-1280');
  await noSideways('answer 1280');
  doc = await get('/api/interview');
  const judged = doc.turns.find(t => t.n === 3);
  ok(judged && judged.judgement && judged.judgement.score === 3 && judged.via === 'typed' && judged.words > 5 && judged.seconds >= 0, 'the answer is saved with its judgement (INT-08)', judged);
  ok(doc.diary.length === 1 && doc.diary[0].turn === 3, 'the diary got a note (AI-28)', doc.diary);

  // 4. Skip (INT-13)
  await queue([{move: 'next_topic', say: 'No problem, let us move on. Which join would you use to list every customer with their order count?'}]);
  await click('[data-act=skip]');
  ok(await waitFor(`[...document.querySelectorAll('.ln-you.skip .who')].some(e => e.textContent === 'You · skipped')`, 5000), 'Skip shows "You · skipped" in the transcript');
  await waitFor(`Rehearse.Live.L.phase === 'answer'`);
  ok(await ev(`document.querySelector('[data-r=stage]').textContent.startsWith('Topic 2 of 3')`), 'Skip moved on to topic 2');

  // 5. Stop in the middle of a reply (INT-14)
  await queue([{move: 'followup', say: 'Good. Now a customer with no orders shows a count of one, not zero. Why does that happen, and how would you fix it in the query?', slow: 120}]);
  await answer('A LEFT JOIN from customers to orders, because it keeps every customer.');
  ok(await waitFor(`Rehearse.Live.L.phase === 'stream' && Rehearse.Live.L.shown.length > 12`, 6000), 'the next reply streams');
  await click('[data-act=stop]');
  ok(await waitFor(`Rehearse.Live.L.phase === 'answer'`, 3000), 'Stop ends the reply and it is the user\'s turn');
  const cut = await ev(`Rehearse.Live.L.shown`);
  ok(cut.endsWith('…') && cut.length < 100, 'the line stays as far as it came, with …', cut);
  await sleep(300);
  doc = await get('/api/interview');
  ok(doc.turns[doc.turns.length - 1].text === cut, 'the cut line is saved as said');

  // 6. The main AI fails → the backup answers, and a chip says so (AI-13, AI-19)
  await queue([{move: 'followup', say: 'Right. And how would you count only the paid orders?', fail: {gemini: {code: 'upstream_error', reason: 'server', message: 'Gemini had a problem.'}}}]);
  await answer('COUNT star counts the row itself. I would count the order id instead.');
  ok(await waitFor(`!document.querySelector('[data-r=using]').hidden && document.querySelector('[data-r=using]').textContent === 'Now using Groq · fake-groq'`, 6000), '"Now using Groq · fake-groq" shows after the switch (AI-19)');
  await waitFor(`Rehearse.Live.L.phase === 'answer'`);
  await shot('04-backup');

  // 7. Reload in the middle: the same interview continues (INT-19)
  const before = await ev(`({n: Rehearse.Live.L.turns.length, q: Rehearse.Live.L.shown, ms: Rehearse.Live.activeMs()})`);
  await ev(`document.querySelector('#ans').focus(), true`);
  await send('Input.insertText', {text: 'half typed'});
  await sleep(400);
  await send('Page.reload', {ignoreCache: false});
  await sleep(300);
  await waitFor(`window.Rehearse && Rehearse.Live && Rehearse.Live.L && Rehearse.Live.L.phase === 'answer'`, 10000);
  await ev(FAKE);
  const after = await ev(`({n: Rehearse.Live.L.turns.length, q: Rehearse.Live.L.shown, ms: Rehearse.Live.activeMs(), lines: document.querySelectorAll('#lines .ln-ai, #lines .ln-you').length, qtext: document.querySelector('.qtext').textContent})`);
  ok(after.n === before.n && after.q === before.q && after.qtext === before.q, 'after a reload the transcript and the question are back', {before, after});
  ok(after.ms >= before.ms - 1500 && after.ms < before.ms + 3000, 'the clock continues from the saved time', {before: before.ms, after: after.ms});
  ok(after.lines === after.n, 'every turn is a transcript line again', after);
  ok(await waitFor(`document.querySelector('#ans').value === 'half typed'`, 3000), 'the typed draft is still in the answer box');
  await ev(`(() => { const a = document.querySelector('#ans'); a.value = ''; a.dispatchEvent(new Event('input', {bubbles: true})); return true; })()`);

  // 8. Every AI at its limit → wait, then try again by itself (AI-31)
  await queue([{move: 'next_topic', say: 'Thanks. Last topic: when would you make your own checked exception?', fail: {gemini: {code: 'rate_limited', retryIn: 13000, message: 'Limit reached.'}, groq: {code: 'rate_limited', retryIn: 14000, message: 'Limit reached.'}}}]);
  await answer('I would add WHERE status is paid inside the join condition.');
  ok(await waitFor(`Rehearse.Live.L.phase === 'failed' && !!document.querySelector('.iv-fail .banner')`, 6000), 'every AI limited shows the waiting card');
  const wait = await ev(`({title: document.querySelector('.iv-fail strong').textContent, next: document.querySelector('[data-r=next-try]').textContent, btns: [...document.querySelectorAll('.iv-fail .btn')].map(b => b.textContent), clock: document.querySelector('[data-r=clock]').textContent})`);
  ok(/^Every AI is busy\. Google Gemini opens in 1 min\.$/.test(wait.title), 'it says which AI opens when', wait);
  ok(/^Next try in 0:1\d$/.test(wait.next) && wait.clock.endsWith('paused'), 'a countdown, and the timer is stopped', wait);
  ok(wait.btns.join('|') === 'End interview, scorecard later', 'only "End interview, scorecard later" (no Try again while it waits)', wait.btns);
  await shot('05-waiting');
  ok(await waitFor(`Rehearse.Live.L.phase === 'answer'`, 20000), 'it tries again by itself when the limit opens');
  await sleep(1200);   // let Groq's limit open too
  ok(await ev(`Rehearse.Live.L.shown.startsWith('Thanks. Last topic')`), 'and the interview goes on');

  // 9. A failure with no wait: Try again (AI-21)
  await queue([{move: 'followup', say: 'Can you give an example from your chat app?', fail: {gemini: {code: 'upstream_error', reason: 'server', message: 'Gemini had a problem.'}, groq: {code: 'bad_key', message: 'Groq refused the key.'}}}]);
  await answer('When the caller can recover, like retrying a failed upload.');
  ok(await waitFor(`Rehearse.Live.L.phase === 'failed'`, 6000), 'both AIs failing shows the error');
  const errCard = await ev(`({t: document.querySelector('.iv-fail strong').textContent, s: document.querySelector('.iv-fail .banner span').textContent, b: [...document.querySelectorAll('.iv-fail .btn')].map(b => b.textContent)})`);
  ok(errCard.t === 'Every AI in your list failed.' && errCard.s.includes('Groq refused the key.') && errCard.b.join('|') === 'Try again|End interview', 'the error says what happened, with Try again and End interview', errCard);
  await shot('06-error');
  await click('[data-act=retry]');   // the same reply is still queued; the fake fails each AI only once
  ok(await waitFor(`Rehearse.Live.L.phase === 'answer'`, 6000), 'Try again asks the AI again and the interview goes on');

  // 10. Screens at 1024×700, and dark
  await size(1024, 700); await sleep(300);
  await shot('07-answer-light-1024');
  await noSideways('answer 1024');
  ok(await ev(`(() => { const a = document.querySelector('.iv-ans').getBoundingClientRect(); return a.bottom <= innerHeight + 1; })()`), 'at 1024×700 the answer box is on screen');
  await ev(`document.documentElement.classList.add('th-dark'), true`); await sleep(200);
  await shot('08-answer-dark-1024');
  await size(1280, 800); await sleep(200);
  await shot('09-answer-dark-1280');
  await ev(`document.documentElement.classList.remove('th-dark'), true`);

  // 11. End interview (INT-14)
  await click('.iv-tools [data-act=end]');
  ok(await waitFor(`!!document.querySelector('.win [data-ok]')`, 3000), 'End asks first');
  const endTxt = await ev(`document.querySelector('.win .win-body').textContent.trim()`);
  ok(/^You have done 2 of 3 topics, and 1 is left\./.test(endTxt), 'the window says how far the interview came', endTxt);
  await shot('10-end-confirm');
  await dialogOk();
  ok(await waitFor(`Rehearse.Live.L.phase === 'reporting'`, 3000), 'the interview ends');
  await sleep(300);
  doc = await get('/api/interview');
  ok(doc && doc.status === 'reporting' && doc.state.activeMs > 0, 'saved with status reporting', doc && doc.status);
  ok(await waitFor(`!!document.querySelector('.ivr') && !document.querySelector('#ans')`, 3000), 'the answer box gives way to "Building your scorecard" (F9; report-flow.mjs tests it)');
  await shot('11-reporting');

  // 12. Start with an unfinished interview → the choice; discard it and start a From my notes interview
  await ev(`Rehearse.api.put('/api/settings', {type: 'notes', ask: 'notes', mins: 10, practice: false, style: 'friendly', speed: 'fast', voiceOn: false}).then(() => true)`);
  await ev(`(window.__ai.log = [], window.__ai.plan = {delay: 300}, true)`);
  const secs = await get('/api/notes').then(r => r.notes.filter(n => n.use !== false));
  ok(secs.length >= 1, 'the seed has notes in use');
  await ev(`(window.__ai.planText = JSON.stringify({interviewer: {name: 'Kavya Iyer', title: 'Tech Lead'}, topics: [{title: 'Topic A', subject: 'Java', sections: ['c1', 'c2']}, {title: 'Topic B', subject: 'Java', sections: ['c3']}]}), true)`);
  await queue([{move: 'next_topic', say: 'Hello, I am Kavya. Suppose a lookup gets slow in production. What would you look at first?'}]);
  await ev(`Rehearse.navigate('#/interview?start=1'), true`);
  ok(await waitFor(`!!document.querySelector('[data-act=discard-start]')`, 5000), 'Start with an unfinished interview offers Continue or Discard');
  ok(await ev(`document.querySelector('.lead').textContent.includes('It has ended, and its scorecard is not built yet.')`), 'it says the old interview has ended');
  await shot('12-unfinished');
  await click('[data-act=discard-start]');
  await dialogOk();
  ok(await waitFor(`[...document.querySelectorAll('.toast')].some(t => t.textContent.includes('Interview discarded.') && t.textContent.includes('Undo'))`, 5000), 'Discard shows the Undo toast (REL-06)');
  ok(await waitFor(`Rehearse.Live.L && Rehearse.Live.L.phase === 'answer' && Rehearse.Live.L.iv.settings.type === 'notes' && !!document.querySelector('#ans')`, 10000), 'the new From my notes interview starts by itself');
  const log = await ev(`window.__ai.log.map(x => ({kind: x.kind, p: x.prompt}))`);
  ok(log[0].kind === 'plan' && log[0].p.includes('<titles>') && !log[0].p.includes('Reference notes'), 'the plan gets section titles only (NOTE-17)');
  ok(log[1] && log[1].kind === 'points' && log[1].p.includes('<notes>'), 'the points of the first part are listed from its own text before it starts (NOTE-24)', log.map(x => x.kind));
  ok(log.length === 3 && log[2].kind === 'turn' && log[2].p.includes('- p2: Fact 1b'), 'only that part\'s points were made, and the first turn has them', log.map(x => x.kind));
  const np = await ev(`(() => { const iv = Rehearse.Live.L.iv; return {by: iv.plan.by, until: iv.settings.untilDone, n: iv.plan.topics.length, listed: iv.plan.topics.filter(t => t.points).length, st: iv.state}; })()`);
  const nsecs = (await Promise.all(secs.filter(n => !n.isResume).map(n => get('/api/notes/' + n.id + '/sections')))).flatMap(r => r.sections.filter(x => x.use !== false && x.characters > 0));
  ok(np.by === 'points' && np.until === true && np.n >= nsecs.length && np.listed === 1 && np.st.point === 'p1', 'every section of the notes is a part, in an interview without a length (NOTE-23, SETUP-14)', {np, sections: nsecs.length});
  await queue([{move: 'followup', say: 'Why would that cause the slowdown?'}, {move: 'next_point', say: 'And what changes when it grows?', meta: {score: 4, verdict: 'correct', covers: ['p1']}},
    {move: 'next_topic', say: 'Good. Now the next thing.', meta: {score: 1, verdict: 'wrong', covers: []}}]);
  await answer('I would look at the hash function, because many keys could land in one bucket.');
  await waitFor(`Rehearse.Live.L.phase === 'answer' && Rehearse.Live.L.turns.length === 3`, 6000);
  const log2 = await ev(`window.__ai.log.slice(3).map(x => ({kind: x.kind, p: x.prompt}))`);
  ok(log2.some(x => x.kind === 'turn' && x.p.includes('Reference notes for the current topic')), 'turns in a part get that part\'s text (INT-04)');
  await answer('Long chains make every lookup walk the list, so get is no longer constant.');
  await waitFor(`Rehearse.Live.L.phase === 'answer' && Rehearse.Live.L.turns.length === 5`, 6000);
  let ns = await ev(`Rehearse.Live.L.iv.state`);
  ok(ns.point === 'p2' && ns.points[0].p1.state === 'covered' && ns.topic === 0, 'a point explained well is covered, and the next one comes (INT-38)', ns);
  await answer('It gets smaller, I think.');
  await waitFor(`Rehearse.Live.L.phase === 'answer' && Rehearse.Live.L.turns.length === 7`, 6000);
  ns = await ev(`Rehearse.Live.L.iv.state`);
  ok(ns.topic === 1 && ns.point === 'p1' && ns.points[0].p2.state === 'missed', 'when every point of the part is finished the next part starts; a point not known is missed', ns);
  ok(await ev(`window.__ai.log.filter(x => x.kind === 'points').length`) === 2, 'the next part\'s points were listed only then');
  await ev(`Rehearse.Live.saved().then(() => true)`);
  const nd = await get('/api/interview');
  ok(nd.plan.by === 'points' && nd.plan.topics[1].points.length === 2 && nd.plan.topics[2].points === null && nd.state.points['0'].p2.state === 'missed' && nd.turns[4].point === 'p2' && nd.turns[3].judgement.covers.join() === 'p1', 'the parts, points and covered points are saved on the server');
  ok(await ev(`!document.querySelector('[data-r=clock]').textContent.includes('/') && document.querySelectorAll('.ln-fb').length === 0`), 'the clock has no total (SETUP-14), and no Practice feedback when Practice mode is off');
  // INT-39: points in place of "Topic 2 of 5", and no dot per part
  const cover = await ev(`(() => { const L = Rehearse.Live.L, p = RehearseCore.pointsProgress(L.iv.plan, L.iv.state); return {p, text: document.querySelector('[data-r=stage]').textContent, dots: document.querySelectorAll('.dots').length, title: L.iv.plan.topics[1].title}; })()`);
  ok(cover.p.done === 2 && cover.text === 'Covered 2 of ' + cover.p.total + ' points· ' + cover.title && !cover.dots, 'the screen says how many points are covered, and the part (INT-39)', cover);
  await looks('13-notes');
  await click('[data-act=end]');
  await sleep(400);
  ok((await ev(`document.querySelector('.win').textContent`)).includes('You have covered 2 of ' + cover.p.total + ' points, and ' + (cover.p.total - 2) + ' are left.'), 'End interview counts points');
  await looks('13-notes-end');
  await ev(`([...document.querySelectorAll('.win button')].find(b => b.textContent === 'Keep going').click(), true)`);
  await sleep(300);
  await ev(`Rehearse.Live.saved().then(() => { Rehearse.navigate('#/interview?start=1'); return true; })`);
  ok(await waitFor(`!!document.querySelector('[data-act=continue]')`, 5000) && (await ev(`document.querySelector('.lead').textContent`)).includes('It stopped after you covered 2 of ' + cover.p.total + ' points · '), 'the unfinished interview says how many points were covered');
  await shot('13-notes-unfinished');
  await click('[data-act=continue]');
  ok(await waitFor(`Rehearse.Live.L && Rehearse.Live.L.phase === 'answer' && !!document.querySelector('#ans')`, 6000), 'Continue it goes back to the question');

  // 12b. A reload or a crash in the middle of a part goes on at the same point (INT-19, INT-38)
  // The fake AI is there before the page starts, so a reply that is asked again never reaches a real one.
  const boot = await send('Page.addScriptToEvaluateOnNewDocument', {source: `(() => { let R; Object.defineProperty(window, 'Rehearse', {configurable: true, get: () => R, set: v => { R = v; ${FAKE}; }}); })()`});
  const stopped = () => ev(`(() => { const iv = Rehearse.Live.L.iv, st = iv.state; return {topic: st.topic, point: st.point, follow: st.follow, points: st.points, brk: st.breakFromMs, diary: iv.diary.length, plan: JSON.stringify(iv.plan), n: Rehearse.Live.L.turns.length, q: Rehearse.Live.L.shown}; })()`);
  const reload = async () => { await send('Page.reload'); await sleep(300); return waitFor(`window.Rehearse && Rehearse.Live && Rehearse.Live.L && Rehearse.Live.L.phase === 'answer' && !!document.querySelector('#ans')`, 15000); };
  const step = async (item, text, turns) => { await queue([item]); await answer(text); return waitFor(`Rehearse.Live.L.phase === 'answer' && Rehearse.Live.L.turns.length === ${turns}`, 8000); };
  await step({move: 'followup', say: 'Can you say more about that?', meta: {score: 2, verdict: 'partial', covers: [], note: 'Short answer'}}, 'It is about the order of the calls.', 9);
  await ev(`(Rehearse.Live.L.iv.state.breakFromMs = 1234, Rehearse.Live.saveState(), Rehearse.Live.saved().then(() => true))`);
  let was = await stopped();
  ok(await reload(), 'after a reload in the middle of a part the interview is back');
  let now = await stopped();
  ok(now.topic === 1 && now.point === 'p1' && now.follow === 1 && now.brk === 1234, 'at the same part, point and follow-up, and the next break offer counts from the same time (INT-31)', now);
  ok(JSON.stringify(now) === JSON.stringify(was), 'the parts, points, covered points, diary and question are the same as before');
  ok(await ev(`window.__ai.log.length`) === 0, 'and no AI call was needed');
  // The crash: the next question is saved, the state after it is not.
  await ev(`(() => { const api = Rehearse.api, put = api.put; api.put = (u, b, o) => u === '/api/interview' ? Promise.resolve(null) : put.call(api, u, b, o); return true; })()`);
  await step({move: 'next_point', say: 'Good. And what about the second thing?', meta: {score: 4, verdict: 'correct', covers: ['p1'], note: 'Knows the order'}}, 'The first call must finish before the second one starts.', 11);
  await ev(`Rehearse.Live.saved().then(() => true)`);
  was = await stopped();
  const behind = await get('/api/interview');
  ok(behind.state.point === 'p1' && !(behind.state.points['1'] || {}).p1 && behind.turns.length === 11, 'a crash left the saved state one turn behind the turns', behind.state);
  await reload();
  now = await stopped();
  ok(now.point === 'p2' && now.follow === 0 && now.points[1].p1.state === 'covered' && now.points[1].p1.turn === 9 && now.diary === was.diary, 'the covered point and the diary note are not lost, and the interview is at the next point', now);
  await ev(`Rehearse.Live.saved().then(() => true)`);
  ok((await get('/api/interview')).state.points['1'].p1.state === 'covered', 'and the repaired state is saved');
  // A reload while the interviewer is thinking: the last answer is sent again, and the part ends as it should.
  await queue([{move: 'next_topic', say: 'This one is never seen.', delay: 60000}]);
  await answer('Then the queue keeps the rest in order.');
  await waitFor(`Rehearse.Live.L.phase === 'wait' && window.__ai.log.some(x => x.kind === 'turn')`, 6000);
  await ev(`Rehearse.Live.saved().then(() => true)`);
  await reload();
  now = await stopped();
  const again = await ev(`window.__ai.log.filter(x => x.kind === 'turn').map(x => x.prompt)`);
  ok(again.length === 1 && again[0].includes('Then the queue keeps the rest in order.') && again[0].includes('asking about p2') && again[0].includes('explained well: p1'), 'a reload while the AI was thinking asks it again, with the same point and covered points');
  ok(now.n === 13 && now.topic === 1 && now.point === 'p2' && now.follow === 1, 'and the interview goes on in the same part', now);
  ok(await ev(`window.__ai.log.filter(x => x.kind === 'points').length`) === 0, 'the points of a part are listed only once, also over a reload');

  // 12c. A From my notes interview started before 2026-12-28 (no plan.by) finishes under the earlier rules
  const newId = await ev(`Rehearse.Live.L.iv.id`), refs = await ev(`Rehearse.Live.L.iv.sectionRefs`);
  await ev(`(async () => {
    const api = Rehearse.api; Rehearse.Live.drop(); await api.del('/api/interview');
    await api.put('/api/interview', {id: 'old-notes', startedAt: Date.now() - 600000, status: 'live', settings: {type: 'notes', ask: 'notes', mins: 30, style: 'friendly', voiceOn: false, practice: false, handsOn: false},
      plan: {interviewer: {name: 'Rohan Mehta', title: 'Tech Lead'}, curveball: null, topics: [
        {title: 'Old topic one', subject: 'Java', part: 'tech', kind: 'talk', sections: ['c1'], questions: ['How does it start?'], keyPoints: ['the start'], ready: true},
        {title: 'Old topic two', subject: 'Java', part: 'tech', kind: 'talk', sections: ['c2'], questions: [], keyPoints: [], ready: false}]},
      state: {phase: 'topics', topic: 0, follow: 1, opening: 0, topicStartMin: 0, curveballDone: false, problemTopics: [], userQuestions: 0, activeMs: 240000, onBreak: false},
      diary: [], resumeNote: null, sectionRefs: ${JSON.stringify(refs)}, coding: null, handsOn: null, sql: null, aiCalls: {}});
    await api.put('/api/interview/turns/0', {interview: 'old-notes', n: 0, who: 'ai', at: Date.now(), text: 'How does it start?', move: 'next_topic', phase: 'topics', topic: 0});
    return true; })()`);
  ok(newId !== 'old-notes' && await reload(), 'an interview of the earlier kind comes back');
  await step({move: 'next_topic', say: 'Fine. Now the second topic: what comes first there?', meta: {score: 4, verdict: 'correct'}}, 'It starts with the main method.', 3);
  const old = await ev(`(() => { const iv = Rehearse.Live.L.iv; return {by: iv.plan.by || null, topic: iv.state.topic, point: 'point' in iv.state, points: 'points' in iv.state, until: !!iv.settings.untilDone, kinds: window.__ai.log.map(x => x.kind), p: window.__ai.log[window.__ai.log.length - 1].prompt, clock: document.querySelector('[data-r=clock]').textContent, stage: document.querySelector('[data-r=stage]').textContent}; })()`);
  ok(old.by === null && old.topic === 1 && !old.point && !old.points && !old.until && old.kinds.join() === 'topic,turn', 'it goes on by topics: the next one gets its questions, and no points are added', Object.assign({}, old, {p: 0}));
  ok(!/covers"|next_point/.test(old.p) && old.p.includes('Old topic two'), 'with the earlier prompt');
  ok(old.clock.endsWith('/ 30:00') && old.stage.startsWith('Topic 2 of 2'), 'and its own length and progress', [old.clock, old.stage]);
  await send('Page.removeScriptToEvaluateOnNewDocument', {identifier: boot.identifier});
  await ev(`(window.__ai.planText = JSON.stringify({interviewer: {name: 'Kavya Iyer', title: 'Tech Lead'}, topics: [{title: 'Topic A', subject: 'Java', sections: ['c1']}]}), true)`);   // a reload clears it

  // 13. Discard from the end screen, then the empty Interview screen
  await click('.iv-tools [data-act=end]'); await dialogOk();
  await waitFor(`Rehearse.Live.L.phase === 'reporting' && !!document.querySelector('.ivr [data-act=discard]')`, 6000);
  await click('.ivr [data-act=discard]'); await dialogOk();
  ok(await waitFor(`!!document.querySelector('.empty') && document.querySelector('.empty strong').textContent === 'No interview is running'`, 5000), 'after Discard the Interview screen is empty, with Go to Prepare');
  ok((await get('/api/interview')) === null, 'nothing is ongoing on the server');
  await shot('14-empty');
  await noSideways('empty');

  // 14. End without a scorecard (INT-37): two choices, no AI call, only the day counts
  const calBefore = await get('/api/calendar');
  const scBefore = (await get('/api/scorecards')).scorecards.length;
  await queue([{move: 'next_topic', say: 'Hello again. Suppose a cache goes stale. What would you do?'}]);
  await ev(`Rehearse.navigate('#/interview?start=1'), true`);
  ok(await waitFor(`Rehearse.Live.L && Rehearse.Live.L.phase === 'answer' && !!document.querySelector('#ans')`, 10000), 'a new interview starts');
  await click('.iv-tools [data-act=end]');
  ok(await waitFor(`!!document.querySelector('.win [data-alt]')`, 3000), 'End shows a second button');
  const btns = await ev(`[...document.querySelectorAll('.win-foot .btn')].map(b => b.textContent.trim())`);
  ok(btns.join('|') === 'Keep going|End without a scorecard|End and see the scorecard', 'the End window has Keep going, End without a scorecard and End and see the scorecard', btns);
  await shot('15-end-two-choices');
  const calls = await ev(`window.__ai.log.length`);
  await click('.win [data-alt]');
  ok(await waitFor(`location.hash === '#/home'`, 5000), 'it goes to Home');
  ok((await get('/api/interview')) === null, 'nothing is ongoing on the server');
  ok(await ev(`window.__ai.log.length`) === calls, 'no AI call was made');
  ok((await get('/api/scorecards')).scorecards.length === scBefore, 'no scorecard was saved');
  const cal = await get('/api/calendar');
  ok(!!cal.days[cal.today] && cal.days[cal.today].interviews === (calBefore.days[calBefore.today] || {interviews: 0}).interviews, 'today counts as practised, and no interview is added to the count', cal.days[cal.today]);
} catch (e) {
  problems.push('script: ' + (e && e.stack || e));
} finally {
  try { ws && ws.close(); } catch (e) { /* closed */ }
  chrome.kill();
}
console.log(checks.join('\n'));
console.log(problems.length ? '\nPROBLEMS:\n' + problems.join('\n') : '\nall good');
process.exit(problems.length ? 1 : 0);
