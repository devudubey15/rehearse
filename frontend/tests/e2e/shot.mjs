// Headless Chrome screenshots of routes, in light and dark, at one or more sizes.
// Prints script/CSP errors and anything wider than the screen; exits 1 when there is a problem.
//   node frontend/tests/e2e/shot.mjs --out <dir> [--url http://127.0.0.1:42017/] [--routes home,prepare,reports/<id>]
//        [--themes light,dark] [--sizes 1280x800,1024x700] [--wait '<css selector>'] [--open '<css selector>'] [--full] [--motion]
// Files: <dir>/<route with _>-<theme>-<width>.png. Uses a scratch Chrome profile; never a visible window.
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const arg = (name, def) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : def; };
const flag = name => process.argv.includes('--' + name);
const URL_ = arg('url', 'http://127.0.0.1:42017/').replace(/\/?$/, '/');
const OUT = arg('out', path.join(os.homedir(), 'rehearse-front-night/scratch/shots'));
const ROUTES = arg('routes', 'home,prepare,interview,reports,settings/ai').split(',');
const THEMES = arg('themes', 'light,dark').split(',');
const SIZES = arg('sizes', '1280x800,1024x700').split(',').map(s => s.split('x').map(Number));
const WAIT = arg('wait', '#view .enter');
fs.mkdirSync(OUT, {recursive: true});

const sleep = ms => new Promise(r => setTimeout(r, ms));
const port = 9500 + Math.floor(Math.random() * 400);
const profile = path.join(os.homedir(), 'rehearse-front-night/scratch/chrome-shot');
const chrome = spawn('google-chrome', ['--headless=new', '--mute-audio', '--remote-debugging-port=' + port, '--user-data-dir=' + profile, '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars', 'about:blank'], {stdio: 'ignore'});
const problems = [];
let ws, seq = 0, route = '';
const pending = new Map();

