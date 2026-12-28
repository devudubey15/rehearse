// Browser flow for F18: Explain practice (#/explain), the English patterns window on Home, no real AI (/api/chat is stubbed).
// Usage: node explain-flow.mjs <out-dir> [w h]   (needs a FRESH seed: serve.sh start --fresh && node seed.mjs)
import {spawn} from 'node:child_process';
import fs from 'node:fs';
const OUT = process.argv[2], BASE = 'http://127.0.0.1:42017/';
const W = +process.argv[3] || 1280, H = +process.argv[4] || 900, DARK = process.env.THEME === 'dark';
const PORT = 9358;
fs.mkdirSync(OUT, {recursive: true});
const chrome = spawn('google-chrome', ['--headless=new', '--mute-audio', '--no-sandbox', `--remote-debugging-port=${PORT}`, '--user-data-dir=/home/devu/rehearse-front-night/scratch/chrome-explain-f18', `--window-size=${W},${H}`, 'about:blank'], {stdio: 'ignore'});
const sleep = ms => new Promise(r => setTimeout(r, ms));
let tabs; for (let i = 0; i < 40; i++) { try { tabs = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); break; } catch { await sleep(250); } }
const tab = tabs.find(t => t.type === 'page');
const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const pending = new Map(); const errors = [];
ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } else if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text); else if (d.method === 'Fetch.requestPaused') handlePaused(d.params); };
const send = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({id: i, method, params})); });
const calls = [];
let failChat = false, callNo = 0;
const reply = (rid, code, type, body) => send('Fetch.fulfillRequest', {requestId: rid, responseCode: code, responseHeaders: [{name: 'content-type', value: type}], body: Buffer.from(body).toString('base64')});
const CHECK = n => ({score: n % 2 ? 2 : 4, checks: {answerFirst: n % 2 === 0, order: true, example: n % 2 === 0, close: false, onQuestion: true},
  why: n % 2 ? 'the answer came late' : 'answer first now', fix: n % 2 ? 'Start with the answer: an index makes reads fast.' : 'Good. End with one line.',
  english: n % 2 ? [{said: 'I am having two years', better: 'I have two years', why: 'have, not am having', pattern: 'have_continuous'}, {said: 'it is basically a map', better: 'it is a map', why: 'filler', pattern: 'filler_basically'}] : [],
  hindi: n === 1 ? [{said: 'matlab key ka hash', english: 'that is, the hash of the key'}] : [], fact: '',
  better: n % 2 ? [{label: 'Answer', text: 'An index makes reads fast.'}, {label: 'Reason', text: 'It keeps keys sorted.'}, {label: 'Example', text: 'In my chat app it cut a search from 2 s to 80 ms.'}, {label: 'Close', text: 'So, in short, it trades writes for reads.'}] : []});
