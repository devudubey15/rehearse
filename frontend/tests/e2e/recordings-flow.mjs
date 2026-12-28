// Browser flow of Listen to your answer (SCORE-29): the page's AnswerRecorder with Chrome's fake microphone (pause and
// resume, one Opus file), the upload with the ongoing interview, the move to the scorecard, ▶ Play on the scorecard,
// Save my answers' recordings in Settings › Voice, and the delete. Starts its own fresh, seeded scratch server.
// Usage: node frontend/tests/e2e/recordings-flow.mjs <out-dir>
import {spawn, spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const NIGHT = path.join(os.homedir(), 'rehearse-front-night');
const OUT = process.argv[2] || path.join(NIGHT, 'scratch/recordings');
const URL_ = 'http://127.0.0.1:42017/';
const DATA = path.join(NIGHT, 'scratch/server/data/rehearse/data');
fs.mkdirSync(OUT, {recursive: true});
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const check = (name, ok, extra = '') => { if (!ok) { fails++; console.log('FAIL ' + name + ' ' + extra); } else console.log('ok   ' + name); };

const started = spawnSync(path.join(NIGHT, 'serve.sh'), ['start', '--fresh'], {encoding: 'utf8'});
if (started.status !== 0) { console.log(started.stdout + started.stderr); process.exit(1); }
const seeded = spawnSync('node', [path.join(path.dirname(new URL(import.meta.url).pathname), 'seed.mjs')], {encoding: 'utf8'});
if (seeded.status !== 0) { console.log(seeded.stdout + seeded.stderr); process.exit(1); }

const port = 9500 + Math.floor(Math.random() * 400);
const chrome = spawn('google-chrome', ['--headless=new', '--mute-audio', '--remote-debugging-port=' + port, '--user-data-dir=' + path.join(NIGHT, 'scratch/chrome-recordings'),
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
  '--autoplay-policy=no-user-gesture-required', 'about:blank'], {stdio: 'ignore'});
const problems = [];
let ws, seq = 0;
const pending = new Map();
try {
  let wsUrl;
  for (let i = 0; i < 60 && !wsUrl; i++) { try { wsUrl = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t => t.type === 'page')?.webSocketDebuggerUrl; } catch (e) { /* not up */ } if (!wsUrl) await sleep(200); }
  ws = new WebSocket(wsUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  const send = (method, params = {}) => new Promise((ok, no) => { const id = ++seq; pending.set(id, {ok, no}); ws.send(JSON.stringify({id, method, params})); });
  ws.onmessage = m => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) { const p = pending.get(msg.id); pending.delete(msg.id); msg.error ? p.no(new Error(msg.error.message)) : p.ok(msg.result); return; }
    const p = msg.params || {};
    if (msg.method === 'Runtime.exceptionThrown') problems.push('exception: ' + (p.exceptionDetails.exception?.description || p.exceptionDetails.text));
    if (msg.method === 'Network.responseReceived' && p.response.status === 403) problems.push('403 from ' + p.response.url);
  };
  const timed = (p, what) => Promise.race([p, sleep(30000).then(() => { throw new Error('no answer in 30 s: ' + what.slice(0, 120)); })]);
  const ev = async expr => { const r = await timed(send('Runtime.evaluate', {expression: expr, awaitPromise: true, returnByValue: true}), expr); if (r.exceptionDetails) throw new Error(expr + ' -> ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text)); return r.result.value; };
  const waitFor = async (expr, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ev(expr)) return true; await sleep(120); } return false; };
  const shot = async name => fs.writeFileSync(path.join(OUT, name), Buffer.from((await send('Page.captureScreenshot', {format: 'png', captureBeyondViewport: true})).data, 'base64'));
  const go = async hash => {
    await send('Page.navigate', {url: 'about:blank'}); await sleep(80);
    await send('Page.navigate', {url: URL_ + hash}); await sleep(300);
    await waitFor(`!!window.Rehearse || !!document.querySelector('[data-act=take-over]')`);
    if (await ev(`!!document.querySelector('[data-act=take-over]')`)) await ev(`document.querySelector('[data-act=take-over]').click(), true`);
    await waitFor(`!!window.Rehearse && !!document.querySelector('main, .wrap')`);
    await sleep(300);
  };
  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
  await send('Emulation.setDeviceMetricsOverride', {width: 1280, height: 900, deviceScaleFactor: 1, mobile: false});
  await send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-motion', value: 'reduce'}]});
  await go('#/home');

  // ---- the recorder: on 2 s, paused 1 s, on 1 s: about 3 s in one file ----
  const rec = await ev(`(async () => {
    const {AnswerRecorder: R} = await import('/src/features/voice/answer-recorder.js');
    const wait = ms => new Promise(r => setTimeout(r, ms));
    await R.on(); await wait(2000); R.off(); const paused = !R.recording; await wait(1000);
    await R.on(); await wait(1000);
    const t = R.take(), blob = await t.blob;
    window.__blob = blob;
    const empty = R.take();
    return {ms: t.ms, size: blob ? blob.size : 0, type: blob ? blob.type : '', paused, empty};
  })()`);
  check('the recorder keeps only the time the mic was on, as one webm file', rec.ms > 2700 && rec.ms < 3700 && rec.size > 1000 && rec.type === 'audio/webm' && rec.paused, JSON.stringify(rec));
  check('a second take has nothing', rec.empty === null);
  const head = await ev(`window.__blob.slice(0, 4).arrayBuffer().then(b => [...new Uint8Array(b)])`);
  check('the file starts like WebM (EBML)', head.join() === '26,69,223,163', head.join());
  await ev(`(async () => { const {AnswerRecorder: R} = await import('/src/features/voice/answer-recorder.js'); await R.on(); R.drop(); return true; })()`);
  check('drop keeps nothing and stops the mic', await ev(`import('/src/features/voice/answer-recorder.js').then(m => !m.AnswerRecorder.recording && m.AnswerRecorder.take() === null)`));

  // ---- the upload with the ongoing interview, then the scorecard takes it ----
  const id = 'rec' + Date.now().toString(36);
  const made = await ev(`(async () => {
    const api = Rehearse.api;
    const list = (await api.get('/api/scorecards')).scorecards;
    const sc = await api.get('/api/scorecards/' + list[0].id);
    for (const k of ['fix', 'summary']) delete sc[k];
    sc.id = ${JSON.stringify(id)};
    sc.at = Date.now();
    sc.turns = (sc.turns || []).map((t, i) => Object.assign({}, t, {n: i}));
    const q0 = RehearseCore.questionsOfScorecard(sc)[0];
    const me = RehearseCore.answerTurn(sc, q0);   // the turn the scorecard shows under the first question
    me.via = 'voice'; me.recorded = true; me.recordedMs = ${rec.ms};
    await api.put('/api/interview', {id: sc.id, status: 'reporting'});
    await api.request('PUT', '/api/interview/recordings/' + me.n, {rawBody: window.__blob, headers: {'Content-Type': 'audio/webm'}, query: {interview: sc.id}});
    window.__sc = sc;
    return {n: me.n, said: me.text, q: q0.n};
  })()`);
  check('the recording is saved with the ongoing interview', fs.existsSync(path.join(DATA, 'interview/recordings', made.n + '.webm')));
  await ev(`Rehearse.api.post('/api/scorecards', {scorecard: window.__sc}).then(() => true)`);
  check('saving the scorecard moves it into the scorecard', fs.existsSync(path.join(DATA, 'scorecards', id, 'recordings', made.n + '.webm')) && !fs.existsSync(path.join(DATA, 'interview')));
  const items = await ev(`Rehearse.api.get('/api/scorecards/${id}/recordings')`);
  check('the scorecard lists it', items.items.length === 1 && items.items[0].n === made.n && items.items[0].bytes === rec.size, JSON.stringify(items));

  // ---- ▶ Play on the scorecard ----
  await go('#/reports/' + id);
  await waitFor(`[...document.querySelectorAll('[data-act=sec]')].some(b => b.textContent.startsWith('Questions'))`);
  await ev(`[...document.querySelectorAll('[data-act=sec]')].find(b => b.textContent.startsWith('Questions')).click(), true`);
  await waitFor(`!!document.querySelector('[data-act=q]')`);
  const qBtn = await ev(`(() => { const b = document.querySelector('[data-act=q][data-n="${made.q}"]'); if (b && b.getAttribute('aria-expanded') === 'false') b.click(); return !!b; })()`);
  check('the first question opens', qBtn);
  await sleep(300);
  await shot('question.png');
  check('its spoken answer has ▶ Play and its length', await waitFor(`!!document.querySelector('[data-act=play]') && /0:0[34]/.test(document.querySelector('.qa-rec').textContent)`),
    await ev(`(document.querySelector('.qa-rec') || {}).textContent || 'no Play'`));
  await shot('play.png');
  await ev(`document.querySelector('[data-act=play]').click(), true`);
  check('Play turns into Stop while it plays', await waitFor(`document.querySelector('[data-act=play]').textContent.includes('Stop')`, 3000));
  check('and back to Play at the end', await waitFor(`document.querySelector('[data-act=play]').textContent.includes('Play')`, 9000));
  check('it played without an error', !(await ev(`document.getElementById('toasts').innerText.includes('could not be played')`)));
  await ev(`document.querySelector('[data-act=play]').click(), true`);
  await sleep(300);
  await ev(`document.querySelector('[data-act=play]').click(), true`);
  check('Stop stops it', await waitFor(`document.querySelector('[data-act=play]').textContent.includes('Play')`, 2000));

  // ---- Settings › Voice: the switch and what is kept ----
  await go('#/settings/voice');
  await waitFor(`!!document.querySelector('[data-recs]')`);
  check('Save my answers\' recordings is on by default, with what is kept now', await ev(`document.querySelector('[data-act=saverec]').getAttribute('aria-checked') === 'true'`)
    && /Kept now: 1 recording, 0\.\d MB\./.test(await ev(`document.querySelector('[data-recs]').innerText`)), await ev(`document.querySelector('[data-recs]').innerText`));
  await ev(`document.querySelector('[data-act=saverec]').click(), true`);
  check('turning it off is saved', await waitFor(`Rehearse.api.get('/api/settings').then(s => s.saveRecordings === false)`, 3000)
    && /are not recorded/.test(await ev(`document.querySelector('[data-recs]').innerText`)));
  await ev(`document.querySelector('[data-act=saverec]').click(), true`);
  check('and on again', await waitFor(`Rehearse.api.get('/api/settings').then(s => s.saveRecordings === true)`, 3000));
  await shot('settings.png');

  // ---- deleting the scorecard deletes its recordings, with Undo ----
  const undo = await ev(`Rehearse.api.del('/api/scorecards/${id}').then(r => r.undo)`);
  check('deleting the scorecard takes its recordings away', (await ev(`Rehearse.api.get('/api/recordings')`)).count === 0);
  await ev(`Rehearse.api.post('/api/undo/${undo}', {}).then(() => true)`);
  check('Undo brings them back', (await ev(`Rehearse.api.get('/api/recordings')`)).count === 1);
  check('no page errors and no 403', problems.length === 0, problems.join(' | '));
} catch (e) {
  fails++; console.log('FAIL flow stopped: ' + e.message);
} finally {
  try { ws && ws.close(); } catch (e) { /* closed */ }
  chrome.kill();
  spawnSync(path.join(NIGHT, 'serve.sh'), ['stop']);
}
console.log(fails ? fails + ' failed' : 'all passed');
