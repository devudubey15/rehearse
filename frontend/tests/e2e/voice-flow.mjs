// Drives voice, mic, Repeat, Say it simpler, breaks, sleep, offline and the signs (F8) in headless Chrome against the night
// test server, with a fake AI, fake speech and a fake mic in the page (no AI, no sound). Run after a fresh seed:
//   ~/rehearse-front-night/serve.sh start --fresh && node frontend/tests/e2e/seed.mjs
//   node frontend/tests/e2e/voice-flow.mjs <out-dir> [--url http://127.0.0.1:42017/]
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
const profile = path.join(os.homedir(), 'rehearse-front-night/scratch/chrome-f8');
const chrome = spawn('google-chrome', ['--headless=new', '--mute-audio', '--remote-debugging-port=' + port, '--user-data-dir=' + profile, '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars',
  '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', 'about:blank'], {stdio: 'ignore'});   // the fake device: the answer's recording (SCORE-29)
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
    const kind = /account of one part|Now put it together/.test(p) ? 'report' : /private question plan/.test(p) ? 'plan' : /The next topic starts now/.test(p) ? 'topic' : 'turn';
    if (kind === 'report') { const e = new Error('No scorecard in this test (report-flow.mjs covers it).'); e.code = 'upstream_error'; throw e; }
    A.log.push({kind, provider: req.provider, tier: req.tier, prompt: p, at: Date.now()});
    let step, text;
    if (kind === 'plan') { step = A.plan; text = A.planText; }
    else if (kind === 'topic') { step = {}; text = JSON.stringify({questions: ['Suppose a lookup gets slow in production. What would you look at first?', 'Why does this design make that trade-off?'], keyPoints: ['hashing', 'buckets']}); }
    else {
      step = A.turns[0] || {move: 'followup', say: 'Tell me more about that.'};
      const fail = step.fail && step.fail[req.provider];
      if (fail) { if (!fail.always) delete step.fail[req.provider]; const e = new Error(fail.message || fail.code); Object.assign(e, fail); if (e.code === 'rate_limited' && e.retryIn) e.retryAt = Date.now() + e.retryIn; throw e; }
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

const FAKE_SPEECH = `(() => {
    const V = Rehearse.Voice, S = window.__spoke = [];
    V.speak = (text, o = {}) => { S.push({text, rate: o.rate}); setTimeout(() => o.onEnd && o.onEnd(), 30); return true; };
    V.cancel = () => { S.push({cancel: true}); };
    Object.defineProperty(V, 'canSpeak', {get: () => true, configurable: true});
    const subs = new Set(); let on = false, h = null;
    const emit = () => subs.forEach(f => f());
    window.__mic = {
      supported: true, get on() { return on; }, subscribe(f) { subs.add(f); return () => subs.delete(f); },
      start(x, o) { h = x; this.opts = o || {}; on = true; emit(); return true; }, stop() { on = false; emit(); },
      canOnDevice: true, service: 'chrome', async loadService() {},   // VOICE-12: Chrome hears in this flow
      heard(fin, interim, unsure) { h.onHeard(fin, interim, unsure || []); },
    };
    V.mic = window.__mic;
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
  await ev(`Rehearse.api.put('/api/settings', {type: 'industry', role: 'Java Developer', exp: 'fresher', round: 'technical', style: 'professional', mins: 10, practice: true, intro: true, speed: 'fast', voiceOn: true, rate: 1, company: ''}).then(() => true)`);

  // The fake speech and mic (installed in the page before the interview screen opens)
  await ev(FAKE_SPEECH);
  const spoke = () => ev(`window.__spoke.filter(x => x.text).map(x => x.text)`);
  const aiCount = () => ev(`window.__ai.log.length`);
  const live = expr => ev(`(() => { const L = Rehearse.Live.L; return ${expr}; })()`);

  // 1. Start: the greeting is spoken at the set speed (VOICE-01, INT-32)
  await queue([{move: 'intro', say: 'Hi, I am Neha Sharma. Could you briefly introduce yourself?'}]);
  await ev(`Rehearse.navigate('#/interview?start=1'), true`);
  ok(await waitFor(`Rehearse.Live.L && Rehearse.Live.L.phase === 'answer'`, 8000), 'the interview starts');
  await sleep(200);
  let sp = await spoke();
  ok(sp.length === 1 && sp[0].startsWith('Hi, I am Neha'), 'the greeting is spoken once', sp);
  ok(await ev(`document.querySelector('.vc [data-act=voice]').textContent.includes('Voice on')`), 'the voice control says Voice on');
  ok(await ev(`!document.querySelector('[data-act=repeat]').disabled && !document.querySelector('[data-act=simpler]').disabled`), 'Repeat and Say it simpler are ready');
  await noSideways('answer 1280');
  await shot('01-voice-controls');

  // 2. Repeat: the same line again, no AI (INT-12)
  const calls0 = await aiCount();
  await click('[data-act=repeat]'); await sleep(150);
  sp = await spoke();
  ok(sp.length === 2 && sp[1] === sp[0] && await aiCount() === calls0, 'Repeat says the line again without an AI call');

  // 3. Voice off and speed (INT-32): kept in the interview and saved for next time
  await click('.vc [data-act=voice]');
  ok(await ev(`document.querySelector('.vc [data-act=voice]').textContent.includes('Voice off') && document.querySelector('[data-act=repeat]').disabled && document.querySelector('[data-act=rate-open]').disabled`), 'Voice off: Repeat and Speed are disabled');
  await click('.vc [data-act=voice]');
  await click('[data-act=rate-open]');
  await ev(`(() => { const r = document.querySelector('#rate'); r.value = '1.2'; r.dispatchEvent(new Event('input', {bubbles: true})); return true; })()`);
  await sleep(1200);
  const st = await get('/api/settings'), ivd = await get('/api/interview');
  ok(st && st.voiceOn === true && st.rate === 1.2, 'the speed is remembered in the settings (INT-32)', st && {voiceOn: st.voiceOn, rate: st.rate});
  ok(ivd.settings.rate === 1.2, 'and in the interview copy');
  await ev(`(document.querySelector('.iv-q').dispatchEvent(new Event('pointerdown', {bubbles: true})), true)`); await sleep(100);
  ok(await ev(`!!document.querySelector('[data-act=rate-open]')`), 'the speed bar closes after a click outside');

  // 4. The mic: the privacy notice once, words appear in the box, the answer is saved as spoken (PRIV-05, INT-10)
  await ev(`Rehearse.api.patch('/api/app-state', {micNoticeShown: false}).then(() => true)`);
  ok((await get('/api/app-state')).micNoticeShown !== true, 'the mic notice has not been shown yet');
  await click('[data-act=mic]');
  ok(await waitFor(`!!document.querySelector('.win [data-ok]')`, 3000) && await ev(`document.querySelector('.win').textContent.includes("Voice uses Google's speech service. Typing keeps everything on your computer.")`), 'the first mic press shows the voice notice');
  await click('.win [data-ok]'); await sleep(400);
  ok(await ev(`window.__mic.on && document.querySelector('[data-act=mic]').classList.contains('on') && document.querySelector('[data-act=mic]').getAttribute('aria-pressed') === 'true'`), 'the mic is on');
  ok((await get('/api/app-state')).micNoticeShown === true, 'the notice is saved as shown');
  await ev(`window.__mic.heard('', 'I am a final')`);
  ok(await ev(`document.querySelector('#ans').value === 'I am a final'`), 'the words appear while they are heard');
  await ev(`window.__mic.heard('I am a final year student', '')`);
  await sleep(2100);   // a long pause inside the answer (SCORE-05)
  await ev(`window.__mic.heard('I built a chat app', 'in java')`);
  ok(await ev(`document.querySelector('#ans').value === 'I am a final year student I built a chat app in java'`), 'final and interim text join in the box');
  ok(await ev(`window.__mic.opts.onDevice === false`), 'the mic uses online recognition by default (PRIV-05)');
  ok(await ev(`Array.isArray(window.__mic.opts.keyterms)`), 'the question\'s key terms go with the mic, for Deepgram (VOICE-12)');
  ok(await ev(`!document.querySelector('.ans-mirror u.uns')`), 'nothing is underlined when Chrome was sure (VOICE-06)');
  // VOICE-06: a piece Chrome was unsure of is underlined in the box itself; typing over it removes the underline
  await ev(`window.__mic.heard('I n from Mumbai', '', ['I n from Mumbai'])`);
  ok(await ev(`(() => { const u = document.querySelectorAll('.ans-mirror u.uns'); return u.length === 1 && u[0].textContent === 'I n from Mumbai' && document.querySelector('.ans-mirror').textContent.replace('\\u200b', '') === document.querySelector('#ans').value; })()`), 'the unsure piece is underlined in the layer behind the box, the text is the same');
  await shot('02b-unsure-underlined');
  await ev(`(() => { const a = document.querySelector('#ans'); a.value = a.value.replace('I n from', 'I am from'); a.dispatchEvent(new Event('input', {bubbles: true})); return true; })()`);
  ok(await ev(`!document.querySelector('.ans-mirror u.uns')`), 'fixing the piece by typing removes its underline');
  await ev(`window.__mic.heard('I like backend', '', ['I like backend'])`);
  ok(await ev(`document.querySelectorAll('.ans-mirror u.uns').length === 1`), 'another unsure piece is underlined');
  await shot('02-mic-on');
  await queue([{move: 'next_topic', say: 'Thanks. Let us start with Java. How does a HashMap find the value for a key?'}]);
  await click('[data-act=send]');
  ok(await waitFor(`Rehearse.Live.L.phase === 'answer' && Rehearse.Live.L.turns.length === 3`, 6000), 'the spoken answer is sent');
  ok(await ev(`!window.__mic.on`), 'sending turns the mic off');
  await sleep(300);
  let doc = await get('/api/interview');
  ok(doc.turns[1].via === 'voice' && doc.turns[1].text.startsWith('I am a final year student'), 'saved with via voice', doc.turns[1]);
  ok(doc.turns[1].recorded === true && doc.turns[1].recordedMs > 0, 'the spoken answer was recorded while the mic was on (SCORE-29)', {r: doc.turns[1].recorded, ms: doc.turns[1].recordedMs});
  { const f = path.join(os.homedir(), 'rehearse-front-night/scratch/server/data/rehearse/data/interview/recordings/1.webm');
    let there = false; for (let i = 0; i < 50 && !(there = fs.existsSync(f)); i++) await sleep(100);
    ok(there, 'its recording is saved with the interview', {f}); }
  ok(Number.isFinite(doc.turns[1].pauseBefore) && doc.turns[1].longPauses === 1 && doc.turns[1].pauseInside >= 2, 'the spoken answer saves its pauses (SCORE-05)', {b: doc.turns[1].pauseBefore, i: doc.turns[1].pauseInside, n: doc.turns[1].longPauses});
  ok(await ev(`!document.querySelector('.ans-mirror u.uns') && document.querySelector('#ans').value === ''`), 'sending clears the box and its underlines');
  ok(await ev(`[...document.querySelectorAll('.ln-you .who')].some(e => e.textContent === 'You · spoken')`), 'the transcript says spoken');

  // 5. Say it simpler (INT-33): same question, easier words, once
  await queue([{move: 'rephrase', say: 'How does a HashMap find a value? Which part tells it where to look?'}]);
  await click('[data-act=simpler]');
  ok(await waitFor(`Rehearse.Live.L.phase === 'answer' && Rehearse.Live.L.shown.startsWith('How does a HashMap find a value')`, 6000), 'the simpler question replaces the question on screen');
  const turnLog = await ev(`window.__ai.log[window.__ai.log.length - 1].prompt`);
  ok(/Say it simpler/.test(turnLog), 'the AI is told to say it in easier English');
  ok(await ev(`document.querySelector('[data-act=simpler]').disabled`), 'Say it simpler is used up for this question');
  sp = await spoke();
  ok(sp[sp.length - 1].startsWith('How does a HashMap find a value'), 'it is spoken');

  // 6. Silence: a light sign and "Take your time." once; never cut in (INT-27); a long answer sign (INT-26)
  const spokeBefore = (await spoke()).length;
  await ev(`(Rehearse.Live.L.ansMs += 25000, true)`);
  ok(await waitFor(`document.querySelector('[data-r=signs]').textContent.includes('Take your time. There is no hurry.')`, 3000), 'after 20 s of silence a light sign shows');
  sp = await spoke();
  ok(sp.length === spokeBefore + 1 && sp[sp.length - 1] === 'Take your time.', '"Take your time." is spoken once');
  await sleep(2200);
  ok((await spoke()).length === spokeBefore + 1, 'and not again');
  ok(await live(`L.phase === 'answer' && !document.querySelector('#ans').disabled`), 'the answer box stays open, nothing was sent');
  ok(await ev(`[...document.querySelectorAll('.ln-ai div:last-child')].some(e => e.textContent === 'Take your time.')`), 'the line is in the transcript');
  await ev(`(document.querySelector('#ans').focus(), true)`);
  await send('Input.insertText', {text: 'The key goes through hashCode'});
  await sleep(1200);
  ok(await ev(`!document.querySelector('[data-r=signs]').textContent.includes('Take your time')`), 'typing hides the sign');
  await ev(`(Rehearse.Live.L.ansMs += 100000, true)`);
  ok(await waitFor(`document.querySelector('[data-r=signs]').textContent.includes('2 min on this answer')`, 3000), 'a long answer shows "2 min on this answer"');
  await shot('03-signs');

  // 7. A break (INT-31): the timer and mic stop, back with "Welcome back" and the last question, no AI
  await click('[data-act=mic]'); await sleep(200);
  await click('[data-act=break]');
  ok(await waitFor(`Rehearse.Live.L.phase === 'break' && !!document.querySelector('.brk')`, 3000), 'Take a break shows the break screen');
  ok(await ev(`!window.__mic.on && document.querySelector('#ans').disabled && document.querySelector('[data-r=clock]').textContent.endsWith('paused')`), 'the mic is off, the answer box and the clock are stopped');
  const a1 = await ev(`Rehearse.Live.activeMs()`); await sleep(1200); const a2 = await ev(`Rehearse.Live.activeMs()`);
  ok(Math.abs(a2 - a1) < 5, 'the timer does not count on a break', [a1, a2]);
  await sleep(300);
  ok((await get('/api/interview')).state.onBreak === true, 'the break is saved (a reload stays on the break)');
  await shot('04-break-light');
  await ev(`Rehearse.Live.L.brk.at -= 125000, true`);
  await sleep(1100);
  ok(await ev(`document.querySelector('[data-r=break-clock]').textContent.startsWith('2:')`), 'the break clock counts', await ev(`document.querySelector('[data-r=break-clock]').textContent`));
  // reload on the break
  await send('Page.navigate', {url: 'about:blank'}); await sleep(300);
  await send('Page.navigate', {url: URL_ + '#/interview'});
  await takeOver();
  ok(await waitFor(`Rehearse.Live.L && Rehearse.Live.L.phase === 'break' && !!document.querySelector('.brk')`, 8000), 'a reload comes back to the break screen');
  await ev(FAKE); await ev(`(window.__ai.planText = ${JSON.stringify('x')}, true)`); await ev(FAKE_SPEECH);
  const calls1 = await aiCount();
  await click('[data-act=back]');
  ok(await waitFor(`Rehearse.Live.L.phase === 'answer'`, 3000), 'Continue returns to the interview');
  sp = await spoke();
  ok(sp[sp.length - 1] === "Welcome back. Let's continue. How does a HashMap find a value? Which part tells it where to look?", 'the welcome and the last question are spoken', sp[sp.length - 1]);
  ok(await aiCount() === calls1, 'no AI call for the welcome');
  ok(await ev(`[...document.querySelectorAll('.ln-sys')].some(e => e.textContent.startsWith('Break · '))`), 'the transcript has a break mark');
  doc = await get('/api/interview');
  await sleep(300); doc = await get('/api/interview');
  ok(doc.turns.some(t => t.fixed === 'welcome') && doc.state.onBreak === false, 'the welcome line is saved as a fixed turn');
  await queue([{move: 'followup', say: 'And what happens if two keys land in the same bucket?'}]);
  await answer('It uses the hash to pick a bucket.');
  ok(await waitFor(`Rehearse.Live.L.phase === 'answer' && Rehearse.Live.L.turns.length > 8`, 6000), 'the interview goes on');
  const lastPrompt = await ev(`window.__ai.log[window.__ai.log.length - 1].prompt`);
  ok(!lastPrompt.includes('Welcome back') && !lastPrompt.includes('There is no hurry') && !lastPrompt.includes('Take your time'), 'fixed lines never reach the AI');

  // 8. The laptop sleeps (INT-35): like a break, the mic comes back
  await ev(`(window.__ai.turns.length = 0, true)`);
  await click('[data-act=mic]'); await sleep(300);
  ok(await ev(`window.__mic.on`), 'the mic is on before the sleep');
  const act1 = await ev(`Rehearse.Live.activeMs()`);
  await ev(`(() => { const d = Date.now; Date.now = () => d() + 12 * 60000; return true; })()`);
  ok(await waitFor(`[...document.querySelectorAll('.ln-sys')].some(e => e.textContent === 'Laptop asleep · 12 min')`, 3000), 'waking adds "Laptop asleep · 12 min"', await ev(`JSON.stringify({ph: Rehearse.Live.L.phase, td: Rehearse.Live.L.tickD, vis: Rehearse.Live.L.visible, sys: [...document.querySelectorAll('.ln-sys')].map(e => e.textContent)})`));
  sp = await spoke();
  ok(sp[sp.length - 1].startsWith("Welcome back. Let's continue."), 'Welcome back is said, with the last question');
  ok(await waitFor(`window.__mic.on`, 3000), 'the mic is ready again');
  const act2 = await ev(`Rehearse.Live.activeMs()`);
  ok(act2 - act1 < 3000, 'the sleep time does not count', [act1, act2]);
  ok(await ev(`document.querySelector('.toast, [role=status].toast') ? true : [...document.querySelectorAll('div')].some(e => /did not count|do not count/.test(e.textContent) && e.children.length === 0)`), 'a toast says so');
  await ev(`window.__mic.stop(), true`);
  // sleeping while the AI is writing: the call runs again
  await queue([{move: 'followup', say: 'Good. Now tell me about the load factor and when a map resizes itself.', slow: 200}]);
  await answer('Two keys in a bucket become a linked list.');
  ok(await waitFor(`Rehearse.Live.L.phase === 'stream' && Rehearse.Live.L.shown.length > 4`, 6000), 'the next reply is streaming');
  const calls2 = await ev(`window.__ai.log.length`);
  await ev(`(window.__ai.turns.unshift({move: 'followup', say: 'Second try after the sleep.'}), (() => { const d = Date.now; Date.now = () => d() + 5 * 60000; })(), true)`);
  ok(await waitFor(`Rehearse.Live.L.phase === 'answer' && Rehearse.Live.L.shown === 'Second try after the sleep.'`, 8000), 'an unfinished AI call runs again after waking');
  ok(await ev(`window.__ai.log.length`) > calls2, 'a second AI call was made');
  ok(await ev(`Rehearse.Live.L.ctrl === null`), 'the old call did not leave its stop handle behind');

  // 9. A break offered by itself in a long interview (INT-31)
  await ev(`(Rehearse.Live.L.iv.settings.mins = 120, Rehearse.Live.L.offered = false, Rehearse.Live.L.activeMs = 61 * 60000, true)`);
  ok(await waitFor(`document.querySelector('[data-r=signs]').textContent.includes('Would you like a short break?')`, 3000), 'after the half of a 120-minute interview a break is offered');
  sp = await spoke();
  ok(/short break/.test(sp[sp.length - 1]), 'and said');
  await shot('05-break-offer');
  await click('[data-act=offer-no]');
  ok(await waitFor(`!document.querySelector('[data-r=signs]').textContent.includes('short break')`, 2000), 'Not now closes the offer');
  await sleep(1500);
  ok(!(await ev(`document.querySelector('[data-r=signs]').textContent.includes('short break')`)), 'it is offered only once');

  // 10. The internet goes (AI-35): a clear message, the timer stops, it continues by itself
  await ev(`(Rehearse.Live.L.iv.settings.mins = 10, true)`);
  await ev(`(window.__ai.turns.length = 0, window.__ai.turns.push({move: 'followup', say: 'Welcome back online. Which collection keeps insertion order?', fail: {gemini: {code: 'upstream_error', reason: 'network', message: 'Network down', always: true}, groq: {code: 'upstream_error', reason: 'network', message: 'Network down', always: true}}}), Object.defineProperty(navigator, 'onLine', {get: () => false, configurable: true}), true)`);
  await answer('A linked list in the same bucket.');
  ok(await waitFor(`Rehearse.Live.L.phase === 'failed' && Rehearse.Live.L.fail.kind === 'offline'`, 15000), 'every AI failing while offline gives the offline state');
  ok(await ev(`document.querySelector('.iv-fail').textContent.includes('You are offline.') && document.querySelector('.iv-fail').textContent.includes('continue when the internet is back')`), 'the message says so');
  ok(await ev(`document.querySelector('[data-r=status]').textContent === 'You are offline' && document.querySelector('[data-r=clock]').textContent.endsWith('paused')`), 'the status chip and the clock say so');
  await shot('06-offline');
  await ev(`(window.__ai.turns[0].fail = null, Object.defineProperty(navigator, 'onLine', {get: () => true, configurable: true}), window.dispatchEvent(new Event('online')), true)`);
  ok(await waitFor(`Rehearse.Live.L.phase === 'answer' && Rehearse.Live.L.shown.startsWith('Welcome back online')`, 8000), 'when the internet is back the interview continues by itself');
  await noSideways('after offline');

  // 11. Dark theme and 1024×700
  await ev(`document.documentElement.classList.add('th-dark'), true`);
  await click('[data-act=break]'); await waitFor(`Rehearse.Live.L.phase === 'break'`);
  await shot('07-break-dark');
  await size(1024, 700); await sleep(300);
  await shot('08-break-1024');
  await noSideways('break 1024');
  await click('[data-act=back]'); await waitFor(`Rehearse.Live.L.phase === 'answer'`);
  await shot('09-answer-1024-dark');
  await noSideways('answer 1024');
  await click('.iv-tools [data-act=end]'); await dialogOk();
  await waitFor(`Rehearse.Live.L.phase === 'reporting' && !!document.querySelector('.ivr [data-act=discard]')`, 6000);
  await click('.ivr [data-act=discard]'); await dialogOk();
  await waitFor(`!!document.querySelector('.empty')`, 5000);
} catch (e) {
  problems.push('script: ' + (e && e.stack || e));
} finally {
  try { ws && ws.close(); } catch (e) { /* closed */ }
  chrome.kill();
}
console.log(checks.join('\n'));
console.log(problems.length ? '\nPROBLEMS:\n' + problems.join('\n') : '\nall good');
process.exit(problems.length ? 1 : 0);
