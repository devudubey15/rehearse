// Browser flow for Settings › Appearance (APP-18): the theme cards, choosing a theme, light and dark, and the choice kept
// over a reload; then Home in every theme, light and dark (screenshots). Needs a seeded scratch server (serve.sh, seed.mjs).
import {spawn} from 'node:child_process';
import fs from 'node:fs';
const OUT = process.argv[2], BASE = 'http://127.0.0.1:42017/';
const PORT = 9351;
fs.mkdirSync(OUT, {recursive: true});
const chrome = spawn('google-chrome', ['--headless=new', '--mute-audio', '--no-sandbox', `--remote-debugging-port=${PORT}`,
  '--user-data-dir=/home/devu/rehearse-front-night/scratch/chrome-appearance', '--no-first-run', 'about:blank'], {stdio: 'ignore'});
const sleep = ms => new Promise(r => setTimeout(r, ms));
let tabs; for (let i = 0; i < 40; i++) { try { tabs = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); break; } catch { await sleep(250); } }
const tab = tabs.find(t => t.type === 'page');
const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const pending = new Map(); const errors = [];
ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } else if (d.method === 'Runtime.exceptionThrown') errors.push(JSON.stringify(d.params.exceptionDetails).slice(0, 300)); };
const send = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({id: i, method, params})); });
const ev = async expr => { const r = await send('Runtime.evaluate', {expression: expr, awaitPromise: true, returnByValue: true}); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 300)); return r.result.result.value; };
const until = async (expr, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(120); } throw new Error('timeout: ' + expr); };
const shot = async name => { const r = await send('Page.captureScreenshot', {format: 'png', captureBeyondViewport: true}); fs.writeFileSync(`${OUT}/${name}.png`, Buffer.from(r.result.data, 'base64')); };
let fails = 0; const check = (name, ok) => { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) fails++; };
const open = async hash => {
  await send('Page.navigate', {url: 'about:blank'}); await sleep(150);
  await send('Page.navigate', {url: BASE + hash}); await sleep(2200);
  if (await ev("!!document.querySelector('[data-act=take-over]')").catch(() => false)) await ev("document.querySelector('[data-act=take-over]').click()");
};
const cls = () => ev('document.documentElement.className');
try {
  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', {width: 1280, height: 900, deviceScaleFactor: 1, mobile: false});
  await open('#/home');
  await ev("localStorage.setItem('rehearse-theme','light'); localStorage.removeItem('rehearse-look'); true");
  await open('#/settings/appearance');
  await until("document.querySelectorAll('.ap-card').length > 0");
  check('seven theme cards', await ev("document.querySelectorAll('.ap-card').length") === 7);
  check('Colourful cards is chosen by default', (await ev("document.querySelector('.ap-card[aria-checked=true]').dataset.look")) === 'colourful');
  check('the default has no theme class', !/\btm-/.test(await cls()));
  check('Settings lists Appearance', /Appearance/.test(await ev("document.querySelector('.snav').textContent")));
  await shot('picker-light');
  await ev("document.querySelector('[data-look=sky]').click()"); await sleep(200);
  check('Sky: the page gets tm-sky', /\btm-sky\b/.test(await cls()));
  check('Sky: the card is checked', (await ev("document.querySelector('.ap-card[aria-checked=true]').dataset.look")) === 'sky');
  check('Sky: the accent token changed', (await ev("getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()")) === '#8ccbff');
  check('Sky: saved', (await ev("localStorage.getItem('rehearse-look')")) === 'sky');
  await ev("document.querySelector('[data-act=mode][data-dark=\"1\"]').click()"); await sleep(900);
  check('Dark: the page is dark and keeps the theme', /\bth-dark\b/.test(await cls()) && /\btm-sky\b/.test(await cls()));
  check('Dark: the switch shows Dark', (await ev("document.querySelector('[data-act=mode][aria-pressed=true]').textContent")) === 'Dark');
  await shot('picker-dark-sky');
  await open('#/settings/appearance'); await until("document.querySelectorAll('.ap-card').length > 0");
  check('after a reload the theme and dark stay', /\btm-sky\b/.test(await cls()) && /\bth-dark\b/.test(await cls()));
  await ev("document.querySelector('[data-look=colourful]').click()"); await sleep(200);
  check('back to the default removes the class', !/\btm-/.test(await cls()));
  // Home in every theme, light and dark
  for (const look of ['colourful', 'plain', 'sky', 'mint', 'coral', 'paper', 'midnight']) {
    for (const mode of ['light', 'dark']) {
      await ev(`localStorage.setItem('rehearse-look','${look}'); localStorage.setItem('rehearse-theme','${mode}'); true`);
      await open('#/home'); await until("!!document.querySelector('#home-root')"); await sleep(1500);
      const c = await cls();
      check(`Home ${look} ${mode}`, (look === 'colourful' ? !/\btm-/.test(c) : c.includes('tm-' + look)) && (mode === 'dark') === /\bth-dark\b/.test(c));
      await shot(`home-${look}-${mode}`);
    }
  }
  await ev("localStorage.setItem('rehearse-look','colourful'); localStorage.setItem('rehearse-theme','light'); true");
  console.log('script errors: ' + (errors.length ? errors.join('\n') : 'none'));
  check('no script errors', errors.length === 0);
} catch (e) { console.log('crash: ' + (e.stack || e)); fails++; }
console.log(fails ? fails + ' failed' : 'all ok');
ws.close(); chrome.kill();
process.exit(fails ? 1 : 0);
