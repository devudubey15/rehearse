// Browser flow of Settings › Voice, Data folder, System check (F13). Needs the night test server with a seed
// (`serve.sh start --fresh` + seed.mjs). Usage: node tests/settings-parts-flow.mjs <out-dir>
// Fake mic (Chrome's fake device), fake speech, stubbed clipboard and "Open folder" (never opens a file manager).
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const OUT = process.argv[2] || path.join(os.homedir(), 'rehearse-front-night/scratch/f13');
const URL_ = 'http://127.0.0.1:42017/';
fs.mkdirSync(OUT, {recursive: true});
const sleep = ms => new Promise(r => setTimeout(r, ms));
const port = 9500 + Math.floor(Math.random() * 400);
const chrome = spawn('google-chrome', ['--headless=new', '--mute-audio', '--remote-debugging-port=' + port, '--user-data-dir=' + path.join(os.homedir(), 'rehearse-front-night/scratch/chrome-f13'),
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', 'about:blank'], {stdio: 'ignore'});
let ws, seq = 0, fails = 0, total = 0;
const pending = new Map(), problems = [];
const check = (name, ok, extra = '') => { total++; if (!ok) { fails++; console.log('FAIL ' + name + ' ' + extra); } else console.log('ok   ' + name); };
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
  const go = async hash => {
    await send('Page.navigate', {url: 'about:blank'}); await sleep(80);
    await send('Page.navigate', {url: URL_ + hash}); await sleep(300);
    await waitFor(`!!document.querySelector('[data-part-root]') || !!document.querySelector('[data-act=take-over]')`);
    if (await ev(`!!document.querySelector('[data-act=take-over]')`)) await ev(`document.querySelector('[data-act=take-over]').click(), true`);
    await waitFor(`!!document.querySelector('[data-part-root]')`);
    await sleep(200);
  };
  const click = sel => ev(`document.querySelector(${JSON.stringify(sel)}).click(), true`);
  await send('Page.enable'); await send('Runtime.enable');
  await send('Fetch.enable', {patterns: [{urlPattern: '*/api/chat*', requestStage: 'Request'}]});
  await send('Emulation.setDeviceMetricsOverride', {width: 1280, height: 900, deviceScaleFactor: 1, mobile: false});
  await send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-motion', value: 'reduce'}]});

  // ---- Voice ----
  await go('#/settings/voice');
  // fake speech so nothing is played
  await ev(`(() => { window.__said = []; Rehearse.Voice.speak = (t, o) => { window.__said.push([t, o.rate, o.voice]); setTimeout(() => o.onEnd && o.onEnd(), 50); return true; }; return true; })()`);
  check('voice: title and sections', await ev(`document.querySelector('#v-h').textContent === 'Voice' && !!document.querySelector('#iv-h') && !!document.querySelector('#mic-h')`));
  check('voice: like Settings › AI, Your voices has the browser voice, ready; the services are chips in Add a voice service (VOICE-08)', await ev(`(() => { const r = [...document.querySelectorAll('.vlist [data-row]')]; return r.map(x => x.dataset.row).join() === 'browser' && /Ready/.test(r[0].querySelector('.stat').textContent) && [...document.querySelectorAll('[data-vadd] [data-act=vadd]')].map(x => x.dataset.id).join() === 'local,google,azure,cartesia,elevenlabs,gemini,sarvam,deepgram,speechmatics,gnani,smallest,vartaloop'; })()`));
  await click('[data-act=vadd][data-id=google]'); await sleep(400);
  check('voice: Speaking now names the browser voice', await ev(`/Browser voice/.test(document.querySelector('[data-now]').textContent)`));
  check('voice: no yellow boxes (VOICE-08)', await ev(`!document.querySelector('#iv-h').closest('.scard').parentElement.querySelector('.note-hl')`));
  check('voice: Open shows the steps Key, Voice, Hear it with the billing note', await ev(`(() => { const t = document.querySelector('[data-row=google] .vdet').innerText; return ['Key', 'Voice', 'Hear it'].every(w => t.includes(w)) && /billing account/.test(t); })()`));
  await click('[data-act=vtoggle][data-id=google]'); await sleep(200);
  check('voice: the mic line says where the voice goes now (PRIV-05)', await ev(`/Now: Google's online service/.test(document.querySelector('#mic-h').closest('.scard').innerText)`));
  await click('[data-act=priv-open]'); await sleep(150);
  check('voice: About privacy opens', await ev(`/Typing keeps your answers on local system/.test(document.querySelector('.vpriv')?.innerText || '')`));
  // rate saved
  await ev(`(() => { const r = document.querySelector('[data-f=rate]'); r.value = '1.2'; r.dispatchEvent(new Event('input', {bubbles: true})); return true; })()`);
  check('voice: pace text updates', await ev(`document.querySelector('[data-pace]').textContent === '1.2×'`));
  await sleep(700);
  const T = await (await fetch(URL_)).text().then(t => t.match(/name="mi-token" content="([^"]+)"/)[1]);
  const saved = async () => ev(`Rehearse.api.get('/api/settings')`);
  check('voice: rate saved with PUT /api/settings', (await saved()).rate === 1.2);
  // Hear the voice uses the pace
  await click('[data-act=hear]'); await sleep(100);
  check('voice: Hear the voice speaks the sample at the pace', await ev(`__said.length === 1 && __said[0][1] === 1.2 && /proud/.test(__said[0][0])`));
  // switch off
  await click('[data-act=speaks]'); await sleep(700);
  check('voice: switch off is saved and greys the card', (await saved()).voiceOn === false && await ev(`!!document.querySelector('.off-body') && document.querySelector('[data-act=hear]').disabled`));
  await click('[data-act=speaks]'); await sleep(700);
  check('voice: switch on again', (await saved()).voiceOn === true);
  // Prepare settings other than voice untouched
  check('voice: other settings kept', (await saved()).type != null);
  check('voice: the on-device mic switch is off by default (PRIV-05)', await ev(`document.querySelector('[data-act=ondevice]').getAttribute('aria-checked') === 'false' && /Google/.test(document.querySelector('.scard:last-of-type').textContent)`) && (await saved()).micOnDevice !== true);
  await ev(`(document.querySelector('[data-act=ondevice]').click(), true)`); await sleep(700);
  check('voice: switching it on is saved', (await saved()).micOnDevice === true && await ev(`document.querySelector('[data-act=ondevice]').getAttribute('aria-checked') === 'true'`));
  // Chrome without its en-IN speech pack (this headless Chrome too) uses the online service, and the line says why
  check('voice: the mic line follows the switch, no contradiction', await ev(`(async () => { const t = document.querySelector('#mic-h').closest('.scard').innerText;
    const st = await Rehearse.Voice.mic.localState();
    return st === 'available' || st === 'unknown' ? /Now: the local system turns your voice into text/.test(t) && !/Google's online service turns/.test(t)
      : /has not downloaded its speech pack/.test(t) && !/Now: your local system turns/.test(t); })()`));
  await ev(`(document.querySelector('[data-act=ondevice]').click(), true)`); await sleep(700);
  check('voice: and off again', (await saved()).micOnDevice === false);
  // mic test (VOICE-09) with Chrome's fake device (it plays a beep, so sound is heard) and a fake recognition
  await ev(`(() => { const V = Rehearse.Voice; window.__realMic = V.mic; window.__rec = {writes: true, starts: []};
    V.mic = {supported: true, canOnDevice: true, on: false, subscribe() { return () => {}; },
      start(h, o) { __rec.starts.push(o); this.on = true; if (__rec.writes) { setTimeout(() => h.onHeard('', 'I worked on'), 400); setTimeout(() => h.onHeard('I worked on a Java project', ''), 900); } return true; },
      stop() { this.on = false; }};
    return true; })()`);
  await click('[data-act=mic]');
  check('mic: asks for the sentence while listening', await waitFor(`/Say: "I worked on a Java project\\."/.test(document.querySelector('.mic-box')?.textContent || '')`, 4000));
  check('mic: the bar moves while the test runs', await waitFor(`parseInt(document.querySelector('.mic-box .bar>span')?.style.width || '0') > 0`, 4000));
  check('mic: the written words show', await waitFor(`(document.querySelector('[data-mic-heard]')?.textContent || '').includes('I worked on a Java project')`, 4000));
  check('mic: heard and written, with the online setting', await waitFor(`/The mic works and writes your words/.test(document.querySelector('.mic-box')?.textContent || '')`, 8000) && await ev(`__rec.starts[0].onDevice === false && !Rehearse.Voice.mic.on`));
  await ev(`(document.querySelector('#mic-h').scrollIntoView({block: 'start'}), true)`); await sleep(100);
  await send('Page.captureScreenshot', {format: 'png'}).then(s => fs.writeFileSync(path.join(OUT, 'flow-voice.png'), Buffer.from(s.data, 'base64')));
  // on local system, nothing written: the test says so and offers online recognition
  await ev(`(document.querySelector('[data-act=ondevice]').click(), true)`); await sleep(700);
  await ev(`(__rec.writes = false, true)`);
  await click('[data-act=mic]');
  check('mic: on-device writes nothing in 5 s, the test says so', await waitFor(`/nothing was written.*language pack/.test(document.querySelector('.mic-box')?.textContent || '')`, 12000) && await ev(`__rec.starts[1].onDevice === true`));
  await ev(`(document.querySelector('#mic-h').scrollIntoView({block: 'start'}), true)`); await sleep(100);
  await send('Page.captureScreenshot', {format: 'png'}).then(s => fs.writeFileSync(path.join(OUT, 'flow-voice-nowords.png'), Buffer.from(s.data, 'base64')));
  await ev(`(__rec.writes = true, true)`);
  await click('[data-act=mic-online]'); await sleep(800);
  check('mic: "Use online recognition" turns the switch off and tests again', (await saved()).micOnDevice === false && await ev(`__rec.starts.length === 3 && __rec.starts[2].onDevice === false`));
  check('mic: and now it writes', await waitFor(`/writes your words/.test(document.querySelector('.mic-box')?.textContent || '')`, 8000));
  await ev(`(Rehearse.Voice.mic = __realMic, true)`);
  // a blocked mic
  await ev(`navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('no', 'NotAllowedError')), true`);
  await click('[data-act=mic]');
  check('mic: blocked text', await waitFor(`/cannot be used here/.test(document.querySelector('.mic-box')?.textContent || '')`));

  // ---- Data ----
  await go('#/settings/data');
  check('data: path shown', await ev(`document.querySelector('[data-path]').textContent.includes('/data')`));
  check('data: counts', await ev(`[...document.querySelectorAll('.dstat b')].length >= 3`));
  await ev(`(() => { window.__clip = null; Object.defineProperty(navigator, 'clipboard', {value: {writeText: async t => { window.__clip = t; }}, configurable: true}); window.__open = 0; const p = Rehearse.api.post; Rehearse.api.post = (u, b) => u === '/api/data-folder/open' ? (window.__open++, window.__openBody = b, Promise.resolve(null)) : p(u, b); return true; })()`);
  await click('[data-act=copy]'); await sleep(200);
  check('data: Copy path copies the folder path', await ev(`__clip === document.querySelector('[data-path]').textContent`));
  check('data: copy toast', await ev(`document.querySelector('#toasts').textContent.includes('Path copied')`));
  await click('[data-act=open]'); await sleep(300);
  check('data: Open folder asks the server', await ev(`__open === 1 && document.body.innerText.includes('Opened in your file manager')`));
  check('data: kept-apart rows', await ev(`document.body.innerText.includes('~/.config/rehearse/config.json') && document.body.innerText.includes('server.log')`));
  check('data: each kept-apart row has Open folder and Copy path', await ev(`[...document.querySelectorAll('section[aria-labelledby=o-h] .krow')].every(r => r.querySelector('[data-act=open][data-which]') && r.querySelector('[data-act=copy]'))`));
  await click('section[aria-labelledby=o-h] [data-act=open][data-which=config]'); await sleep(300);
  check('data: a row\'s Open folder asks for its own folder', await ev(`__open === 2 && __openBody && __openBody.which === 'config'`), await ev(`JSON.stringify(window.__openBody)`));
  await click('section[aria-labelledby=o-h] [data-act=copy]'); await sleep(200);
  check('data: a row\'s Copy path copies the full path', await ev(`/^\\/.*\\/\\.config\\/rehearse\\/config\\.json$/.test(__clip)`), await ev('__clip'));

  // ---- System ----
  await go('#/settings/system');
  check('system: six rows (speech since Release 2), each with a status pill like Settings › AI', await ev(`document.querySelectorAll('.crow').length === 6 && [...document.querySelectorAll('.crow')].every(r => r.querySelector('.stat'))`));
  check('system: Chrome and Java ready', await ev(`[...document.querySelectorAll('.crow')].slice(0, 2).every(r => r.querySelector('.stat.ok'))`));
  check('system: a red row has "How to fix" with three steps, a green one has none', await ev(`[...document.querySelectorAll('.crow')].every(r => !r.querySelector('.fixbox') || (r.querySelector('.stat.bad') && r.querySelectorAll('.fix-steps li').length === 3))`));
  await ev(`(() => { window.__clip = null; Object.defineProperty(navigator, 'clipboard', {value: {writeText: async t => { window.__clip = t; }}, configurable: true}); return true; })()`);
  const hasCmd = await ev(`!!document.querySelector('.crow code')`);
  if (hasCmd) { await click('.crow [data-act=copy]'); await sleep(200); check('system: Copy puts the command on the clipboard', await ev(`__clip === document.querySelector('.crow code').textContent`)); }
  else console.log('note no install command shown on local system');
  await click('[data-act=recheck]');
  check('system: Check again shows "Looking at the local system…"', await ev(`document.body.innerText.includes('Looking at the local system')`));
    check('system: and comes back', await waitFor(`!document.body.innerText.includes('Looking at the local system') && document.querySelectorAll('.crow').length === 6`));
  await send('Page.captureScreenshot', {format: 'png'}).then(s => fs.writeFileSync(path.join(OUT, 'flow-system.png'), Buffer.from(s.data, 'base64')));

  // ---- the part list ----
  check('frame: AI link goes back to the AI list', await ev(`document.querySelector('.snav a').getAttribute('href') === '#/settings/ai'`));
  const usage = await fetch(URL_ + 'api/ai/usage', {headers: {'X-MI-Token': T}}).then(r => r.json());
  check('no AI was used', (usage.providers || []).every(p => !p.requests));
  check('no script errors', problems.length === 0, problems.join(' | '));
} catch (e) {
  fails++; console.log('RUN FAILED: ' + e.message);
} finally {
  try { ws?.close(); } catch (e) { /* closed */ }
  chrome.kill();
}
console.log(`${total - fails}/${total} checks passed`);
process.exit(fails ? 1 : 0);
