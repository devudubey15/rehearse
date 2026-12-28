// Browser flow for F15: opens the screens through the DevTools protocol, stubs /api/chat (no real AI).
import {spawn} from 'node:child_process';
import fs from 'node:fs';
const OUT = process.argv[2], BASE = 'http://127.0.0.1:42017/';
const PORT = 9347;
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
const txt = sel => ev(`document.querySelector(${JSON.stringify(sel)})?.innerText.replace(/\\s+/g,' ').trim()`);
const click = sel => ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});e.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}))})()`);   // SVG links have no click()
// A synthetic drag and drop: the page listens to dragstart, dragover, drop and dragend.
const drag = (fromSel, toSel) => ev(`(() => { const dt = new DataTransfer(); const f = document.querySelector(${JSON.stringify(fromSel)});
  f.dispatchEvent(new DragEvent('dragstart', {bubbles: true, dataTransfer: dt}));
  const t = document.querySelector(${JSON.stringify(toSel)});
  t.dispatchEvent(new DragEvent('dragover', {bubbles: true, cancelable: true, dataTransfer: dt}));
  t.dispatchEvent(new DragEvent('drop', {bubbles: true, cancelable: true, dataTransfer: dt}));
  f.dispatchEvent(new DragEvent('dragend', {bubbles: true, dataTransfer: dt})); return true; })()`);
try {
  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', {width: +(process.argv[3] || 1280), height: +(process.argv[4] || 900), deviceScaleFactor: 1, mobile: false});
  await send('Page.addScriptToEvaluateOnNewDocument', {source: "try{localStorage.setItem('rehearse-theme','light')}catch(e){}"});
  await send('Fetch.enable', {patterns: [{urlPattern: '*/api/chat'}]});
  await send('Page.navigate', {url: BASE + '#/home'});
  await sleep(2700); if (await ev("!!document.querySelector('[data-act=take-over]')")) await ev("document.querySelector('[data-act=take-over]').click()");
  await until("!!document.querySelector('#home-root')"); await sleep(1800);
  const prog = await ev("Rehearse.api.get('/api/progress')");
  const n = prog.entries.length;

  // Overall score window
  await click('[data-act=open-score]'); await until("!!document.querySelector('.win-layer .hw-chart')");
  check('score window title', (await txt('.win-layer .win-head h2')) === 'Overall score');
  check('one dot per interview', await ev("document.querySelectorAll('.win-layer .hw-chart a.pt').length") === n);
  check('one row per interview, newest first', await ev("document.querySelectorAll('.win-layer a.irow').length") === n);
  const newest = prog.entries[n - 1].scorecard;
  check('newest row links to its scorecard', (await ev("document.querySelector('.win-layer a.irow').getAttribute('href')")) === '#/reports/' + newest);
  check('stats show now / change / to go', (await txt('.win-layer .hw-stats')).includes('Now ·') && /to go|Strong/.test(await txt('.win-layer .hw-stats')));
  check('Strong line is drawn', (await ev("document.querySelector('.win-layer .hw-chart').textContent")).includes('Strong · 8'));
  check('chart fits the window (no sideways scroll)', await ev("(()=>{const b=document.querySelector('.win-layer .win-body');return b.scrollWidth<=b.clientWidth+1})()"));
  await ev("document.querySelector('.win-layer .hw-chart a.pt:last-child').dispatchEvent(new MouseEvent('mouseover',{bubbles:true}))");
  await sleep(1500); await shot('score-light');
  await ev("document.documentElement.classList.add('th-dark')"); await sleep(300); await shot('score-dark');
  await ev("document.documentElement.classList.remove('th-dark')");
  await click('.win-layer .hw-chart a.pt:last-child'); await sleep(500);
  check('a dot opens its scorecard and closes the window', (await ev('location.hash')) === '#/reports/' + newest && await ev("!document.querySelector('.win-layer')"));
  await send('Page.navigate', {url: 'about:blank'}); await send('Page.navigate', {url: BASE + '#/home'}); await sleep(2200);
  if (await ev("!!document.querySelector('[data-act=take-over]')")) await ev("document.querySelector('[data-act=take-over]').click()");
  await until("!!document.querySelector('#home-root')"); await sleep(1800);

  // Speaking window
  await click('[data-act=open-speaking]'); await until("!!document.querySelector('.win-layer .hw-chart')");
  check('speaking window title', (await txt('.win-layer .win-head h2')) === 'Speaking');
  check('five small charts or notes', await ev("document.querySelectorAll('.win-layer .hw-fig').length") === 5);
  check('how you explain has a chart', await ev("document.querySelectorAll('.win-layer .hw-fig svg polyline').length") >= 1);
  check('confidence line is marked an estimate', (await txt('.win-layer .hw-conf') || '').startsWith('Confidence (estimate):'));
  check('speaking list has figure columns', (await txt('.win-layer .hw-head')).includes('Fillers / min'));
  await sleep(1500); await ev("document.querySelector('.win-layer .win-body').scrollTop=330"); await sleep(200); await shot('speaking-light');
  await ev("document.documentElement.classList.add('th-dark')"); await sleep(300); await shot('speaking-dark');
  await ev("document.documentElement.classList.remove('th-dark')");
  await send('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27}); await sleep(400);
  check('Escape closes it', await ev("!document.querySelector('.win-layer')"));

  // Subjects window
  await click('[data-act=open-subjects]'); await until("!!document.querySelector('.win-layer .slist .subj')");
  check('subjects title', (await txt('.win-layer .win-head h2')) === 'Topics covered');
  const subs = await ev("document.querySelectorAll('.win-layer .slist .subj').length");
  check('subjects listed', subs >= 2);
  check('the weakest subject is open', await ev("document.querySelectorAll('.win-layer .tw.open').length") === 1);
  check('closed subject hides its topics from tab order', await ev("getComputedStyle(document.querySelector('.win-layer .tw:not(.open)')).visibility") === 'hidden');
  await ev("document.querySelector('.win-layer .tw:not(.open)').previousElementSibling.querySelector('.chevb').click()"); await sleep(400);
  check('a click opens another subject', await ev("document.querySelectorAll('.win-layer .tw.open').length") === 2);
  check('aria-expanded follows', await ev("document.querySelectorAll('.win-layer .chevb[aria-expanded=true]').length") === 2);
  await shot('subjects-light');
  await ev("document.documentElement.classList.add('th-dark')"); await sleep(300); await shot('subjects-dark');
  await ev("document.documentElement.classList.remove('th-dark')");
  // rename with the pencil
  const first = await ev("(()=>{const r=document.querySelector('.win-layer .tw.open .trow2');return {id:r.dataset.tid,name:r.querySelector('.tname>span').innerText}})()");
  await click(`.win-layer .rn-b[data-tid="${first.id}"]`); await sleep(150);
  check('the pencil shows a text box with the name', (await ev("document.querySelector('.win-layer input[data-rn]').value")) === first.name);
  await ev("(()=>{const i=document.querySelector('.win-layer input[data-rn]');i.value='Renamed by test';})()");
  await send('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r'}); await sleep(700);
  check('rename saved (server)', (await ev(`Rehearse.api.get('/api/topics').then(t=>t.subjects.flatMap(s=>s.topics).find(x=>x.id===${JSON.stringify(first.id)}).name)`)) === 'Renamed by test');
  check('status line with Undo', (await txt('.win-layer .estatus')).includes('Renamed') && await ev("!!document.querySelector('.win-layer [data-act=undo]')"));
  await click('.win-layer [data-act=undo]'); await sleep(700);
  check('Undo renames back', (await ev(`Rehearse.api.get('/api/topics').then(t=>t.subjects.flatMap(s=>s.topics).find(x=>x.id===${JSON.stringify(first.id)}).name)`)) === first.name);
  // Escape in the box cancels and keeps the window
  await click(`.win-layer .rn-b[data-tid="${first.id}"]`); await sleep(100);
  await send('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27}); await sleep(300);
  check('Escape in the box cancels only the rename', await ev("!document.querySelector('.win-layer input[data-rn]') && !!document.querySelector('.win-layer .slist')"));
  // rename to an existing name
  const two = await ev("(()=>{const rs=[...document.querySelectorAll('.win-layer .tw.open')].flatMap(t=>[...t.querySelectorAll('.trow2')]).slice(0,2);return rs.map(r=>({id:r.dataset.tid,name:r.querySelector('.tname>span').innerText}))})()");
  await click(`.win-layer .rn-b[data-tid="${two[0].id}"]`); await sleep(100);
  await ev(`(()=>{document.querySelector('.win-layer input[data-rn]').value=${JSON.stringify(two[1].name)}})()`);
  await send('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r'}); await sleep(600);
  check('a name that exists says to merge instead', (await txt('.win-layer .estatus')).includes('already exists'));
  // move by dragging onto a subject row
  const mv = await ev("(()=>{const subs=[...document.querySelectorAll('.win-layer .subj')].map(s=>s.dataset.sid);const r=document.querySelector('.win-layer .tw.open .trow2');return {id:r.dataset.tid,name:r.querySelector('.tname>span').innerText,from:r.closest('.tw').dataset.sid,to:subs.find(s=>s!==r.closest('.tw').dataset.sid)}})()");
  await ev(`(()=>{const dt=new DataTransfer();const f=document.querySelector('.win-layer .trow2[data-tid="${mv.id}"]');f.dispatchEvent(new DragEvent('dragstart',{bubbles:true,dataTransfer:dt}));window.__bar=!!document.querySelector('.win-layer .dragbar');})()`);
  check('dragging shows the row of subjects', await ev('window.__bar === true'));
  await shot('subjects-drag');
  await ev(`(()=>{const dt=new DataTransfer();const chip=[...document.querySelectorAll('.win-layer .dchip')].find(c=>c.dataset.dropSub===${JSON.stringify(mv.to)});chip.dispatchEvent(new DragEvent('dragover',{bubbles:true,cancelable:true,dataTransfer:dt}));chip.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt}));})()`); await sleep(800);
  check('move saved (server)', (await ev(`Rehearse.api.get('/api/topics').then(t=>t.subjects.find(s=>s.topics.some(x=>x.id===${JSON.stringify(mv.id)})).name)`)) === mv.to);
  check('the drag bar is gone after the drop', await ev("!document.querySelector('.win-layer .dragbar')"));
  await click('.win-layer [data-act=undo]'); await sleep(700);
  check('Undo moves it back', (await ev(`Rehearse.api.get('/api/topics').then(t=>t.subjects.find(s=>s.topics.some(x=>x.id===${JSON.stringify(mv.id)})).name)`)) === mv.from);
  // merge: drop one topic on another of the same subject, after a confirm
  const same = await ev("(()=>{for(const t of document.querySelectorAll('.win-layer .tw')){const rs=[...t.querySelectorAll('.trow2')];if(rs.length>=2)return rs.slice(0,2).map(r=>({id:r.dataset.tid,name:r.querySelector('.tname>span').innerText}))}return null})()");
  if (same) {
    const before = await ev("Rehearse.api.get('/api/topics').then(t=>t.subjects.flatMap(s=>s.topics).length)");
    await drag(`.win-layer .trow2[data-tid="${same[0].id}"]`, `.win-layer .trow2[data-tid="${same[1].id}"]`); await sleep(500);
    check('merge asks first', (await txt('.win-layer.win-layer .win.small .win-head h2')) === 'Merge these topics?' || await ev("[...document.querySelectorAll('.win-layer h2')].some(h=>h.innerText==='Merge these topics?')"));
    await ev("[...document.querySelectorAll('.win-layer [data-ok]')].pop().click()"); await sleep(900);
    check('merge saved (one topic fewer)', (await ev("Rehearse.api.get('/api/topics').then(t=>t.subjects.flatMap(s=>s.topics).length)")) === before - 1);
  } else check('(no subject with two topics to merge)', true);
  await send('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27}); await sleep(900);
  check('closing after a change refreshes Home', await ev("!document.querySelector('.win-layer')") && !!(await txt('.covgo')));
  await shot('home-after');
  check('no script errors', errors.length === 0);
  if (errors.length) console.log(errors.join('\n'));
} catch (e) { console.log('FAIL exception', e.message); fails++; }
chrome.kill();
console.log(fails ? fails + ' failed' : 'all passed');
process.exit(fails ? 1 : 0);
