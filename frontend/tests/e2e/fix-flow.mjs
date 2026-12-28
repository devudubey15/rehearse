// Browser flow for F10: opens the screens through the DevTools protocol, stubs /api/chat (no real AI).
import {spawn} from 'node:child_process';
import fs from 'node:fs';
const OUT = process.argv[2], BASE = 'http://127.0.0.1:42017/';
const PORT = 9351;
fs.mkdirSync(OUT, {recursive: true});
const chrome = spawn('google-chrome', ['--headless=new', '--mute-audio', '--no-sandbox', `--remote-debugging-port=${PORT}`, '--user-data-dir=/home/devu/rehearse-front-night/scratch/chrome-fix-f10flow', '--window-size=1280,900', 'about:blank'], {stdio: 'ignore'});
const sleep = ms => new Promise(r => setTimeout(r, ms));
let tabs; for (let i = 0; i < 40; i++) { try { tabs = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); break; } catch { await sleep(250); } }
const tab = tabs.find(t => t.type === 'page');
const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const pending = new Map(); const errors = [];
ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } else if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text); else if (d.method === 'Fetch.requestPaused') handlePaused(d.params); };
const send = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({id: i, method, params})); });
const calls = [];
let tryNo = 0;
const CHECK = () => { tryNo++; return {score: tryNo === 1 ? 3 : 5, checks: {answerFirst: true, order: true, example: tryNo > 1, close: true, onQuestion: true}, why: 'answer first now', fix: tryNo === 1 ? 'Add one example of yours.' : '', fixed: [], english: tryNo === 1 ? [{said: 'is having', better: 'has', why: 'x', pattern: 'have_continuous'}] : []}; };
function handlePaused(p) {
  const u = new URL(p.request.url);
  if (u.pathname === '/api/chat') { calls.push(p.request.postData || ''); send('Fetch.fulfillRequest', {requestId: p.requestId, responseCode: 200, responseHeaders: [{name: 'content-type', value: 'text/plain'}], body: Buffer.from(JSON.stringify(CHECK())).toString('base64')}); }
  else if (u.pathname === '/api/config') send('Fetch.fulfillRequest', {requestId: p.requestId, responseCode: 200, responseHeaders: [{name: 'content-type', value: 'application/json'}], body: Buffer.from(JSON.stringify({providers: [{id: 'fake', name: 'Fake AI', ready: true, needsKey: false, hasKey: false, models: {fast: 'f', main: 'm', best: 'b'}, vision: false}], chain: ['fake']})).toString('base64')});
  else send('Fetch.continueRequest', {requestId: p.requestId});
}
const ev = async expr => { const r = await send('Runtime.evaluate', {expression: expr, awaitPromise: true, returnByValue: true}); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400)); return r.result.result.value; };
const until = async (expr, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(120); } throw new Error('timeout: ' + expr); };
let fails = 0; const check = (name, ok) => { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) fails++; };
const shot = async name => { const r = await send('Page.captureScreenshot', {format: 'png', captureBeyondViewport: true}); fs.writeFileSync(`${OUT}/${name}.png`, Buffer.from(r.result.data, 'base64')); };
try {
  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', {width: 1280, height: 900, deviceScaleFactor: 1, mobile: false});
  await send('Page.addScriptToEvaluateOnNewDocument', {source: "try{localStorage.setItem('rehearse-theme','light')}catch(e){}"});
  await send('Fetch.enable', {patterns: [{urlPattern: '*/api/chat'}, {urlPattern: '*/api/config'}]});
  await send('Page.navigate', {url: BASE + '#/reports'});
  const takeOver = async () => { await sleep(1200); if (await ev("!!document.querySelector('[data-act=take-over]')")) await ev("document.querySelector('[data-act=take-over]').click()"); await sleep(800); };
  await takeOver();
  await until("!!document.querySelector('.scr-main')");
  const id = await ev("document.querySelector('.scr .pi.on').getAttribute('href').split('/').pop()");
  check('strip links to the fix screens', await ev("!!document.querySelector('.scr-fix a[href$=\\'/learn\\']')"));
  // Learn
  await send('Page.navigate', {url: 'about:blank'}); await sleep(200);
  await send('Page.navigate', {url: BASE + '#/fix/' + id + '/learn'}); await takeOver();
  await until("!!document.querySelector('.fix .fx-panel')");
  check('learn: title', await ev("document.querySelector('.fix h1').textContent") === 'Learn the right answers');
  const nCards = await ev("document.querySelectorAll('.fx-side li').length");
  check('learn: cards listed (' + nCards + ')', nCards >= 1);
  check('learn: first card shown, Now marked', await ev("document.querySelector('.fx-side li.cur .res').textContent") === 'Now');
  await shot('learn-1');
  if (nCards > 1) {
    await ev("document.querySelector('[data-act=next]').click()"); await sleep(300);
    check('learn: next card', await ev("document.querySelector('.fx-side li.cur .num').textContent") === '2');
    check('learn: first card read', await ev("document.querySelector('.fx-side li:not(.cur) .res').textContent") === '✓ Read');
    await ev("document.querySelector('[data-act=prev]').click()"); await sleep(300);
    check('learn: previous', await ev("document.querySelector('.fx-side li.cur .num').textContent") === '1');
  }
  for (let k = 1; k < nCards; k++) { await ev("document.querySelectorAll('.fx-side li button')[" + k + "].click()"); await sleep(250); }
  await sleep(600);
  const saved = await ev("fetch('/api/scorecards/" + id + "',{headers:{'X-MI-Token':document.querySelector('meta[name=mi-token]').content}}).then(r=>r.json()).then(d=>JSON.stringify(d.fix))");
  const fx = JSON.parse(saved);
  check('learn: place saved (all seen)', fx && fx.learn && fx.learn.seen.length === nCards && fx.learn.cards === nCards);
  check('learn: stepsDone 1', fx.stepsDone === 1);
  // reopen continues at the last card
  await send('Page.navigate', {url: 'about:blank'}); await sleep(200);
  await send('Page.navigate', {url: BASE + '#/fix/' + id + '/learn'}); await takeOver();
  await until("!!document.querySelector('.fix .fx-panel')");
  check('learn: continues where it was left', await ev("document.querySelector('.fx-side li.cur .num').textContent") === String(nCards));
  // Explain
  await send('Page.navigate', {url: 'about:blank'}); await sleep(200);
  await send('Page.navigate', {url: BASE + '#/fix/' + id + '/explain'}); await takeOver();
  await until("!!document.querySelector('.fix .fx-panel, .fix .fx-empty')");
  const nItems = await ev("document.querySelectorAll('.fx-side li').length");
  check('explain: answers listed (' + nItems + ')', nItems >= 1);
  await shot('explain-1');
  check('explain: interview answer and told-better shown', await ev("!!document.querySelector('.fx-told') && !!document.querySelector('.fx-score')"));
  await ev("document.querySelector('[data-act=retry]').click()"); await until("!!document.querySelector('[data-typed]')");
  check('explain: asking, Check disabled while empty', await ev("document.querySelector('[data-act=check]').disabled"));
  await ev("(()=>{const t=document.querySelector('[data-typed]');t.value='An index is a sorted structure. For example in my chat app it made reads fast.';t.dispatchEvent(new Event('input',{bubbles:true}));})()");
  check('explain: Check enabled after typing', await ev("!document.querySelector('[data-act=check]').disabled"));
  await shot('explain-ask');
  await ev("document.querySelector('[data-act=check]').click()");
  await until("!!document.querySelector('.fx-score') && document.querySelector('.fx-big b').textContent.includes('→')", 15000);
  check('explain: before → after shown', (await ev("document.querySelector('.fx-big b').textContent")).includes('→'));
  check('explain: English correction shown', await ev("document.querySelectorAll('.fx-corr').length") === 1);
  await shot('explain-result');
  await sleep(500);
  const s2 = JSON.parse(await ev("fetch('/api/scorecards/" + id + "',{headers:{'X-MI-Token':document.querySelector('meta[name=mi-token]').content}}).then(r=>r.json()).then(d=>JSON.stringify(d.fix))"));
  check('explain: scores saved', s2.explainAgain && s2.explainAgain.results[0].scores.length === 2);
  const pat = JSON.parse(await ev("fetch('/api/english/patterns?status=all',{headers:{'X-MI-Token':document.querySelector('meta[name=mi-token]').content}}).then(r=>r.json()).then(d=>JSON.stringify(d.patterns.filter(p=>p.id==='have_continuous')))"));
  check('explain: English pattern counted', pat.length === 1);
  // finish the rest by skipping
  for (let k = 0; k < 6 && !(await ev("!!document.querySelector('.fx-tally')")); k++) {
    if (await ev("!!document.querySelector('[data-act=next]')")) await ev("document.querySelector('[data-act=next]').click()");
    else if (await ev("!!document.querySelector('[data-act=skip]')")) await ev("document.querySelector('[data-act=skip]').click()");
    await sleep(500);
  }
  check('explain: summary shown', await ev("!!document.querySelector('.fx-tally')"));
  await shot('explain-done');
  const s3 = JSON.parse(await ev("fetch('/api/scorecards/" + id + "',{headers:{'X-MI-Token':document.querySelector('meta[name=mi-token]').content}}).then(r=>r.json()).then(d=>JSON.stringify(d.fix))"));
  check('both steps done (stepsDone 2)', s3.stepsDone === 2);
  await send('Page.navigate', {url: 'about:blank'}); await sleep(200);
  await send('Page.navigate', {url: BASE + '#/reports/' + id}); await takeOver(); await until("!!document.querySelector('.scr-main')");
  check('scorecard strip shows both done', await ev("document.querySelectorAll('.scr-fix .n.ok').length") === 2);
  check('no script errors', errors.length === 0);
  if (errors.length) console.log(errors);
} catch (e) { console.log('ERROR', e.message); fails++; }
ws.close(); chrome.kill();
console.log(fails ? fails + ' failed' : 'all ok'); process.exit(fails ? 1 : 0);
