// Drives an SQL query problem (F22) in a Technical round in headless Chrome against the night test server: the plan gets an
// SQL topic with a problem from the bank, the screen switches to the problem + editor when the interviewer gives it,
// Run and Submit show result tables (the sandbox cannot start in the night session, so /api/run/sql is answered here),
// the query is saved and survives a reload, the screen goes back to normal when the topic is over, and the scorecard
// has the SQL account. The AI is faked in the page, so no AI is used. Run on a fresh server:
//   ~/rehearse-front-night/serve.sh start --fresh
//   node frontend/tests/e2e/sql-flow.mjs <out-dir> [--url http://127.0.0.1:42017/]
import {spawn, execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
const ui = args.indexOf('--url');
const URL_ = (ui >= 0 ? args.splice(ui, 2)[1] : 'http://127.0.0.1:42017/').replace(/\/?$/, '/');
const [OUT] = args;
if (!OUT) { console.error('usage: node sql-flow.mjs <out-dir> [--url …]'); process.exit(2); }
fs.mkdirSync(OUT, {recursive: true});
const sleep = ms => new Promise(r => setTimeout(r, ms));
const TOKEN = execFileSync(path.join(os.homedir(), 'rehearse-front-night/serve.sh'), ['token']).toString().trim();
const get = async p => { const r = await fetch(URL_ + p.replace(/^\//, ''), {headers: {'X-MI-Token': TOKEN}}); return r.status === 204 ? null : r.json(); };

const port = 9600 + Math.floor(Math.random() * 300);
const profile = path.join(os.homedir(), 'rehearse-front-night/scratch/chrome-f22');
const chrome = spawn('google-chrome', ['--headless=new', '--mute-audio', '--remote-debugging-port=' + port, '--user-data-dir=' + profile, '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars', 'about:blank'], {stdio: 'ignore'});
const problems = [], checks = [];
let ws, seq = 0;
const pending = new Map();
const ok = (cond, what, extra) => { checks.push((cond ? 'ok   ' : 'FAIL ') + what + (cond || extra === undefined ? '' : ' → ' + JSON.stringify(extra))); if (!cond) problems.push('check failed: ' + what); };

const CONFIG = {providers: [
  {id: 'gemini', account: 'gemini', name: 'Google Gemini', ready: true, vision: true, models: {fast: 'g-fast', main: 'g-main', best: 'g-best'}},
  {id: 'groq', account: 'groq', name: 'Groq', ready: true, vision: false, models: {fast: 'q-fast', main: 'q-main', best: 'q-best'}},
], chain: ['gemini', 'groq']};







const FAKE = `(() => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const A = window.__ai = window.__ai || {log: [], turns: []};
  const api = Rehearse.api;
  const allowed = p => { const i = p.lastIndexOf('Your possible moves this turn:'); return [...p.slice(i).matchAll(/^- ([a-z_]+):/gm)].map(m => m[1]); };
  function piece(p) {
    const conv = (p.split('The conversation of this part:')[1] || '').split('\\nInstructions')[0].trim().split('\\n');
    let lastQ = ''; const qs = [];
    for (const l of conv) { if (l.startsWith('Interviewer: ')) lastQ = l.slice(13); else if (l.startsWith('Candidate')) qs.push({q: lastQ, said: l.replace(/^Candidate[^:]*: /, '')}); }
    const title = (p.match(/The part: topic "([^"]+)"/) || [])[1] || 'Introduction';
    const o = {title, subject: /SQL/.test(title) ? 'SQL' : 'Java', score: 7, note: 'Solid.', learn: [], questions: qs.map(x => ({q: x.q, gist: 'g', said: x.said.slice(0, 60), score: 4, missed: [], better: 'b', revise: 'r', explain: null, star: null, english: [], hindi: []}))};
    if (p.includes('sqlNote')) o.sqlNote = {approach: 'Distinct salaries, skip the top one.', clean: 'Readable.', answers: 'Explained ties well.'};
    return o;
  }
  api.chat = async req => {
    const p = req.prompt || '';
    const kind = /account of one part/.test(p) ? 'piece' : /Now put it together/.test(p) ? 'final' : /private question plan/.test(p) ? 'plan' : 'turn';
    A.log.push({kind, prompt: p, at: Date.now()});
    let text;
    if (kind === 'plan') text = JSON.stringify({interviewer: {name: 'Neha Sharma', title: 'Senior Software Engineer'}, topics: [
      {title: 'Core Java', subject: 'Java', part: 'tech', kind: 'talk', questions: ['What is a HashMap?'], keyPoints: ['buckets']},
      {title: 'SQL queries', subject: 'SQL', part: 'tech', kind: 'sql', questions: ['What is the difference between INNER and LEFT JOIN?'], keyPoints: ['unmatched rows']},
      {title: 'Spring basics', subject: 'Spring', part: 'tech', kind: 'talk', questions: ['What is dependency injection?'], keyPoints: ['inversion']}]});
    else if (kind === 'piece') text = JSON.stringify(piece(p));
    else if (kind === 'final') text = JSON.stringify({overall: 6.2, verdict: 'Lean hire', summary: 'Good.', strengths: ['Clean query'], improve: ['Say the tricky cases'], top3: [], nextSteps: ['More SQL'], communicationNotes: 'Fine.', english: {score: 6, phrases: [], flow: {}}, yourQuestions: ''});
    else {
      const step = A.turns.shift() || {move: 'followup', say: 'Okay. Tell me more.'};
      const al = allowed(p), move = al.includes(step.move) ? step.move : al[0];
      A.moves = (A.moves || []).concat([{want: step.move, got: move, al}]);
      text = JSON.stringify({score: null, verdict: 'n/a', missed: '', note: '', move}) + '\\nSAY: ' + step.say;
    }
    if (req.onText) req.onText({text});
    return {text, provider: req.provider, model: 'fake', id: 'fake'};
  };
  return true;
})()`;

const setQuery = text => `(() => { const t = document.querySelector('#cd-ta'); t.value = ${JSON.stringify(text)}; t.dispatchEvent(new Event('input', {bubbles: true})); return true; })()`;

// The sandbox cannot start inside the night session, so Run and Submit are answered here in the shape of
// docs/api/11-sql.md. A query without DISTINCT gives the wrong amount on the sample data; "-- tie" makes the "ties"
// data sets wrong; "salry" is a database error. The real runs are tested by the backend (SqlRunsTest, ProblemBankTest).
const fakeSql = b => {
  const q = b.query || '';
  const exp = {columns: ['second_highest'], rows: [['60000.00']], truncated: false};
  const results = (b.datasets || []).map(d => {
    if (/salry/.test(q)) return {id: d.id, status: 'error', error: 'Column "SALRY" not found; SQL statement: ' + q.slice(0, 30), expected: exp};
    let bad = !/DISTINCT/i.test(q) && d.id === 'sample';
    if (/-- tie/.test(q) && /tie|equal/.test(d.id)) bad = true;
    return bad ? {id: d.id, status: 'wrong', yours: {columns: ['second_highest'], rows: [['75000.00']], truncated: false}, expected: exp} : {id: d.id, status: 'pass', yours: exp, expected: exp};
  });
  return {results, passed: results.filter(r => r.status === 'pass').length, total: results.length};
};
const REAL = await get('/api/problems/second-highest-salary');

try {
  let wsUrl;
  for (let i = 0; i < 60 && !wsUrl; i++) {
    try { wsUrl = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t => t.type === 'page')?.webSocketDebuggerUrl; } catch (e) { /* not up yet */ }
    if (!wsUrl) await sleep(200);
  }
  ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pending.set(id, {res, rej}); ws.send(JSON.stringify({id, method, params})); });
  const json = (requestId, obj) => send('Fetch.fulfillRequest', {requestId, responseCode: 200, responseHeaders: [{name: 'Content-Type', value: 'application/json'}], body: Buffer.from(JSON.stringify(obj)).toString('base64')});
  ws.onmessage = m => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) { const p = pending.get(msg.id); pending.delete(msg.id); msg.error ? p.rej(new Error(msg.error.message)) : p.res(msg.result); return; }
    const p = msg.params || {};
    if (msg.method === 'Fetch.requestPaused') {
      const u = p.request.url;
      if (/\/api\/config$/.test(u)) json(p.requestId, CONFIG);
      else if (/\/api\/run\/status/.test(u)) json(p.requestId, globalThis.NO_SANDBOX ? {sandbox: false, java: true, javac: true, sql: false, reason: 'bubblewrap is not installed', install: 'sudo apt install bubblewrap'} : {sandbox: true, java: true, javac: true, sql: true, reason: null, install: null});
      else if (/\/api\/run\/sql/.test(u)) json(p.requestId, fakeSql(JSON.parse(p.request.postData || '{}')));
      else if (/\/api\/problems\?/.test(u)) json(p.requestId, {problems: [REAL].map(x => ({id: x.id, kind: 'sql', title: x.title, difficulty: x.difficulty, topics: x.topics, exp: x.exp, solveMinutes: x.solveMinutes}))});
      else if (/\/api\/models/.test(u)) json(p.requestId, {models: ['g-fast'], info: {'g-fast': {context: 32768}}});
      else if (/\/api\/chat/.test(u)) { problems.push('a real /api/chat call: ' + u); send('Fetch.fulfillRequest', {requestId: p.requestId, responseCode: 400, responseHeaders: [{name: 'Content-Type', value: 'application/json'}], body: Buffer.from(JSON.stringify({code: 'no_key', message: 'Blocked by the test.'})).toString('base64')}); }
      else send('Fetch.continueRequest', {requestId: p.requestId});
      return;
    }
    if (msg.method === 'Runtime.exceptionThrown') problems.push('exception: ' + (p.exceptionDetails.exception?.description || p.exceptionDetails.text));
    if (msg.method === 'Runtime.consoleAPICalled' && p.type === 'error') problems.push('console.error: ' + p.args.map(a => a.value ?? a.description).join(' '));
    const w409 = msg.method === 'Log.entryAdded' && /api\/window/.test(p.entry.url || '') && /409/.test(p.entry.text);
    if (msg.method === 'Log.entryAdded' && !w409 && p.entry.level === 'error') problems.push('log: ' + p.entry.text + ' ' + (p.entry.url || ''));
  };
  const ev = async expr => { const r = await send('Runtime.evaluate', {expression: expr, awaitPromise: true, returnByValue: true}); if (r.exceptionDetails) throw new Error(expr.slice(0, 80) + ' -> ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text)); return r.result.value; };
  const waitFor = async (expr, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ev(expr)) return true; await sleep(80); } return false; };
  const shot = async name => fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from((await send('Page.captureScreenshot', {format: 'png'})).data, 'base64'));
  const size = (w, h) => send('Emulation.setDeviceMetricsOverride', {width: w, height: h, deviceScaleFactor: 1, mobile: false});
  const click = sel => ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) throw new Error('no ' + ${JSON.stringify(sel)}); e.click(); return true; })()`);
  const phase = () => ev(`Rehearse.Live.L && Rehearse.Live.L.phase`);
  const answer = async text => {
    await waitFor(`Rehearse.Live.L && Rehearse.Live.L.phase === 'answer' && !document.querySelector('#ans').disabled`);
    await ev(`document.querySelector('#ans').focus(), true`);
    await send('Input.insertText', {text});
    await send('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r'});
    await send('Input.dispatchKeyEvent', {type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13});
  };
  const queue = items => ev(`(window.__ai.turns.push(...${JSON.stringify(items)}), true)`);
  const dialogOk = async () => { await waitFor(`!!document.querySelector('.win [data-ok]')`); await click('.win [data-ok]'); await sleep(250); };
  const noSideways = async what => ok(await ev(`document.documentElement.scrollWidth <= innerWidth`), 'no sideways scroll: ' + what);
  const takeOver = async () => { if (await waitFor(`!!document.querySelector('[data-act=take-over]') || (window.Rehearse && Rehearse.api.writer === true)`, 8000) && await ev(`!!document.querySelector('[data-act=take-over]')`)) await click('[data-act=take-over]'); await waitFor(`Rehearse.api.writer === true`); };

  await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable');
  await send('Fetch.enable', {patterns: [{urlPattern: '*/api/problems*', requestStage: 'Request'}, {urlPattern: '*/api/run/sql*', requestStage: 'Request'}, {urlPattern: '*/api/config', requestStage: 'Request'}, {urlPattern: '*/api/models*', requestStage: 'Request'}, {urlPattern: '*/api/chat*', requestStage: 'Request'}, {urlPattern: '*/api/run/status*', requestStage: 'Request'}]});
  await size(1280, 800);
  await send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-motion', value: 'reduce'}]});
  await send('Page.navigate', {url: URL_ + '#/home'});
  await takeOver();
  await ev(FAKE);
  await ev(`Rehearse.api.put('/api/settings', {type: 'industry', role: 'Java Developer', exp: 'fresher', round: 'technical', style: 'professional', mins: 20, practice: false, intro: false, speed: 'fast', voiceOn: false, company: ''}).then(() => true)`);

  // 1. Start: the plan prompt asks for kind "sql", the SQL topic gets a problem from the bank (SQL-01)
  await queue([{move: 'next_topic', say: 'Welcome. Let us begin with Core Java. What is a HashMap?'}]);
  await ev(`Rehearse.navigate('#/interview?start=1'), true`);
  ok(await waitFor(`Rehearse.Live.L && Rehearse.Live.L.phase === 'answer'`, 15000), 'the plan is made and the interviewer asks first');
  const planPrompt = await ev(`window.__ai.log.find(x => x.kind === 'plan').prompt`);
  ok(/kind: "sql"/.test(planPrompt), 'the plan prompt tells the AI it may mark a topic "sql"');
  const plan = await ev(`Rehearse.Live.L.iv.plan`);
  const stopic = plan.topics.findIndex(t => t.kind === 'sql');
  ok(stopic === 1 && plan.topics[1].sql === 'q1' && plan.sqlProblems.length === 1 && !plan.sqlProblems[0].datasets && plan.sqlProblems[0].reference.query, 'the SQL topic has its problem (kept without data sets)', plan.topics.map(t => t.kind + ':' + t.sql));
  ok(await ev(`!document.querySelector('.iv-cd') && getComputedStyle(document.querySelector('.cd-ed')).display === 'none'`), 'the normal interview layout shows: no editor yet');
  ok(await ev(`!!document.querySelector('.iv-main')`), 'normal layout class');

  // 2. The interviewer talks about the topic, then gives the problem: the screen changes by itself (SQL-03)
  await queue([{move: 'next_topic', say: 'Good. Now SQL. Explain INNER and LEFT JOIN.'}, {move: 'problem', say: 'Write a query that returns the second highest salary. The tables are on your screen. Which table will you use, and how?'}]);
  await answer('A HashMap stores key value pairs in buckets.');
  ok(await waitFor(`Rehearse.Live.L.iv.state.topic === 1 && Rehearse.Live.L.phase === 'answer'`, 8000), 'the interviewer moves to the SQL topic');
  ok(await ev(`!document.querySelector('.iv-cd')`), 'still the normal layout while it only talks about joins');
  await answer('INNER JOIN keeps only matching rows, LEFT JOIN keeps all rows of the left table.');
  ok(await waitFor(`!!document.querySelector('.iv-cd.iv-sql [data-r=cd-problem] .cd-title')`, 8000), 'the screen switches to the problem and the editor by itself');
  const before = await ev(`window.__ai.log.filter(x => x.kind === 'turn').pop().prompt`);
  ok(/query problem on a screen the candidate will see/.test(before), 'the directive said it may give the query problem (SQL-07)');
  ok(!/The SQL problem on the candidate/.test(before), 'the problem was not in that prompt (it was not given yet)');
  ok(await ev(`document.querySelector('.cd-title').textContent`) === REAL.title, 'the problem title');
  ok(await ev(`document.querySelectorAll('.sq-t').length`) === 1 && await ev(`document.querySelectorAll('.cd-prob .sq-t tbody tr').length`) === 4, 'the table with its sample rows stays on screen (SQL-02)');
  ok(/id.*INT.*PK/.test(await ev(`document.querySelector('.cd-prob .sq-t thead').innerText`)), 'columns show their type and key');
  ok(await ev(`document.querySelector('[data-r=cd-file]').textContent`) === 'query.sql · MySQL syntax', 'the editor is the SQL editor');
  ok(/Technical round.*SQL query.*Topic 2 of 3: SQL queries/.test(await ev(`document.querySelector('[data-r=cd-bar]').innerText`)), 'the bar names the round and the topic');
  ok(await ev(`document.querySelector('[data-r=cd-sandbox]').textContent`) === 'Sandbox on', 'the sandbox is on');
  ok(await ev(`document.querySelector('#cd-ta').value`) === '', 'the editor starts empty');
  ok(await ev(`document.querySelector('.cd-res').innerText.includes('Submit also checks hidden data') && document.querySelectorAll('.sq-hid li').length >= 3`), 'the kinds of hidden data are listed before Submit');
  ok(!(await ev(`document.querySelector('.cd-prob').innerText`)).includes('OFFSET 1'), 'the reference query is not on screen');
  await shot('01-problem-light');
  await noSideways('sql 1280');

  // 3. Run on the sample data: a wrong result shows both tables, the differing cell is marked (SQL-04)
  await ev(setQuery('SELECT MAX(salary) AS second_highest FROM employee WHERE salary < (SELECT MAX(salary) FROM employee)'));
  await click('[data-act=cd-run]');
  ok(await waitFor(`!!document.querySelector('.cd-res .sq-t td.bad')`, 8000), 'a wrong result marks the cell that differs');
  const res = await ev(`document.querySelector('.cd-res').innerText`);
  ok(/Run · sample data/.test(res) && /Your result/.test(res) && /Expected/.test(res) && /1 row differs/.test(res), 'Run shows your result and the expected one', res);
  await shot('02-run-wrong-light');
  const it0 = await ev(`Rehearse.Live.sqlItem()`);
  ok(it0.runs === 1 && it0.last.sample[0] === 0 && !it0.submit && it0.startedMs !== null, 'the run is kept with the problem');

  // 4. A database error shows as it is (SQL-04); the interviewer sees the result, not the hidden data
  await ev(setQuery('SELECT salry FROM employee'));
  await click('[data-act=cd-run]');
  ok(await waitFor(`!!document.querySelector('.cd-res .sq-err')`, 8000), 'a database error shows');
  ok(/Column "SALRY" not found/.test(await ev(`document.querySelector('.sq-err').textContent`)), 'with the database\'s own message');

  // 5. Fix it and Submit: hidden data runs too; the failing kind shows (SQL-04, SCORE-13)
  await ev(setQuery('SELECT (SELECT DISTINCT salary FROM employee WHERE salary IS NOT NULL ORDER BY salary DESC LIMIT 1 OFFSET 1) AS second_highest -- tie'));
  await queue([{move: 'followup', say: 'You passed the sample. What if two employees share the top salary?'}]);
  await click('[data-act=cd-submit]');
  ok(await waitFor(`!!document.querySelector('.sq-hid li.fail')`, 8000), 'Submit marks the kinds of hidden data that failed');
  const sub = await ev(`document.querySelector('.cd-res').innerText`);
  ok(/hidden data sets passed/.test(sub) && /failed on/i.test(sub), 'it says how many hidden sets passed and what failed', sub);
  ok(await ev(`[...document.querySelectorAll('.sq-hid li.fail')].map(x => x.textContent).join()`).then(x => /Ties/.test(x)), 'Ties failed');
  ok(await ev(`!!document.querySelector('.sq-hid li.ok')`), 'and the others passed');
  ok(!/INSERT INTO/.test(await ev(`document.body.innerText`)), 'the hidden data itself is never shown');
  ok(await waitFor(`Rehearse.Live.L.turns.filter(t => t.isCode).length === 1 && Rehearse.Live.L.phase === 'answer'`, 8000), 'Submit adds a line to the conversation and the interviewer answers');
  const tp = await ev(`window.__ai.log.filter(x => x.kind === 'turn').pop().prompt`);
  ok(/The SQL problem on the candidate/.test(tp) && /query right now/.test(tp) && /second_highest/.test(tp), 'the turn prompt has the problem and the query (SQL-07)');
  ok(/failed on: Ties/.test(tp) && /hidden data sets passed/.test(tp), 'and the last result with the failed kind');
  ok(/Ask ONE question about it: a tricky case/.test(tp), 'the directive asks about a tricky case after Submit');
  ok(!/INSERT INTO/.test(tp), 'the hidden data is not in the prompt');
  await shot('03-submit-light');
  const mid = await get('/api/interview');
  ok(mid.editor && /DISTINCT/.test(mid.editor.query) && mid.editor.code === null, 'the query is saved with the interview', mid.editor);

  // 6. A reload keeps the problem, the query and the run (INT-19)
  await ev(`Rehearse.Live.flushCode()`);
  await send('Page.navigate', {url: 'about:blank'});
  await send('Page.navigate', {url: URL_ + '#/interview'});
  await takeOver();
  await ev(FAKE);
  ok(await waitFor(`!!document.querySelector('.iv-cd.iv-sql .cd-title') && Rehearse.Live.L && Rehearse.Live.L.phase === 'answer'`, 15000), 'after a reload the problem and the editor are back');
  ok(/DISTINCT/.test(await ev(`document.querySelector('#cd-ta').value`)), 'with the query');
  ok(await ev(`Rehearse.Live.sqlItem().submit.hidden[1] > 0`), 'and the last Submit is kept');

  // 7. Next topic: the screen goes back to the normal interview (SQL-03)
  await queue([{move: 'next_topic', say: 'Thank you. Let us move to Spring. What is dependency injection?'}]);
  await answer('Then both rows should be returned as the top salary and the second one is the next lower amount.');
  ok(await waitFor(`Rehearse.Live.L.iv.state.topic === 2 && Rehearse.Live.L.phase === 'answer'`, 8000), 'the interviewer moves on');
  ok(await waitFor(`!document.querySelector('.iv-cd') && getComputedStyle(document.querySelector('.cd-ed')).display === 'none'`, 5000), 'the screen is the normal interview again');
  await ev(`Rehearse.Live.saved().then(() => true)`);
  const it1 = await get('/api/interview');
  ok(it1.sql && Object.values(it1.sql.items)[0].endedMs !== null && /DISTINCT/.test(Object.values(it1.sql.items)[0].query), 'the problem is closed with its time and query', it1.sql);
  await shot('04-back-to-normal');

  // 8. End → the scorecard has the SQL account (SCORE-13)
  await answer('Dependency injection means the container gives an object what it needs.');
  await waitFor(`Rehearse.Live.L.turns.length >= 9`, 8000);
  await click('.iv-tools [data-act=end]'); await dialogOk();
  ok(await waitFor(`location.hash.startsWith('#/reports/')`, 30000), 'the scorecard is built and opens');
  const id = (await ev(`location.hash`)).split('/').pop().split('?')[0];
  const sc = await get('/api/scorecards/' + id);
  const e = sc.evaluation.sql;
  ok(e.length === 1 && e[0].problem === 'second-highest-salary', 'one SQL entry', e.map(x => x.problem));
  ok(e[0].results.sample[1] > 0 && e[0].results.hidden && e[0].results.hidden[1] > 0 && e[0].failedOn.includes('ties'), 'it has the sample and hidden counts and the failed kind', e[0].results);
  ok(e[0].approach === 'Distinct salaries, skip the top one.' && e[0].clean === 'Readable.' && e[0].answers === 'Explained ties well.', 'and the AI\'s account of approach, cleanliness and answers');
  ok(e[0].reference.query && e[0].reference.explanation && e[0].reference.other && /DISTINCT/.test(e[0].query), 'the right query, an explanation, another way and the candidate\'s query');
  ok(e[0].minutes.taken !== null && e[0].minutes.expected === REAL.solveMinutes, 'minutes taken and expected');
  const pt = await ev(`window.__ai.log.filter(x => x.kind === 'piece').map(x => x.prompt).find(p => /sqlNote/.test(p))`);
  ok(/final query/.test(pt) && !/INSERT INTO/.test(pt), 'the scorecard prompt for the SQL part has the query');
  ok(sc.evaluation.questions.every(q => q.kind === 'question'), 'the questions of an SQL topic stay ordinary questions (they can be revised)');
  await waitFor(`!!document.querySelector('.secs')`, 8000);
  ok(await ev(`[...document.querySelectorAll('.secs summary, .secs button, .secs h2, .secs h3')].some(x => /SQL query/.test(x.textContent))`), 'the scorecard screen has an SQL query section');
  await ev(`[...document.querySelectorAll('.secs button, .secs summary')].find(x => /SQL query/.test(x.textContent)).click(), true`);
  await sleep(400);
  const scr = await ev(`document.querySelector('.secs').innerText`);
  ok(/Failed on/.test(scr) && /Ties/.test(scr) && /Distinct salaries/.test(scr), 'its details say what failed and the approach', scr.slice(0, 400));
  await shot('05-scorecard');

  // 9. A computer without the sandbox: Run and Submit are off, the interviewer reads the query (SQL-05)
  globalThis.NO_SANDBOX = true;
  await queue([{move: 'next_topic', say: 'Welcome. Core Java first: what is a HashMap?'}, {move: 'next_topic', say: 'Now SQL. What is a LEFT JOIN?'}, {move: 'problem', say: 'Write the second highest salary query. Which tables do you need?'}]);
  await ev(`Rehearse.navigate('#/interview?start=1'), true`);
  ok(await waitFor(`Rehearse.Live.L && Rehearse.Live.L.phase === 'answer'`, 15000), 'a new interview starts');
  await answer('A map of keys and values.');
  await waitFor(`Rehearse.Live.L.iv.state.topic === 1 && Rehearse.Live.L.phase === 'answer'`, 8000);
  await answer('It keeps all rows of the left table.');
  ok(await waitFor(`!!document.querySelector('.iv-sql .cd-off')`, 8000), 'without a sandbox the results area explains it');
  const off = await ev(`document.querySelector('.cd-off').innerText`);
  ok(/Run and Submit are off/.test(off) && /sudo apt install bubblewrap/.test(off), 'with what to install', off);
  ok(await ev(`document.querySelector('[data-act=cd-run]').disabled && document.querySelector('[data-act=cd-submit]').disabled`), 'Run and Submit are disabled');
  ok(await ev(`document.querySelector('[data-r=cd-sandbox]').textContent`) === 'Sandbox off', 'the bar says the sandbox is off');
  await shot('06-no-sandbox');
  await size(1024, 700);
  await sleep(300);
  await noSideways('sql 1024');
  await shot('07-1024');
  await size(1280, 800);
  await ev(`document.documentElement.classList.add('th-dark'), true`);
  await sleep(200);
  await shot('08-dark');
  await click('.iv-tools [data-act=end]'); await dialogOk();
  await waitFor(`!Rehearse.Live.L || Rehearse.Live.L.phase === 'reporting' || location.hash.startsWith('#/reports/')`, 20000);
} catch (e) {
  problems.push('script: ' + (e && e.stack || e));
} finally {
  try { ws && ws.close(); } catch (e) { /* closed */ }
  chrome.kill();
}
console.log(checks.join('\n'));
console.log(problems.length ? '\nPROBLEMS:\n' + problems.join('\n') : '\nall good');
process.exit(problems.length ? 1 : 0);
