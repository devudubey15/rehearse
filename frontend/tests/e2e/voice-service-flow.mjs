// Browser flow of the voice service (F24, VOICE-03, VOICE-07, VOICE-08): Settings › Voice with the Browser voice | Google voice
// buttons, a key, audio from POST /api/tts, the month's count with the 75% warning, and the fall back to the browser voice. Starts its own FRESH night server with the three service addresses pointed at a
// fake service made here (never a real one). Usage: node tests/voice-service-flow.mjs <out-dir>
import {spawn, spawnSync} from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const NIGHT = path.join(os.homedir(), 'rehearse-front-night');
const OUT = process.argv[2] || path.join(NIGHT, 'scratch/f24');
const URL_ = 'http://127.0.0.1:42017/';
fs.mkdirSync(OUT, {recursive: true});
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const check = (name, ok, extra = '') => { if (!ok) { fails++; console.log('FAIL ' + name + ' ' + extra); } else console.log('ok   ' + name); };

// A 0.3 s silent WAV, so the page can really play it.
const wav = (() => {
  const n = 8000 * 0.3, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24); b.writeUInt32LE(16000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  return b;
})();
const seen = [];
let googleDown = false;
const fake = http.createServer((req, res) => {
  let body = '';
  req.on('data', d => { body += d; });
  req.on('end', () => {
    seen.push({path: req.url, headers: req.headers, body});
    res.setHeader('Content-Type', 'application/json');
    const good = req.headers['x-goog-api-key'] === 'GOOGLE-KEY-OK';
    if (req.url === '/text-to-speech') res.end(JSON.stringify({audios: [wav.toString('base64')]}));
    else if (req.url.startsWith('/v1/text:synthesize') && googleDown) { res.statusCode = 500; res.end('{}'); }
    else if (req.url.startsWith('/v1/') && !good) { res.statusCode = 403; res.end('{"error":{"message":"API key not valid"}}'); }
    else if (req.url.startsWith('/v1/voices')) res.end(JSON.stringify({voices: /en-IN/.test(req.url)
      ? [['en-IN-Chirp3-HD-Aoede', 'FEMALE'], ['en-IN-Neural2-A', 'FEMALE'], ['en-IN-Neural2-B', 'MALE'], ['en-IN-Wavenet-A', 'FEMALE'], ['en-IN-Standard-A', 'FEMALE'], ['Kore', 'FEMALE']].map(([name, ssmlGender]) => ({name, ssmlGender}))
      : [{name: 'hi-IN-Neural2-A', ssmlGender: 'FEMALE'}]}));
    else if (req.url.startsWith('/v1/text:synthesize')) res.end(JSON.stringify({audioContent: wav.toString('base64')}));
    else { res.statusCode = 404; res.end('{}'); }
  });
});
await new Promise(r => fake.listen(42117, '127.0.0.1', r));
const base = 'http://127.0.0.1:42117';
const started = spawnSync(path.join(NIGHT, 'serve.sh'), ['start', '--fresh'], {env: {...process.env, REHEARSE_TTS_BASE_SARVAM: base, REHEARSE_TTS_BASE_GOOGLE: base, REHEARSE_TTS_BASE_AZURE: base}, encoding: 'utf8'});
if (started.status !== 0) { console.log(started.stdout + started.stderr); process.exit(1); }

