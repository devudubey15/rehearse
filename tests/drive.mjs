// Drives the app in headless Chrome through a whole interview against a running local server, checks for
// script errors and sideways scroll, and saves screenshots. The server's /api/chat calls are answered here
// with canned replies, so no AI is used. Run the server with scratch XDG_DATA_HOME and XDG_CONFIG_HOME.
//   node tests/drive.mjs <out-dir> [pdf] --url <server>
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const ui = argv.indexOf('--url');
const URL_ = ui >= 0 ? argv.splice(ui, 2)[1] : '';
const OUT = argv[0] || '.';
const PDF = argv[1] || '';
if (!URL_) { console.error('usage: node tests/drive.mjs <out-dir> [pdf] --url http://127.0.0.1:<port>/'); process.exit(2) }
const APP = URL_;
const sleep = ms => new Promise(r => setTimeout(r, ms));
fs.mkdirSync(OUT, {recursive: true});

const CANNED = {
  plan: {interviewer: {name: 'Neha Sharma', title: 'Senior Software Engineer'}, topics: [
    {title: 'Polymorphism', chunks: ['c2', 'c3'], questions: ['Can you explain polymorphism with an example?', 'What is the difference between overloading and overriding?'], key_points: ['compile-time vs runtime', 'dynamic dispatch']},
    {title: 'Indexing', chunks: ['c6'], questions: ['What is an index and how does it speed up a query?'], key_points: ['B+ tree', 'slower writes']},
    {title: 'Transactions and ACID', chunks: ['c5'], questions: ['What does ACID stand for?'], key_points: ['atomicity', 'isolation levels']}]},
  turns: [
    '{"score": null, "verdict": "n/a", "missed": "", "move": "intro"}\nSAY: Hi, I am Neha Sharma, a senior engineer on the platform team. Thanks for joining today. To start, could you briefly introduce yourself?',
    '{"score": null, "verdict": "n/a", "missed": "", "move": "next_topic"}\nSAY: Thanks. Let us start with object-oriented programming. Can you explain polymorphism with an example?',
    '{"score": 3, "verdict": "partial", "missed": "did not explain run-time dispatch", "move": "followup"}\nSAY: You mentioned overriding. How does the JVM decide which overridden method to call at run time?',
    '{"score": 4, "verdict": "correct", "missed": "", "move": "next_topic"}\nSAY: Right. Moving to databases. What is an index, and why can too many indexes hurt?',
    '{"score": 2, "verdict": "wrong", "missed": "B+ tree, write cost", "move": "challenge"}\nSAY: Are you sure an index makes inserts faster? What happens to the index when you insert a row?'],
  report: {overall: 6.4, verdict: 'Lean hire', summary: 'You explained polymorphism clearly and gave a real example, but your indexing answer had a key mistake about write performance. Your answers were short and direct; adding one concrete example each time would lift them.',
    strengths: ['Clear definition of polymorphism with an everyday example', 'Stayed calm when challenged'], improve: ['Explain what happens inside the database when an index is updated', 'Name the data structure (B+ tree) and its trade-offs'],
    communication: {score: 7, notes: 'Concise and structured; a few filler words; speak a little slower.'},
    topics: [{title: 'Polymorphism', score: 7.5, note: 'Good grasp, missed dynamic dispatch detail'}, {title: 'Indexing', score: 4, note: 'Wrong about inserts'}, {title: 'Transactions and ACID', score: 0, note: 'Not reached'}],
    questions: [{q: 'Can you explain polymorphism with an example?', gist: 'One interface, many forms; overloading and overriding.', score: 3, missed: ['run-time dispatch'], better: 'Polymorphism lets one interface have many implementations. Overloading is resolved at compile time, overriding at run time through dynamic dispatch on the actual object type.', revise: 'OOP › Polymorphism'},
      {q: 'What is an index, and why can too many indexes hurt?', gist: 'An index speeds everything up, including inserts.', score: 1, missed: ['B+ tree', 'writes get slower'], better: 'An index is usually a B+ tree that finds rows without a full scan. Every insert, update and delete must also update each index, so many indexes slow writes and use storage.', revise: 'DBMS › Indexing'}],
    next_steps: ['Revise indexing internals', 'Practise answering with one example per answer']}
};
// Plan and report by what the prompt asks for, interview turns in order.
const replyFor = (prompt, k) => prompt.includes('private question plan') ? JSON.stringify(CANNED.plan) : prompt.includes('Write an honest evaluation') ? JSON.stringify(CANNED.report) : CANNED.turns[Math.min(k, CANNED.turns.length - 1)];


