// Drives the Prepare setup in headless Chrome against the night test server (F6). Not a node:test test.
// Needs `serve.sh start --fresh` and `node tests/seed.mjs` first. No AI is used.
//   node frontend/tests/e2e/prepare-flow.mjs <out-dir> [--url http://127.0.0.1:42017/]
import {spawn, execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
const ui = args.indexOf('--url');
const URL_ = (ui >= 0 ? args.splice(ui, 2)[1] : 'http://127.0.0.1:42017/').replace(/\/?$/, '/');
const OUT = args[0];
if (!OUT) { console.error('usage: node prepare-flow.mjs <out-dir> [--url …]'); process.exit(2); }
fs.mkdirSync(OUT, {recursive: true});
const sleep = ms => new Promise(r => setTimeout(r, ms));
const TOKEN = execFileSync(path.join(os.homedir(), 'rehearse-front-night/serve.sh'), ['token']).toString().trim();
const settings = async () => (await fetch(URL_ + 'api/settings', {headers: {'X-MI-Token': TOKEN}})).json();

const port = 9600 + Math.floor(Math.random() * 300);
const chrome = spawn('google-chrome', ['--headless=new', '--mute-audio', '--remote-debugging-port=' + port, '--user-data-dir=' + path.join(os.homedir(), 'rehearse-front-night/scratch/chrome-f6'),
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars', '--window-size=1280,900', 'about:blank'], {stdio: 'ignore'});
const problems = [], checks = [];
const ok = (c, what) => { checks.push((c ? 'ok   ' : 'FAIL ') + what); if (!c) problems.push('check failed: ' + what); };
let ws, seq = 0;
const pending = new Map();
try {
  let wsUrl;
  for (let i = 0; i < 60 && !wsUrl; i++) {
    try { wsUrl = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t => t.type === 'page')?.webSocketDebuggerUrl; } catch (e) { /* not up */ }
    if (!wsUrl) await sleep(200);
  }
  ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pending.set(id, {res, rej}); ws.send(JSON.stringify({id, method, params})); });
  ws.onmessage = m => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) { const p = pending.get(msg.id); pending.delete(msg.id); msg.error ? p.rej(new Error(msg.error.message)) : p.res(msg.result); return; }
    const p = msg.params || {};
    // No real AI, ever: the scratch server may find the Claude Code CLI, so /api/config says no AI is ready,
    // and any /api/chat is refused here and fails the run.
    if (msg.method === 'Fetch.requestPaused') {
      const chat = /\/api\/chat/.test(p.request.url);
      if (chat) problems.push('a real /api/chat call: ' + p.request.url);
      const body = chat ? {code: 'no_key', message: 'Blocked by the test.'} : {providers: [{id: 'gemini', account: 'gemini', name: 'Google Gemini', ready: false, notReady: 'no_key'}], chain: []};
      send('Fetch.fulfillRequest', {requestId: p.requestId, responseCode: chat ? 400 : 200, responseHeaders: [{name: 'Content-Type', value: 'application/json'}], body: Buffer.from(JSON.stringify(body)).toString('base64')});
      return;
    }
    if (msg.method === 'Runtime.exceptionThrown') problems.push('exception: ' + (p.exceptionDetails.exception?.description || p.exceptionDetails.text));
    if (msg.method === 'Runtime.consoleAPICalled' && p.type === 'error') problems.push('console.error: ' + p.args.map(a => a.value ?? a.description).join(' '));
  };
  await send('Runtime.enable'); await send('Page.enable');
  await send('Fetch.enable', {patterns: [{urlPattern: '*/api/config', requestStage: 'Request'}, {urlPattern: '*/api/chat*', requestStage: 'Request'}]});
  const ev = async expr => { const r = await send('Runtime.evaluate', {expression: expr, awaitPromise: true, returnByValue: true}); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'eval'); return r.result.value; };
  const click = sel => ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return false;e.click();return true})()`);
  const waitFor = async (expr, what, ms = 8000) => { for (let t = 0; t < ms; t += 100) { if (await ev(expr)) return true; await sleep(100); } ok(false, 'waited for ' + what); return false; };
  const shot = async name => fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from((await send('Page.captureScreenshot', {format: 'png', captureBeyondViewport: true})).data, 'base64'));
  const text = sel => ev(`(document.querySelector(${JSON.stringify(sel)})||{}).textContent||''`);
  const setVal = (sel, v) => ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});e.value=${JSON.stringify(v)};e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));})()`);

  await send('Page.navigate', {url: URL_ + '#/prepare'});
  await waitFor(`!!document.querySelector('[data-start] .btn')`, 'the Start button');
  const ucl = await ev(`[...document.querySelectorAll('button')].find(b=>/Use this window/.test(b.textContent))?.click()`);
  await sleep(300);

  // ---- Industry card
  ok((await text('[data-right] h2')) === 'Industry interview settings', 'Industry settings shown');
  ok(!(await ev(`!!document.querySelector('[data-ask],[data-opt^="ask:"]')`)), 'no Ask about in Industry');
  ok(await ev(`!!document.querySelector('#rs')`), 'the resume box is here');
  await click('[data-opt="round:hr"]');
  await sleep(100);
  ok(/Start HR interview/.test(await text('[data-start]')), 'Start says HR');
  await setVal('[data-text=role]', 'Backend Engineer');
  await click('[data-opt="len:custom"]'); await sleep(100);
  await setVal('[data-custom]', '75');
  await click('[data-opt="style:tough"]');
  await sleep(700);
  let s = await settings();
  ok(s.round === 'hr' && s.role === 'Backend Engineer' && s.mins === 75 && s.style === 'tough', 'saved: ' + JSON.stringify({r: s.round, role: s.role, m: s.mins, st: s.style}));
  // the role may not be empty
  await setVal('[data-text=role]', '');
  ok(/Write the role/.test(await text('[data-start]')), 'empty role blocks Start');
  await setVal('[data-text=role]', 'Backend Engineer');
  await shot('industry');

  // ---- From my notes
  await click('[data-mode=notes]');
  await waitFor(`document.querySelector('[data-right] h2')?.textContent==='Notes interview settings'`, 'notes settings');
  ok(await ev(`!!document.querySelector('[data-opt="ask:weak"]')`), 'Ask about is here');
  ok(!(await ev(`!!document.querySelector('[data-text=role]')`)), 'no role in From my notes');
  await waitFor(`!!document.querySelector('.note[data-id]')`, 'notes listed');
  ok(!(await ev(`!!document.querySelector('[data-opt^="len:"],[data-custom]')`)), 'no length list in From my notes (SETUP-05)');
  await waitFor(`Object.values(Rehearse.Notes.store.sizes).length && Object.values(Rehearse.Notes.store.sizes).every(z => z.chars)`, 'the section sizes');
  await sleep(300);
  const est = await text('[data-est]');
  ok(/^About [\d.]+ (minutes|hours) \(\d+ points\)$/.test(est), 'the estimate without a length: ' + est);
  // fewer chapters (NOTE-16), known after a reload too: the estimate counts only the ticked sections
  const nid = await ev(`Rehearse.api.get('/api/notes').then(r => r.notes.find(n => n.use && n.sections > 1).id)`);
  const secIds = await ev(`Rehearse.api.get('/api/notes/${nid}/sections').then(r => r.sections.filter(x => x.characters > 0).map(x => x.id))`);
  await ev(`Rehearse.api.patch('/api/notes/${nid}/sections', {use: {${JSON.stringify(secIds[0])}: false}}).then(() => true)`);
  await send('Page.reload'); await sleep(500);
  await waitFor(`!!document.querySelector('.note[data-id]') && !!document.querySelector('[data-est] .est')`, 'Prepare after a reload');
  await sleep(500);
  const est2 = await text('[data-est]'), pts = t => Number((t.match(/\((\d+) points/) || [])[1]);
  ok(pts(est2) < pts(est), 'a chapter that is not ticked is not counted, also after a reload: ' + est2);
  await ev(`Rehearse.api.patch('/api/notes/${nid}/sections', {use: {${JSON.stringify(secIds[0])}: true}}).then(() => true)`);
  for (const [w, h] of [[1280, 800], [1024, 700]]) for (const dark of [false, true]) {
    await send('Emulation.setDeviceMetricsOverride', {width: w, height: h, deviceScaleFactor: 1, mobile: false});
    await ev(`(document.documentElement.classList.toggle('th-dark', ${dark}), document.querySelector('[data-start]').scrollIntoView({block: 'end'}), true)`);
    await sleep(350);
    fs.writeFileSync(path.join(OUT, 'notes-' + (dark ? 'dark' : 'light') + '-' + w + '.png'), Buffer.from((await send('Page.captureScreenshot', {format: 'png'})).data, 'base64'));
    ok(await ev(`document.documentElement.scrollWidth <= window.innerWidth`), 'notes settings fit ' + w);
  }
  await send('Emulation.clearDeviceMetricsOverride'); await ev(`(document.documentElement.classList.remove('th-dark'), true)`);
  await click('[data-opt="ask:weak"]'); await sleep(100);
  ok(/Choose at least one weak topic/.test(await text('[data-start]')), 'weak with none blocks Start');
  await shot('notes-weak-empty');
  await click('[data-act=pick]');
  await waitFor(`!!document.querySelector('.win .frow')`, 'weak topics window');
  const rows = await ev(`document.querySelectorAll('.win .frow').length`);
  ok(rows > 0, 'window lists weak topics: ' + rows);
  await sleep(500);
  await shot('weak-window');
  await ev(`document.querySelectorAll('.win .frow input')[0].click()`);
  await sleep(100);
  ok(/Use 1 topic/.test(await text('.win [data-use]')), 'Use 1 topic');
  await click('.win [data-use]'); await sleep(400);
  ok((await ev(`document.querySelectorAll('.fchip').length`)) === 1, 'one chip');
  ok(/Start interview · 1 weak topic/.test(await text('[data-start]')), 'Start counts the weak topic: ' + await text('[data-start]'));
  await click('[data-opt="ask:both"]'); await sleep(100);
  ok(/weak topic \+ notes/.test(await text('[data-start]')), 'Both label');
  await shot('notes-both');
  await click('[data-rm="0"]'); await sleep(100);
  ok((await ev(`document.querySelectorAll('.fchip').length`)) === 0, 'chip removed');
  await click('[data-opt="ask:notes"]'); await sleep(700);
  s = await settings();
  ok(s.type === 'notes' && s.ask === 'notes' && s.mins === 75 && s.weak === null, 'saved notes settings');

  // ---- reload keeps the choices; Start goes to the interview
  await send('Page.navigate', {url: 'about:blank'});
  await send('Page.navigate', {url: URL_ + '#/prepare'});
  await waitFor(`!!document.querySelector('[data-start] .btn')`, 'Start after reload');
  ok((await text('[data-right] h2')) === 'Notes interview settings', 'the card is remembered after a reload');
  await waitFor(`!!document.querySelector('[data-act=start]')`, 'an active Start button');
  await click('[data-act=start]');
  await waitFor(`location.hash.startsWith('#/interview')`, 'the interview route');
  // The interview screen starts it and drops ?start=1 from the address (F7); with no AI set up it says so.
  await waitFor(`!!document.querySelector('.iv') || !!document.querySelector('[data-act=discard-start]')`, 'the interview screen');
  ok(await ev(`!!document.querySelector('.iv') && location.hash === '#/interview' && Rehearse.Live.L && Rehearse.Live.L.iv.settings.type === 'notes'`), 'Start opens the interview with the saved settings');
  ok(await ev(`(async () => { for (let i = 0; i < 50 && Rehearse.Live.L.phase !== 'failed'; i++) await new Promise(r => setTimeout(r, 100)); return Rehearse.Live.L.fail && Rehearse.Live.L.fail.kind === 'setup' && !!document.querySelector('.iv-fail a[href="#/settings/ai"]'); })()`), 'with no AI set up the interview says "No AI is ready" and links to AI settings');
  await ev(`Rehearse.Live.drop(), Rehearse.api.del('/api/interview').then(() => true)`);
} catch (e) { problems.push('flow error: ' + (e.stack || e)); }
console.log(checks.join('\n'));
try { ws && ws.close(); } catch (e) { /* ignore */ }
chrome.kill();
if (problems.length) { console.log('\nPROBLEMS:\n' + problems.join('\n')); process.exit(1); }
console.log('\nall good');