function handlePaused(p) {
  const u = new URL(p.request.url);
  if (u.pathname === '/api/chat') {
    if (failChat) { reply(p.requestId, 503, 'application/json', JSON.stringify({code: 'rate_limited', message: 'limited', retryAt: Date.now() + 3600000})); return; }
    calls.push(p.request.postData || ''); callNo++;
    reply(p.requestId, 200, 'text/plain', JSON.stringify(CHECK(callNo)));
  } else if (u.pathname === '/api/config') reply(p.requestId, 200, 'application/json', JSON.stringify({providers: [{id: 'fake', name: 'Fake AI', ready: true, needsKey: false, hasKey: false, models: {fast: 'f', main: 'm', best: 'b'}, vision: false}], chain: ['fake']}));
  else send('Fetch.continueRequest', {requestId: p.requestId});
}
const ev = async expr => { const r = await send('Runtime.evaluate', {expression: expr, awaitPromise: true, returnByValue: true}); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400)); return r.result.result.value; };
const until = async (expr, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(120); } throw new Error('timeout: ' + expr); };
let fails = 0; const check = (name, ok) => { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) fails++; };
const shot = async name => { const r = await send('Page.captureScreenshot', {format: 'png', captureBeyondViewport: true}); fs.writeFileSync(`${OUT}/${name}.png`, Buffer.from(r.result.data, 'base64')); };
const api = path => ev("fetch('" + path + "',{headers:{'X-MI-Token':document.querySelector('meta[name=mi-token]').content}}).then(r=>r.json()).then(d=>JSON.stringify(d))").then(JSON.parse);
const go = async hash => { await send('Page.navigate', {url: 'about:blank'}); await sleep(200); await send('Page.navigate', {url: BASE + hash}); await sleep(1200); if (await ev("!!document.querySelector('[data-act=take-over]')")) await ev("document.querySelector('[data-act=take-over]').click()"); await sleep(1000); };
const type = async text => { await until("!!document.querySelector('[data-typed]')"); await ev("(()=>{const t=document.querySelector('[data-typed]');t.value=" + JSON.stringify(text) + ";t.dispatchEvent(new Event('input',{bubbles:true}));})()"); };
const click = sel => ev("document.querySelector('" + sel + "').click()");
try {
  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', {width: W, height: H, deviceScaleFactor: 1, mobile: false});
  await send('Page.addScriptToEvaluateOnNewDocument', {source: `try{localStorage.setItem('rehearse-theme','${DARK ? 'dark' : 'light'}')}catch(e){}`});
  await send('Fetch.enable', {patterns: [{urlPattern: '*/api/chat'}, {urlPattern: '*/api/config'}]});

  // ---- the English patterns window on Home
  await go('#/home');
  await until("!!document.querySelector('[data-act=open-patterns]')");
  await click('[data-act=open-patterns]');
  await until("!!document.querySelector('.win-layer .pat')");
  const nActive = await ev("document.querySelectorAll('.win-layer .pat').length");
  check('patterns window: active patterns listed (' + nActive + ')', nActive >= 2);
  const wtxt = await ev("document.querySelector('.win-layer').innerText");
  check('patterns window: Your patterns and Not patterns yet shown, no Learned', /Your patterns · [1-9]/.test(wtxt) && /Not patterns yet · [1-9]/.test(wtxt) && /2 of 5 samples/.test(wtxt) && !/Learned/.test(wtxt));
  await shot('patterns-window');
  await click('.win-layer .pat .ph');
  await until("!!document.querySelector('.win-layer .psm li')");
  const otxt = await ev("document.querySelector('.win-layer .pat.on').innerText");
  check('patterns window: a pattern opens with the right pattern and its samples', /The right pattern/.test(otxt) && /Your sentences, said the right way/.test(otxt));
  check('patterns window: sample shows its question and a scorecard link', /Question not recorded|“.+?”/.test(otxt) && await ev("!!document.querySelector('.win-layer .psm a[href^=\"#/reports/\"]')"));
  await shot('patterns-open');
  check('patterns window: the wrong count per session is charted', await ev("!!document.querySelector('.win-layer .pc svg polyline')"));
  await ev("(()=>{const b=document.querySelector('.win-layer .win-body');b.scrollTop=b.scrollHeight;})()"); await sleep(300);
  await shot('patterns-open-end');
  const firstLabel = await ev("document.querySelector('.win-layer .pat strong').textContent");
  await click('.win-layer .pat.on [data-hide]'); await sleep(600);
  check('patterns window: Not a mistake hides it and offers Undo', await ev("!!document.querySelector('.win-layer [data-undo]')") && /Not a mistake · [1-9]/.test(await ev("document.querySelector('.win-layer').innerText")));
  await shot('patterns-hidden');
  await click('.win-layer [data-undo]'); await sleep(600);
  check('patterns window: Undo shows it again as active', (await ev("document.querySelectorAll('.win-layer .pat').length")) === nActive);
  await click('.win-layer .win-foot [data-close]'); await sleep(500);
  check('patterns window closed', !(await ev("!!document.querySelector('.win-layer .pat')")));
  check('Home links to explain practice', await ev("!!document.querySelector('a[href=\"#/explain\"]')"));

  // ---- Explain practice
  await go('#/explain');
  await until("!!document.querySelector('.fix .fx-panel')");
  check('explain: title', await ev("document.querySelector('.fix h1').textContent") === 'Explain practice');
  check('explain: 3 prompts in the side list', await ev("document.querySelectorAll('.fx-side li').length") === 3);
  check('explain: first prompt is Now, ask screen with mic and typing', await ev("document.querySelector('.fx-side li.cur .num').textContent") === '1' && await ev("!!document.querySelector('[data-act=mic]')"));
  check('explain: the right length and today\'s focus shown', /Right length: \d+–\d+ s/.test(await ev("document.querySelector('.fx-meta').innerText")) && /Today's focus/.test(await ev("document.querySelector('.fx-meta').innerText")));
  check('explain: Check disabled while empty', await ev("document.querySelector('[data-act=check]').disabled"));
  const day0 = await api('/api/explain/' + new Date().toLocaleDateString('en-CA'));
  check('explain: the day is started on the server with 3 prompts', day0.status === 'in_progress' && day0.prompts.length === 3);
  await shot('ask');
  await type('So basically I am having two years of experience. An index is a sorted structure and matlab key ka hash.');
  check('explain: Check enabled after typing', await ev("!document.querySelector('[data-act=check]').disabled"));
  await click('[data-act=check]');
  await until("!!document.querySelector('.fx-score')", 15000);
  check('explain: first score shown', (await ev("document.querySelector('.fx-big b').textContent")).trim() === '2 / 5');
  check('explain: one fix shown', /Start with the answer/.test(await ev("document.querySelector('.fx-better').innerText")));
  check('explain: English corrections and the Hindi part shown', (await ev("document.querySelectorAll('.fx-corr').length")) === 3 && /that is, the hash of the key/.test(await ev("document.querySelector('.fx-eng').innerText")));
  check('explain: better version shown with labelled parts', (await ev("document.querySelectorAll('.fx-told .fx-parts > div').length")) === 4);
  check('explain: marked words underlined', (await ev("document.querySelectorAll('.fx-mk').length")) >= 1);
  await shot('result-1');
  let d = await api('/api/explain/' + day0.date);
  check('explain: try 0 saved with its check', d.tries.length === 1 && d.tries[0].check.score === 2 && d.tries[0].check.betterParts.length === 4);
  let pats = await api('/api/english/patterns?status=all');
  check('explain: English patterns counted by the server', pats.patterns.some(p => p.id === 'have_continuous' && p.seen.some(s => s.where === 'practice')));
  // second try
  await click('[data-act=retry]');
  await type('An index makes reads fast. For example, in my chat app search went from 2 seconds to 80 milliseconds. So, in short, it trades writes for reads.');
  await shot('retry-ask');
  await click('[data-act=check]');
  await until("!!document.querySelector('.fx-big b') && document.querySelector('.fx-big b').textContent.includes('→')", 15000);
  check('explain: before → after shown', (await ev("document.querySelector('.fx-big b').textContent")).trim() === '2 → 4 / 5');
  check('explain: what is now right is listed', /✓ now/.test(await ev("document.querySelector('.fx-fixed') ? document.querySelector('.fx-fixed').innerText : ''")));
  check('explain: no third try is offered', !(await ev("!!document.querySelector('[data-act=retry]')")));
  await shot('result-2');
  d = await api('/api/explain/' + day0.date);
  check('explain: both tries saved', d.tries.length === 2 && d.tries[1].n === 1);
  // reload: continues at the next prompt
  await go('#/explain');
  await until("!!document.querySelector('.fix .fx-panel')");
  check('explain: after a reload it continues at prompt 2', await ev("document.querySelector('.fx-side li.cur .num').textContent") === '2');
  check('explain: prompt 1 shows its result in the side list', /2 → 4/.test(await ev("document.querySelector('.fx-side li:not(.cur) .res').textContent")));
  // prompt 2: the AI is not free, the answer is saved and waits (AI-31)
  failChat = true;
  await type('A thread is a path of execution inside a process.');
  await click('[data-act=check]');
  await until("!!document.querySelector('.fx-box') && /waiting for a check/.test(document.body.innerText)", 15000);
  check('explain: with no AI the answer says it waits (the wait above did not time out)', await ev("/waiting for a check/.test(document.body.innerText)"));
  check('explain: no second try is offered for a waiting answer', !(await ev("!!document.querySelector('[data-act=retry]')")));
  await shot('waiting');
  d = await api('/api/explain/' + day0.date);
  check('explain: waiting try saved with check null', d.tries.some(t => t.prompt === 1 && t.check === null));
  await click('[data-act=next]'); await sleep(500);
  check('explain: Next goes to prompt 3', await ev("document.querySelector('.fx-side li.cur .num').textContent") === '3');
  // prompt 3: skip, then Finish
  await click('[data-act=skip]'); await sleep(900);
  check('explain: summary shown after the last prompt', await until("!!document.querySelector('.fx-tally')", 5000));
  check('explain: summary says waiting and not done', /Waiting for a check/.test(await ev("document.querySelector('.fx-sum').innerText")) && /Not done/.test(await ev("document.querySelector('.fx-sum').innerText")));
  check('explain: summary shows the patterns of today', /english patterns today/i.test(await ev("document.querySelector('.fix').innerText")));
  d = await api('/api/explain/' + day0.date);
  check('explain: day status is done', d.status === 'done');
  await shot('done');
  // the waiting answer is checked when an AI is back
  failChat = false;
  await go('#/explain');
  await until("!!document.querySelector('.fx-tally')");
  const cal = await api('/api/calendar?from=' + day0.date + '&to=' + day0.date);
  check('calendar counts today as an explain day', JSON.stringify(cal).includes('"explain":true'));
  await click('[data-act=patterns]');
  await until("!!document.querySelector('.win-layer .pat')");
  check('explain: See your English patterns opens the window', await ev("!!document.querySelector('.win-layer .pat')"));
  await click('.win-layer .win-foot [data-close]'); await sleep(400);
  check('no script errors', errors.length === 0);
  if (errors.length) console.log(errors);
} catch (e) { console.log('ERROR', e.message); fails++; }
ws.close(); chrome.kill();
console.log(fails ? fails + ' failed' : 'all ok'); process.exit(fails ? 1 : 0);