try {
  let wsUrl;
  for (let i = 0; i < 60 && !wsUrl; i++) {
    try { wsUrl = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t => t.type === 'page')?.webSocketDebuggerUrl; } catch (e) { /* not up yet */ }
    if (!wsUrl) await sleep(200);
  }
  if (!wsUrl) throw new Error('Chrome did not start');
  ws = new WebSocket(wsUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  const send = (method, params = {}) => new Promise((ok, no) => { const id = ++seq; pending.set(id, {ok, no}); ws.send(JSON.stringify({id, method, params})); });
  ws.onmessage = m => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) { const p = pending.get(msg.id); pending.delete(msg.id); msg.error ? p.no(new Error(msg.error.message)) : p.ok(msg.result); return; }
    const p = msg.params || {};
    // Never a real AI call from a screenshot (the scratch server may find the Claude Code CLI).
    if (msg.method === 'Fetch.requestPaused') {
      problems.push(`${route}: blocked a real /api/chat call`);
      send('Fetch.fulfillRequest', {requestId: p.requestId, responseCode: 400, responseHeaders: [{name: 'Content-Type', value: 'application/json'}], body: Buffer.from(JSON.stringify({code: 'no_key', message: 'Blocked by shot.mjs.'})).toString('base64')});
      return;
    }
    if (msg.method === 'Runtime.exceptionThrown') problems.push(`${route}: exception: ${p.exceptionDetails.exception?.description || p.exceptionDetails.text}`);
    if (msg.method === 'Runtime.consoleAPICalled' && (p.type === 'error' || p.type === 'warning')) problems.push(`${route}: console.${p.type}: ${p.args.map(a => a.value ?? a.description).join(' ')}`);
    const expected409 = msg.method === 'Log.entryAdded' && /api\/window/.test(p.entry.url || '') && /409/.test(p.entry.text);
    if (msg.method === 'Log.entryAdded' && !expected409 && (p.entry.level === 'error' || p.entry.level === 'warning')) problems.push(`${route}: log: ${p.entry.text} ${p.entry.url || ''}`);
  };
  const ev = async expr => { const r = await send('Runtime.evaluate', {expression: expr, awaitPromise: true, returnByValue: true}); if (r.exceptionDetails) throw new Error(expr + ' -> ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text)); return r.result.value; };
  const waitFor = async (expr, ms = 10000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ev(expr)) return true; await sleep(100); } return false; };

  await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable');
  await send('Fetch.enable', {patterns: [{urlPattern: '*/api/chat*', requestStage: 'Request'}]});
  const reduce = flag('motion') ? 'no-preference' : 'reduce';
  for (const theme of THEMES) {
    await send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-color-scheme', value: theme}, {name: 'prefers-reduced-motion', value: reduce}]});
    for (const [w, h] of SIZES) {
      await send('Emulation.setDeviceMetricsOverride', {width: w, height: h, deviceScaleFactor: 1, mobile: false});
      for (const r of ROUTES) {
        route = `${r} ${theme} ${w}`;
        await send('Page.navigate', {url: 'about:blank'}); await sleep(80);
        await ev('0').catch(() => {});
        await send('Page.navigate', {url: `${URL_}#/${r}`});
        await sleep(250);
        await ev(`localStorage.setItem('rehearse-theme', '${theme}'), true`);
        await send('Page.reload');
        // the seed script (or another window) may still hold the writer role: take it over like a user would
        await waitFor(`document.querySelector(${JSON.stringify(WAIT)}) !== null || document.querySelector('[data-act=take-over]') !== null`);
        if (await ev(`!!document.querySelector('[data-act=take-over]')`)) await ev(`document.querySelector('[data-act=take-over]').click(), true`);
        if (!await waitFor(`document.querySelector(${JSON.stringify(WAIT)}) !== null`)) { problems.push(`${route}: "${WAIT}" never appeared`); continue; }
        await sleep(400);
        // --open '<selector>': click that element like a user (to show an open dropdown or select list)
        if (arg('open', '')) {
          const box = await ev(`(() => { const e = document.querySelector(${JSON.stringify(arg('open', ''))}); if (!e) return null; e.scrollIntoView({block: 'center'}); const r = e.getBoundingClientRect(); return {x: r.left + r.width / 2, y: r.top + r.height / 2}; })()`);
          if (!box) problems.push(`${route}: --open "${arg('open', '')}" not found`);
          else {
            for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', {type, x: box.x, y: box.y, button: 'left', clickCount: 1});
            await sleep(400);
          }
        }
        const wide = await ev(`[document.scrollingElement].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => 'page scrolls sideways (' + e.scrollWidth + ' > ' + e.clientWidth + ')').concat([...document.querySelectorAll('body *')].filter(e => !e.closest('svg') && e.offsetParent !== null && e.getBoundingClientRect().right > innerWidth + 1).slice(0, 5).map(e => 'wider than the screen: ' + e.tagName + '.' + e.className))`);
        for (const x of wide) problems.push(`${route}: ${x}`);
        const params = {format: 'png'};
        if (flag('full')) {
          const total = await ev('document.documentElement.scrollHeight');
          params.captureBeyondViewport = true; params.clip = {x: 0, y: 0, width: w, height: Math.max(h, total), scale: 1};
        }
        const s = await send('Page.captureScreenshot', params);
        const file = path.join(OUT, `${r.replace(/\//g, '_')}-${theme}-${w}.png`);
        fs.writeFileSync(file, Buffer.from(s.data, 'base64'));
        console.log('shot ' + file);
      }
    }
  }
} catch (e) {
  problems.push('run failed: ' + e.message);
} finally {
  try { ws?.close(); } catch (e) { /* closed */ }
  chrome.kill();
}
if (problems.length) { console.log('PROBLEMS:\n' + [...new Set(problems)].join('\n')); process.exit(1); }
console.log('no script errors, no sideways scroll');