const port = 9400 + Math.floor(Math.random() * 400);
const prof = path.join(OUT, 'chrome-profile');
const chrome = spawn('google-chrome', ['--headless=new', '--remote-debugging-port=' + port, '--user-data-dir=' + prof, '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars', 'about:blank'], {stdio: 'ignore'});
let ws, seq = 0, turnN = 0;
const pending = new Map(), problems = [], chatPrompts = [];
try {
  let wsUrl;
  for (let i = 0; i < 60 && !wsUrl; i++) {
    try { const list = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json(); wsUrl = list.find(t => t.type === 'page')?.webSocketDebuggerUrl } catch (e) { /* not up yet */ }
    if (!wsUrl) await sleep(200);
  }
  ws = new WebSocket(wsUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no });
  const send = (method, params = {}) => new Promise((ok, no) => { const id = ++seq; pending.set(id, {ok, no}); ws.send(JSON.stringify({id, method, params})) });
  ws.onmessage = m => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) { const p = pending.get(msg.id); pending.delete(msg.id); msg.error ? p.no(new Error(msg.error.message)) : p.ok(msg.result); return }
    if (msg.method === 'Fetch.requestPaused') {
      // Answer the app's AI call here, the way the local server streams it: plain text.
      const body = JSON.parse(msg.params.request.postData || '{}');
      chatPrompts.push(body.prompt || '');
      const isTurn = !String(body.prompt).includes('private question plan') && !String(body.prompt).includes('Write an honest evaluation');
      const text = replyFor(String(body.prompt || ''), isTurn ? turnN++ : 0);
      if (!body.prompt) problems.push('an /api/chat request reached the driver without its prompt');
      send('Fetch.fulfillRequest', {requestId: msg.params.requestId, responseCode: 200, responseHeaders: [{name: 'Content-Type', value: 'text/plain; charset=utf-8'}], body: Buffer.from(text).toString('base64')}).catch(e => problems.push('fulfil: ' + e.message));
      return;
    }
    if (msg.method === 'Runtime.exceptionThrown') problems.push('exception: ' + (msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text));
    if (msg.method === 'Runtime.consoleAPICalled' && (msg.params.type === 'error' || msg.params.type === 'warning')) problems.push('console.' + msg.params.type + ': ' + msg.params.args.map(a => a.value ?? a.description).join(' '));
    if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') problems.push('log: ' + msg.params.entry.text + ' ' + (msg.params.entry.url || ''));
  };
  const ev = async expr => { const r = await send('Runtime.evaluate', {expression: expr, awaitPromise: true, returnByValue: true}); if (r.exceptionDetails) throw new Error(expr + ' -> ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text)); return r.result.value };
  const waitFor = async (expr, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ev(expr)) return; await sleep(120) } throw new Error('timed out waiting for: ' + expr) };
  const click = sel => ev('document.querySelector(' + JSON.stringify(sel) + ').click(), true');
  const size = async (w, h, dark) => {
    await send('Emulation.setDeviceMetricsOverride', {width: w, height: h, deviceScaleFactor: 1, mobile: w < 600});
    await send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-color-scheme', value: dark ? 'dark' : 'light'}, {name: 'prefers-reduced-motion', value: 'reduce'}]});
    await sleep(350);
  };
  const shot = async (name, w, h, dark) => {
    await size(w, h, dark);
    // Real sideways scroll on the page or the main scroller, plus any visible HTML element poking past the right edge
    // (drawing parts inside the SVG are clipped by it, so they do not count).
    const wide = await ev('[document.scrollingElement, document.querySelector("main")].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.tagName + " scrolls sideways").concat([...document.querySelectorAll("main *")].filter(e => !e.closest("svg") && e.offsetParent !== null && e.getBoundingClientRect().right > innerWidth + 1).slice(0, 5).map(e => e.tagName + "." + e.className + "#" + e.id))');
    if (wide.length) problems.push(name + ': wider than the screen: ' + wide.join(', '));
    const r = await send('Page.captureScreenshot', {format: 'png'});
    fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(r.data, 'base64'));
  };
  const typeAndSend = async (text, logLen) => {
    await ev('document.querySelector("#ans").value = ' + JSON.stringify(text) + '; true');
    await click('#send');
    await waitFor('document.querySelectorAll("#log li").length === ' + logLen + ' && !document.querySelector("#send").disabled', 20000);
  };

  await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable');
  await send('Fetch.enable', {patterns: [{urlPattern: '*/api/chat', requestStage: 'Request'}]});
  await size(1280, 860, false);
  await send('Page.navigate', {url: APP});
  await waitFor('document.readyState === "complete" && !document.querySelector("#start").disabled');
  console.log('store note:', await ev('document.querySelector("#store-note").textContent'), '| AI note:', await ev('document.querySelector("#ai-note").textContent'));
  {
    console.log('providers:', await ev('[...document.querySelectorAll("#s-provider option")].map(o => o.textContent).join(" | ")'));
    await click('#ai-set');
    await waitFor('!document.querySelector("#modal").hidden && document.querySelector("#p-help")?.textContent.length > 0');
    await shot('0-ai-settings-1280', 1280, 860, false);
    await shot('0-ai-settings-400', 400, 860, false);
    await size(1280, 860, false);
    await ev('[...document.querySelectorAll("#m-actions button")].find(b => b.textContent === "Cancel").click(), true');
  }
  if (!await ev('!!document.querySelector("#demo")')) problems.push('the demo button is missing (is the store empty?)');
  await shot('1-prep-empty-1280', 1280, 860, false);
  await click('#demo');
  await waitFor('document.querySelectorAll(".note").length === 1');
  if (PDF) {
    const {root} = await send('DOM.getDocument');
    const {nodeId} = await send('DOM.querySelector', {nodeId: root.nodeId, selector: '#file'});
    await send('DOM.setFileInputFiles', {nodeId, files: [PDF]});
    await waitFor('document.querySelectorAll(".note").length === 2 || document.querySelector(".job.err")', 30000);
    const err = await ev('document.querySelector(".job.err")?.textContent || ""');
    if (err) problems.push('PDF upload failed: ' + err);
    console.log('notes:', await ev('[...document.querySelectorAll(".note .meta")].map(e => e.textContent)'));
  }
  await shot('2-prep-notes-1280', 1280, 860, false);
  await shot('2-prep-notes-1280-dark', 1280, 860, true);
  await shot('2-prep-notes-720', 720, 900, false);
  await shot('2-prep-notes-400', 400, 860, false);
  await size(1280, 860, false);

  await click('#start');
  await waitFor('document.querySelectorAll("#log li").length === 1 && !document.querySelector("#send").disabled', 20000);
  await typeAndSend('I am a final-year CSE student. I built a chat app in React and Node, and I like backend work.', 3);
  await typeAndSend('It means one interface with many forms, like method overriding.', 5);
  await typeAndSend('Dynamic dispatch: the JVM looks at the actual object type, using the vtable.', 7);
  await ev('document.querySelector("#ans").value = "An index is like a book index. It makes everything faster, inserts too."; true');
  await shot('3-interview-1280', 1280, 860, false);
  await shot('3-interview-1280-dark', 1280, 860, true);
  await shot('3-interview-720', 720, 900, false);
  await shot('3-interview-400', 400, 860, false);
  await size(1280, 860, false);
  console.log('dots:', await ev('document.querySelector("#dots").textContent'), '| pill:', await ev('document.querySelector("#pill").textContent'));

  await click('#end');
  await waitFor('!document.querySelector("#modal").hidden');
  await ev('[...document.querySelectorAll("#m-actions button")].find(b => b.textContent === "End and score").click(), true');
  await waitFor('document.querySelector("#rep .vrow h1")?.textContent === "Lean hire"');
  await shot('4-report-1280', 1280, 860, false);
  await shot('4-report-1280-dark', 1280, 860, true);
  await shot('4-report-400', 400, 860, false);
  await ev('document.querySelector("#main").scrollTop = 900; true');
  await shot('4-report-400-lower', 400, 860, false);
  await size(1280, 860, false);

  const prompts = chatPrompts;
  fs.writeFileSync(path.join(OUT, 'prompts.txt'), prompts.map((p, i) => '===== prompt ' + (i + 1) + ' (' + p.length + ' chars) =====\n' + p).join('\n\n'));
  console.log('AI calls:', prompts.length);
  console.log('history rows:', await ev('document.querySelectorAll("#hist .hrow").length'));
  {
    // Everything should come back from the server's files after a reload: the demo note, plus the PDF if one was given.
    await send('Page.reload');
    await sleep(500);
    await waitFor('document.readyState === "complete" && document.querySelectorAll(".note").length === ' + (PDF ? 2 : 1), 20000);
    await click('#t-rep');
    await waitFor('document.querySelectorAll("#hist .hrow").length === 1');
    console.log('after reload: notes', await ev('document.querySelectorAll(".note").length'), '| history rows', await ev('document.querySelectorAll("#hist .hrow").length'));
  }
} catch (e) {
  problems.push('DRIVER: ' + e.message);
} finally {
  try { ws && ws.close() } catch (e) { /* closing */ }
  chrome.kill('SIGTERM');
}
console.log(problems.length ? 'PROBLEMS:\n- ' + problems.join('\n- ') : 'No script errors and nothing wider than the screen.');
