// The Milestone 1 check (F11): the whole app on the jar, end to end, with no real AI.
//   node frontend-next/tests/drive.mjs <out-dir> [--keep]
// It (re)starts the night test server with a FRESH scratch data folder (serve.sh start --fresh), so do not seed first.
// A small fake AI server (OpenAI-compatible, on 127.0.0.1) is set up as the "custom" provider and made the only one
// in the backup list, so chat goes page → jar → provider → page for real. Every /api/chat request is also checked
// in Chrome: one for any other provider is blocked and fails the run.
// Steps: (1) old /api/store files in the data folder → the page calls POST /api/legacy/import once, the old note,
// scorecard and settings are there, a reload does not import again, the old scorecard opens; (2) Prepare → Start → a
// whole Industry interview with typed answers → End → the scorecard is built topic by topic, saved and shown;
// (3) a second window gets "already open in another window", takes over, and the first one learns on its next write.
// Screenshots (light and dark) in <out-dir>. The server is stopped at the end unless --keep.
import {spawn, execFileSync} from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
const KEEP = args.includes('--keep');
const [OUT] = args.filter(a => !a.startsWith('--'));
if (!OUT) { console.error('usage: node drive.mjs <out-dir> [--keep]'); process.exit(2); }
fs.mkdirSync(OUT, {recursive: true});
const NIGHT = path.join(os.homedir(), 'rehearse-front-night');
const SERVE = path.join(NIGHT, 'serve.sh');
const DATA = path.join(NIGHT, 'scratch/server/data/rehearse/data');
const URL_ = 'http://127.0.0.1:42017/';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const problems = [], checks = [];
const ok = (cond, what, extra) => { checks.push((cond ? 'ok   ' : 'FAIL ') + what + (cond || extra === undefined ? '' : ' → ' + JSON.stringify(extra).slice(0, 300))); if (!cond) problems.push('check failed: ' + what); };

// ---------- the fake AI (OpenAI chat API, streamed) ----------
const PLAN = {interviewer: {name: 'Neha Sharma', title: 'Senior Software Engineer'}, topics: [
  {title: 'Collections', subject: 'Java', questions: ['How does a HashMap find a key?'], keyPoints: ['hashCode', 'equals', 'buckets']},
  {title: 'SQL joins', subject: 'DBMS', questions: ['Which join keeps every customer, even without orders?'], keyPoints: ['LEFT JOIN', 'NULL']}]};