const port = 9500 + Math.floor(Math.random() * 400);
const chrome = spawn('google-chrome', ['--headless=new', '--remote-debugging-port=' + port, '--user-data-dir=' + path.join(NIGHT, 'scratch/chrome-f24'),
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--autoplay-policy=no-user-gesture-required', 'about:blank'], {stdio: 'ignore'});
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
    if (msg.method === 'Fetch.requestPaused') { problems.push('real /api/chat call'); send('Fetch.fulfillRequest', {requestId: p.requestId, responseCode: 400, body: Buffer.from('{"code":"no_key","message":"blocked"}').toString('base64')}); }
    if (msg.method === 'Runtime.exceptionThrown') problems.push('exception: ' + (p.exceptionDetails.exception?.description || p.exceptionDetails.text));
  };
  const ev = async expr => { const r = await send('Runtime.evaluate', {expression: expr, awaitPromise: true, returnByValue: true}); if (r.exceptionDetails) throw new Error(expr + ' -> ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text)); return r.result.value; };
  const waitFor = async (expr, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ev(expr)) return true; await sleep(100); } return false; };
  const click = sel => ev(`document.querySelector(${JSON.stringify(sel)}).click(), true`);
  const shot = async name => fs.writeFileSync(path.join(OUT, name), Buffer.from((await send('Page.captureScreenshot', {format: 'png'})).data, 'base64'));
  const setVal = (sel, v, type = 'input') => ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.value = ${JSON.stringify(v)}; e.dispatchEvent(new Event(${JSON.stringify(type)}, {bubbles: true})); return true; })()`);
  await send('Page.enable'); await send('Runtime.enable');
  await send('Fetch.enable', {patterns: [{urlPattern: '*/api/chat*', requestStage: 'Request'}]});
  await send('Emulation.setDeviceMetricsOverride', {width: 1280, height: 900, deviceScaleFactor: 1, mobile: false});
  await send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-motion', value: 'reduce'}]});
  await send('Page.navigate', {url: URL_ + '#/settings/voice'});
  await waitFor(`!!document.querySelector('[data-part-root]') || !!document.querySelector('[data-act=take-over]')`);
  if (await ev(`!!document.querySelector('[data-act=take-over]')`)) await click('[data-act=take-over]');
  await waitFor(`!!document.querySelector('[data-part-root]')`);
  await sleep(300);
  // speech synthesis fake: lines of the browser voice are written down and end by themselves
  await ev(`(() => { window.__browser = []; speechSynthesis.speak = u => { __browser.push(u.text); setTimeout(() => u.onend && u.onend(), 30); }; return true; })()`);

  const T = await (await fetch(URL_)).text().then(t => t.match(/name="mi-token" content="([^"]+)"/)[1]);
  const cfgNow = () => fetch(URL_ + 'api/tts/config', {headers: {'X-MI-Token': T}}).then(r => r.json());
  const rowsNow = `[...document.querySelectorAll('.vlist [data-row]')].map(x => x.dataset.row).join()`;
  const statOf = id => `(document.querySelector('[data-row=${id}] .stat') || {}).textContent || ''`;
  check('one list: browser voice first, the services need a key, Deepgram last (VOICE-08, VOICE-13)', await ev(`${rowsNow} === 'browser,google,azure,sarvam,deepgram' && /Needs a key/.test(${statOf('google')})`));
  const toneOf = id => ev(`[...document.querySelector('[data-row=${id}] .stat').classList].filter(c => c !== 'stat').join()`);
  check('status kinds look different: Needs a key is a dashed "to do"', await toneOf('google') === 'todo' && await toneOf('browser') === 'ok');
  check('the browser voice line counts English and Hindi voices (Hindi reads English with an Indian accent)', await ev(`/3 English and 1 Hindi voices in this browser/.test(document.querySelector('[data-row=browser]').innerText)`), await ev(`document.querySelector('[data-row=browser]').innerText`));
  check('Automatic speaks with the Hindi voice, not a British one', await ev(`/Google हिन्दी/.test(document.querySelector('[data-now]').textContent)`), await ev(`document.querySelector('[data-now]').textContent`));
  await click('[data-act=vtoggle][data-id=browser]'); await sleep(200);
  check('Open shows every voice the browser gives', await ev(`/This browser gives 19 voices in all: 3 English, 1 Hindi, 15 in other languages/.test(document.querySelector('[data-vcount]').textContent)`) && await ev(`[...document.querySelectorAll('[data-f=bvoice] option')].some(o => /Hindi voice, Indian accent/.test(o.textContent))`));
  await shot('browser-row-light.png');
  await click('[data-act=vtoggle][data-id=browser]'); await sleep(200);

  // Google: key, then it moves above the browser voice and is checked by itself
  await click('[data-act=vtoggle][data-id=google]'); await sleep(200);
  await click('[data-act=svc-save][data-id=google]');
  check('missing key is said', await waitFor(`document.body.innerText.includes('Paste the key first')`));
  await setVal('[data-f=key][data-id=google]', 'GOOGLE-KEY-OK');
  await click('[data-act=svc-save][data-id=google]');
  check('saved, moved above the browser voice and checked: Ready', await waitFor(`${rowsNow}.startsWith('google,browser') && /^Ready/.test(${statOf('google')})`, 10000), await ev(statOf('google')));
  check('Ready is a green tick', await toneOf('google') === 'ok');
  check('the check says the key works', await ev(`/The key works/.test(document.querySelector('[data-row=google] .chk').textContent)`));
  check('voices loaded from Google, Gemini-TTS left out', await waitFor(`document.querySelectorAll('[data-f=svoice][data-id=google] option').length === 6 && !document.querySelector('[data-f=svoice] option[value=Kore]')`));
  check('Speaking now names Google and its voice', await waitFor(`/^Google · Neural2-A · female/.test(document.querySelector('[data-now]').textContent)`), await ev(`document.querySelector('[data-now]').textContent`));
  const c1 = await cfgNow();
  check('config: Google first, no key in it', c1.selected === 'google' && c1.order[0] === 'google' && !JSON.stringify(c1).includes('GOOGLE-KEY-OK'));
  check('the page never shows the key', await ev(`!document.documentElement.innerHTML.includes('GOOGLE-KEY-OK')`));
  await setVal('[data-f=svoice][data-id=google]', 'en-IN-Neural2-B', 'change');
  check('another Google voice is saved', await waitFor(`/Google voice saved/.test(document.body.innerText)`) && (await cfgNow()).services.find(x => x.id === 'google').voice === 'en-IN-Neural2-B');
  await shot('service-light.png');

  // Hear the voice: audio from Google, not the browser
  let before = seen.length;
  await click('[data-act=hear]');
  check('hear: Google was asked with the key', await (async () => { await sleep(600); const r = seen.slice(before).find(x => x.path.startsWith('/v1/text:synthesize')); return !!r && r.headers['x-goog-api-key'] === 'GOOGLE-KEY-OK' && /proud/.test(r.body); })());
  check('hear: plays and ends without the browser voice', await waitFor(`!Rehearse.Voice.speaking`, 6000) && await ev(`__browser.length === 0 && !Rehearse.Voice.fellBack`));
  check('the month count shows under the row', await waitFor(`/Google this month: [1-9].* of 1 million free characters/.test(document.querySelector('[data-row=google]').innerText)`));
  before = seen.length;
  await click('[data-act=hear-one][data-id=google]');
  check('Hear this voice asks only Google', await (async () => { await sleep(600); const r = seen.slice(before).find(x => x.path.startsWith('/v1/text:synthesize')); return !!r && JSON.parse(r.body).voice.name === 'en-IN-Neural2-B'; })());
  await waitFor(`!Rehearse.Voice.speaking`, 6000);

  // 75% used (VOICE-07): the count is made bigger in the page only
  await ev(`(() => { const A = Rehearse.api, big = r => { if (r && r.services) r.services.forEach(x => { if (x.usage && x.usage.free) x.usage.chars = Math.round(x.usage.free * 0.8); }); return r; };
    window.__unbig = []; for (const k of ['get', 'find']) { const f = A[k]; __unbig.push([k, f]); A[k] = (u, o) => f.call(A, u, o).then(r => String(u).startsWith('/api/tts/config') ? big(r) : r); } return true; })()`);
  await click('[data-act=hear]');
  check('75%: the count turns yellow with the warning', await waitFor(`!!document.querySelector('.vuse.warn .vwarn')`, 6000));
  await ev(`Rehearse.Voice.refreshUsage().then(() => true)`);
  check('75%: the interview knows it', await ev(`Rehearse.Voice.serviceWarn === true`));
  await shot('service-warn-light.png');
  await ev(`(__unbig.forEach(([k, f]) => { Rehearse.api[k] = f; }), true)`);
  await waitFor(`!Rehearse.Voice.speaking`, 6000);

  // Google fails: the browser voice takes over
  googleDown = true;
  await click('[data-act=hear]');
  check('fall back: browser voice speaks the line', await waitFor(`__browser.length >= 1 && !Rehearse.Voice.speaking`, 6000) && await ev(`Rehearse.Voice.fellBack`));
  check('fall back: the note says so', await waitFor(`/did not answer, so (this was|the browser voice is used)/.test(document.body.innerText)`));
  googleDown = false;

  // Azure needs a region
  await click('[data-act=vtoggle][data-id=azure]'); await sleep(200);
  await setVal('[data-f=key][data-id=azure]', 'AZURE-KEY');
  await click('[data-act=svc-save][data-id=azure]');
  check('azure without region is refused', await waitFor(`document.body.innerText.includes('Azure needs a region')`));

  // Sarvam: saved and checked, then moved to the top
  await click('[data-act=vtoggle][data-id=sarvam]'); await sleep(200);
  await setVal('[data-f=key][data-id=sarvam]', 'SARVAM-SECRET-123');
  await click('[data-act=svc-save][data-id=sarvam]');
  check('Sarvam saved and Ready, above the browser voice', await waitFor(`${rowsNow} === 'google,sarvam,browser,azure,deepgram' && /^Ready/.test(${statOf('sarvam')})`, 10000), await ev(rowsNow));
  check('Sarvam shows its one-time ₹100 credit, what is left and a link to the exact balance', await ev(`(() => { const r = document.querySelector('[data-row=sarvam]'); return /of about 33,333 characters \\(₹100 free credit, one time\\)/.test(r.innerText) && /about [\\d,]+ left/.test(r.innerText) && /more 20-minute interviews/.test(r.innerText) && !!r.querySelector('a[href*="sarvam"]') && !!r.querySelector('.vbar'); })()`), await ev(`document.querySelector('[data-row=sarvam]').innerText`));
  await ev(`document.querySelector('[data-row=sarvam]').scrollIntoView({block: 'center'}), true`); await sleep(300);
  await send('Page.captureScreenshot', {format: 'png'}).then(x => fs.writeFileSync(path.join(OUT, 'sarvam-credit-light.png'), Buffer.from(x.data, 'base64')));
  await click('[data-act=vup][data-id=sarvam]');
  check('moved up: Sarvam speaks first', await waitFor(`${rowsNow}.startsWith('sarvam,google')`) && (await cfgNow()).selected === 'sarvam');
  // the browser voice to the top: no service is used
  await click('[data-act=vup][data-id=browser]'); await sleep(400);
  await click('[data-act=vup][data-id=browser]');
  check('browser voice first: no service speaks', await waitFor(`${rowsNow}.startsWith('browser')`) && (await cfgNow()).selected === null && await waitFor(`/^Browser voice/.test(document.querySelector('[data-now]').textContent) && Rehearse.Voice.service === null`));
  check('services below it say they are not used', await ev(`/below the browser voice/.test(document.querySelector('[data-row=sarvam]').innerText)`));

  // a wrong key: "Key does not work"
  await click('[data-act=svc-replace][data-id=google]'); await sleep(100);
  await setVal('[data-f=key][data-id=google]', 'WRONG-KEY');
  await click('[data-act=svc-save][data-id=google]');
  check('a wrong key: Key does not work', await waitFor(`/Key does not work/.test(${statOf('google')})`, 10000), await ev(statOf('google')));
  check('Key does not work is red', await toneOf('google') === 'bad');

  check('the wrong key message points to Settings › Voice', await ev(`/Settings › Voice/.test(document.querySelector('[data-row=google] .chk').textContent)`));
  await ev(`([...document.querySelectorAll('[data-act=vtoggle][aria-expanded=true]')].forEach(b => b.click()), true)`); await sleep(300);
  await ev(`(document.querySelector('.vlist').scrollIntoView({block: 'start'}), true)`); await sleep(100);
  await shot('list-light.png');
  // dark theme shot
  await ev(`document.querySelector('#themebtn').click(), true`); await sleep(600);
  await shot('service-dark.png');
  const overflow = await ev(`document.documentElement.scrollWidth > document.documentElement.clientWidth`);
  check('no sideways scroll', !overflow);
  const usage = await fetch(URL_ + 'api/ai/usage', {headers: {'X-MI-Token': T}}).then(r => r.text());
  check('no AI was used', JSON.parse(usage).providers.every(p => !p.requests));
  check('no script errors', problems.length === 0, problems.join(' | '));
} finally {
  try { ws && ws.close(); } catch (e) { /* closed */ }
  chrome.kill();
  fake.close();
  spawnSync(path.join(NIGHT, 'serve.sh'), ['stop']);
}
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
