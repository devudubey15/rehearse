// Browser flow for the mic's speech service (VOICE-12): Settings › Voice › Your mic with Deepgram, and the mic sending
// audio through the backend while the words come back. A local fake stands in for Deepgram (HTTP and its live WebSocket),
// and Chrome's fake microphone gives the audio, so nothing real is called and no credit is used.
// Usage: node frontend/tests/e2e/mic-service-flow.mjs <out-dir>
import {spawn, spawnSync} from 'node:child_process';
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const NIGHT = path.join(os.homedir(), 'rehearse-front-night');
const OUT = process.argv[2] || path.join(NIGHT, 'scratch/mic-service');
const URL_ = 'http://127.0.0.1:42017/';
fs.mkdirSync(OUT, {recursive: true});
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const check = (name, ok, extra = '') => { if (!ok) { fails++; console.log('FAIL ' + name + ' ' + extra); } else console.log('ok   ' + name); };

// ---- the fake Deepgram ----
const fake = {listens: [], audioParts: 0, closeStreams: 0, failLive: false, auth: [], speak: []};
const json = (res, status, body) => { res.writeHead(status, {'Content-Type': 'application/json'}); res.end(JSON.stringify(body)); };
const server = http.createServer((req, res) => {
  fake.auth.push(req.headers.authorization || '');
  if (req.url === '/v1/projects') return json(res, 200, {projects: [{project_id: 'p-1', name: 'Mine'}]});
  if (req.url === '/v1/projects/p-1/balances') return json(res, 200, {balances: [{balance_id: 'b', amount: 199.5, units: 'usd'}]});
  if (req.url.startsWith('/v1/speak')) { fake.speak.push(req.url); res.writeHead(200, {'Content-Type': 'audio/mpeg'}); res.end(Buffer.from('ID3-fake-mp3')); return; }
  json(res, 404, {});
});
const frame = (op, payload) => {
  const p = Buffer.from(payload), head = p.length < 126 ? Buffer.from([0x80 | op, p.length]) : Buffer.from([0x80 | op, 126, p.length >> 8, p.length & 255]);
  return Buffer.concat([head, p]);
};
const results = (text, fin, duration) => JSON.stringify({type: 'Results', start: 0, duration, is_final: fin, speech_final: fin,
  channel: {alternatives: [{transcript: text, confidence: 0.9, words: text.split(' ').map((w, i) => ({word: w.toLowerCase(), punctuated_word: w, confidence: i === 2 ? 0.4 : 0.98}))}]}});
server.on('upgrade', (req, sock) => {
  fake.listens.push({url: req.url, auth: req.headers.authorization || ''});
  if (fake.failLive) { sock.end('HTTP/1.1 402 Payment Required\r\nContent-Length: 0\r\n\r\n'); return; }
  const accept = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
  let buf = Buffer.alloc(0), parts = 0;
  sock.on('data', d => {
    buf = Buffer.concat([buf, d]);
    for (;;) {
      if (buf.length < 2) return;
      const op = buf[0] & 15, masked = buf[1] & 128;
      let len = buf[1] & 127, at = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); at = 4; } else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); at = 10; }
      const need = at + (masked ? 4 : 0) + len;
      if (buf.length < need) return;
      const mask = masked ? buf.subarray(at, at + 4) : null, p = Buffer.from(buf.subarray(at + (masked ? 4 : 0), need));
      if (mask) for (let i = 0; i < p.length; i++) p[i] ^= mask[i % 4];
      buf = buf.subarray(need);
      if (op === 2) { parts++; fake.audioParts++; if (parts === 2) sock.write(frame(1, results('hello hash map', false, 0.5))); }
      else if (op === 1 && /CloseStream/.test(p.toString())) {
        fake.closeStreams++;
        sock.write(frame(1, results('Hello, HashMap stores keys.', true, 3.2)));
        sock.write(frame(1, JSON.stringify({type: 'Metadata', duration: 3.2})));
        sock.write(frame(8, Buffer.from([3, 232]))); sock.end();
      } else if (op === 8) { sock.write(frame(8, Buffer.from([3, 232]))); sock.end(); }
    }
  });
  sock.on('error', () => {});
});
await new Promise(ok => server.listen(0, '127.0.0.1', ok));
const base = 'http://127.0.0.1:' + server.address().port;

const started = spawnSync(path.join(NIGHT, 'serve.sh'), ['start', '--fresh'], {env: {...process.env, REHEARSE_STT_BASE_DEEPGRAM: base, REHEARSE_TTS_BASE_DEEPGRAM: base}, encoding: 'utf8'});
if (started.status !== 0) { console.log(started.stdout + started.stderr); process.exit(1); }