const TURNS = [
  {move: 'intro', say: 'Hi, I am Neha. Could you briefly introduce yourself?'},
  {move: 'next_topic', say: 'How does a HashMap find a key?'},
  {move: 'followup', say: 'What happens when two keys have the same hash?'},
  {move: 'next_topic', say: 'Which join keeps every customer, even without orders?'},
  {move: 'followup', say: 'And what do the order columns show for those customers?'},
];
const aiLog = [];
function kindOf(p) {
  return /account of one part/.test(p) ? 'piece' : /Now put it together/.test(p) ? 'final' : /private question plan/.test(p) ? 'plan'
    : /The next topic starts now/.test(p) ? 'topic' : 'turn';
}
function pieceReply(p) {
  const conv = (p.split('The conversation of this part:')[1] || '').split('\nInstructions')[0].trim().split('\n');
  let lastQ = ''; const qs = [];
  for (const l of conv) { if (l.startsWith('Interviewer: ')) lastQ = l.slice(13); else if (l.startsWith('Candidate')) qs.push({q: lastQ, said: l.replace(/^Candidate[^:]*: /, '')}); }
  const title = (p.match(/The part: topic "([^"]+)"/) || [])[1] || 'Introduction';
  const sc = title === 'Collections' ? 2 : 4;
  return {title, subject: title === 'Introduction' ? 'HR' : title === 'SQL joins' ? 'DBMS' : 'Java', score: sc * 2, note: 'Note on ' + title + '.',
    questions: qs.map(x => ({q: x.q, gist: 'What you said, short.', said: x.said.slice(0, 80), score: sc, missed: sc <= 2 ? ['equals() is checked after the hash'] : [],
      better: 'A strong short answer.', revise: 'Revise ' + title,
      explain: {score: sc <= 2 ? 2 : 4, checks: {answerFirst: sc > 2, order: true, example: false, length: true, close: false, onQuestion: true}, fix: 'Start with the answer.',
        better: sc <= 2 ? {parts: [{label: 'Answer', text: 'It hashes the key to pick a bucket.'}, {label: 'Reason', text: 'Then equals() finds the exact key.'}], changes: ['answer first']} : null},
      star: null, english: [{said: 'I am using it in my project last year', better: 'I used it in my project last year', why: 'Finished work is told in the past.', pattern: 'past_tense_projects'}],
      hindi: [], notesIssue: null})),
    learn: sc <= 2 ? qs.map((x, i) => ({kind: 'question', question: i, explanation: 'The right answer in a few plain lines.', example: 'For example, two keys in one bucket.', model: 'The model answer.'})) : []};
}
function reply(p) {
  const kind = kindOf(p);
  aiLog.push(kind);
  if (kind === 'plan') return JSON.stringify(PLAN);
  if (kind === 'piece') return 'Here it is:\n' + JSON.stringify(pieceReply(p));
  if (kind === 'final') return JSON.stringify({overall: 5.8, verdict: 'Lean hire', summary: 'You know the basics of both topics; say how equals() is used.', strengths: ['Clear introduction', 'Knew LEFT JOIN'], improve: ['Say how equals() is used', 'Answer first'], top3: [], nextSteps: ['Revise HashMap'], communicationNotes: 'Calm and clear.', english: {score: 6, phrases: ['The short answer is…'], flow: {fillers: 'Few.'}}, yourQuestions: ''});
  if (kind === 'topic') return JSON.stringify({questions: ['Suppose a lookup gets slow in production. What would you look at first?'], keyPoints: ['hashing']});
  const step = TURNS.shift() || {move: 'followup', say: 'Tell me a little more about that.'};
  const i = p.lastIndexOf('Your possible moves this turn:');
  const allowed = [...p.slice(i).matchAll(/^- ([a-z_]+):/gm)].map(m => m[1]);
  const move = allowed.includes(step.move) ? step.move : allowed[0];
  return JSON.stringify({score: null, verdict: 'n/a', missed: '', note: '', move}) + '\nSAY: ' + step.say;
}
const fakeAi = http.createServer((req, res) => {
  let body = '';
  req.on('data', c => { body += c; });
  req.on('end', async () => {
    if (req.method === 'GET' && req.url.endsWith('/models')) {
      res.writeHead(200, {'content-type': 'application/json'});
      res.end(JSON.stringify({data: ['fake-fast', 'fake-main', 'fake-best'].map(id => ({id, context_length: 32768}))}));
      return;
    }
    if (req.method !== 'POST' || !req.url.endsWith('/chat/completions')) { res.writeHead(404); res.end('{}'); return; }
    let j; try { j = JSON.parse(body); } catch (e) { res.writeHead(400); res.end('{"error":{"message":"bad json"}}'); return; }
    if (req.headers.authorization !== 'Bearer drive-test-key') { res.writeHead(401); res.end('{"error":{"message":"bad key"}}'); return; }
    const msg = j.messages && j.messages[0];
    const prompt = typeof msg.content === 'string' ? msg.content : msg.content.map(c => c.text || '').join('\n');
    const text = reply(prompt);
    res.writeHead(200, {'content-type': 'text/event-stream'});
    // A few pieces with small gaps, so the page really streams.
    const n = 4, size = Math.ceil(text.length / n);
    for (let k = 0; k < n; k++) {
      res.write('data: ' + JSON.stringify({choices: [{delta: {content: text.slice(k * size, (k + 1) * size)}}]}) + '\n\n');
      await sleep(40);
    }
    res.write('data: ' + JSON.stringify({choices: [], usage: {prompt_tokens: Math.round(prompt.length / 4), completion_tokens: Math.round(text.length / 4)}}) + '\n\n');
    res.end('data: [DONE]\n\n');
  });
});
await new Promise(r => fakeAi.listen(0, '127.0.0.1', r));
const AI_BASE = `http://127.0.0.1:${fakeAi.address().port}/v1`;

