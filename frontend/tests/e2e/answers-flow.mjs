// Browser flow for F19: My answers (#/answers) and My stories (#/stories), no real AI (/api/chat is stubbed).
// Usage: node answers-flow.mjs <out-dir> [w h]   (needs a FRESH seed: serve.sh start --fresh && node seed.mjs)
import {spawn} from 'node:child_process';
import fs from 'node:fs';
const OUT = process.argv[2], BASE = 'http://127.0.0.1:42017/';
const W = +process.argv[3] || 1280, H = +process.argv[4] || 900, DARK = process.env.THEME === 'dark';
const PORT = 9359;
fs.mkdirSync(OUT, {recursive: true});
const chrome = spawn('google-chrome', ['--headless=new', '--mute-audio', '--no-sandbox', `--remote-debugging-port=${PORT}`, '--user-data-dir=/home/devu/rehearse-front-night/scratch/chrome-answers-f19', `--window-size=${W},${H}`, 'about:blank'], {stdio: 'ignore'});
const sleep = ms => new Promise(r => setTimeout(r, ms));
let tabs; for (let i = 0; i < 40; i++) { try { tabs = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); break; } catch { await sleep(250); } }
const tab = tabs.find(t => t.type === 'page');
const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const pending = new Map(); const errors = [];
ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } else if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text); else if (d.method === 'Fetch.requestPaused') handlePaused(d.params); };
const send = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({id: i, method, params})); });
const calls = [];
let failChat = false;
const reply = (rid, code, type, body) => send('Fetch.fulfillRequest', {requestId: rid, responseCode: code, responseHeaders: [{name: 'content-type', value: type}], body: Buffer.from(body).toString('base64')});
const ANSWER = {answer: 'I expect a salary between 6 and 8 lakh a year. I have two years of experience with Spring Boot, and I am open to talk about the full package.', keyPoints: ['6 to 8 lakh a year', 'two years with Spring Boot', 'open to the full package']};
const STORY = {parts: {situation: 'Our team had two people for one lead role.', task: 'I wanted to lead the release.', action: 'I wrote down what the release needed and offered to share the work.', result: 'We shipped on time and the release had zero rollbacks.', learning: 'Writing down the needs ends the argument.'},
  keyPoints: ['two people, one lead role', 'I offered to share the work', 'shipped on time, zero rollbacks'], competencies: ['ownership', 'stakeholders']};
