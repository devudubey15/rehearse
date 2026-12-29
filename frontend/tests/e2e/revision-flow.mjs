// Browser flow for F17: the revision list, the session and the results, through the DevTools protocol.
// Needs a FRESH seed (it answers the due questions). /api/chat and /api/config are stubbed (no real AI).
import {spawn} from 'node:child_process';
import fs from 'node:fs';
const OUT = process.argv[2], BASE = 'http://127.0.0.1:42017/';
const W = Number(process.argv[3] || 1280), H = Number(process.argv[4] || 900);
const PORT = 9361;
fs.mkdirSync(OUT, {recursive: true});
const chrome = spawn('google-chrome', ['--headless=new', '--mute-audio', '--no-sandbox', `--remote-debugging-port=${PORT}`, '--user-data-dir=/home/devu/rehearse-front-night/scratch/chrome-revision-f17', `--window-size=${W},${H}`, 'about:blank'], {stdio: 'ignore'});
const sleep = ms => new Promise(r => setTimeout(r, ms));
let tabs; for (let i = 0; i < 40; i++) { try { tabs = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); break; } catch { await sleep(250); } }
const tab = tabs.find(t => t.type === 'page');
const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const pending = new Map(); const errors = [];
ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } else if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text); else if (d.method === 'Fetch.requestPaused') handlePaused(d.params); };
const send = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({id: i, method, params})); });
const calls = [];
const FAIL = process.argv[5] === 'fail';
let failChat = FAIL;
function reply(requestId, code, type, body) { send('Fetch.fulfillRequest', {requestId, responseCode: code, responseHeaders: [{name: 'content-type', value: type}], body: Buffer.from(body).toString('base64')}); }
function handlePaused(p) {
  const u = new URL(p.request.url);
  if (u.pathname === '/api/chat') {
    const post = p.request.postData || '';
    calls.push(post);
    if (failChat) { reply(p.requestId, 503, 'application/json', JSON.stringify({code: 'rate_limited', message: 'limited', retryAt: Date.now() + 3600000})); return; }
    const ns = [...post.matchAll(/<answer n=\\"(\d+)\\">/g)].map(m => Number(m[1]));
    const results = ns.map((n, k) => ({n, score: k === 1 ? 2 : 5, missing: k === 1 ? 'No example of an index.' : '', parts: ['situation', 'task', 'action']}));
    reply(p.requestId, 200, 'text/plain', JSON.stringify({results}));
  } else if (u.pathname === '/api/config') reply(p.requestId, 200, 'application/json', JSON.stringify({providers: [{id: 'fake', name: 'Fake AI', ready: true, needsKey: false, hasKey: false, models: {fast: 'f', main: 'm', best: 'b'}, vision: false}], chain: ['fake']}));
  else send('Fetch.continueRequest', {requestId: p.requestId});
}
const ev = async expr => { const r = await send('Runtime.evaluate', {expression: expr, awaitPromise: true, returnByValue: true}); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400)); return r.result.result.value; };
const until = async (expr, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(120); } throw new Error('timeout: ' + expr); };
let fails = 0; const check = (name, ok) => { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) fails++; };
const shot = async name => { const r = await send('Page.captureScreenshot', {format: 'png', captureBeyondViewport: true}); fs.writeFileSync(`${OUT}/${name}.png`, Buffer.from(r.result.data, 'base64')); };
const TOKEN = "document.querySelector('meta[name=mi-token]').content";
const apiGet = p => ev(`fetch('${p}',{headers:{'X-MI-Token':${TOKEN}}}).then(r=>r.json()).then(d=>JSON.stringify(d))`).then(JSON.parse);
const type = text => ev(`(()=>{const t=document.querySelector('[data-ans]');t.value=${JSON.stringify(text)};t.dispatchEvent(new Event('input',{bubbles:true}));})()`);
const click = sel => ev(`document.querySelector(${JSON.stringify(sel)}).click()`);
const open = async hash => {
  await send('Page.navigate', {url: 'about:blank'}); await sleep(200);
  await send('Page.navigate', {url: BASE + hash}); await sleep(1200);
  if (await ev("!!document.querySelector('[data-act=take-over]')")) await ev("document.querySelector('[data-act=take-over]').click()");
  await sleep(1200);
};
try {
  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', {width: W, height: H, deviceScaleFactor: 1, mobile: false});
  await send('Page.addScriptToEvaluateOnNewDocument', {source: `try{localStorage.setItem('rehearse-theme','${process.env.THEME || 'light'}')}catch(e){}`});
  await send('Fetch.enable', {patterns: [{urlPattern: '*/api/chat'}, {urlPattern: '*/api/config'}]});

  // ---- the list
  await open('#/revision');
  await until("!!document.querySelector('.rv-item')");
  check('list: title', await ev("document.querySelector('.rv h1').textContent") === 'Revision list');
  const counts = await ev("[...document.querySelectorAll('[data-filter]')].map(b=>b.textContent).join('|')");
  check('list: filter counts (' + counts + ')', /All · \d+\|Due today · 5\|Pending · \d+\|Learned ✓ · 1/.test(counts));
  // 5 are due, 1 of them waits for its AI check: the button counts the 4 that can be answered now (review fix 3)
  check('list: start button counts due', (await ev("document.querySelector('.rv-head .btn.big').textContent")).includes('4 due'));
  check('list: one waits for the AI check', (await ev("document.querySelector('.rv-head').textContent")).includes('1 more waits for the AI check.'));
  await ev("document.querySelector('.rv-item summary').click()"); await sleep(200);
  check('list: an item opens with key points and tries', await ev("!!document.querySelector('.rv-item[open] .rv-pts') && document.querySelectorAll('.rv-item[open] .rv-tries li').length >= 2"));
  await shot('list-light');
  await ev("document.querySelector('[data-filter=learned]').click()"); await sleep(200);
  check('list: Learned filter shows only learned', await ev("[...document.querySelectorAll('.rv-item')].every(d => d.querySelectorAll('.st i.ok').length === 3) && document.querySelectorAll('.rv-item').length === 1"));
  await ev("document.querySelector('[data-filter=due]').click()"); await sleep(200);
  check('list: Due filter 5 rows', await ev("document.querySelectorAll('.rv-item').length") === 5);
  // remove and undo
  await ev("document.querySelector('[data-act=remove]').click()"); await sleep(200);
  check('list: asks before removing', await ev("!!document.querySelector('[data-act=remove-yes]')"));
  await ev("document.querySelector('[data-act=remove-yes]').click()"); await sleep(900);
  check('list: removed (4 due)', await ev("document.querySelectorAll('.rv-item').length") === 4);
  check('list: Undo toast', /Undo/.test(await ev("document.body.innerText")));
  await ev("document.querySelector('.toast .tbtn').click()"); await sleep(1200);
  check('list: Undo brings it back', await ev("document.querySelectorAll('.rv-item').length") === 5);
  await open('#/revision'); await until("!!document.querySelector('.rv-item')");
  await ev("document.querySelector('.rv-item summary').click()"); await sleep(200);
  await shot('list-2');

  if (FAIL) {
    // ---- the AI is not there: the answers stay saved, and "Check them now" works once an AI is back
    await open('#/revision/session');
    await until("!!document.querySelector('.rv-card h2')");
    for (let k = 0; k < 6 && !(await ev("!!document.querySelector('#rv-dn, #rv-ck')")); k++) {
      await type('Answer number ' + k + ' explained in some words.');
      await click('[data-act=next]'); await sleep(500);
    }
    await until("!!document.querySelector('#rv-dn')", 15000);
    check('fail: says the answers are saved, not checked', /Your answers are saved/.test(await ev("document.querySelector('.rv-endlead').textContent")) && /Check them now/.test(await ev("document.querySelector('.rv-endrow').textContent")));
    const w = await apiGet('/api/revision/summary');
    check('fail: items are waiting for the check (' + w.waiting + ')', w.waiting >= 5);
    await shot('fail-end');
    // the page remembers the limit it learned, so a fresh page stands for "later, when an AI is back"
    failChat = false;
    await open('#/revision/session');
    await until("!!document.querySelector('.rv-empty [data-act=checkwait]')");
    check('fail: waiting answers offer "Check them now"', /still waiting/.test(await ev("document.querySelector('.rv-empty').innerText")));
    await click('[data-act=checkwait]');
    await until("!!document.querySelector('.rv-empty') && !document.querySelector('[data-act=checkwait]')", 15000);
    const w2 = await apiGet('/api/revision/summary');
    check('fail: nothing waits any more (' + w2.waiting + ')', w2.waiting === 0);
    const all = await apiGet('/api/revision?view=all');
    check('fail: the checked items moved on', all.items.filter(i => i.attempts.some(a => /^Answer number/.test(a.answer || '') && a.result)).length === 4);
    console.log('script errors:', errors.length ? errors : 'none');
    check('no script errors', errors.length === 0);
    ws.close(); chrome.kill();
    console.log(fails ? fails + ' FAILED' : 'all ok');
    process.exit(fails ? 1 : 0);
  }

  // ---- the session
  await open('#/revision/session');
  await until("!!document.querySelector('.rv-card h2')");
  check('session: first question shown', (await ev("document.querySelector('#rv-q').textContent")).length > 5);
  check('session: waiting note for the earlier answer', /still waiting for the AI check/.test(await ev("document.body.innerText")));
  check('session: Next disabled while empty', await ev("document.querySelector('[data-act=next]').disabled"));
  check('session: aside lists 4 (the waiting one is left out)', await ev("document.querySelectorAll('.rv-plist li').length") === 4);
  await shot('session-light');
  await type('First answer about the first question with a few words.');
  check('session: Next enabled after typing', !(await ev("document.querySelector('[data-act=next]').disabled")));
  await click('[data-act=next]'); await until("document.querySelector('.rv-plist li.cur .pn').textContent === '2'");
  const q1 = await ev("document.querySelector('.rv-plist li:nth-child(1) .rs').textContent");
  check('session: first marked answered', q1 === '✓ Answered');
  await click('[data-act=skip]'); await until("document.querySelector('.rv-plist li.cur .pn').textContent === '3'");
  check('session: second skipped', await ev("document.querySelector('.rv-plist li:nth-child(2) .rs').textContent") === 'Skipped');
  await click('[data-act=prev]'); await until("document.querySelector('.rv-plist li.cur .pn').textContent === '2'");
  check('session: Previous goes back', true);
  await type('Answer for the second one after all.');
  await click('[data-act=next]'); await until("document.querySelector('.rv-plist li.cur .pn').textContent === '3'");
  await click('[data-go="0"]'); await until("document.querySelector('.rv-plist li.cur .pn').textContent === '1'");
  check('session: a saved answer is read-only', await ev("document.querySelector('[data-ans]').readOnly && document.querySelector('[data-ans]').value.startsWith('First answer')"));
  // answer whatever is left (the waiting seed item is not in the session, so there are 4 questions)
  for (let k = 0; k < 6 && !(await ev("!!document.querySelector('#rv-dn, #rv-ck')")); k++) {
    if (await ev("document.querySelector('[data-ans]').readOnly")) { await click('[data-act=next]'); await sleep(400); continue; }
    await type('Answer number ' + k + ' explained in some words.');
    await click('[data-act=next]'); await sleep(500);
  }
  await until("!!document.querySelector('#rv-dn, #rv-ck')", 15000);
  await until("!!document.querySelector('#rv-dn')", 15000);
  check('session: part done, results link', await ev("!!document.querySelector('a[href=\"#/revision/results\"]')"));
  check('session: one AI call for the part', calls.length === 1);
  const saved = await apiGet('/api/revision?view=all');
  const triedItems = saved.items.filter(i => i.attempts.some(a => /^(First answer|Answer )/.test(a.answer || '') && a.result));
  check('session: attempts saved with results (' + triedItems.length + ')', triedItems.length === 4);
  await shot('session-end');
  await click('a[href="#/revision/results"]'); await until("!!document.querySelector('.rv-tiles')");
  const tiles = await ev("[...document.querySelectorAll('.rv-tile b')].map(b=>b.textContent).join(',')");
  check('results: tiles (' + tiles + ')', tiles.split(',').length === 3 && Number(tiles.split(',')[2]) >= 1);
  check('results: a back item shows what was missing', /Missing:/.test(await ev("document.body.innerText")));
  await shot('results-light');
  await open('#/revision/results').catch(() => {});
  check('results: reload without data goes to the list', await ev("location.hash") === '#/revision');


  // ---- the AI is not there: answers stay saved, nothing is lost
  failChat = true;
  const before = await apiGet('/api/revision/summary');
  check('after: the summary still reads (numbers)', Number.isInteger(before.dueToday) && before.dueToday >= 0);
  console.log('script errors:', errors.length ? errors : 'none');
  check('no script errors', errors.length === 0);
} catch (e) { console.log('ERROR', e.message); fails++; await shot('error').catch(() => {}); }
ws.close(); chrome.kill();
console.log(fails ? fails + ' FAILED' : 'all ok');
process.exit(fails ? 1 : 0);
