// Browser flow for the voice and mic on local system (VOICE-15, VOICE-16, VOICE-17): Settings › Voice with the local
// voice first and the mic "On local system", the page's mic sending 16 kHz PCM through the backend to the real speech
// helper, the fall back to Chrome, and the "Not set up" rows with their command. Chrome's fake microphone plays a WAV
// that the local voice itself made, so nothing leaves the laptop.
// Usage: node frontend/tests/e2e/local-speech-flow.mjs <out-dir> <speech-dir>
//   <speech-dir>: a folder set up by speech/setup.sh (venv/ and models/), linked into the scratch data folder.
import {spawn, spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const NIGHT = path.join(os.homedir(), 'rehearse-front-night');
const OUT = process.argv[2] || path.join(NIGHT, 'scratch/local-speech');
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
const DATA = path.join(NIGHT, 'scratch/server/data/rehearse');
// links in the scratch data folder only: the flow hides the models by renaming its own link, never the given folder
fs.mkdirSync(path.join(DATA, 'speech'), {recursive: true});
fs.symlinkSync(path.resolve(SPEECH, 'venv'), path.join(DATA, 'speech', 'venv'));
fs.symlinkSync(path.resolve(SPEECH, 'models'), path.join(DATA, 'speech', 'models'));
const models = path.join(DATA, 'speech', 'models'), hidden = models + '.hidden-by-flow';

const T = await (await fetch(URL_)).text().then(t => t.match(/name="mi-token" content="([^"]+)"/)[1]);
const api = (p, body) => fetch(URL_ + p.replace(/^\//, ''), body === undefined ? {headers: {'X-MI-Token': T}}
  : {method: 'POST', headers: {'X-MI-Token': T, 'X-MI-Window': 'flow', 'Content-Type': 'application/json'}, body: JSON.stringify(body)});
const tts = await (await api('/api/tts/config')).json();
check('once set up, the voice on local system is put first', tts.order[0] === 'local' && tts.selected === 'local', JSON.stringify(tts.order));
// the answer the fake microphone plays: two sentences made by the local voice, with pauses between them
const say = async text => wav16k(Buffer.from(await (await api('/api/tts', {text, lang: 'en-IN', service: 'local'})).arrayBuffer()));
const quiet = s => new Array(Math.round(16000 * s)).fill(0);
const A = await say('A hash map stores keys and values.'), B = await say('It finds a value by its key in constant time.');
const WAV = path.join(OUT, 'answer.wav');
writeWav(WAV, [].concat(quiet(1), A, quiet(1.5), B, quiet(3)));

const port = 9500 + Math.floor(Math.random() * 400);
const chrome = spawn('google-chrome', ['--headless=new', '--mute-audio', '--remote-debugging-port=' + port, '--user-data-dir=' + path.join(NIGHT, 'scratch/chrome-local-speech'),
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
  '--use-file-for-fake-audio-capture=' + WAV, '--autoplay-policy=no-user-gesture-required', 'about:blank'], {stdio: 'ignore'});
const problems = [], ttsCalls = [];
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
    if (msg.method === 'Network.responseReceived' && /\/api\/tts$/.test(p.response.url)) ttsCalls.push(p.response.status + ' ' + p.response.mimeType);
  };
  const ev = async expr => { const r = await send('Runtime.evaluate', {expression: expr, awaitPromise: true, returnByValue: true}); if (r.exceptionDetails) throw new Error(expr + ' -> ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text)); return r.result.value; };
  const waitFor = async (expr, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ev(expr)) return true; await sleep(150); } return false; };
  const click = sel => ev(`document.querySelector(${JSON.stringify(sel)}).click(), true`);
  const shot = async name => fs.writeFileSync(path.join(OUT, name), Buffer.from((await send('Page.captureScreenshot', {format: 'png', captureBeyondViewport: true})).data, 'base64'));
  const text = sel => ev(`(document.querySelector(${JSON.stringify(sel)}) || {}).innerText || ''`);
  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
  await send('Emulation.setDeviceMetricsOverride', {width: 1280, height: 900, deviceScaleFactor: 1, mobile: false});
  await send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-motion', value: 'reduce'}]});
  const open = async () => {
    // the same address only changes the hash, so a second open reloads the page
    if (await ev(`location.hash === '#/settings/voice'`)) await send('Page.reload'); else await send('Page.navigate', {url: URL_ + '#/settings/voice'});
    await sleep(300);
    await waitFor(`!!document.querySelector('[data-part-root]') || !!document.querySelector('[data-act=take-over]')`);
    if (await ev(`!!document.querySelector('[data-act=take-over]')`)) await click('[data-act=take-over]');
    await waitFor(`!!document.querySelector('[data-act=stt-use]') && !!document.querySelector('.vlist [data-row=local]')`);
  };
  await open();
  const row = '.vlist [data-row=local]';
  const pressed = use => ev(`document.querySelector('[data-act=stt-use][data-use=${use}]').getAttribute('aria-pressed') === 'true'`);

  // ---- the voice (VOICE-15) ----
  check('Rehearse voice is row 1, Ready, and speaks now', await ev(`document.querySelector('.vlist [data-rows] .prow').dataset.row === 'local'`)
    && /Ready/.test(await text(row + ' .stat')) && /Speaks now/.test(await text(row)), await text(row));
  check('its row says free, no limit, on local system, with no key and no usage bar', /Free, no limit/.test(await text(row)) && !/key/i.test(await text(row)) && !(await ev(`!!document.querySelector('${row} .vbar')`)));
  check('All your voices together: no limit', /No limit/.test(await text('[data-vcap]')) && /no limit/.test(await text('[data-vcap-row=local]')), await text('[data-vcap]'));
  await click('[data-act=vtoggle][data-id=local]');
  check('open: ① Set up is done, and four voices with Michael chosen', await waitFor(`/Set up on local system/.test(document.querySelector('${row}').innerText) && document.querySelectorAll('[data-f=svoice][data-id=local] option').length === 4`)
    && /^Michael · American · male/.test(await ev(`document.querySelector('[data-f=svoice][data-id=local] option:checked').textContent.trim()`)),
    await ev(`[...document.querySelectorAll('[data-f=svoice][data-id=local] option')].map(o => o.textContent.trim()).join(' | ')`));
  await ev(`(() => { const s = document.querySelector('[data-f=svoice][data-id=local]'); s.value = 'piper:en_US-ryan-medium'; s.dispatchEvent(new Event('change', {bubbles: true})); return true; })()`);
  check('choosing Ryan is saved', await waitFor(`document.body.innerText.includes('voice saved')`)
    && (await (await api('/api/tts/config')).json()).services.find(s => s.id === 'local').voice === 'piper:en_US-ryan-medium');
  await click('[data-act=hear-one][data-id=local]');
  check('Hear this voice: the line comes from the laptop as WAV', await waitFor(`document.querySelector('[data-act=hear-one][data-id=local]').textContent === 'Hear this voice'`, 20000)
    && ttsCalls.some(c => /^200 audio\/wav/.test(c)) && !(await ev(`document.body.innerText.includes('so this was the browser voice')`)), ttsCalls.join(', '));
  await shot('your-voices-local.png');
  await click('[data-act=vtoggle][data-id=local]');

  // ---- the mic (VOICE-16) ----
  check('Your mic: On local system is chosen, and says nothing leaves it', await pressed('local')
    && await waitFor(`document.body.innerText.includes('Now: the local system turns your voice into text')`) && /Ready/.test(await text('[data-row=mic-local]')),
    await text('[data-row=mic-local]'));
  check('the on-device switch is for Chrome only', !(await ev(`!!document.querySelector('[data-act=ondevice]')`)));
  await shot('your-mic-local.png');
  await ev(`(async () => { const {Voice} = await import('/src/features/voice/voice.js'); window.__V = Voice; await Voice.mic.loadService(); window.__heard = []; return true; })()`);
  check('the mic says the laptop hears English, and Chrome hears Hindi', await ev(`__V.mic.service === 'local' && __V.mic.serviceFor('hi-IN') === 'chrome' && __V.mic.supported`));
  await ev(`(__V.mic.start({onHeard: (f, i, u) => __heard.push({f, i, u}), onError: c => __heard.push({err: c})}, {keyterms: ['HashMap']}), true)`);
  check('the first piece comes after its pause, as one final line', await waitFor(`__heard.some(h => /hash ?map stores keys and values/i.test(h.f))`, 45000), JSON.stringify(await ev('__heard')));
  check('the second piece comes too', await waitFor(`__heard.some(h => /finds a value by its key in constant time/i.test(h.f))`, 30000), JSON.stringify(await ev('__heard')));
  check('the laptop mic sends no guesses while speaking', await ev(`__heard.every(h => !h.i && !h.err)`), JSON.stringify(await ev('__heard')));
  await ev(`(__V.mic.stop(), true)`);
  check('after Stop the mic is off', await waitFor(`!__V.mic.on`));
  const stt = await (await api('/api/stt/config')).json();
  check('nothing is counted against Deepgram', (stt.services.find(s => s.id === 'deepgram').usage || {}).seconds === 0, JSON.stringify(stt.services));

  // ---- it fails: Chrome hears the rest, with one short line ----
  fs.renameSync(models, hidden);
  await ev(`(window.__heard = [], __V.mic.start({onHeard: () => {}, onError: c => __heard.push({err: c})}, {}), true)`);
  check('when the laptop mic fails, the mic moves to Chrome with one line', await waitFor(`document.getElementById('toasts').innerText.includes('Rehearse mic is not working, so the mic uses Chrome now.')`, 10000));
  await ev(`(__V.mic.stop(), true)`);

  // ---- not set up: the rows say what to run (VOICE-17) ----
  await open();
  check('not set up: the voice row says so and the next voice speaks', /Not set up/.test(await text(row + ' .stat')) && /Not set up on local system/.test(await text(row))
    && !/Speaks now/.test(await text(row)), await text(row));
  await click('[data-act=vtoggle][data-id=local]');
  check('open: the setup command, with Copy and Look again', await waitFor(`/bash .*speech\\/setup\\.sh/.test(document.querySelector('${row}').innerText) && !!document.querySelector('${row} [data-act=copy-cmd]') && !!document.querySelector('${row} [data-act=local-again]')`),
    await text(row));
  check('the mic panel shows the same command, and Chrome hears for now', /Not set up/.test(await text('[data-row=mic-local]')) && /setup\.sh/.test(await text('[data-row=mic-local]'))
    && await waitFor(`document.body.innerText.includes('because the mic on local system is not set up')`), await text('[data-row=mic-local]'));
  check('System check names what is missing', /models missing|not set up/.test(JSON.stringify((await (await api('/api/system')).json()).items.find(i => i.id === 'speech'))));
  await shot('not-set-up.png');
  await click('[data-row=mic-local] [data-act=local-again]');
  check('Look again before the setup: still not set up', await waitFor(`document.body.innerText.includes('Still not set up. Run the command, then look again.')`));
  fs.renameSync(hidden, models);
  await click('[data-row=mic-local] [data-act=local-again]');
  check('after the setup, Look again makes it Ready', await waitFor(`/Ready/.test((document.querySelector('[data-row=mic-local] .stat') || {}).textContent || '') && /Ready/.test(document.querySelector('${row} .stat').textContent)`, 10000),
    await text('[data-row=mic-local]'));
  await ev(`(document.documentElement.classList.add('th-dark'), document.documentElement.dataset.theme = 'dark', true)`);
  await sleep(200);
  await shot('local-dark.png');
  check('no page errors and no 403', problems.length === 0, problems.join(' | '));
} catch (e) {
  fails++; console.log('FAIL flow stopped: ' + e.message);
} finally {
  if (fs.existsSync(hidden) && !fs.existsSync(models)) fs.renameSync(hidden, models);
  try { ws && ws.close(); } catch (e) { /* closed */ }
  chrome.kill();
  spawnSync(path.join(NIGHT, 'serve.sh'), ['stop']);
}
console.log(fails ? fails + ' failed' : 'all passed');
