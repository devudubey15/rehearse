// Browser flow of Words that were not clear (ENG-07) with the real speech helper: the fake microphone plays an answer
// made by the voice on local system, AnswerRecorder records it, the scorecard is saved with a sent text that differs
// from what was said in one word and from what the mic wrote in another, and the scorecard screen listens again
// (POST /api/speech/listen), saves the words (PUT …/clarity), shows them with ▶ Your voice and ▶ Rehearse voice,
// and the Speaking window counts them. Starts its own fresh, seeded scratch server.
// Usage: node frontend/tests/e2e/clarity-flow.mjs <out-dir> <speech-dir>
//   <speech-dir>: a folder set up by speech/setup.sh (venv/ and models/), linked into the scratch data folder.
import {spawn, spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const NIGHT = path.join(os.homedir(), 'rehearse-front-night');
const OUT = process.argv[2] || path.join(NIGHT, 'scratch/clarity');
const SPEECH = process.argv[3] || process.env.REHEARSE_SPEECH_DIR || '';
const URL_ = 'http://127.0.0.1:42017/';
fs.mkdirSync(OUT, {recursive: true});
if (!SPEECH || !fs.existsSync(path.join(SPEECH, 'venv')) || !fs.existsSync(path.join(SPEECH, 'models'))) {
  console.log('skipped: give a folder set up by speech/setup.sh (venv/ and models/)');
  process.exit(0);
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const check = (name, ok, extra = '') => { if (!ok) { fails++; console.log('FAIL ' + name + ' ' + extra); } else console.log('ok   ' + name); };

/** A WAV's samples as numbers from -1 to 1, at 16 kHz (linear), from a mono 16-bit WAV. */
function wav16k(buf) {
  const rate = buf.readUInt32LE(24);
  let p = 12;
  while (p < buf.length && buf.toString('ascii', p, p + 4) !== 'data') p += 8 + buf.readUInt32LE(p + 4);
  const n = buf.readUInt32LE(p + 4) / 2, at = p + 8, out = [];
  for (let t = 0; t < n * 16000 / rate - 1; t++) {
    const x = t * rate / 16000, i = Math.floor(x), f = x - i;
    out.push(((1 - f) * buf.readInt16LE(at + 2 * i) + f * buf.readInt16LE(at + 2 * Math.min(n - 1, i + 1))) / 32768);
  }
  return out;
}
function writeWav(file, samples) {
  const b = Buffer.alloc(44 + samples.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + samples.length * 2, 4); b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(16000, 24);
  b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36);
  b.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((v, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + 2 * i));
  fs.writeFileSync(file, b);
}

const started = spawnSync(path.join(NIGHT, 'serve.sh'), ['start', '--fresh'], {encoding: 'utf8'});
if (started.status !== 0) { console.log(started.stdout + started.stderr); process.exit(1); }
const seeded = spawnSync('node', [path.join(path.dirname(new URL(import.meta.url).pathname), 'seed.mjs')], {encoding: 'utf8'});
if (seeded.status !== 0) { console.log(seeded.stdout + seeded.stderr); process.exit(1); }
const ROOT = path.join(NIGHT, 'scratch/server/data/rehearse'), DATA = path.join(ROOT, 'data');
// links in the scratch data folder only, never into the given folder
fs.mkdirSync(path.join(ROOT, 'speech'), {recursive: true});
fs.symlinkSync(path.resolve(SPEECH, 'venv'), path.join(ROOT, 'speech', 'venv'));
fs.symlinkSync(path.resolve(SPEECH, 'models'), path.join(ROOT, 'speech', 'models'));

const T = await (await fetch(URL_)).text().then(t => t.match(/name="mi-token" content="([^"]+)"/)[1]);
const api = (p, body) => fetch(URL_ + p.replace(/^\//, ''), body === undefined ? {headers: {'X-MI-Token': T}}
  : {method: 'POST', headers: {'X-MI-Token': T, 'X-MI-Window': 'flow', 'Content-Type': 'application/json'}, body: JSON.stringify(body)});
await (await api('/api/tts/config')).json();   // the first look places the voice and mic on local system
const SAID = 'A hash map keeps its entries in buckets, and it uses hashing to find them quickly.';
const spoken = wav16k(Buffer.from(await (await api('/api/tts', {text: SAID, lang: 'en-IN', service: 'local'})).arrayBuffer()));
const quiet = s => new Array(Math.round(16000 * s)).fill(0);
const WAV = path.join(OUT, 'answer.wav');
const samples = [].concat(quiet(0.5), spoken, quiet(1.5));
writeWav(WAV, samples);
const wavMs = Math.round(samples.length / 16);

const port = 9500 + Math.floor(Math.random() * 400);
const chrome = spawn('google-chrome', ['--headless=new', '--mute-audio', '--remote-debugging-port=' + port, '--user-data-dir=' + path.join(NIGHT, 'scratch/chrome-clarity'),
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
  '--use-file-for-fake-audio-capture=' + WAV, '--autoplay-policy=no-user-gesture-required', 'about:blank'], {stdio: 'ignore'});
const problems = [], calls = [];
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
    if (msg.method === 'Network.responseReceived' && /\/api\/(speech\/listen|tts|scorecards\/[^/]+\/clarity)$/.test(p.response.url)) calls.push(p.response.status + ' ' + p.response.url.replace(/^.*\/api\//, ''));
  };
  const timed = (p, what) => Promise.race([p, sleep(60000).then(() => { throw new Error('no answer in 60 s: ' + what.slice(0, 120)); })]);
  const ev = async expr => { const r = await timed(send('Runtime.evaluate', {expression: expr, awaitPromise: true, returnByValue: true}), expr); if (r.exceptionDetails) throw new Error(expr + ' -> ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text)); return r.result.value; };
  const waitFor = async (expr, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ev(expr)) return true; await sleep(150); } return false; };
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

  // ---- the spoken answer, recorded from the fake microphone ----
  const rec = await ev(`(async () => {
    const {AnswerRecorder: R} = await import('/src/features/voice/answer-recorder.js');
    await R.on(); await new Promise(r => setTimeout(r, ${wavMs}));
    const t = R.take(); window.__blob = await t.blob;
    return {ms: t.ms, size: window.__blob ? window.__blob.size : 0};
  })()`);
  check('the answer is recorded', rec.size > 2000, JSON.stringify(rec));

  // ---- a scorecard whose first answer is that recording: "baskets" was sent where "buckets" was said, and the user
  //      typed "hashing" over the mic's "washing" ----
  const SENT = SAID.replace('buckets', 'baskets');
  const id = 'clr' + Date.now().toString(36);
  const made = await ev(`(async () => {
    const api = Rehearse.api;
    const list = (await api.get('/api/scorecards')).scorecards;
    const sc = await api.get('/api/scorecards/' + list[0].id);
    for (const k of ['fix', 'summary']) delete sc[k];
    sc.id = ${JSON.stringify(id)}; sc.at = Date.now();
    if (sc.evaluation && sc.evaluation.english) delete sc.evaluation.english.clarity;
    sc.turns = (sc.turns || []).map((t, i) => Object.assign({}, t, {n: i}));
    const q0 = RehearseCore.questionsOfScorecard(sc)[0];
    const me = RehearseCore.answerTurn(sc, q0);
    Object.assign(me, {via: 'voice', recorded: true, recordedMs: ${rec.ms}, text: ${JSON.stringify(SENT)}, heard: ${JSON.stringify(SENT.replace('hashing', 'washing'))}});
    q0.said = '';
    await api.put('/api/interview', {id: sc.id, status: 'reporting'});
    await api.request('PUT', '/api/interview/recordings/' + me.n, {rawBody: window.__blob, headers: {'Content-Type': 'audio/webm'}, query: {interview: sc.id}});
    await api.post('/api/scorecards', {scorecard: sc});
    return {n: me.n, q: q0.n};
  })()`);

  // ---- the second listen on the scorecard screen ----
  const t0 = Date.now();
  await go('#/reports/' + id);
  check('the scorecard listens to the answer again and shows the section', await waitFor(`[...document.querySelectorAll('[data-act=sec]')].some(b => b.textContent.startsWith('Words that were not clear') && !/Listening/.test(b.textContent))`, 90000),
    calls.join(', '));
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  console.log('     second listen and save took ' + secs + ' s');
  const saved = await ev(`Rehearse.api.get('/api/scorecards/${id}').then(s => s.evaluation.english.clarity)`);
  fs.writeFileSync(path.join(OUT, 'clarity.json'), JSON.stringify(saved, null, 2));
  const w = k => (saved.words || []).find(x => x.w.toLowerCase() === k);
  check('it is saved with the scorecard', saved && Array.isArray(saved.words) && Number.isFinite(saved.at) && calls.some(c => /^204 scorecards\/.*\/clarity$/.test(c)), JSON.stringify(saved));
  check('"baskets" differs: the second listen heard what was said', w('baskets') && w('baskets').why === 'differs' && /bucket/i.test(w('baskets').heard || ''), JSON.stringify(w('baskets')));
  check('"hashing" was typed over the mic\'s "washing"', w('hashing') && w('hashing').why === 'typed' && w('hashing').heard === 'washing', JSON.stringify(w('hashing')));
  check('each word has its moment in the recording', saved.words.every(x => x.end >= x.start && x.start >= 0 && x.end < rec.ms / 1000 + 1) && saved.words.every(x => x.n === made.n && x.q === made.q));
  check('the words said the same are not listed', !w('hash') && !w('entries') && !w('quickly'), saved.words.map(x => x.w).join(','));
  const entry = (await ev(`Rehearse.api.get('/api/progress')`)).entries.find(e => e.scorecard === id);
  check('its count goes to Progress for the Speaking window', entry && entry.speaking.unclearWords === saved.count, JSON.stringify(entry && entry.speaking));

  await ev(`[...document.querySelectorAll('[data-act=sec]')].find(b => b.textContent.startsWith('Words that were not clear')).click(), true`);
  await waitFor(`!!document.querySelector('[data-act=clip]')`);
  const shown = await ev(`[...document.querySelectorAll('.clr li')].map(li => li.innerText.replace(/\\s+/g, ' '))`);
  check('each word shows its sentence, why, ▶ Your voice and ▶ Rehearse voice', shown.length === saved.words.length && shown.some(t => /baskets/.test(t) && /second listen heard/.test(t) && /Your voice/.test(t) && /Rehearse voice/.test(t)), shown.join(' | '));
  await shot('clarity.png');
  const at = saved.words.findIndex(x => x.w.toLowerCase() === 'baskets');
  await ev(`document.querySelector('[data-act=clip][data-i="${at}"]').click(), true`);
  check('▶ Your voice plays the moment and turns into Stop', await waitFor(`document.querySelector('[data-act=clip][data-i="${at}"]').textContent.includes('Stop')`, 8000));
  check('and back when the short clip ends', await waitFor(`document.querySelector('[data-act=clip][data-i="${at}"]').textContent.includes('Your voice')`, 5000));
  check('it played without an error', !(await ev(`document.getElementById('toasts').innerText.includes('could not be played')`)));
  const ttsBefore = calls.filter(c => / tts$/.test(c)).length;
  await ev(`document.querySelector('[data-act=sayword][data-i="${at}"]').click(), true`);
  check('▶ Rehearse voice says the word with the voice on local system', await waitFor(`!!window.Rehearse`, 100) && await (async () => { for (let i = 0; i < 100; i++) { if (calls.filter(c => /^200 tts$/.test(c)).length > ttsBefore) return true; await sleep(150); } return false; })(), calls.join(', '));

  // ---- a second open does not listen again ----
  const listens = calls.filter(c => /speech\/listen$/.test(c)).length;
  await go('#/reports/' + id);
  await sleep(1500);
  check('opened again, it is not listened to again', calls.filter(c => /speech\/listen$/.test(c)).length === listens);

  // ---- the Speaking window ----
  await go('#/home');
  await waitFor(`!!document.querySelector('[data-act=open-speaking]')`);
  await ev(`document.querySelector('[data-act=open-speaking]').click(), true`);
  check('the Speaking window has Words that were not clear', await waitFor(`[...document.querySelectorAll('.hw-fig strong')].some(s => s.textContent === 'Words that were not clear')`, 5000));
  await shot('speaking.png');
  check('no page errors and no 403', problems.length === 0, problems.join(' | '));
} catch (e) {
  fails++; console.log('FAIL flow stopped: ' + e.message);
} finally {
  try { ws && ws.close(); } catch (e) { /* closed */ }
  chrome.kill();
  spawnSync(path.join(NIGHT, 'serve.sh'), ['stop']);
}
console.log(fails ? fails + ' failed' : 'all passed');
