// Drives the notes and resume flow of Prepare in headless Chrome against the night test server (F5).
// Not a node:test test: it needs the server (serve.sh start --fresh) and sample files (see makeFixtures in the
// README section "Test tools"). The AI is stubbed here (/api/config and /api/chat), so no AI is used.
//   node frontend/tests/e2e/notes-flow.mjs <fixtures-dir> <out-dir> [--url http://127.0.0.1:42017/]
import {spawn, execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
const ui = args.indexOf('--url');
const URL_ = (ui >= 0 ? args.splice(ui, 2)[1] : 'http://127.0.0.1:42017/').replace(/\/?$/, '/');
const [FIX, OUT] = args;
if (!FIX || !OUT) { console.error('usage: node notes-flow.mjs <fixtures-dir> <out-dir> [--url …]'); process.exit(2); }
fs.mkdirSync(OUT, {recursive: true});
const sleep = ms => new Promise(r => setTimeout(r, ms));
const TOKEN = execFileSync(path.join(os.homedir(), 'rehearse-front-night/serve.sh'), ['token']).toString().trim();
const get = async p => (await fetch(URL_ + p.replace(/^\//, ''), {headers: {'X-MI-Token': TOKEN}})).json();

const port = 9600 + Math.floor(Math.random() * 300);
const profile = path.join(os.homedir(), 'rehearse-front-night/scratch/chrome-f5');
const chrome = spawn('google-chrome', ['--headless=new', '--mute-audio', '--remote-debugging-port=' + port, '--user-data-dir=' + profile, '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars', 'about:blank'], {stdio: 'ignore'});
const problems = [], checks = [], chats = [];
let ws, seq = 0;
const pending = new Map();
const ok = (cond, what) => { checks.push((cond ? 'ok   ' : 'FAIL ') + what); if (!cond) problems.push('check failed: ' + what); };

try {
  let wsUrl;
  for (let i = 0; i < 60 && !wsUrl; i++) {
    try { wsUrl = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t => t.type === 'page')?.webSocketDebuggerUrl; } catch (e) { /* not up yet */ }
    if (!wsUrl) await sleep(200);
  }
  ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pending.set(id, {res, rej}); ws.send(JSON.stringify({id, method, params})); });
  ws.onmessage = m => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) { const p = pending.get(msg.id); pending.delete(msg.id); msg.error ? p.rej(new Error(msg.error.message)) : p.res(msg.result); return; }
    const p = msg.params || {};
    if (msg.method === 'Fetch.requestPaused') {
      const u = p.request.url;
      if (/\/api\/config$/.test(u)) {
        send('Fetch.fulfillRequest', {requestId: p.requestId, responseCode: 200, responseHeaders: [{name: 'Content-Type', value: 'application/json'}],
          body: Buffer.from(JSON.stringify({providers: [{id: 'gemini', name: 'Gemini', ready: true, vision: true}], chain: ['gemini']})).toString('base64')});
      } else {
        const body = JSON.parse(p.request.postData || '{}');
        chats.push(body);
        const pages = [...String(body.prompt).matchAll(/pages (\d+)–(\d+)/g)][0];
        const a = +pages[1], b = +pages[2];
        let text = ''; for (let n = a; n <= b; n++) text += '## Page ' + n + '\nStacks are last in, first out. Queues are first in, first out. Page ' + n + '.\n\n';
        send('Fetch.fulfillRequest', {requestId: p.requestId, responseCode: 200, responseHeaders: [{name: 'Content-Type', value: 'text/plain; charset=utf-8'}, {name: 'X-Rehearse-Provider', value: 'gemini'}], body: Buffer.from(text).toString('base64')});
      }
      return;
    }
    if (msg.method === 'Runtime.exceptionThrown') problems.push('exception: ' + (p.exceptionDetails.exception?.description || p.exceptionDetails.text));
    if (msg.method === 'Runtime.consoleAPICalled' && (p.type === 'error' || p.type === 'warning')) problems.push('console.' + p.type + ': ' + p.args.map(a => a.value ?? a.description).join(' '));
    const w409 = msg.method === 'Log.entryAdded' && /api\/window/.test(p.entry.url || '') && /409/.test(p.entry.text);
    if (msg.method === 'Log.entryAdded' && !w409 && p.entry.level === 'error') problems.push('log: ' + p.entry.text + ' ' + (p.entry.url || ''));
  };
  const ev = async expr => { const r = await send('Runtime.evaluate', {expression: expr, awaitPromise: true, returnByValue: true}); if (r.exceptionDetails) throw new Error(expr + ' -> ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text)); return r.result.value; };
  const waitFor = async (expr, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ev(expr)) return true; await sleep(100); } return false; };
  const shot = async name => fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from((await send('Page.captureScreenshot', {format: 'png'})).data, 'base64'));
  const upload = async (sel, files) => {
    for (let i = 0; ; i++) {
      try {
        const {root} = await send('DOM.getDocument', {depth: 0});
        const {nodeId} = await send('DOM.querySelector', {nodeId: root.nodeId, selector: sel});
        return await send('DOM.setFileInputFiles', {nodeId, files: files.map(f => path.resolve(FIX, f))});
      } catch (e) {   // the screen was drawn again between the two calls: the node id is old
        if (i >= 4) throw e;
        await sleep(200);
      }
    }
  };
  const click = sel => ev(`document.querySelector(${JSON.stringify(sel)}).click(), true`);
  const names = () => ev(`[...document.querySelectorAll('[data-notes-panel] .note[data-id] .nmeta strong')].map(e => e.textContent.replace(/\\s*·.*$/, '').trim())`);
  const dialogOk = async () => { await waitFor(`!!document.querySelector('.win [data-ok]')`); await click('.win [data-ok]'); await sleep(300); };

  await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable'); await send('DOM.enable');
  await send('Fetch.enable', {patterns: [{urlPattern: '*/api/config', requestStage: 'Request'}, {urlPattern: '*/api/chat', requestStage: 'Request'}]});
  await send('Emulation.setDeviceMetricsOverride', {width: 1280, height: 900, deviceScaleFactor: 1, mobile: false});
  await send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-motion', value: 'reduce'}]});
  await send('Page.navigate', {url: URL_ + '#/prepare'});
  await waitFor(`!!document.querySelector('[data-notes-panel] h2') || !!document.querySelector('[data-act=take-over]')`);
  if (await ev(`!!document.querySelector('[data-act=take-over]')`)) await ev(`document.querySelector('[data-act=take-over]').click(), true`);
  const mode = async m => { await ev(`document.querySelector('[data-mode=${m}]').click(), true`); await waitFor(m === 'notes' ? `!!document.querySelector('[data-notes-panel] h2')` : `!!document.querySelector('[data-resume-panel] h2')`); };
  await waitFor(`!!document.querySelector('[data-mode=notes]')`); await ev(`document.querySelector('[data-mode=notes]').click(), true`);  // Prepare opens on Industry interview since F6
  ok(await waitFor(`!!document.querySelector('[data-notes-panel] .dashed-box')`), 'empty state shows "No notes yet"');
  await mode('industry');
  ok(await ev(`!!document.querySelector('[data-resume-panel] .drop')`), 'resume box offers "Add your resume"');
  await mode('notes');
  await shot('01-empty');

  // text files and pasted text
  await upload('[data-notes-input]', ['linux.md', 'net.txt']);
  ok(await waitFor(`document.querySelectorAll('[data-notes-panel] .note[data-id]').length === 2`), 'a .md and a .txt are added');
  ok((await names()).join() === 'linux.md,net.txt', 'both names listed: ' + (await names()).join());

  // PDF with bookmarks: sections follow the outline
  await upload('[data-notes-input]', ['java-book.pdf']);
  ok(await waitFor(`document.querySelectorAll('[data-notes-panel] .note[data-id]').length === 3`), 'a PDF with bookmarks is added');
  let list = (await get('/api/notes')).notes;
  const book = list.find(n => n.name === 'java-book.pdf');
  ok(book && book.pages === 6 && book.sections >= 6, `book has ${book?.pages} pages, ${book?.sections} sections`);
  const secs = await get('/api/notes/' + book.id + '/sections');
  ok(secs.sections.some(s => s.title === 'Collections › HashMap' && s.parent), 'sections have path titles and a parent: ' + secs.sections.map(s => s.title).join(' | '));

  // a PDF without bookmarks, then the unsupported file
  await upload('[data-notes-input]', ['flat.pdf']);
  ok(await waitFor(`document.querySelectorAll('[data-notes-panel] .note[data-id]').length === 4`), 'a PDF without bookmarks is added');
  await upload('[data-notes-input]', ['bad.docx']);
  ok(await waitFor(`[...document.querySelectorAll('#toasts .toast')].some(t => /Only \\.pdf, \\.md and \\.txt/.test(t.textContent))`), 'a .docx is refused with a message');

  // the same file again → Replace the old note?
  await upload('[data-notes-input]', ['java-book.pdf']);
  ok(await waitFor(`/Replace the old note\\?/.test(document.querySelector('.win h2')?.textContent || '')`), 'same file asks "Replace the old note?"');
  await shot('02-replace-ask');
  await dialogOk();
  await waitFor(`[...document.querySelectorAll('#toasts .toast')].some(t => /replaced/.test(t.textContent))`);
  list = (await get('/api/notes')).notes;
  ok(list.length === 4 && list.find(n => n.name === 'java-book.pdf').id === book.id, 'replaced in place: same id, still 4 notes');

  // scanned PDF → ask → the AI (stubbed) reads the pages
  await upload('[data-notes-input]', ['scanned.pdf']);
  ok(await waitFor(`/scanned/.test(document.querySelector('.win h2')?.textContent || '')`), 'a scanned PDF asks before using the AI');
  await shot('03-scanned-ask');
  await dialogOk();
  ok(await waitFor(`document.querySelectorAll('[data-notes-panel] .note[data-id]').length === 5`), 'the scanned PDF is added after the AI read it');
  list = (await get('/api/notes')).notes;
  const scan = list.find(n => n.name === 'scanned.pdf');
  ok(scan && scan.readByAI === true, 'scanned note is marked readByAI');
  ok(chats.length === 1 && chats[0].images?.length === 2 && /pages 1–2/.test(chats[0].prompt), 'one OCR call with 2 page images');

  // a resume among the notes → offer the move
  await upload('[data-notes-input]', ['resume-asha.pdf']);
  ok(await waitFor(`/looks like a resume/.test(document.querySelector('.win h2')?.textContent || '')`), 'a resume-like PDF offers the move');
  await shot('04-resume-offer');
  await dialogOk();
  ok((await names()).every(n => n !== 'resume-asha.pdf'), 'and not in the notes list');
  await mode('industry');
  ok(await waitFor(`!!document.querySelector('[data-resume-panel] .pdf')`), 'the resume is now in the Resume box');
  await mode('notes');

  // use on/off, delete + Undo
  await ev(`document.querySelector('[data-notes-panel] .note[data-id] [data-act=use]').click(), true`);
  await sleep(500);
  list = (await get('/api/notes')).notes;
  ok(list[0].use === false, 'use off is saved');
  await click('[data-notes-panel] .note[data-id]:nth-of-type(2) [data-act=delete]');
  await dialogOk();
  ok(await waitFor(`document.querySelectorAll('[data-notes-panel] .note[data-id]').length === 4`), 'delete removes the note');
  ok(await waitFor(`!!document.querySelector('#toasts .tbtn')`), 'an Undo toast shows');
  await click('#toasts .tbtn');
  ok(await waitFor(`document.querySelectorAll('[data-notes-panel] .note[data-id]').length === 5`), 'Undo brings it back');

  // paste text
  await click('[data-act=paste]');
  await waitFor(`!!document.querySelector('.win textarea')`);
  await ev(`(() => { const t = document.querySelector('.win [data-f=title]'); t.value = 'OS short notes'; const a = document.querySelector('.win [data-f=text]'); a.value = '# Memory\\n' + 'Paging splits memory into frames. '.repeat(40); a.dispatchEvent(new Event('input')); return true; })()`);
  await shot('05-paste');
  await click('.win [data-save]');
  ok(await waitFor(`[...document.querySelectorAll('[data-notes-panel] .note strong')].some(e => /OS short notes/.test(e.textContent))`), 'pasted text is added as a note');

  // resume: switch, replace, remove + Undo
  await mode('industry');
  await click('[data-resume-panel] [data-act=use]');
  await sleep(500);
  ok((await get('/api/resume')).use === false, 'resume "use in interviews" off is saved');
  await upload('[data-resume-input]', ['resume-asha.pdf']);
  ok(await waitFor(`[...document.querySelectorAll('#toasts .toast')].some(t => /Resume replaced/.test(t.textContent))`), 'Replace puts a new resume');
  await upload('[data-resume-input]', ['java-book.pdf']);  // still a PDF: allowed; then a non-PDF is refused
  await waitFor(`[...document.querySelectorAll('#toasts .toast')].filter(t => /Resume replaced/.test(t.textContent)).length >= 1`);
  await upload('[data-resume-input]', ['linux.md']);
  ok(await waitFor(`[...document.querySelectorAll('#toasts .toast')].some(t => /Please add your resume as a PDF/.test(t.textContent))`), 'a non-PDF resume is refused');
  await sleep(300);
  await shot('06-full');
  await waitFor(`!!document.querySelector('[data-resume-panel] [data-act=remove]')`);
  await click('[data-resume-panel] [data-act=remove]');
  ok(await waitFor(`!!document.querySelector('[data-resume-panel] .drop')`), 'Remove empties the Resume box');
  await waitFor(`!!document.querySelector('#toasts .tbtn')`);
  await click('#toasts .tbtn');
  ok(await waitFor(`!!document.querySelector('[data-resume-panel] .pdf')`), 'Undo brings the resume back');

  // dark and narrow
  await send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-color-scheme', value: 'dark'}, {name: 'prefers-reduced-motion', value: 'reduce'}]});
  await ev(`localStorage.setItem('rehearse-theme', 'dark'), true`);
  await send('Page.reload');
  await waitFor(`!!document.querySelector('[data-notes-panel] .note[data-id]') || !!document.querySelector('[data-act=take-over]')`);
  if (await ev(`!!document.querySelector('[data-act=take-over]')`)) await ev(`document.querySelector('[data-act=take-over]').click(), true`);
  await waitFor(`!!document.querySelector('[data-notes-panel] .note[data-id]')`);
  await sleep(500);
  await shot('07-dark-1280');
  await send('Emulation.setDeviceMetricsOverride', {width: 1024, height: 700, deviceScaleFactor: 1, mobile: false});
  await sleep(300);
  await shot('08-dark-1024');
  const wide = await ev(`[...document.querySelectorAll('body *')].filter(e => !e.closest('svg') && e.offsetParent !== null && e.getBoundingClientRect().right > innerWidth + 1).slice(0, 5).map(e => e.tagName + '.' + e.className)`);
  ok(wide.length === 0 && await ev('document.scrollingElement.scrollWidth <= document.scrollingElement.clientWidth'), 'no sideways scroll at 1024: ' + wide.join());
} catch (e) {
  problems.push('run failed: ' + e.message);
} finally {
  try { ws?.close(); } catch (e) { /* closed */ }
  chrome.kill();
}
console.log(checks.join('\n'));
if (problems.length) { console.log('PROBLEMS:\n' + [...new Set(problems)].join('\n')); process.exit(1); }
console.log('all checks passed, no script errors');
