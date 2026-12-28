// The real mic code (features/voice/voice.js) when "Recognise speech on this computer" is on but Chrome has not downloaded its
// speech pack (found on 2026-12-26): Chrome fires "language-not-supported" at once and never ends that recogniser.
// The mic must go online at once and write the words. Chrome's SpeechRecognition is faked in the page before it
// loads (no sound, no Google). Run against the night test server:
//   ~/rehearse-front-night/serve.sh start --fresh && node frontend/tests/e2e/mic-fallback-flow.mjs <out-dir>
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
const ui = args.indexOf('--url');
const URL_ = (ui >= 0 ? args.splice(ui, 2)[1] : 'http://127.0.0.1:42017/').replace(/\/?$/, '/');
const [OUT] = args;
if (!OUT) { console.error('usage: node mic-fallback-flow.mjs <out-dir> [--url …]'); process.exit(2); }
fs.mkdirSync(OUT, {recursive: true});
const sleep = ms => new Promise(r => setTimeout(r, ms));
const problems = [], checks = [];
const ok = (cond, what, extra) => { checks.push((cond ? 'ok   ' : 'FAIL ') + what + (cond || extra === undefined ? '' : ' → ' + JSON.stringify(extra))); if (!cond) problems.push('check failed: ' + what); };

// Like Chrome 158 without the en-IN pack: processLocally → error at once, no onend; online → starts and hears.
const FAKE_REC = `(() => {
  const made = window.__recs = [];
  class FakeRec {
    constructor() { made.push(this); }
    start() {
      this.started = true;
      if (this.processLocally) { setTimeout(() => this.onerror && this.onerror({error: 'language-not-supported'}), 1); return; }
      setTimeout(() => this.onstart && this.onstart(), 5);
    }
    stop() { this.stopped = true; setTimeout(() => this.onend && this.onend(), 5); }
    abort() { this.aborted = true; }
    say(text) { const r = [{0: {transcript: text, confidence: 0.95}, isFinal: true, length: 1}]; r.item = i => r[i]; this.onresult && this.onresult({results: r, resultIndex: 0}); }
    static available() { return Promise.resolve('downloadable'); }
  }
  FakeRec.prototype.processLocally = false;   // Chrome has it on the prototype: the Settings switch shows
  window.webkitSpeechRecognition = FakeRec;
  window.SpeechRecognition = FakeRec;
})();`;

const port = 9600 + Math.floor(Math.random() * 300);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'mic-fallback-'));
const chrome = spawn('google-chrome', ['--headless=new', '--mute-audio', '--remote-debugging-port=' + port, '--user-data-dir=' + profile, '--no-first-run',
  '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars', '--window-size=1280,900', 'about:blank'], {stdio: 'ignore'});