// ---------- the server, with an old /api/store in its data folder ----------
execFileSync(SERVE, ['start', '--fresh'], {stdio: 'inherit'});
const TOKEN = execFileSync(SERVE, ['token']).toString().trim();
const call = async (method, p, body) => {
  const r = await fetch(URL_ + p.replace(/^\//, ''), {method, headers: {'X-MI-Token': TOKEN, 'X-MI-Window': 'drive-node-0000000001', 'content-type': 'application/json'}, body: body === undefined ? undefined : JSON.stringify(body)});
  const t = await r.text();
  return {status: r.status, json: t ? JSON.parse(t) : null};
};
const get = async p => (await call('GET', p)).json;
if (!DATA.startsWith(path.join(NIGHT, 'scratch') + path.sep)) throw new Error('refusing to write outside the scratch folder');
const DAY = 86400000, now = Date.now();
const writeOld = (list, id, doc) => { fs.mkdirSync(path.join(DATA, list), {recursive: true}); fs.writeFileSync(path.join(DATA, list, id + '.json'), JSON.stringify(doc)); };
writeOld('meta', 'settings', {role: 'Backend Developer', exp: '1-3', round: 'technical', style: 'friendly', mins: 15, company: '', lang: 'en', intro: true, practice: false, provider: 'custom', speed: 'fast', voiceOn: false, voice: '', rate: 1});
writeOld('notes', 'old-java-notes', {name: 'java-basics.md', kind: 'md', size: 640, chars: 520, chunks: 2, on: true, resume: false, at: now - 30 * DAY});
writeOld('chunks', 'old-java-notes-0001', {note: 'old-java-notes', n: 1, title: 'Collections', text: 'A HashMap keeps keys in buckets. It picks the bucket from the hash code, then compares keys with equals().'});
writeOld('chunks', 'old-java-notes-0002', {note: 'old-java-notes', n: 2, title: 'Exceptions', text: 'Checked exceptions must be caught or declared. Unchecked ones extend RuntimeException.'});
writeOld('chunks', 'gone-note-0001', {note: 'gone-note', n: 1, title: 'Orphan', text: 'A section whose note was deleted.'});
const oldTurns = [{who: 'ai', text: 'Tell me about yourself.', via: 'typed', code: false}, {who: 'me', text: 'I build REST services in Java.', via: 'typed', code: false, meta: {score: 3, verdict: 'ok', missed: '', move: 'next_topic'}},
  {who: 'ai', text: 'What is a checked exception?', via: 'typed', code: false}, {who: 'me', text: 'One the compiler makes you handle.', via: 'typed', code: false, meta: {score: 4, verdict: 'good', missed: '', move: 'followup'}}];
writeOld('reports', 'old-report-1', {overall: 6.5, verdict: 'Lean hire', summary: 'Good basics, short answers.', strengths: ['Knew checked exceptions'], improve: ['Give an example'],
  communication: {score: 6, notes: 'Clear but short.'}, topics: [{name: 'Introduction', score: 6}, {name: 'Exceptions', score: 8}],
  questions: [{q: 'Tell me about yourself.', gist: 'Builds REST services.', score: 3, missed: ['the project'], better: 'Name one project and your part.', revise: 'Introduction'},
    {q: 'What is a checked exception?', gist: 'Compiler makes you handle it.', score: 4, missed: [], better: 'Add an example like IOException.', revise: 'Exceptions'}],
  next_steps: ['Practise the introduction'], at: now - 12 * DAY, mins: 15, settings: {role: 'Backend Developer', exp: '1-3', round: 'technical', style: 'friendly', mins: 15}, interviewer: {name: 'Arjun Rao', title: 'Engineer'}, stats: {answers: 2, words: 14}, turns: oldTurns});
writeOld('rindex', 'old-report-1', {at: now - 12 * DAY, verdict: 'Lean hire', overall: 6.5, role: 'Backend Developer', round: 'technical', mins: 15});
ok((await get('/api/status')).legacyStore === true, 'the server sees the old store');

// The fake AI as the only provider.
const cfg = await call('POST', '/api/config', {provider: 'custom', base: AI_BASE, models: {fast: 'fake-fast', main: 'fake-main', best: 'fake-best'}, key: 'drive-test-key'});
ok(cfg.status === 200, 'POST /api/config custom', cfg);
const chain = await call('PUT', '/api/ai/chain', {order: ['custom']});
ok(chain.status === 200 && JSON.stringify(chain.json.chain) === '["custom"]', 'the backup list is only the fake AI', chain);
const conf = await get('/api/config');
ok(JSON.stringify(conf).indexOf('drive-test-key') < 0, 'the key never comes back to the page');
ok((conf.providers.find(p => p.id === 'custom') || {}).ready === true, 'the custom provider is ready');

// ---------- Chrome ----------
const port = 9300 + Math.floor(Math.random() * 300);
const chrome = spawn('google-chrome', ['--headless=new', '--remote-debugging-port=' + port, '--user-data-dir=' + path.join(NIGHT, 'scratch/chrome-drive'), '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars', 'about:blank'], {stdio: 'ignore'});
let importCalls = 0;
const chatProviders = [];

async function connect(wsUrl, label) {
  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let seq = 0; const pending = new Map();
  const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pending.set(id, {res, rej}); ws.send(JSON.stringify({id, method, params})); });
  ws.onmessage = m => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) { const p = pending.get(msg.id); pending.delete(msg.id); msg.error ? p.rej(new Error(msg.error.message)) : p.res(msg.result); return; }
    const p = msg.params || {};
    if (msg.method === 'Fetch.requestPaused') {
      const u = p.request.url;
      if (/\/api\/legacy\/import$/.test(u)) importCalls++;
      if (/\/api\/chat$/.test(u) && p.request.method === 'POST') {
        let prov = null; try { prov = JSON.parse(p.request.postData || '{}').provider; } catch (e) { /* not JSON */ }
        chatProviders.push(prov);
        if (prov !== 'custom') {
          problems.push(label + ': a chat call for ' + prov + ' (only the fake AI may answer)');
          send('Fetch.fulfillRequest', {requestId: p.requestId, responseCode: 400, responseHeaders: [{name: 'Content-Type', value: 'application/json'}], body: Buffer.from(JSON.stringify({code: 'no_key', message: 'Blocked by the test.'})).toString('base64')}).catch(() => {});
          return;
        }
      }
      send('Fetch.continueRequest', {requestId: p.requestId}).catch(() => {});
      return;
    }
    if (msg.method === 'Runtime.exceptionThrown') problems.push(label + ' exception: ' + (p.exceptionDetails.exception?.description || p.exceptionDetails.text));
    if (msg.method === 'Runtime.consoleAPICalled' && p.type === 'error') problems.push(label + ' console.error: ' + p.args.map(a => a.value ?? a.description).join(' '));
    // 409 from /api/window and a write in the old window are the takeover itself, not errors.
    const expected = msg.method === 'Log.entryAdded' && /status of 409/.test(p.entry.text);
    if (msg.method === 'Log.entryAdded' && !expected && p.entry.level === 'error') problems.push(label + ' log: ' + p.entry.text + ' ' + (p.entry.url || ''));
  };
  const ev = async expr => { const r = await send('Runtime.evaluate', {expression: expr, awaitPromise: true, returnByValue: true}); if (r.exceptionDetails) throw new Error(label + ': ' + expr.slice(0, 80) + ' -> ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text)); return r.result.value; };
  const waitFor = async (expr, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { if (await ev(expr)) return true; } catch (e) { /* page not ready */ } await sleep(80); } return false; };
  const shot = async name => fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from((await send('Page.captureScreenshot', {format: 'png'})).data, 'base64'));
  const click = sel => ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) throw new Error('no ' + ${JSON.stringify(sel)}); e.click(); return true; })()`);
  await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable');
  await send('Fetch.enable', {patterns: [{urlPattern: '*/api/chat*', requestStage: 'Request'}, {urlPattern: '*/api/legacy/import', requestStage: 'Request'}]});
  await send('Emulation.setDeviceMetricsOverride', {width: 1280, height: 800, deviceScaleFactor: 1, mobile: false});
  await send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-motion', value: 'reduce'}]});
  return {ws, send, ev, waitFor, shot, click};
}

let A, B;
try {
  let list;
  for (let i = 0; i < 60 && !list; i++) {
    try { list = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).filter(t => t.type === 'page'); if (!list.length) list = null; } catch (e) { /* not up yet */ }
    if (!list) await sleep(200);
  }
  A = await connect(list[0].webSocketDebuggerUrl, 'A');
  const theme = async (T, dark) => { await T.ev(`localStorage.setItem('rehearse-theme', '${dark ? 'dark' : 'light'}'), true`); };
  const noSideways = async (T, what) => ok(await T.ev(`document.documentElement.scrollWidth <= innerWidth`), 'no sideways scroll: ' + what);
  const answer = async text => {
    if (!await A.waitFor(`Rehearse.Live.L && Rehearse.Live.L.phase === 'answer' && !!document.querySelector('#ans') && !document.querySelector('#ans').disabled`, 20000)) throw new Error('no answer box for: ' + text);
    await A.ev(`document.querySelector('#ans').focus(), true`);
    await A.send('Input.insertText', {text});
    await A.send('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r'});
    await A.send('Input.dispatchKeyEvent', {type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13});
    await A.waitFor(`Rehearse.Live.L && Rehearse.Live.L.phase !== 'answer'`, 3000);
  };

  // 1. First start with the old store: the import runs once.
  await A.send('Page.navigate', {url: URL_ + '#/home'});
  ok(await A.waitFor(`[...document.querySelectorAll('.toast')].some(t => /from the old app are here now/.test(t.textContent))`, 10000), 'first start: "Your notes and scorecards from the old app are here now."');
  ok(importCalls === 1, 'POST /api/legacy/import called once', importCalls);
  const st = await get('/api/status');
  ok(st.legacyStore === false, 'status: nothing left to import');
  ok(['meta', 'notes', 'chunks', 'reports', 'rindex'].every(l => !fs.existsSync(path.join(DATA, l))), 'the five old folders are gone from data/');
  const backups = path.join(DATA, '..', 'backups');   // beside data/, not inside it
  ok(fs.existsSync(backups) && fs.readdirSync(backups).length > 0, 'a backup of data/ was made first (REL-07)');
  const notes = await get('/api/notes');
  const old = (notes.notes || notes).find(n => n.id === 'old-java-notes');
  ok(old && old.use === true && old.sections === 2 && old.name === 'java-basics.md', 'the old note is a note with its 2 sections', old);
  const secs = await get('/api/notes/old-java-notes/sections?text=1');
  ok(JSON.stringify(secs).includes('compares keys with equals()'), 'its sections keep their text');
  const s0 = await get('/api/settings');
  ok(s0 && s0.role === 'Backend Developer' && s0.type === 'industry', 'the old settings came over with type industry', s0);
  const scs0 = await get('/api/scorecards');
  const scList0 = scs0.scorecards || scs0.items || scs0;
  ok(Array.isArray(scList0) && scList0.some(s => s.id === 'old-report-1'), 'the old scorecard is in the list', scs0);
  await A.send('Page.navigate', {url: 'about:blank'}); await sleep(100);
  await A.send('Page.navigate', {url: URL_ + '#/reports/old-report-1'});
  ok(await A.waitFor(`!!document.querySelector('.scr-main h1')`), 'the old scorecard opens');
  ok(await A.ev(`document.querySelector('.scr-main h1').textContent`) === 'Lean hire', 'it shows its verdict');
  ok(importCalls === 1, 'a reload does not import again', importCalls);
  await noSideways(A, 'old scorecard');
  await A.shot('01-old-scorecard-light');
  await theme(A, true); await A.ev('location.reload(), true'); await A.waitFor(`!!document.querySelector('.scr-main h1')`); await sleep(300);
  await A.shot('01-old-scorecard-dark');
  await theme(A, false);

  // 2. A whole interview from Prepare, typed answers.
  await A.ev(`Rehearse.api.put('/api/settings', Object.assign({}, ${JSON.stringify(s0)}, {type: 'industry', role: 'Java Developer', exp: 'fresher', round: 'technical', style: 'professional', mins: 10, intro: true, practice: false, voiceOn: false, speed: 'fast', company: ''})).then(() => true)`);
  await A.send('Page.navigate', {url: 'about:blank'}); await sleep(100);
  await A.send('Page.navigate', {url: URL_ + '#/prepare'});
  ok(await A.waitFor(`!!document.querySelector('[data-act=start]')`), 'Prepare shows Start');
  await A.shot('02-prepare-light');
  await A.click('[data-act=start]');
  ok(await A.waitFor(`location.hash.startsWith('#/interview') && Rehearse.Live && Rehearse.Live.L && Rehearse.Live.L.phase === 'answer'`, 20000), 'Start → plan → the first question (through the jar and the fake AI)');
  ok(await A.ev(`document.body.textContent.includes('Could you briefly introduce yourself')`), 'the greeting is on screen');
  await answer('I am a Java developer. I am using Spring Boot in my project last year, and I built a chat app with it.');
  await answer('It uses the hash code of the key to find the bucket.');
  await A.shot('03-interview-light');
  await answer('I think it checks equals on the keys in that bucket, and keeps both if they are different.');
  await answer('A LEFT JOIN from customers to orders keeps every customer.');
  ok(await A.waitFor(`Rehearse.Live.L.phase === 'answer' && /order columns/.test(document.body.textContent)`, 10000), 'the follow-up on the second topic is asked');
  // The saves go out in order after the screen moves on, so wait for the last turn to arrive.
  let ivDoc = null;
  for (let i = 0; i < 40 && !(ivDoc && ivDoc.turns && ivDoc.turns.length >= 9); i++) { ivDoc = await get('/api/interview'); await sleep(100); }
  ok(ivDoc && ivDoc.status === 'live' && ivDoc.turns && ivDoc.turns.length >= 9, 'the ongoing interview is saved turn by turn', ivDoc && {status: ivDoc.status, turns: ivDoc.turns && ivDoc.turns.length});
  const meTurn = ivDoc && ivDoc.turns.find(t => t.who === 'me');
  ok(meTurn && meTurn.via === 'typed' && meTurn.seconds >= 0, 'a typed answer is saved with via and seconds', meTurn);
  await theme(A, true); await A.ev('location.reload(), true');
  ok(await A.waitFor(`Rehearse.Live && Rehearse.Live.L && Rehearse.Live.L.phase === 'answer'`, 15000), 'a reload continues the interview (INT-19)');
  await sleep(300);
  await A.shot('03-interview-dark');
  await noSideways(A, 'interview');
  await theme(A, false);
  await answer('They show NULL, because there is no matching order.');
  await A.waitFor(`Rehearse.Live.L.phase === 'answer'`, 10000);
  const timer = await A.ev(`(document.querySelector('[data-r=clock]') || {}).textContent || ''`);
  // End → the scorecard.
  await A.waitFor(`!!document.querySelector('.iv-tools [data-act=end]') && !document.querySelector('.iv-tools [data-act=end]').disabled`, 5000);
  await A.click('.iv-tools [data-act=end]');
  await A.waitFor(`!!document.querySelector('.win [data-ok]')`); await A.click('.win [data-ok]');
  ok(await A.waitFor(`!!document.querySelector('.ivr')`, 5000), 'End → "Building your scorecard"');
  ok(await A.waitFor(`/^#\\/reports\\/./.test(location.hash) && !!document.querySelector('.scr-main h1')`, 30000), 'the scorecard is saved and opens');
  const scId = await A.ev(`decodeURIComponent(location.hash.split('/')[2])`);
  ok(await A.ev(`document.querySelector('.scr-main h1').textContent`) === 'Lean hire', 'the scorecard shows the verdict');
  ok(await A.ev(`/Mistakes from this interview/.test(document.querySelector('.scr').textContent)`), 'today\'s scorecard has the Mistakes strip');
  await sleep(300);
  await noSideways(A, 'scorecard');
  await A.shot('04-scorecard-light');
  await theme(A, true); await A.ev('location.reload(), true'); await A.waitFor(`!!document.querySelector('.scr-main h1')`); await sleep(300);
  await A.shot('04-scorecard-dark');
  await theme(A, false);
  ok(JSON.stringify(aiLog.filter(k => k !== 'turn')) === JSON.stringify(['plan', 'piece', 'piece', 'piece', 'final']), 'AI calls: the plan, one per part (intro + 2 topics), then the final (AI-30)', aiLog);
  ok(chatProviders.length > 0 && chatProviders.every(p => p === 'custom'), 'every chat call went to the fake AI', chatProviders);
  const sc = await get('/api/scorecards/' + encodeURIComponent(scId));
  ok(sc && sc.evaluation && sc.evaluation.questions.length >= 5, 'the saved scorecard has every question', sc && sc.evaluation && sc.evaluation.questions.length);
  ok(sc && sc.turns && sc.turns.length >= 10 && sc.turns.every(t => t.who === 'ai' || t.via === 'typed'), 'its transcript keeps the typed answers');
  ok(sc && Array.isArray(sc.ai) ? sc.ai.some(a => a.provider === 'custom') : JSON.stringify(sc && sc.ai).includes('custom'), 'it says which AI was used', sc && sc.ai);
  ok(await get('/api/interview') === null, 'the ongoing interview is gone after saving');
  const rev = await get('/api/revision?view=all');
  const auto = (rev.items || []).filter(i => i.scorecard === scId || i.from === scId || JSON.stringify(i).includes(scId));
  ok(auto.length >= 1 && auto.length <= 3 && auto.every(i => i.addedBy === 'auto'), 'at most 3 weak questions went to revision, added by auto', auto.length);
  const usage = await get('/api/ai/usage');
  const u = p => (usage.providers || []).find(x => x.account === p) || {requests: 0};
  ok(u('custom').requests === chatProviders.length, 'the server counted every call for the fake AI', {usage: u('custom').requests, calls: chatProviders.length});
  ok(u('claude-code').requests === 0, 'no call reached Claude Code');
  const scs = await get('/api/scorecards');
  const scList = scs.scorecards || scs.items || scs;
  ok(scList.length === 2, 'the Reports list has the old and the new scorecard', scList.length);

  // 3. A second window: "already open", Use this window, the old one learns on its next write.
  const t = await (await fetch(`http://127.0.0.1:${port}/json/new?` + encodeURIComponent(URL_ + '#/reports'), {method: 'PUT'})).json();
  B = await connect(t.webSocketDebuggerUrl, 'B');
  ok(await B.waitFor(`!!document.querySelector('.elsewhere')`, 8000), 'a second window shows "already open in another window"');
  await sleep(250); await B.shot('05-elsewhere-light');
  await B.click('[data-act=take-over]');
  ok(await B.waitFor(`!document.querySelector('.elsewhere') && Rehearse.api.writer === true`), 'Use this window takes over');
  ok(await B.waitFor(`!!document.querySelector('.scr-main h1')`), 'the second window shows the Reports');
  await A.ev(`window.__w = 'waiting'; Rehearse.api.put('/api/settings', ${JSON.stringify(Object.assign({}, s0, {voiceOn: true}))}).then(() => { window.__w = 'done'; }); true`);
  ok(await A.waitFor(`!!document.querySelector('.elsewhere')`, 8000), 'the first window learns on its next write');
  ok(await A.ev(`window.__w`) === 'waiting', 'and its write waits (nothing sent)');
  await A.shot('05-old-window-light');
  await B.send('Page.close'); B.ws.close(); B = null;
  await A.click('[data-act=take-over]');
  ok(await A.waitFor(`window.__w === 'done'`), 'it takes back and the waiting write goes out');
  console.log('timer at the end of the interview:', JSON.stringify(timer));
} catch (e) {
  problems.push('stopped: ' + (e.stack || e.message));
} finally {
  try { if (B) B.ws.close(); if (A) A.ws.close(); } catch (e) { /* closed */ }
  chrome.kill();
  fakeAi.close();
  if (!KEEP) execFileSync(SERVE, ['stop'], {stdio: 'inherit'});
}
console.log(checks.join('\n'));
const n = checks.filter(c => c.startsWith('ok')).length;
if (problems.length) { console.log('\nPROBLEMS:\n' + problems.join('\n')); process.exit(1); }
console.log(`\nall ${n} checks passed`);