function handlePaused(p) {
  const u = new URL(p.request.url);
  if (u.pathname === '/api/chat') {
    if (failChat) { reply(p.requestId, 503, 'application/json', JSON.stringify({code: 'rate_limited', message: 'limited', retryAt: Date.now() + 3600000})); return; }
    const pr = JSON.parse(p.request.postData || '{}').prompt || '';
    calls.push(pr);
    let out;
    if (pr.includes('practised saying a prepared answer')) out = pr.includes('Story parts') ? {keyPointsHit: [0, 2], partsHit: ['situation', 'action', 'result']} : {keyPointsHit: [0, 1]};
    else if (pr.includes('behavioural interview questions')) out = pr.includes('at most 3 short') ? {questions: ['What exactly did you do?', 'What was the result? Any number?']} : STORY;
    else out = ANSWER;
    reply(p.requestId, 200, 'text/plain', JSON.stringify(out));
  } else if (u.pathname === '/api/config') reply(p.requestId, 200, 'application/json', JSON.stringify({providers: [{id: 'fake', name: 'Fake AI', ready: true, needsKey: false, hasKey: false, models: {fast: 'f', main: 'm', best: 'b'}, vision: false}], chain: ['fake']}));
  else send('Fetch.continueRequest', {requestId: p.requestId});
}
const ev = async expr => { const r = await send('Runtime.evaluate', {expression: expr, awaitPromise: true, returnByValue: true}); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400)); return r.result.result.value; };
const until = async (expr, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(120); } throw new Error('timeout: ' + expr); };
let fails = 0; const check = (name, ok) => { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) fails++; };
const shot = async name => { const r = await send('Page.captureScreenshot', {format: 'png', captureBeyondViewport: true}); fs.writeFileSync(`${OUT}/${name}.png`, Buffer.from(r.result.data, 'base64')); };
const api = path => ev("fetch('" + path + "',{headers:{'X-MI-Token':document.querySelector('meta[name=mi-token]').content}}).then(r=>r.json()).then(d=>JSON.stringify(d))").then(JSON.parse);
const go = async hash => { await send('Page.navigate', {url: 'about:blank'}); await sleep(200); await send('Page.navigate', {url: BASE + hash}); await sleep(1200); if (await ev("!!document.querySelector('[data-act=take-over]')")) await ev("document.querySelector('[data-act=take-over]').click()"); await sleep(1000); };
const click = sel => ev("document.querySelector('" + sel + "').click()");
const setVal = (sel, text, evt = 'input') => ev("(()=>{const t=document.querySelector('" + sel + "');t.value=" + JSON.stringify(text) + ";t.dispatchEvent(new Event('" + evt + "',{bubbles:true}));})()");
const typeIn = async (sel, text) => { await until("!!document.querySelector('" + sel + "')"); await setVal(sel, text, 'input'); await setVal(sel, text, 'change'); };
const pick = title => ev("(()=>{const b=[...document.querySelectorAll('.ma-slist button')].find(x=>x.querySelector('strong').textContent===" + JSON.stringify(title) + ");if(!b)return false;b.click();return true})()");
const txt = sel => ev("document.querySelector('" + sel + "') ? document.querySelector('" + sel + "').innerText : ''");
try {
  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', {width: W, height: H, deviceScaleFactor: 1, mobile: false});
  await send('Page.addScriptToEvaluateOnNewDocument', {source: `try{localStorage.setItem('rehearse-theme','${DARK ? 'dark' : 'light'}')}catch(e){}`});
  await send('Fetch.enable', {patterns: [{urlPattern: '*/api/chat'}, {urlPattern: '*/api/config'}]});

  // ---- My answers
  await go('#/prepare');
  await until("!!document.querySelector('a[href=\"#/answers\"]')");
  check('prepare: links to My answers', true);
  await go('#/answers');
  await until("!!document.querySelector('.ma-slist')");
  check('answers: title and the two-way switch', await ev("document.querySelector('.ma h1').textContent") === 'My answers' && await ev("document.querySelectorAll('.ma-seg a').length") === 2);
  const n0 = await ev("document.querySelectorAll('.ma-slist li').length");
  check('answers: list has the fixed questions and the saved ones (' + n0 + ')', n0 >= 7);
  check('answers: first is Tell me about yourself, Ready', (await txt('.ma-slist li:first-child')).includes('Tell me about yourself') && (await txt('.ma-slist li:first-child')).includes('Ready'));
  check('answers: the ready count is shown', /\d of \d+ ready/.test(await txt('.ma-ready')));
  check('answers: first answer shows its text, key points and tries', await ev("!!document.querySelector('[data-answer]')") && (await ev("document.querySelectorAll('.ma-keys li').length")) >= 2 && (await ev("document.querySelectorAll('.ma-tries tbody tr').length")) >= 1);
  await shot('answers-first');
  // write a new answer
  check('answers: salary picked', await pick('Expected salary'));
  await until("!!document.querySelector('[data-draft]')");
  check('answers: no answer yet, so no practice section', !(await ev("!!document.querySelector('[data-act=practise]')")));
  await click('[data-act=write]');
  check('answers: writing with an empty box asks for words', /few words/.test(await txt('.ma-err')));
  await typeIn('[data-draft]', 'Mujhe 6 se 8 lakh chahiye, 2 saal Spring Boot ka experience hai, package pe baat kar sakta hoon');
  await click('[data-act=write]');
  await until("!!document.querySelector('[data-answer]')", 10000);
  check('answers: the answer is written and shown', (await ev("document.querySelector('[data-answer]').value")).startsWith('I expect a salary'));
  check('answers: key points shown', (await ev("document.querySelectorAll('.ma-keys li').length")) === 3);
  const prompt = calls[calls.length - 1];
  check('answers: the prompt holds the user\'s words and the rule to use only their facts', prompt.includes('Spring Boot ka experience') && /Never invent/.test(prompt));
  let mine = await api('/api/my-answers');
  const sal = mine.answers.find(a => a.kind === 'salary');
  check('answers: one saved salary item only', mine.answers.filter(a => a.kind === 'salary').length === 1);
  check('answers: saved on the server with draft, answer and key points', sal && sal.draft.includes('lakh') && sal.answer.startsWith('I expect') && sal.keyPoints.length === 3);
  check('answers: list says Ready now', (await ev("[...document.querySelectorAll('.ma-slist li')].find(l=>l.innerText.includes('Expected salary')).innerText")).includes('Ready'));
  await shot('answers-written');
  // edit the answer
  await setVal('[data-answer]', 'I expect 6 to 8 lakh a year.', 'input'); await setVal('[data-answer]', 'I expect 6 to 8 lakh a year.', 'change'); await sleep(600);
  mine = await api('/api/my-answers');
  check('answers: an edit of the answer is saved', mine.answers.find(a => a.kind === 'salary').answer === 'I expect 6 to 8 lakh a year.');
  // practise
  await click('[data-act=practise]');
  await until("!!document.querySelector('[data-typed]')");
  check('answers: practice box with Check disabled while empty', await ev("document.querySelector('[data-act=pcheck]').disabled"));
  await typeIn('[data-typed]', 'So basically I would like around six to eight lakh a year because I have two years with Spring Boot, and I can talk about the package.');
  await shot('answers-practise');
  await click('[data-act=pcheck]');
  await until("!!document.querySelector('.ma-pbox .ma-checks')", 10000);
  check('answers: result shows key points that came up and missed', /2 of 3 key points/.test(await txt('.ma-pbox')) && (await ev("document.querySelectorAll('.ma-checks li.no').length")) === 1);
  check('answers: filler words counted without AI', /2 filler words/.test(await txt('.ma-pbox')));
  mine = await api('/api/my-answers/' + sal.id);
  check('answers: the try is saved with hits and fillers', mine.practice.length === 1 && mine.practice[0].keyPointsHit.join() === '0,1' && mine.practice[0].fillers === 2);
  await shot('answers-result');
  await click('[data-act=pcancel]'); await sleep(300);
  check('answers: the try is in the table with what was missed', (await ev("document.querySelectorAll('.ma-tries tbody tr').length")) === 1 && /missed: open to the full package/.test(await txt('.ma-tries')));
  // the AI is not free: the words stay
  failChat = true;
  check('answers: Why this company picked', await pick('Why this company?'));
  await until("!!document.querySelector('[data-draft]')");
  const companyLocked = await ev("document.querySelector('[data-act=write]').disabled");
  check('answers: without a company name the button is off and says why', companyLocked && /company name/.test(await txt('.ma-note')));
  check('answers: Expected salary again, then Write it again with no AI', await pick('Expected salary'));
  await until("!!document.querySelector('[data-draft]')");
  await click('[data-act=write]');
  await until("!!document.querySelector('.ma-err')", 10000);
  check('answers: no AI shows a message and keeps the words', /Try again in a moment|limited|No AI/i.test(await txt('.ma-err')) && (await ev("document.querySelector('[data-draft]').value")).includes('lakh'));
  failChat = false;
  // add a project and delete it with Undo
  await click('[data-act=add-project]');
  await until("!!document.querySelector('[data-add]')");
  await setVal('[data-add]', 'Library app'); await click('[data-ok]');
  await until("!![...document.querySelectorAll('.ma-slist strong')].find(x=>x.textContent.includes('Library app'))");
  check('answers: an added project is in the list and selected', (await txt('.ma-ph h2')).includes('Library app'));
  await shot('answers-added');
  await click('[data-act=delete]');
  await until("!!document.querySelector('.win-layer [data-ok]')"); await click('.win-layer [data-ok]');
  await until("!document.querySelector('.ma-slist') || ![...document.querySelectorAll('.ma-slist strong')].find(x=>x.textContent.includes('Library app'))");
  check('answers: delete asks first, then it is gone with an Undo toast', await ev("!!document.querySelector('#toasts .tbtn')"));
  await click('#toasts .tbtn'); await sleep(900);
  check('answers: Undo brings it back into the list', await ev("!![...document.querySelectorAll('.ma-slist strong')].find(x=>x.textContent.includes('Library app'))"));
  mine = await api('/api/my-answers');
  check('answers: the project is back on the server', mine.answers.some(a => a.project === 'Library app'));

  // ---- My stories
  await go('#/stories');
  await until("!!document.querySelector('.ma-cgrid')");
  check('stories: 10 competencies in the grid', await ev("document.querySelectorAll('.ma-cgrid li').length") === 10);
  check('stories: a competency with no story is marked', (await ev("document.querySelectorAll('.ma-cgrid li.none').length")) >= 1 && /No story yet|Draft only/.test(await txt('.ma-cgrid')));
  check('stories: 8 kinds in the list', (await ev("document.querySelectorAll('.ma-slist li').length")) >= 8);
  check('stories: the ready count is shown', /\d of \d+ ready/.test(await txt('.ma-ready')));
  check('stories: first story shows 5 parts', (await ev("document.querySelectorAll('.ma-told li').length")) === 5);
  await shot('stories-first');
  check('stories: a draft story shows what is missing', await pick('A failure or mistake') && (await ev("document.querySelectorAll('.ma-told .miss').length")) >= 1);
  await shot('stories-draft');
  check('stories: Ownership story picked', await pick('Ownership beyond your role'));
  await typeIn('[data-draft]', 'Release ke liye lead nahi tha, do log the, maine kaam baat diya');
  await click('[data-act=write]');
  await until("!!document.querySelector('[data-qa]')", 10000);
  check('stories: the AI asks 2 short questions first', (await ev("document.querySelectorAll('[data-qa]').length")) === 2);
  await shot('stories-questions');
  await setVal('[data-qa="0"]', 'Maine release ki list banayi aur kaam share kiya', 'input');
  await setVal('[data-qa="1"]', 'Time pe gaya, zero rollback', 'input');
  await click('[data-act=write-story]');
  await until("document.querySelectorAll('.ma-told li').length === 5", 10000);
  check('stories: the story is told in 5 parts', /situation/i.test(await txt('.ma-told')) && (await txt('.ma-told')).includes('zero rollbacks'));
  check('stories: the second call did not allow more questions and held the replies', calls[calls.length - 1].includes('Do not ask more questions') && calls[calls.length - 1].includes('zero rollback'));
  mine = await api('/api/my-answers?kind=story');
  const st = mine.answers.find(a => a.storyKind === 'ownership');
  check('stories: saved with parts, follow-ups and competencies', st && st.parts.action.includes('wrote down') && st.followUps.length === 2 && st.competencies.join() === 'ownership,stakeholders');
  check('stories: only one saved story for this kind (a blur and a click do not make two)', mine.answers.filter(a => a.storyKind === 'ownership').length === 1 && mine.answers.length === 4);
  check('stories: it counts as ready (Action and Result)', (await ev("[...document.querySelectorAll('.ma-slist li')].find(l=>l.innerText.includes('Ownership beyond')).innerText")).includes('Ready'));
  await shot('stories-written');
  await click('[data-act=practise]');
  await typeIn('[data-typed]', 'We were two people for one lead role. I wrote down what the release needed and offered to share the work. It shipped on time with zero rollbacks.');
  await click('[data-act=pcheck]');
  await until("document.querySelectorAll('.ma-pbox .ma-checks').length === 2", 10000);
  check('stories: result shows key points and the five parts', (await ev("document.querySelectorAll('.ma-checks')[1].querySelectorAll('li').length")) === 5 && (await ev("document.querySelectorAll('.ma-checks')[1].querySelectorAll('li.no').length")) === 2);
  mine = await api('/api/my-answers/' + st.id);
  check('stories: the try keeps partsHit', mine.practice.length === 1 && mine.practice[0].partsHit.join() === 'situation,action,result');
  await shot('stories-result');
  await click('[data-act=pcancel]'); await sleep(300);
  check('stories: Last practice line and part ticks', /Last practice/.test(await txt('.ma-prac')) && (await ev("document.querySelectorAll('.ma-prac .ma-checks li').length")) === 5);
  // a competency now has a ready story
  await go('#/stories');
  await until("!!document.querySelector('.ma-cgrid')");
  check('stories: the grid shows Story ready for Leadership-free ownership', /Story ready/.test(await ev("[...document.querySelectorAll('.ma-cgrid li')].find(l=>l.innerText.startsWith('Ownership')).innerText")));

  // ---- the AI is not free for a story
  failChat = true;
  check('stories: Helping a teammate picked', await pick('Helping a teammate'));
  const hadRec = await ev("!!document.querySelector('[data-draft]')");
  await typeIn('[data-draft]', 'Teammate ko Docker setup mein madad ki thi');
  await click('[data-act=write]');
  await until("!!document.querySelector('.ma-err')", 10000);
  check('stories: no AI shows a message', hadRec && /moment|limited|No AI/i.test(await txt('.ma-err')));
  failChat = false;

  check('no script errors', errors.length === 0);
  if (errors.length) console.log(errors.slice(0, 5));
} catch (e) { console.log('ERROR', e.message); fails++; try { await shot('error'); } catch {} }
console.log(fails ? fails + ' failed' : 'all ok');
ws.close(); chrome.kill();
process.exit(fails ? 1 : 0);