let ws, seq = 0;
const pending = new Map();
try {
  for (let i = 0; i < 50 && !ws; i++) {
    try { const t = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); const p = t.find(x => x.type === 'page'); if (p) ws = new WebSocket(p.webSocketDebuggerUrl); } catch (e) { /* not up yet */ }
    if (!ws) await sleep(200);
  }
  await new Promise(r => { ws.onopen = r; });
  ws.onmessage = m => { const d = JSON.parse(m.data); if (pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
  const send = (method, params = {}) => new Promise(r => { const id = ++seq; pending.set(id, r); ws.send(JSON.stringify({id, method, params})); });
  const ev = async expr => { const r = await send('Runtime.evaluate', {expression: expr, awaitPromise: true, returnByValue: true}); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400)); return r.result.result.value; };
  const waitFor = async (expr, ms = 5000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr)) return true; await sleep(100); } return false; };

  await send('Page.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', {source: FAKE_REC});
  await send('Page.navigate', {url: URL_ + '#/settings/voice'});
  ok(await waitFor(`!!(window.Rehearse && Rehearse.Voice)`, 10000), 'the page loaded');

  // 1. On this computer, without the pack: online at once, the words come, the mic stays on, the user is told once
  await ev(`(() => { window.__heard = []; window.__fell = 0; window.__err = [];
    return Rehearse.Voice.mic.start({onHeard: f => __heard.push(f), onFallback: () => __fell++, onError: c => __err.push(c)}, {onDevice: true}); })()`);
  ok(await waitFor(`__recs.length === 2`, 2000), 'a second, online recogniser starts at once', await ev('__recs.length'));
  ok(await ev(`__recs[0].processLocally === true && __recs[0].aborted === true && __recs[1].processLocally === false`), 'the one on this computer is dropped');
  ok(await ev(`__fell === 1`), 'the user is told once that the mic went online');
  await ev(`__recs[1].say('I built a chat app in Java')`);
  ok(await ev(`__heard.join(' ').includes('I built a chat app in Java')`), 'the words reach the answer', await ev('__heard'));
  ok(await ev(`Rehearse.Voice.mic.on === true && __err.length === 0`), 'the mic stays on, no error', await ev('__err'));
  // a late event from the dropped recogniser changes nothing
  await ev(`__recs[0].onend && __recs[0].onend(); __recs[0].onerror && __recs[0].onerror({error: 'network'})`);
  ok(await ev(`Rehearse.Voice.mic.on === true && __err.length === 0`), 'a late event of the dropped recogniser is ignored');
  await ev(`Rehearse.Voice.mic.stop()`);
  ok(await waitFor(`Rehearse.Voice.mic.on === false`), 'the mic stops');

  // 2. Online from the start: one recogniser, no notice
  await ev(`(() => { __recs.length = 0; window.__fell = 0; return Rehearse.Voice.mic.start({onHeard: () => {}, onFallback: () => __fell++, onError: () => {}}, {onDevice: false}); })()`);
  await sleep(100);
  ok(await ev(`__recs.length === 1 && __recs[0].processLocally === false && __fell === 0`), 'online recognition needs no fallback');
  await ev(`Rehearse.Voice.mic.stop()`);

  // 3. Settings › Voice says the truth when the switch is on but the pack is missing
  await ev(`(async () => { const g = RehearseCore.normalizeSettings(await Rehearse.api.get('/api/settings')); g.micOnDevice = true; await Rehearse.api.put('/api/settings', g); return true; })()`);
  await send('Page.navigate', {url: 'about:blank'});
  await send('Page.navigate', {url: URL_ + '#/settings/voice'});
  ok(await waitFor(`[...document.querySelectorAll('.help')].some(e => /has not downloaded its speech pack/.test(e.textContent))`, 8000), 'Settings › Voice says the online service is used until Chrome has the pack');
  await sleep(900);
  await ev(`(() => { const x = [...document.querySelectorAll('.help')].find(e => /speech pack/.test(e.textContent)); if (x) x.scrollIntoView({block: 'center'}); return true; })()`);
  await sleep(300);
  ok(await ev(`document.querySelector('[data-act=ondevice]')?.getAttribute('aria-checked') === 'true'`), 'the switch shows, and it is on');
  await send('Emulation.setDeviceMetricsOverride', {width: 1280, height: 2600, deviceScaleFactor: 1, mobile: false});
  await sleep(500);
  const shot = await send('Page.captureScreenshot', {format: 'png'});
  fs.writeFileSync(path.join(OUT, 'settings-voice.png'), Buffer.from(shot.result.data, 'base64'));
} catch (e) {
  problems.push('crash: ' + (e && e.stack || e));
} finally {
  try { ws && ws.close(); } catch (e) { /* ignore */ }
  chrome.kill();
  try { fs.rmSync(profile, {recursive: true, force: true}); } catch (e) { /* ignore */ }
}
console.log(checks.join('\n'));
if (problems.length) { console.log('\nPROBLEMS:\n' + problems.join('\n')); process.exit(1); }
console.log(`\nall ${checks.length} checks passed`);