const port = 9500 + Math.floor(Math.random() * 400);
const chrome = spawn('google-chrome', ['--headless=new', '--mute-audio', '--remote-debugging-port=' + port, '--user-data-dir=' + path.join(NIGHT, 'scratch/chrome-mic'),
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', 'about:blank'], {stdio: 'ignore'});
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
  const ev = async expr => { const r = await send('Runtime.evaluate', {expression: expr, awaitPromise: true, returnByValue: true}); if (r.exceptionDetails) throw new Error(expr + ' -> ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text)); return r.result.value; };
  const waitFor = async (expr, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ev(expr)) return true; await sleep(100); } return false; };
  const until = async (fn, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return true; await sleep(100); } return false; };
  const click = sel => ev(`document.querySelector(${JSON.stringify(sel)}).click(), true`);
  const shot = async name => fs.writeFileSync(path.join(OUT, name), Buffer.from((await send('Page.captureScreenshot', {format: 'png', captureBeyondViewport: true})).data, 'base64'));
  const setVal = (sel, v) => ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.value = ${JSON.stringify(v)}; e.dispatchEvent(new Event('input', {bubbles: true})); return true; })()`);
  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
  await send('Emulation.setDeviceMetricsOverride', {width: 1280, height: 900, deviceScaleFactor: 1, mobile: false});
  await send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-motion', value: 'reduce'}]});
  await send('Page.navigate', {url: URL_ + '#/settings/voice'});
  await waitFor(`!!document.querySelector('[data-part-root]') || !!document.querySelector('[data-act=take-over]')`);
  if (await ev(`!!document.querySelector('[data-act=take-over]')`)) await click('[data-act=take-over]');
  await waitFor(`!!document.querySelector('[data-act=stt-use]')`);

  const T = await (await fetch(URL_)).text().then(t => t.match(/name="mi-token" content="([^"]+)"/)[1]);
  const cfg = () => fetch(URL_ + 'api/stt/config', {headers: {'X-MI-Token': T}}).then(r => r.json());
  const deepgramOf = c => (c.services || []).find(x => x.id === 'deepgram') || {};   // the mic on local system is listed first
  const pressed = use => ev(`document.querySelector('[data-act=stt-use][data-use=${use}]').getAttribute('aria-pressed') === 'true'`);
  const stat = `(document.querySelector('[data-row=mic-deepgram] .stat') || {}).textContent || ''`;
  const okBtn = `document.querySelector('.win [data-ok]')`;

  check('the mic uses Chrome (free) until Deepgram is chosen', await pressed('chrome') && !(await ev(`!!document.querySelector('[data-row=mic-deepgram]')`)));
  await click('[data-act=stt-use][data-use=deepgram]');
  check('choosing Deepgram shows its key step; it needs a key', await waitFor(`/Needs a key/.test(${stat})`) && await pressed('deepgram'));
  check('no question about privacy before a key exists', !(await ev(`!!${okBtn}`)));
  await click('[data-act=stt-save]');
  check('a missing key is said', await waitFor(`document.body.innerText.includes('Paste the key first')`));
  await setVal('[data-f=sttkey]', 'DEEPGRAM-FAKE-KEY-123');
  await click('[data-act=stt-save]');
  check('saving asks once where the voice goes', await waitFor(`!!${okBtn} && /goes to Deepgram/.test(document.querySelector('.win').innerText)`));
  await shot('privacy.png');
  await ev(`(${okBtn}.click(), true)`);
  check('saved and checked: Ready', await waitFor(`/^Ready/.test(${stat})`, 10000), await ev(stat));
  check('the check used the key, and the key never comes back', fake.auth.includes('Token DEEPGRAM-FAKE-KEY-123') && !JSON.stringify(await cfg()).includes('DEEPGRAM-FAKE'));
  check('the credit shows Deepgram\'s own balance (about 545 hours)', await waitFor(`/about 545 hours of mic answers/.test(document.querySelector('[data-row=mic-deepgram]').innerText) && /own balance/.test(document.querySelector('[data-row=mic-deepgram]').innerText)`),
    await ev(`(document.querySelector('[data-row=mic-deepgram]') || {}).innerText`));
  check('the mic now uses Deepgram', (await cfg()).use === 'deepgram' && await waitFor(`document.body.innerText.includes('Now: Deepgram turns your voice into text.')`));
  check('the on-device switch is for Chrome only', !(await ev(`!!document.querySelector('[data-act=ondevice]')`)));
  // VOICE-13: the same key gives Deepgram's voice: a chip with "key saved" in Add a voice service until added
  const vrow = `document.querySelector('.vlist [data-row=deepgram]')`;
  check('Deepgram waits in Add a voice service with the same key', await waitFor(`!${vrow} && /key saved/.test((document.querySelector('[data-vadd] [data-act=vadd][data-id=deepgram]') || {}).textContent || '')`),
    await ev(`(document.querySelector('[data-vadd]') || {}).innerText`));
  await ev(`(document.querySelector('[data-act=vadd][data-id=deepgram]').click(), true)`);
  check('added: Deepgram is in Your voices with the mic\'s key, closed', await waitFor(`!!${vrow} && !/Needs a key/.test(${vrow}.innerText) && !${vrow}.querySelector('.vdet')`), await ev(`(${vrow} || {}).innerText`));
  await ev(`(document.querySelector('[data-act=vtoggle][data-id=deepgram]').click(), true)`);
  check('its voices are English with their accent, British first, Pandora chosen', await waitFor(`/Pandora · British · female/.test((document.querySelector('[data-f=svoice][data-id=deepgram] option:checked') || {}).textContent || '')`),
    await ev(`(document.querySelector('[data-f=svoice][data-id=deepgram] option:checked') || {}).textContent`));
  check('its note says: no Indian accent, the mic\'s key', await ev(`/no Indian accent/.test(${vrow}.innerText) && /same key as Deepgram in Your mic/.test(${vrow}.innerText)`));
  check('its voices are grouped by accent, British first', await ev(`[...document.querySelectorAll('[data-f=svoice][data-id=deepgram] optgroup')].map(g => g.label).join(',')`) === 'British,Australian,Filipino,American',
    await ev(`[...document.querySelectorAll('[data-f=svoice][data-id=deepgram] optgroup')].map(g => g.label).join(',')`));
  check('its row shows the one Deepgram credit bar', await ev(`!!${vrow}.querySelector('.vbar') && /shared by the mic and the voice/.test(${vrow}.innerText)`),
    await ev(`${vrow}.innerText`));
  await shot('your-voices-deepgram.png');
  await ev(`(document.querySelector('[data-act=vtoggle][data-id=deepgram]').click(), true)`);
  await shot('your-mic-light.png');
  await ev(`(document.documentElement.classList.add('th-dark'), document.documentElement.dataset.theme = 'dark', true)`);
  await sleep(200);
  await shot('your-mic-dark.png');

  // the mic itself: the page's own Voice module, Chrome's fake microphone, the fake Deepgram
  await ev(`(async () => { const {Voice} = await import('/src/features/voice/voice.js'); window.__V = Voice; await Voice.mic.loadService(); window.__heard = []; return true; })()`);
  check('the mic says Deepgram hears', await ev(`__V.mic.service === 'deepgram' && __V.mic.supported`));
  await ev(`(__V.mic.start({onHeard: (f, i, u) => __heard.push({f, i, u}), onError: c => __heard.push({err: c})}, {keyterms: ['HashMap', 'load factor']}), true)`);
  check('audio parts reach Deepgram through the backend', await until(() => fake.audioParts >= 3), String(fake.audioParts));
  const live = fake.listens[fake.listens.length - 1] || {url: ''};
  check('the stream asks for nova-3, en-IN, no training, and the key terms', /model=nova-3/.test(live.url) && /language=en-IN/.test(live.url) && /mip_opt_out=true/.test(live.url)
    && /keyterm=HashMap/.test(live.url) && /keyterm=load%20factor/.test(live.url) && live.auth === 'Token DEEPGRAM-FAKE-KEY-123', live.url);
  check('a guess comes while speaking', await waitFor(`__heard.some(h => h.i === 'hello hash map')`));
  await ev(`(__V.mic.stop(), true)`);
  check('after Stop the last words come, with the unsure word', await waitFor(`__heard.some(h => h.f === 'Hello, HashMap stores keys.' && h.u.join() === 'stores')`), JSON.stringify(await ev('__heard')));
  check('the stream ended with CloseStream', fake.closeStreams === 1);
  check('the mic is off', !(await ev(`__V.mic.on`)));
  check('the seconds heard are counted', await until(async () => deepgramOf(await cfg()).usage.seconds === 4), JSON.stringify(deepgramOf(await cfg()).usage));

  // Deepgram fails: Chrome hears the rest, with one short line
  fake.failLive = true;
  await ev(`(window.__heard = [], __V.mic.start({onHeard: () => {}, onError: c => __heard.push({err: c})}, {}), true)`);
  check('when Deepgram fails, the mic moves to Chrome with one line', await waitFor(`document.getElementById('toasts').innerText.includes('Deepgram is not working, so the mic uses Chrome now.')`));
  await ev(`(__V.mic.stop(), true)`);
  check('no credit: Deepgram is marked used up', deepgramOf(await cfg()).usage.creditGone === true);
  fake.failLive = false;

  // remove the key: back to Chrome
  await send('Page.reload'); await waitFor(`!!document.querySelector('[data-act=stt-remove]')`);
  await click('[data-act=stt-remove]');
  await waitFor(`!!${okBtn}`); await ev(`(${okBtn}.click(), true)`);
  check('removing the key takes the mic back to Chrome', await waitFor(`!document.querySelector('[data-row=mic-deepgram]')`) && (await cfg()).use === 'chrome' && await pressed('chrome'));
  check('no page errors and no 403', problems.length === 0, problems.join(' | '));
} catch (e) {
  fails++; console.log('FAIL flow stopped: ' + e.message);
} finally {
  try { ws && ws.close(); } catch (e) { /* closed */ }
  chrome.kill();
  server.close();
  spawnSync(path.join(NIGHT, 'serve.sh'), ['stop']);
}
console.log(fails ? fails + ' failed' : 'all passed');
process.exit(fails ? 1 : 0);
