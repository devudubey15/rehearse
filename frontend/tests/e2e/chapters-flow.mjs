// Browser flow for F20: folder import and the Chapters window, no real AI (/api/chat is blocked).
// Usage: node chapters-flow.mjs <out-dir> <fixtures-dir-with-prep/> [w h]   (needs a FRESH seed: serve.sh start --fresh && node seed.mjs)
// The fixture folder "prep" has a.md, sub/b.txt, books/java-book.pdf (bookmarks), HR.docx, pic.png and .hidden.md.
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
const OUT = process.argv[2], FIX = path.resolve(process.argv[3] || ''), BASE = 'http://127.0.0.1:42017/';
const W = +process.argv[4] || 1280, H = +process.argv[5] || 900, DARK = process.env.THEME === 'dark';
if (!OUT || !fs.existsSync(path.join(FIX, 'prep'))) { console.error('usage: node chapters-flow.mjs <out-dir> <fixtures-dir> [w h]'); process.exit(2); }
const PORT = 9361;
fs.mkdirSync(OUT, {recursive: true});
const chrome = spawn('google-chrome', ['--headless=new', '--mute-audio', '--no-sandbox', `--remote-debugging-port=${PORT}`, '--user-data-dir=/home/devu/rehearse-front-night/scratch/chrome-chapters-f20', `--window-size=${W},${H}`, 'about:blank'], {stdio: 'ignore'});
const sleep = ms => new Promise(r => setTimeout(r, ms));
let tabs; for (let i = 0; i < 40; i++) { try { tabs = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); break; } catch { await sleep(250); } }
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const pending = new Map(); const errors = []; let chatCalls = 0;
ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } else if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text); else if (d.method === 'Fetch.requestPaused') { chatCalls++; send('Fetch.failRequest', {requestId: d.params.requestId, errorReason: 'Failed'}); } };
const send = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({id: i, method, params})); });
const ev = async expr => { const r = await send('Runtime.evaluate', {expression: expr, awaitPromise: true, returnByValue: true}); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400)); return r.result.result.value; };
const until = async (expr, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(120); } throw new Error('timeout: ' + expr); };
let fails = 0; const check = (name, ok) => { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) fails++; };
const shot = async name => { const r = await send('Page.captureScreenshot', {format: 'png'}); fs.writeFileSync(`${OUT}/${name}.png`, Buffer.from(r.result.data, 'base64')); };
const click = sel => ev(`document.querySelector(${JSON.stringify(sel)}).click(), true`);
try {
  await send('Page.enable'); await send('Runtime.enable'); await send('DOM.enable');
  await send('Fetch.enable', {patterns: [{urlPattern: '*/api/chat', requestStage: 'Request'}]});
  await send('Emulation.setDeviceMetricsOverride', {width: W, height: H, deviceScaleFactor: 1, mobile: false});
  await send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-motion', value: 'reduce'}]});
  await send('Page.navigate', {url: BASE + '#/prepare'});
  await sleep(1500);
  if (await ev(`!!document.querySelector('[data-act=take-over]')`)) { await click('[data-act=take-over]'); await sleep(1500); }
  if (DARK) await ev(`localStorage.setItem('rehearse-theme','dark'), document.documentElement.classList.add('th-dark'), true`);
  await click('[data-mode=notes]');
  await until(`!!document.querySelector('[data-notes-panel] .note[data-id]')`);
  const count = () => ev(`document.querySelectorAll('[data-notes-panel] .note[data-id]').length`);
  const before = await count();
  check('seed notes are listed with a Chapters button', before >= 4 && await ev(`!!document.querySelector('[data-act=chapters]')`));

  // ---- Chapters window on a seeded note (has coverage)
  const names = await ev(`[...document.querySelectorAll('[data-notes-panel] .note[data-id] .nmeta strong')].map(e => e.textContent.replace(/\\s*·.*$/, '').trim())`);
  const row = names.indexOf('Java core notes.md');
  await ev(`document.querySelectorAll('[data-notes-panel] .note[data-id] [data-act=chapters]')[${row}].click(), true`);
  await until(`!!document.querySelector('.win .tree li')`);
  check('window opens with the tree and three numbers', await ev(`document.querySelectorAll('.win .tree li').length > 1 && document.querySelectorAll('.ch-stats strong').length === 3`));
  check('title is the note name', await ev(`document.querySelector('.win-head h2').textContent`) === 'Java core notes.md');
  const covText = await ev(`[...document.querySelectorAll('.win .tree .cov')].map(e => e.textContent).join('|')`);
  check('coverage words are shown', /covered|not asked yet/.test(covText));
  await shot('01-chapters');
  const rowsBefore = await ev(`document.querySelectorAll('.win .tree li').length`);
  const firstTick = await ev(`document.querySelector('.win .tree input').checked`);
  check('Save is off until something changes', await ev(`document.querySelector('[data-act=save]').disabled`));
  await click('.win .tree input');
  const afterTick = await ev(`({on: document.querySelector('.win .tree input').checked, save: document.querySelector('[data-act=save]').disabled, kids: [...document.querySelectorAll('.win .tree input')].filter(i => i.checked).length})`);
  check('unticking a chapter changes the numbers and turns Save on', afterTick.on === !firstTick && afterTick.save === false);
  await shot('02-unticked');
  await click('[data-act=save]');
  await until(`!document.querySelector('.win')`);
  check('window closes after Save', true);
  const noteId = await ev(`Rehearse.Notes.store.notes[${row}].id`);
  const secs = await (await fetch(BASE + 'api/notes/' + noteId + '/sections', {headers: {'X-MI-Token': await ev(`document.querySelector('meta[name=mi-token]').content`)}})).json();
  check('the server has the new ticks', secs.sections.some(s => s.use === false));
  check('the list shows "chosen"', await ev(`document.querySelector('[data-notes-panel] .note[data-id="${noteId}"] .nmeta small').textContent.includes('chosen')`));
  // reopen: Tick all, Save, back to all on
  await ev(`document.querySelector('[data-notes-panel] .note[data-id="${noteId}"] [data-act=chapters]').click(), true`);
  await until(`!!document.querySelector('.win .tree li')`);
  await click('[data-act=all]'); await click('[data-act=save]');
  await until(`!document.querySelector('.win')`);
  const secs2 = await (await fetch(BASE + 'api/notes/' + noteId + '/sections', {headers: {'X-MI-Token': await ev(`document.querySelector('meta[name=mi-token]').content`)}})).json();
  check('Tick all puts every section back', secs2.sections.every(s => s.use !== false));

  // ---- Folder import with the real fixture folder through the folder input
  // the panel redraws on every change, so the input is looked up each time
  const pickFolder = async () => {
    const {root} = await send('DOM.getDocument', {depth: 0}).then(r => r.result);
    const {nodeId} = (await send('DOM.querySelector', {nodeId: root.nodeId, selector: '[data-folder-input]'})).result;
    await send('DOM.setFileInputFiles', {nodeId, files: [path.join(FIX, 'prep')]});
  };
  await pickFolder();
  await until(`!!document.querySelector('.win [data-act=fstop]')`, 15000);
  check('folder window opens', (await ev(`document.querySelector('.win-head h2').textContent`)).includes('prep'));
  await until(`document.querySelector('[data-act=fstop]').textContent === 'Close'`, 30000);
  await shot('03-folder-done');
  const fin = await ev(`document.querySelector('.win-body').innerText`);
  check('3 notes added', /3 notes added/.test(fin));
  check('skipped files are listed with reasons', /HR\.docx · Word files are not read; save it as PDF/.test(fin) && /pic\.png · not a note/.test(fin) && !/hidden/.test(fin));
  await click('[data-act=fstop]'); await sleep(400);
  const token = await ev(`document.querySelector('meta[name=mi-token]').content`);
  const list = (await (await fetch(BASE + 'api/notes?folder=prep', {headers: {'X-MI-Token': token}})).json()).notes;
  check('notes have folder and source paths', list.length === 3 && list.some(n => n.source === 'prep/books/java-book.pdf' && n.folder === 'prep') && list.some(n => n.source === 'prep/sub/b.txt'));
  check('the list now has 3 more notes', (await count()) === before + 3);

  // ---- the PDF's bookmarks make a tree
  const pdfId = list.find(n => n.type === 'pdf').id;
  await ev(`document.querySelector('[data-notes-panel] .note[data-id="${pdfId}"] [data-act=chapters]').click(), true`);
  await until(`!!document.querySelector('.win .tree li')`);
  check('PDF tree shows chapter page ranges', await ev(`[...document.querySelectorAll('.win .tree .pg')].some(e => /^p\\. /.test(e.textContent))`));
  await shot('04-pdf-tree');
  await click('.win-head [data-close]'); await until(`!document.querySelector('.win')`);

  // ---- same folder again asks "Replace the old notes?" and replaces
  await pickFolder();
  await until(`!!document.querySelector('.win [data-ok]')`, 15000);
  check('the same folder asks to replace', (await ev(`document.querySelector('.win-head h2').textContent`)) === 'Replace the old notes?');
  await shot('05-replace');
  await click('.win [data-ok]');
  await until(`document.querySelector('[data-act=fstop]') && document.querySelector('[data-act=fstop]').textContent === 'Close'`, 30000);
  const fin2 = await ev(`document.querySelector('.win-body').innerText`);
  check('3 notes replaced, none added', /3 notes replaced/.test(fin2) && !/added/.test(fin2));
  await click('[data-act=fstop]'); await sleep(400);
  const list2 = (await (await fetch(BASE + 'api/notes?folder=prep', {headers: {'X-MI-Token': token}})).json()).notes;
  check('still 3 notes in the folder', list2.length === 3 && list2.map(n => n.id).sort().join() === list.map(n => n.id).sort().join());

  check('no AI call was made', chatCalls === 0);
  check('no script errors', errors.length === 0);
  if (errors.length) console.log(errors.join('\n'));
  check('no sideways scroll', await ev(`document.documentElement.scrollWidth <= window.innerWidth`));
} catch (e) { console.log('ERROR ' + e.message); fails++; }
ws.close(); chrome.kill();
console.log(fails ? fails + ' failed' : 'all ok');
process.exit(fails ? 1 : 0);
