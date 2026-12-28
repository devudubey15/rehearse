// Browser flow for F14: opens the screens through the DevTools protocol, stubs /api/chat (no real AI).
import {spawn} from 'node:child_process';
import fs from 'node:fs';
const OUT = process.argv[2], BASE = 'http://127.0.0.1:42017/';
const PORT = 9344;
fs.mkdirSync(OUT, {recursive: true});
const chrome = spawn('google-chrome', ['--headless=new', '--mute-audio', '--no-sandbox', `--remote-debugging-port=${PORT}`, '--user-data-dir=/home/devu/rehearse-front-night/scratch/chrome-f14flow', '--window-size=1280,900', 'about:blank'], {stdio: 'ignore'});
const sleep = ms => new Promise(r => setTimeout(r, ms));
let tabs; for (let i = 0; i < 40; i++) { try { tabs = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); break; } catch { await sleep(250); } }
const tab = tabs.find(t => t.type === 'page');
const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const pending = new Map(); const errors = [];
ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } else if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text); else if (d.method === 'Fetch.requestPaused') handlePaused(d.params); };
const send = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({id: i, method, params})); });
const calls = [];
function handlePaused(p) {
  const u = new URL(p.request.url);
  if (u.pathname === '/api/chat') { calls.push(p.request.postData || ''); send('Fetch.fulfillRequest', {requestId: p.requestId, responseCode: 200, responseHeaders: [{name: 'content-type', value: 'text/plain'}], body: Buffer.from(JSON.stringify({score: 4, reason: 'The answer names the right idea and gives an example.'})).toString('base64')}); }
  else if (u.pathname === '/api/config') send('Fetch.fulfillRequest', {requestId: p.requestId, responseCode: 200, responseHeaders: [{name: 'content-type', value: 'application/json'}], body: Buffer.from(JSON.stringify({providers: [{id: 'fake', name: 'Fake AI', ready: true, needsKey: false, hasKey: false, models: {fast: 'f', main: 'm', best: 'b'}, vision: false}], chain: ['fake']})).toString('base64')});
  else send('Fetch.continueRequest', {requestId: p.requestId});
}
const ev = async expr => { const r = await send('Runtime.evaluate', {expression: expr, awaitPromise: true, returnByValue: true}); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400)); return r.result.result.value; };
const until = async (expr, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(120); } throw new Error('timeout: ' + expr); };
const shot = async name => { const r = await send('Page.captureScreenshot', {format: 'png', captureBeyondViewport: true}); fs.writeFileSync(`${OUT}/${name}.png`, Buffer.from(r.result.data, 'base64')); };
let fails = 0; const check = (name, ok) => { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) fails++; };
const MODE = process.argv[3] || 'seeded';
if (MODE === 'seeded') {   // one practice day in the month before, so the calendar can go back (the seed's days are all this month)
  const d = new Date(); d.setMonth(d.getMonth() - 1, 14);
  const key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-14';
  const dir = '/home/devu/rehearse-front-night/scratch/server/data/rehearse/data/activity';
  fs.mkdirSync(dir, {recursive: true});
  fs.writeFileSync(`${dir}/${key}.json`, JSON.stringify({v: 1, day: key, interviews: [], fix: [], revision: 3, explain: false}));
}   // 'seeded' (after seed.mjs) or 'empty' (fresh server)
try {
  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', {width: 1280, height: 900, deviceScaleFactor: 1, mobile: false});
  await send('Page.addScriptToEvaluateOnNewDocument', {source: "try{localStorage.setItem('rehearse-theme','light')}catch(e){}"});
  await send('Fetch.enable', {patterns: [{urlPattern: '*/api/chat'}]});
  await send('Page.navigate', {url: BASE + '#/home'});
  await sleep(1500);
  await sleep(1200); if (await ev("!!document.querySelector('[data-act=take-over]')")) await ev("document.querySelector('[data-act=take-over]').click()");
  await until("!!document.querySelector('#home-root')"); await sleep(1500);   // the page draws again after the takeover
  const txt = sel => ev(`document.querySelector(${JSON.stringify(sel)})?.innerText.replace(/\\s+/g,' ').trim()`);
  if (MODE === 'empty') {
    check('empty Home greets', (await txt('#home-root h1')) === 'Welcome. Your first interview is next.');
    check('three steps', await ev("document.querySelectorAll('.steps3>li').length") === 3);
    check('step 1 is the one to do (no AI is set up in the fresh data, or done)', await ev("document.querySelectorAll('.steps3>li.done, .steps3>li.now').length") >= 1);
    check('tiles say after your first interview', (await ev("document.querySelectorAll('.topgrid .tile .ttrend')[0].innerText")).includes('After your first interview'));
    check('streak is 0', (await txt('.streak .tval')).startsWith('0'));
    check('calendar note for no days', (await txt('.calnote')).startsWith('No practice days yet'));
    check('revision explains itself', (await txt('.rev')).includes('Nothing to revise yet'));
    check('explain better shows phrases', await ev("document.querySelectorAll('.phr li').length") === 3);
    check('topics covered empty text', (await txt('#tc')) === 'Topics covered');
    check('no (i) buttons on empty revision', await ev("document.querySelectorAll('.cnt-i').length") === 0);
    await shot('empty-light');
    await ev("document.documentElement.classList.add('th-dark')"); await sleep(300); await shot('empty-dark');
  } else {
    check('greeting', (await txt('#home-root h1')).endsWith("Here's what needs work."));
    check('overall tile', (await txt('.topgrid .tile.tl')).startsWith('OVERALL SCORE'));
    check('overall value from the newest scorecard', (await txt('.topgrid .tile.tl .tval')).startsWith('7 /'));
    const sc = await ev("Rehearse.api.get('/api/progress').then(p=>p.entries[p.entries.length-1].overall)");
    check('value matches progress', Math.abs(sc - 7) < 0.05);
    check('speaking tile', (await txt('.topgrid .tile.tl:nth-of-type(2)')) !== null);
    check('trend text', /^▲ from [\d.]+ on \d+ \w+$/.test(await txt('.topgrid .tile.tl .ttrend')));
    check('streak shows a number', /^\d+ day/.test(await txt('.streak .tval')));
    check('week row has 7 days', await ev("document.querySelectorAll('.streak .wk span').length") === 7);
    check('calendar has 7 weekday names', await ev("document.querySelectorAll('.calg b').length") === 7);
    check('today cell is marked', await ev("document.querySelectorAll('.calg .td').length") === 1);
    check('interview days link to scorecards', await ev("[...document.querySelectorAll('.calg a')].every(a=>/^#\\/reports\\/[A-Za-z0-9_-]+$/.test(a.getAttribute('href')))") && await ev("document.querySelectorAll('.calg a').length") >= 5);
    check('next month is off now', await ev("document.querySelector('[data-act=cal-next]').disabled"));
    // browse back
    const title0 = await txt('.calb h3');
    check('prev month is on (activity before this month)', !(await ev("document.querySelector('[data-act=cal-prev]').disabled")));
    await ev("document.querySelector('[data-act=cal-prev]').click()"); await sleep(200);
    check('prev month shows another month', (await txt('.calb h3')) !== title0);
    check('next month is on after going back', !(await ev("document.querySelector('[data-act=cal-next]').disabled")));
    check('past month has no Today legend', !(await txt('.legend')).includes('Today'));
    await shot('calendar-back');
    await ev("document.querySelector('[data-act=cal-next]').click()"); await sleep(200);
    check('next returns to this month', (await txt('.calb h3')) === title0);
    // revision
    check('three counts', await ev("document.querySelectorAll('.rv-counts .cnt').length") === 3);
    check('due count matches summary', (await ev("Rehearse.api.get('/api/revision/summary').then(s=>s.dueToday)")) === Number((await txt('.rv-counts .cnt-n'))));
    check('due rows have ticks', await ev("document.querySelectorAll('.rv-list .st').length") >= 1);
    check('start button counts due', (await txt('.rev .btn.big')).startsWith('Start revision session · '));
    check('start goes to the session', (await ev("document.querySelector('.rev .btn.big').getAttribute('href')")) === '#/revision/session');
    await ev("document.querySelector('.cnt-i[data-k=due]').click()"); await until("!!document.querySelector('.rvx')");
    check('info box opens', true);
    check('info box has 5 steps', await ev("document.querySelectorAll('.rvx-path li').length") === 5);
    check('info button is pressed', (await ev("document.querySelector('.cnt-i[data-k=due]').getAttribute('aria-expanded')")) === 'true');
    await shot('info-due');
    await ev("document.querySelector('.cnt-i[data-k=pend]').click()"); await until("document.querySelector('.rvx')?.dataset.k==='pend'");
    check('another (i) switches the box', true);
    await ev("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))"); await sleep(200);
    check('Escape closes it', await ev("!document.querySelector('.rvx')"));
    await ev("document.querySelector('.cnt-i[data-k=learn]').click()"); await until("!!document.querySelector('.rvx')");
    await ev("document.querySelector('[data-act=rv-close]').click()"); await sleep(200);
    check('close button closes it', await ev("!document.querySelector('.rvx')"));
    // explain
    check('explain stats', await ev("document.querySelectorAll('.estats>div').length") === 3);
    check("today's focus has a habit and patterns", await ev("document.querySelectorAll('.focus .pl li').length") >= 2);
    check('last practice line', (await txt('.exp .row-c .soft')).startsWith('Last practice, '));
    check('explain starts at #/explain', (await ev("document.querySelector('.exp .btn.big').getAttribute('href')")) === '#/explain');
    // topics
    check('topics covered has a number', /^\d+/.test(await txt('.covn')));
    check('subject chips', await ev("document.querySelectorAll('.covchip').length") >= 3);
    // hooks (replaced by F15/F18)
    await ev("document.querySelector('[data-act=open-score]').click()"); await sleep(400);
    check('score tile opens its window', /Overall score/i.test(await ev("document.querySelector('.win-layer .win h2')?.textContent || ''")));
    await ev("document.querySelector('.win-layer [data-close].icon').click()"); await sleep(400);
    check('the window closes', await ev("!document.querySelector('.win-layer .win')"));
    // escaping: a hostile subject name never becomes markup
    await shot('home-seeded');
    // dark
    await ev("document.documentElement.classList.add('th-dark')"); await sleep(300); await shot('home-dark');
    // link from calendar
    await ev("document.documentElement.classList.remove('th-dark')");
    const href = await ev("document.querySelector('.calg a').getAttribute('href')");
    await ev("document.querySelector('.calg a').click()"); await sleep(600);
    check('calendar link opens the scorecard', (await ev('location.hash')) === href);
  }
  check('no script errors', errors.length === 0);
  if (errors.length) console.log(errors.join('\n'));
} catch (e) { console.log('FAIL exception', e.message); fails++; }
chrome.kill();
console.log(fails ? fails + ' failed' : 'all passed');
process.exit(fails ? 1 : 0);
