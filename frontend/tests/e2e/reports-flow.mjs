// Browser flow for F10: opens the screens through the DevTools protocol, stubs /api/chat (no real AI).
import {spawn} from 'node:child_process';
import fs from 'node:fs';
const OUT = process.argv[2], BASE = 'http://127.0.0.1:42017/';
const PORT = 9341;
fs.mkdirSync(OUT, {recursive: true});
const chrome = spawn('google-chrome', ['--headless=new', '--mute-audio', '--no-sandbox', `--remote-debugging-port=${PORT}`, '--user-data-dir=/home/devu/rehearse-front-night/scratch/chrome-f10flow', '--window-size=1280,900', 'about:blank'], {stdio: 'ignore'});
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
try {
  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', {width: 1280, height: 900, deviceScaleFactor: 1, mobile: false});
  await send('Page.addScriptToEvaluateOnNewDocument', {source: "try{localStorage.setItem('rehearse-theme','light')}catch(e){}"});
  await send('Fetch.enable', {patterns: [{urlPattern: '*/api/chat'}, {urlPattern: '*/api/config'}]});
  await send('Page.navigate', {url: BASE + '#/reports'});
  await sleep(1500);
  const takeOver = async () => { await sleep(1200); if (await ev("!!document.querySelector('[data-act=take-over]')")) await ev("document.querySelector('[data-act=take-over]').click()"); await until('Rehearse.api.writer === true'); await sleep(1000); await ev("window.__chat=[];Rehearse.api.chat=async req=>{window.__chat.push(req.prompt);return {text:JSON.stringify({score:4,reason:'The answer names the right idea and gives an example.'}),provider:'fake',model:'m',id:'x'}}"); };
  await takeOver();
  await until("!!document.querySelector('.scr-main')");
  check('newest scorecard shows', await ev("document.querySelector('.scr-main h1').textContent") === 'Hire');
  check('list has 8 rows', await ev("document.querySelectorAll('.scr .pi').length") === 8);
  check('today row has the Mistakes label', (await ev("document.querySelector('.scr .pi em')?.textContent")) === 'Mistakes: not started');
  check('older row has no label', await ev("document.querySelectorAll('.scr .pi em').length") === 1);
  check('sections closed', await ev("document.querySelectorAll('.scr .secb').length") === 0);
  await ev("document.querySelector('.scr .area').click()");
  await until("document.querySelectorAll('.scr .secb').length===1");
  check('area opens its section', await ev("document.querySelectorAll('.scr .secb').length") === 1);
  await ev("document.querySelector('.scr .qbtn').click()");
  await until("!!document.querySelector('.scr .qd')");
  check('question opens with Recheck', await ev("!!document.querySelector('.scr [data-act=recheck]')"));
  await shot('q-open');
  // recheck: stubbed AI
  await ev("document.querySelector('.scr [data-act=recheck]').click()");
  await until("!!document.querySelector('.scr .rc') && document.querySelector('.scr [data-act=recheck]').textContent.trim()==='Rechecked'", 15000);
  check('recheck saved and marked', await ev("Rehearse.api.get('/api/scorecards/'+document.querySelector('.scr .pi.on').getAttribute('href').split('/').pop()).then(s=>(s.evaluation.questions||[]).filter(q=>q.rechecked).length)") === 1);
  check('recheck used the AI once', await ev('window.__chat.length') === 1);
  const sc = await ev("Rehearse.api.get('/api/scorecards/'+location.hash.split('/')[2]||'')").catch(() => null);
  // reopen via the list: a second Recheck is refused
  await shot('after-recheck');
  // Show weak
  const allRows = await ev("document.querySelectorAll('.scr .qrow').length");
  const weakWord = await ev("document.querySelector('.scr [data-act=qf][data-v=weak]').textContent");
  await ev("document.querySelector('.scr [data-act=qf][data-v=weak]').click()"); await sleep(200);
  const weakRows = await ev("document.querySelectorAll('.scr .qrow').length");
  check('weak filter shows only the weak answers', weakRows > 0 && weakRows < allRows && weakWord.endsWith('· ' + weakRows));
  // Other sections
  for (const k of ['eng', 'ex', 'yq', 'ai']) { await ev(`document.querySelector('.scr .sech[data-k=${k}]').click()`); }
  await sleep(400); await shot('sections');
  check('English section has patterns box', await ev("!!document.querySelector('.scr #sec-eng')"));
  // SCORE-26 / ENG-02: the scorecard follows the questions
  const engText = await ev("document.querySelector('#sec-eng').closest('.sec').innerText");
  check('English mistakes: Your patterns lists Past tense for projects', /Your patterns[\s\S]*Past tense for projects/i.test(engText));
  check('English mistakes: New this time has Hindi word order with 2 of 5 samples', /New this time[\s\S]*Hindi word order[\s\S]*2 of 5 samples/i.test(engText));
  check('English mistakes: every sample names its question', /Q1 How does a HashMap work/.test(engText) && !/Question not recorded/.test(engText));
  check('English mistakes: a hidden pattern is not listed', !/Saying "basically"/.test(engText));
  check('English mistakes: other corrections listed', /Other corrections[\s\S]*I did this in my college/i.test(engText));
  check('every open section starts with what it shows and ends with what to do', await ev("[...document.querySelectorAll('.scr .secb')].every(b => b.querySelector('.scr-intro'))") && /What to do next:/.test(engText));
  check('collapsed English line says the main finding', /Past tense for projects in 1 answer/.test(await ev("document.querySelector('.sech[data-k=eng] .sm').textContent")));
  const exText = await ev("document.querySelector('#sec-ex').closest('.sec').innerText");
  check('How you explain sums up by question', /In Q\d .*(and|answers \()/.test(exText) && /the main point came late/.test(exText));
  await ev("document.querySelector('[data-act=qf][data-v=all]').click()"); await sleep(150);
  await ev("[...document.querySelectorAll('.scr .qbtn')].find(b => b.dataset.n === '2').click()"); await sleep(200);
  const q3 = await ev("document.querySelector('.scr .qbtn[data-n=\"2\"]').closest('.qrow').innerText");
  check('question row starts with your answer, the right answer and where you went wrong (SCORE-27)', /Your answer[\s\S]*The right answer[\s\S]*Where you went wrong/i.test(q3) && !/Your English in this answer/i.test(q3), q3.slice(0, 400));
  check('your answer is your own words, not the short summary', !/What you said, short\./.test(q3));
  await ev("document.querySelector('.scr .qbtn[data-n=\"2\"]').closest('.qrow').querySelector('[data-act=qmore]').click()"); await sleep(200);
  const qText = await ev("document.querySelector('.scr .qbtn[data-n=\"2\"]').closest('.qrow').innerText");
  check('the folded line opens how you explained it and your English', /How you explained it/i.test(qText) && /The main point came at the end|Clear: the answer came first/.test(qText) && /Your English in this answer[\s\S]*I used Redis for the cache/i.test(qText));
  await shot('by-question');
  await ev("document.querySelector('.scr [data-act=patterns]').click()");
  await until("!!document.querySelector('.win') && /English patterns/.test(document.querySelector('.win').textContent)");
  check('All your patterns opens the patterns window', true);
  await ev("document.querySelector('.win [data-close]').click()"); await sleep(300);
  check('the window closes and the scorecard stays', (await ev('location.hash')).startsWith('#/reports') && !(await ev("!!document.querySelector('.win')")));
  const oldId = await ev("Rehearse.api.get('/api/scorecards').then(r=>r.scorecards[r.scorecards.length-1].id)");
  await send('Page.navigate', {url: 'about:blank'}); await sleep(200);
  await send('Page.navigate', {url: BASE + '#/reports/' + oldId}); await takeOver(); await until("!!document.querySelector('.scr-main')");
  await ev("document.querySelector('.sech[data-k=eng]').click()"); await ev("document.querySelector('.sech[data-k=qs]').click()"); await sleep(200);
  await ev("document.querySelector('.scr .qbtn').click()"); await sleep(200);
  const oldEng = await ev("document.querySelector('#sec-eng').closest('.sec').innerText");
  check('an old scorecard still shows its English, without question names', /Question not recorded/.test(oldEng) && /I have 2 projects/.test(oldEng) && /Past tense for projects/.test(oldEng));
  check('an old scorecard question row has no English part', !/Your English in this answer/.test(await ev("document.querySelector('.scr .qrow.open').innerText")));
  await shot('old-scorecard');
  await send('Page.navigate', {url: 'about:blank'}); await sleep(200);
  await send('Page.navigate', {url: BASE + '#/reports'}); await takeOver(); await until("!!document.querySelector('.scr-main')");
  // revision picks on today's card: none addable in the seed -> add a pick scenario below with another card
  // Copy
  await ev("document.querySelector('.scr [data-act=copy]').click()"); await sleep(500);
  check('copy gives a message', /^(Copied|Could not copy)/.test(await ev("document.querySelector('.scr .tools .scr-s2')?.textContent || ''")));
  // revision picks: remove one auto item so it can be added again by hand (SCORE-25)
  const todayId = await ev("Rehearse.api.get('/api/scorecards').then(r=>r.scorecards[0].id)");
  const revs = await ev("Rehearse.api.get('/api/revision').then(r=>r.items.filter(i=>i.from==='" + todayId + "').map(i=>i.id))");
  check('seed: today has auto revision items', revs.length > 0);
  await ev("Rehearse.api.del('/api/revision/" + revs[0] + "')");
  await send('Page.navigate', {url: 'about:blank'}); await sleep(200);
  await send('Page.navigate', {url: BASE + '#/reports'}); await takeOver(); await until("!!document.querySelector('.scr-main')");
  check('picks list shows the removed one, pre-checked and Recommended', await ev("!!document.querySelector('.scr-pk .pkrow input:checked') && /Recommended/.test(document.querySelector('.scr-pk').textContent)"));
  const label = await ev("document.querySelector('.scr-pk [data-act=addpicks]').textContent.trim()");
  check('button says Add 1 topic', label === 'Add 1 topic to revision list');
  await shot('picks');
  await ev("document.querySelector('.scr-pk [data-act=addpicks]').click()");
  await until("/Added 1 topic/.test(document.querySelector('.scr-pk').textContent)");
  check('added message and folded line', await ev("/already in your revision list/.test(document.querySelector('.scr-pk').textContent)"));
  const back = await ev("Rehearse.api.get('/api/revision').then(r=>r.items.filter(i=>i.id==='" + revs[0] + "'&&i.status!=='removed'&&i.addedBy==='user').length)");
  check('the item is back with addedBy user', back === 1);
  // Another card (managerial HR): red flags, competencies
  const ids = await ev("Rehearse.api.get('/api/scorecards').then(r=>r.scorecards.map(s=>s.id+':'+s.round).join(','))");
  const hrId = ids.split(',').find(x => x.endsWith(':managerial')).split(':')[0];
  await send('Page.navigate', {url: 'about:blank'}); await sleep(200);
  await send('Page.navigate', {url: BASE + '#/reports/' + hrId}); await takeOver();
  await until("!!document.querySelector('.scr-main')");
  check('HR card has no revision picks (not today)', await ev("!document.querySelector('.scr-pk')"));
  check('HR card has Red flags and Competencies', await ev("!!document.querySelector('#sec-flags') && !!document.querySelector('#sec-comp')"));
  await ev("document.querySelector('.sech[data-k=flags]').click()"); await ev("document.querySelector('.sech[data-k=comp]').click()"); await ev("document.querySelector('.sech[data-k=qs]').click()");
  await sleep(300); await shot('hr');
  // Practise weak topics
  await ev("document.querySelector('[data-act=practise]')?.click()"); await sleep(1200);
  check('Practise weak topics opens Prepare with Weak topics', (await ev('location.hash')) === '#/prepare');
  const st = await ev("Rehearse.api.get('/api/settings')");
  check('settings: notes + weak + from scorecard', st.type === 'notes' && st.ask === 'weak' && st.weak && st.weak.from === 'scorecard' && st.weak.topics.length > 0);
  // Delete with Undo
  await send('Page.navigate', {url: 'about:blank'}); await sleep(200);
  await send('Page.navigate', {url: BASE + '#/reports/' + hrId}); await takeOver(); await until("!!document.querySelector('.scr-main')");
  await ev("document.querySelector('[data-act=delete]').click()"); await until("!!document.querySelector('.win [data-ok]')");
  await ev("document.querySelector('.win [data-ok]').click()");
  await until("document.querySelectorAll('.scr .pi').length===7 && !!document.querySelector('.toast .tbtn')", 8000);
  check('deleted: list has 7 and an Undo toast', await ev("document.querySelectorAll('.scr .pi').length===7 && /Undo/.test(document.querySelector('.toast .tbtn').textContent)"));
  await ev("document.querySelector('.toast .tbtn').click()");
  await until("document.querySelectorAll('.scr .pi').length===8", 8000);
  check('Undo brings it back', await ev("Rehearse.api.get('/api/scorecards').then(r=>r.scorecards.some(s=>s.id==='" + hrId + "') && document.querySelectorAll('.scr .pi').length===8)"));
  check('no script errors', errors.length === 0);
  if (errors.length) console.log(errors);
} catch (e) { console.log('ERROR', e.message); fails++; }
ws.close(); chrome.kill();
console.log(fails ? fails + ' failed' : 'all ok'); process.exit(fails ? 1 : 0);
