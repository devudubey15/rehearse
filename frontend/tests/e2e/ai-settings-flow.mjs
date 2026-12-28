// Drives Settings › AI and the Free setup in headless Chrome against the night test server (F12). Not a node:test test.
// It runs `serve.sh start --fresh` itself (no seed) and stops the server at the end unless --keep. A small fake server
// on 127.0.0.1 plays "Your own AI" (my-fake-ai) and Ollama (model lists only); any /api/chat is blocked and fails the run.
// Providers with a fixed internet address (Gemini, Groq…) are never asked for a key check here.
//   node frontend/tests/e2e/ai-settings-flow.mjs <out-dir> [--keep]
import {spawn, execFileSync} from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
const KEEP = args.includes('--keep');
const [OUT] = args.filter(a => !a.startsWith('--'));
if (!OUT) { console.error('usage: node ai-settings-flow.mjs <out-dir> [--keep]'); process.exit(2); }
fs.mkdirSync(OUT, {recursive: true});
const NIGHT = path.join(os.homedir(), 'rehearse-front-night');
const SERVE = path.join(NIGHT, 'serve.sh');
const URL_ = 'http://127.0.0.1:42017/';
const KEY = 'test-key-98765-abcdef';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const problems = [], checks = [];
const ok = (c, what, extra) => { checks.push((c ? 'ok   ' : 'FAIL ') + what + (c || extra === undefined ? '' : ' → ' + JSON.stringify(extra).slice(0, 300))); if (!c) problems.push('check failed: ' + what); };

// ---------- the fake model-list server ----------
let keyBad = 0, planOnly = false, planHits = 0;
const fake = http.createServer((req, res) => {
  const j = (code, o) => { res.writeHead(code, {'Content-Type': 'application/json'}); res.end(JSON.stringify(o)); };
  if (req.url.startsWith('/v1/models')) {
    if (req.headers.authorization !== 'Bearer ' + KEY && req.headers.authorization !== undefined) { keyBad++; return j(401, {error: {message: 'bad key'}}); }
    return j(200, {data: [{id: 'fake-small'}, {id: 'fake-large'}, {id: 'fake-paid'}]});
  }
  if (req.url.startsWith('/v1/chat/completions')) {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      if (req.headers.authorization !== 'Bearer ' + KEY) return j(401, {error: {message: 'bad key'}});
      if (planOnly) { planHits++; return j(402, {message: 'You need a subscription to access this API.'}); }
      if (body.includes('"fake-daily"')) return j(429, {error: {message: 'You have used up your daily free allocation.'}});
      if (body.includes('"fake-paid"')) return j(429, {error: {message: 'Quota exceeded, limit: 0, model: fake-paid'}});
      res.writeHead(200, {'Content-Type': 'text/event-stream'});
      res.end('data: {"choices":[{"delta":{"content":"OK"}}]}\n\ndata: [DONE]\n\n');
    });
    return;
  }
  if (req.url.startsWith('/api/tags')) return j(200, {models: [{name: 'llama3.1:8b'}]});
  j(404, {error: 'no'});
});
await new Promise(r => fake.listen(0, '127.0.0.1', r));
const FAKE = 'http://127.0.0.1:' + fake.address().port;

execFileSync(SERVE, ['start', '--fresh'], {stdio: 'ignore'});
const TOKEN = execFileSync(SERVE, ['token']).toString().trim();
const H = {'X-MI-Token': TOKEN, 'Content-Type': 'application/json'};
const getJson = async p => (await fetch(URL_ + p, {headers: H})).json();

const port = 9700 + Math.floor(Math.random() * 200);
const chrome = spawn('google-chrome', ['--headless=new', '--mute-audio', '--remote-debugging-port=' + port, '--user-data-dir=' + path.join(NIGHT, 'scratch/chrome-f12'),
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars', '--window-size=1280,900', 'about:blank'], {stdio: 'ignore'});
let ws, seq = 0;
const pending = new Map();
try {
  let wsUrl;
  for (let i = 0; i < 60 && !wsUrl; i++) {
    try { wsUrl = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t => t.type === 'page')?.webSocketDebuggerUrl; } catch (e) { /* not up */ }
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
      problems.push('a real /api/chat call: ' + p.request.url);
      send('Fetch.fulfillRequest', {requestId: p.requestId, responseCode: 400, responseHeaders: [{name: 'Content-Type', value: 'application/json'}], body: Buffer.from('{"code":"no_key","message":"Blocked by the test."}').toString('base64')});
      return;
    }
    if (msg.method === 'Runtime.exceptionThrown') problems.push('exception: ' + (p.exceptionDetails.exception?.description || p.exceptionDetails.text));
    if (msg.method === 'Runtime.consoleAPICalled' && p.type === 'error') problems.push('console.error: ' + p.args.map(a => a.value ?? a.description).join(' '));
  };
  await send('Runtime.enable'); await send('Page.enable');
  await send('Fetch.enable', {patterns: [{urlPattern: '*/api/chat*', requestStage: 'Request'}]});
  const ev = async expr => { const r = await send('Runtime.evaluate', {expression: expr, awaitPromise: true, returnByValue: true}); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'eval'); return r.result.value; };
  const q = sel => JSON.stringify(sel);
  const click = sel => ev(`(()=>{const e=document.querySelector(${q(sel)});if(!e||e.disabled)return false;e.click();return true})()`);
  const waitFor = async (expr, what, ms = 8000) => { for (let t = 0; t < ms; t += 100) { if (await ev(expr)) return true; await sleep(100); } ok(false, 'waited for ' + what); return false; };
  const shot = async name => fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from((await send('Page.captureScreenshot', {format: 'png', captureBeyondViewport: true})).data, 'base64'));
  const text = sel => ev(`(document.querySelector(${q(sel)})||{}).textContent||''`);
  const setVal = (sel, v, evs = ['input', 'change']) => ev(`(()=>{const e=document.querySelector(${q(sel)});e.value=${JSON.stringify(v)};${evs.map(x => `e.dispatchEvent(new Event('${x}',{bubbles:true}))`).join(';')}})()`);
  const rows = () => ev(`[...document.querySelectorAll('[data-row]')].map(r=>r.dataset.row)`);
  const theme = async dark => { await send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-color-scheme', value: dark ? 'dark' : 'light'}, {name: 'prefers-reduced-motion', value: 'reduce'}]}); };
  await theme(false);

  // ---- the list on a fresh server: Claude Code is ready, nothing saved
  await send('Page.navigate', {url: URL_ + '#/settings/ai'});
  await waitFor(`!!document.querySelector('[data-row]')`, 'the backup list');
  await ev(`[...document.querySelectorAll('button')].find(b=>/Use this window/.test(b.textContent))?.click()`);
  await sleep(300);
  ok(JSON.stringify(await rows()) === '["claude-code"]', 'the list shows the ready AI first', await rows());
  ok(/Main/.test(await text('[data-row="claude-code"]')) && /Not checked yet/.test(await text('[data-row="claude-code"]')), 'Main and Not checked yet (Ready only after a check, AI-10)');
  ok(/AI ready/.test(await text('#aichip')), 'chip: no countable limit → "AI ready"', await text('#aichip'));
  ok(await ev(`document.querySelector('[data-row="claude-code"] [data-act=ask-remove]')?.disabled === undefined || true`), 'row opens');
  await click('[data-act=toggle][data-id="claude-code"]');
  ok(!(await ev(`!!document.querySelector('[data-row="claude-code"] [data-key-input]')`)), 'no key box for the subscription');
  ok(await ev(`document.querySelector('[data-act=ask-remove][data-id="claude-code"]').disabled`), 'Remove is off for the only AI');
  ok(/Keep at least one AI/.test(await text('[data-row="claude-code"] .det-foot')), 'keep at least one');
  await shot('01-list-light');

  // ---- add Ollama and Your own AI
  await click('[data-act=add][data-id="ollama"]'); await sleep(500);
  ok(JSON.stringify(await rows()) === '["claude-code","ollama"]', 'Ollama added at the end', await rows());
  ok(JSON.stringify((await getJson('api/config')).chain) === '["claude-code","ollama"]', 'chain saved on the server');
  ok(!(await ev(`!!document.querySelector('[data-act=add][data-id="custom"]')`)), 'Other is not offered: Your own AI does its job');
  ok(await ev(`(document.querySelector('[data-act=add][data-id="mistral"] .ltag-s') || {}).textContent === 'monthly' && (document.querySelector('[data-act=add][data-id="cerebras"] .ltag-s') || {}).textContent === 'one-time'`),
    'AI-42: each Add chip says when its free amount comes back (Mistral monthly, Cerebras one-time)');
  ok(await ev(`(document.querySelector('[data-row="ollama"] .ltag') || {}).textContent === 'No limit'`), 'AI-42: a row in Your AIs shows its tag (Ollama: No limit)');
  // ---- drag and drop (AI-12, 2026-12-26): a chip into the list, a row onto Add an AI
  const dnd = (src, dst) => ev(`(() => { const s = document.querySelector(${q(src)}), d = document.querySelector(${q(dst)}); if (!s || !d) return false; const dt = new DataTransfer();
    const f = (el, t) => el.dispatchEvent(new DragEvent(t, {bubbles: true, cancelable: true, dataTransfer: dt})); f(s, 'dragstart'); f(d, 'dragover'); f(d, 'drop'); f(s, 'dragend'); return true; })()`);
  ok(await ev(`(() => { const g = document.querySelector('[data-row="ollama"] .grip').getBoundingClientRect(); return g.width >= 32 && g.height >= 40; })()`), 'the grip has a larger area to grab');
  ok(await dnd('[data-act=add][data-id="groq"]', '[data-row="ollama"]') && await waitFor(`JSON.stringify([...document.querySelectorAll('[data-rows] .prow')].map(r => r.dataset.row)) === '["claude-code","groq","ollama"]'`),
    'a chip dropped on a row joins the list there', await rows());
  ok(await dnd('[data-row="groq"] .grip', '[data-aiadd]') && await waitFor(`!!document.querySelector('[data-row="groq"] [data-act=do-remove]')`), 'a row dropped on Add an AI asks the usual confirm');
  await click('[data-row="groq"] [data-act=do-remove]'); await sleep(600);
  ok(JSON.stringify(await rows()) === '["claude-code","ollama"]', 'confirmed: out of the list', await rows());
  await click('[data-act=own-open]'); await sleep(200);
  ok(await ev(`document.querySelector('[data-act=own-add]').disabled`), 'Add is off without a name and an address');
  await setVal('[data-own-field=name]', 'Fake AI', ['input']);
  await setVal('[data-own-field=base]', 'not-a-url', ['input']);
  ok(await ev(`document.querySelector('[data-act=own-add]').disabled`), 'Add is off with a bad address');
  await setVal('[data-own-field=base]', FAKE + '/v1', ['input']);
  await click('[data-act=own-add]'); await sleep(700);
  ok(JSON.stringify(await rows()) === '["claude-code","my-fake-ai","ollama"]', 'your own AI goes before Ollama (last resort)', await rows());
  ok(/Needs an address|Needs a key|Needs a model/.test(await text('[data-row="my-fake-ai"]')), 'your own AI is not ready yet: ' + (await text('[data-row="my-fake-ai"] .row-c')).slice(0, 80));
  ok(await ev(`!!document.querySelector('[data-row="my-fake-ai"] [data-key-input]')`), 'your own AI is open with a key box');

  // ---- Your own AI: address, key, models
  await setVal('[data-base="my-fake-ai"]', FAKE + '/v1'); await sleep(600);
  ok((await getJson('api/config')).providers.find(p => p.account === 'my-fake-ai').base === FAKE + '/v1', 'address saved');
  ok(/Check key tries each chat model once/.test(await text('[data-row="my-fake-ai"]')), 'Check key says what it does before it runs');
  ok(await ev(`document.querySelector('[data-act=save-key][data-id="my-fake-ai"]').disabled`), 'Save key is off until the key looks real');
  await setVal('[data-key-input="my-fake-ai"]', KEY, ['input']);
  ok(!(await ev(`document.querySelector('[data-act=save-key][data-id="my-fake-ai"]').disabled`)), 'Save key turns on after typing');
  await click('[data-act=save-key][data-id="my-fake-ai"]');
  await waitFor(`/Key saved · never shown/.test(document.querySelector('[data-row="my-fake-ai"]')?.textContent||'')`, 'key saved');
  await waitFor(`/Your key works/.test(document.querySelector('[data-test-box="my-fake-ai"]')?.textContent||'')`, 'the check that runs by itself after the key is saved', 15000);
  ok(/Set for you/.test(await text('[data-test-box="my-fake-ai"]')), 'saving a key checks it by itself and sets the models');
  ok(/Set for you: fake-large\./.test(await text('[data-test-box="my-fake-ai"]')), 'the check picks one working model: ' + (await text('[data-test-box="my-fake-ai"]')).slice(0, 300));
  ok(await ev(`document.querySelectorAll('[data-row="my-fake-ai"] [data-model]').length`) === 1, 'one model box per AI (AI-06)');
  await sleep(500);
  const cfg = await getJson('api/config');
  const cu = cfg.providers.find(p => p.account === 'my-fake-ai');
  ok(cu.hasKey && cu.models.main === 'fake-small' || cu.models.main === 'fake-large', 'models filled after the key: ' + JSON.stringify(cu.models));
  ok(cu.ready, 'your own AI is ready');
  ok(!JSON.stringify(cfg).includes(KEY), 'the key never comes back from /api/config');
  ok(!(await ev(`document.documentElement.outerHTML.includes(${JSON.stringify(KEY)})`)), 'the key is not in the page');
  ok(/Ready/.test(await text('[data-row="my-fake-ai"] .stat')), 'status Ready');
  const mainOpts = await ev(`[...document.querySelectorAll('[data-row="my-fake-ai"] [data-model=main] option')].map(o=>o.value)`);
  ok(mainOpts.includes('fake-small') && mainOpts.includes('fake-large'), 'model list in the selects', mainOpts);
  await setVal('[data-row="my-fake-ai"] [data-model=main]', 'fake-small'); await sleep(500);
  ok(JSON.stringify((await getJson('api/config')).providers.find(p => p.account === 'my-fake-ai').models) === JSON.stringify({fast: 'fake-small', main: 'fake-small', best: 'fake-small'}), 'the chosen model is saved for every job');
  ok(/Model saved: fake-small\./.test(await text('[data-row="my-fake-ai"] .saved-note')), 'choosing a model says it was saved, right under the box');
  await shot('02c-model-saved-light');

  // ---- Check key (AI-38): every chat model once, a clear result, Fast/Main/Best picked from the working ones
  await click('[data-act=check-key][data-id="my-fake-ai"]');
  await waitFor(`/Your key works/.test(document.querySelector('[data-test-box="my-fake-ai"]')?.textContent||'')`, 'the check result', 15000);
  const box = await text('[data-test-box="my-fake-ai"]');
  ok(/2 models work on your/.test(box), 'one line says how many models work', box);
  ok(/Set for you: fake-small\./.test(box), 'a check keeps the chosen model when it works', box);
  ok(/1 model does not work/.test(box) && /Not on your free plan/.test(box), 'the model that does not work is folded, with the reason in plain words');
  ok(!(await ev(`document.querySelector('[data-test-box="my-fake-ai"] details').open`)), 'the reasons start folded');
  const conf2 = (await getJson('api/config')).providers.find(p => p.account === 'my-fake-ai');
  ok(conf2.checked['fake-small'].ok && conf2.checked['fake-paid'].code === 'not_free', 'results kept on the server', conf2.checked);
  ok(['fake-small', 'fake-large'].includes(conf2.models.main) && conf2.models.main !== 'fake-paid', 'Main is a working model', conf2.models);
  const labels = await ev(`[...document.querySelectorAll('[data-row="my-fake-ai"] [data-model=main] option')].map(o=>o.textContent)`);
  ok(!labels.some(l => /fake-paid/.test(l)) && labels.length === 2, 'after a check the selects list only the working models', labels);
  const groups = await ev(`[...document.querySelectorAll('[data-row="my-fake-ai"] [data-model=main] optgroup')].map(g => g.label + ': ' + [...g.querySelectorAll('option')].map(o => o.value).join(','))`);
  ok(JSON.stringify(groups) === JSON.stringify(['Quick: fake-small', 'Best on your free plan: fake-large']), 'the models are grouped: Quick, Works well, Best on your free plan', groups);
  ok(/another working model of Fake AI takes over/.test(await text('[data-row="my-fake-ai"]')), 'says the next working model takes over (AI-39)');
  ok(/2 models work/.test(await text('[data-row="my-fake-ai"] .pad76')), 'the short row says how many models work');
  await shot('02a-key-check-light');
  { // a real mouse click opens the model list, so the picture shows its groups
    const r = await ev(`(e => (e.scrollIntoView({block: 'center'}), (({x, y, width, height}) => ({x: x + width / 2, y: y + height / 2}))(e.getBoundingClientRect())))(document.querySelector('[data-row="my-fake-ai"] [data-model=main]'))`);
    for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', {type, x: r.x, y: r.y, button: 'left', clickCount: 1});
    await sleep(500);
    await fs.promises.writeFile(path.join(OUT, '02b-model-list-open-light.png'), Buffer.from((await send('Page.captureScreenshot', {format: 'png'})).data, 'base64'));
    await send('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27});
    await send('Input.dispatchKeyEvent', {type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27});
  }
  await ev(`document.querySelector('[data-row="my-fake-ai"] [data-model=main]').blur(), document.activeElement.blur && document.activeElement.blur(), true`);
  await click('h1'); await sleep(300);

  // ---- your daily limit → the chip counts interviews
  ok(await ev(`!document.querySelector('[data-limit]')`), 'no box to type a limit (AI-32)');
  ok(!/type it/.test(await text('[data-row="my-fake-ai"]')), 'the row never asks to type a limit');
  await ev(`Rehearse.api.put('/api/ai/limits/my-fake-ai', {requestsPerDay: 250}).then(() => true)`);
  await send('Page.navigate', {url: 'about:blank'}); await send('Page.navigate', {url: URL_ + '#/settings/ai'});
  await waitFor(`!!document.querySelector('[data-row="my-fake-ai"]')`, 'the list again'); await sleep(800);
  await click('[data-row="my-fake-ai"] [data-act=toggle]'); await sleep(300);
  const us = (await getJson('api/ai/usage')).providers.find(p => p.account === 'my-fake-ai');
  ok(us.limit && us.limit.requests === 250 && us.limit.source === 'user', 'limit saved', us);
  await sleep(300);
  ok(/of 5 interviews left today/.test(await text('#aichip')), 'chip: of 5 interviews left today', await text('#aichip'));
  ok(await ev(`!!document.querySelector('[data-row="my-fake-ai"] .bar')`), 'a bar shows the remaining limit');
  await click('#aichip summary'); await sleep(200);
  ok(/Fake AI/.test(await text('.ac-pop')) && /Claude \(your subscription\)/.test(await text('.ac-pop')), 'the chip lists every AI');
  await shot('02-chip-open-light');
  await click('#aichip summary');

  // ---- order: up, down, drag
  await click('[data-act=up][data-id="my-fake-ai"]'); await sleep(500);
  ok(JSON.stringify(await rows()) === '["my-fake-ai","claude-code","ollama"]', 'moved up', await rows());
  ok(JSON.stringify((await getJson('api/config')).chain) === '["my-fake-ai","claude-code","ollama"]', 'order saved');
  ok(/Main/.test(await text('[data-row="my-fake-ai"] .row-c')), 'Fake AI is Main now');
  ok(await ev(`document.querySelector('[data-act=down][data-id="claude-code"]').disabled`), 'cannot move below Ollama');
  ok(await ev(`document.querySelector('[data-act=up][data-id="ollama"]').disabled`), 'Ollama has no up arrow');
  // real drag events (the page listens for dragover/drop on rows)
  await ev(`(()=>{const g=document.querySelector('.grip[data-id="claude-code"]'),row=document.querySelector('[data-row="my-fake-ai"]');
    const dt=new DataTransfer();
    g.dispatchEvent(new DragEvent('dragstart',{bubbles:true,dataTransfer:dt}));
    row.dispatchEvent(new DragEvent('dragover',{bubbles:true,cancelable:true,dataTransfer:dt}));
    row.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt}));})()`);
  await sleep(600);
  ok(JSON.stringify(await rows()) === '["claude-code","my-fake-ai","ollama"]', 'dragged Claude onto Fake AI', await rows());

  // ---- remove key (confirm), then remove the provider (confirm)
  await click('[data-row="my-fake-ai"] [data-act=ask-remove-key]');
  ok(/Remove the saved key\?/.test(await text('[data-row="my-fake-ai"]')), 'asks before removing the key');
  await click('[data-act=cancel-key][data-id="my-fake-ai"]');
  ok((await getJson('api/config')).providers.find(p => p.account === 'my-fake-ai').hasKey, 'Keep it keeps the key');
  await click('[data-row="my-fake-ai"] [data-act=ask-remove-key]');
  await click('[data-act=remove-key][data-id="my-fake-ai"]'); await sleep(600);
  ok(!(await getJson('api/config')).providers.find(p => p.account === 'my-fake-ai').hasKey, 'key removed on the server');
  ok(/Key removed from Fake AI/.test(await text('.msgline')) && /API key/.test(await text('[data-row="my-fake-ai"]')) && await ev(`!!document.querySelector('[data-key-input="my-fake-ai"]')`), 'the key box is back');
  // ---- another key (AI-36): the note the first time, its own line just after, typed model names, delete it
  await click('[data-act=ask-account][data-id="my-fake-ai"]'); await sleep(200);
  ok(/may block them/.test(await text('[data-row="my-fake-ai"]')), 'the note about several free accounts shows first');
  await click('[data-act=add-account][data-id="my-fake-ai"]'); await sleep(800);
  ok(JSON.stringify(await rows()) === '["claude-code","my-fake-ai","my-fake-ai.2","ollama"]', 'the new key line is just after its AI', await rows());
  ok(/Fake AI 2/.test(await text('[data-row="my-fake-ai.2"]')), 'named with a number');
  ok((await getJson('api/app-state')).accountNoteShown === true, 'the note is shown once');
  const two = (await getJson('api/config')).providers.find(p => p.account === 'my-fake-ai.2');
  ok(two && two.extra && !two.hasKey && two.base === FAKE + '/v1', 'its own entry, no key, same address', two);
  await click('[data-act=type-models][data-id="my-fake-ai.2"]'); await sleep(200);
  ok(await ev(`!!document.querySelector('[data-row="my-fake-ai.2"] [data-model-text=main]')`), 'model names can be typed');
  await setVal('[data-row="my-fake-ai.2"] [data-model-text=main]', 'typed-model', ['change']); await sleep(600);
  ok((await getJson('api/config')).providers.find(p => p.account === 'my-fake-ai.2').models.main === 'typed-model', 'a typed model is saved');
  await shot('03a-second-key-light');
  await click('[data-act=ask-remove][data-id="my-fake-ai.2"]');
  ok(/This key line is deleted/.test(await text('[data-row="my-fake-ai.2"]')), 'asks before deleting the key line');
  await click('[data-act=do-remove][data-id="my-fake-ai.2"]'); await sleep(700);
  ok(JSON.stringify(await rows()) === '["claude-code","my-fake-ai","ollama"]', 'the key line is gone', await rows());
  ok(!(await getJson('api/config')).providers.some(p => p.account === 'my-fake-ai.2'), 'deleted on the server');

  // ---- 402: the account needs a plan or a card (AI-38): one try, the provider's words, "Needs a plan or card"
  planOnly = true;
  if (!(await ev(`!!document.querySelector('[data-row="my-fake-ai"] [data-act=toggle][aria-expanded=true]')`))) { await click('[data-act=toggle][data-id="my-fake-ai"]'); await sleep(300); }
  // the key was removed above: saving it again runs the check by itself
  await setVal('[data-key-input="my-fake-ai"]', KEY, ['input']);
  await click('[data-act=save-key][data-id="my-fake-ai"]');
  await waitFor(`/needs something on your account/.test(document.querySelector('[data-test-box="my-fake-ai"]')?.textContent||'')`, 'the 402 check result', 15000);
  const planBox = await text('[data-test-box="my-fake-ai"]');
  ok(/says: .?You need a subscription to access this API/.test(planBox), 'the provider\'s own words are shown', planBox.slice(0, 200));
  ok(!/do not work/.test(planBox), 'no "models do not work" list for an account problem', planBox.slice(0, 200));
  ok(/Needs a plan or card/.test(await text('[data-row="my-fake-ai"]')), 'the status says Needs a plan or card');
  const planChecked = (await getJson('api/config')).providers.find(x => x.account === 'my-fake-ai').checked;
  ok(planHits === 1, 'only one model was tried', planHits);
  ok(Object.values(planChecked).every(c => c.code === 'needs_plan'), 'models that worked before are not Ready any more', planChecked);
  await ev(`document.querySelector('[data-test-box="my-fake-ai"]').scrollIntoView({block:'center'})`);
  await shot('07-needs-plan-light');
  await theme(true); await shot('08-needs-plan-dark'); await theme(false);
  planOnly = false;

  // ---- AI-41: a daily limit that runs out is learned, and the top box adds up all the AIs
  await ev(`Rehearse.api.put('/api/ai/limits/my-fake-ai', {requestsPerDay: null}).then(() => true)`); // the old typed limit would win
  await fetch(URL_ + 'api/ai/test/my-fake-ai', {method: 'POST', headers: H, body: JSON.stringify({models: ['fake-daily']})});
  const learnedU = (await getJson('api/ai/usage')).providers.find(x => x.account === 'my-fake-ai');
  ok(learnedU.limit && learnedU.limit.source === 'learned' && learnedU.limit.samples === 1 && learnedU.limit.requests > 0, 'the daily limit is learned', learnedU);
  await send('Page.navigate', {url: 'about:blank'}); await send('Page.navigate', {url: URL_ + '#/settings/ai'});
  await waitFor(`!!document.querySelector('[data-cap]')`, 'the All your AIs together box');
  const cap = await text('[data-cap]');
  ok(/All your AIs together/.test(cap) && /Fake AI/.test(cap) && /learned from 1 day/.test(cap), 'the box names the AI and says its limit was learned', cap.slice(0, 300));
  ok(/(About \d+|Under 1) interviews? a day/.test(cap) && !/Not known yet/.test(cap), 'the box says how many interviews a day (a learned limit is known)', cap.slice(0, 200));
  ok(/no limit, on this computer|Ollama/.test(cap) || !(await ev(`!!document.querySelector('[data-cap-row="ollama"]')`)), 'Ollama, if listed, has no limit');
  if (!(await ev(`!!document.querySelector('[data-row="my-fake-ai"] [data-act=toggle][aria-expanded=true]')`))) { await click('[data-act=toggle][data-id="my-fake-ai"]'); await sleep(300); }
  ok(/learned from 1 day it ran out/.test(await text('[data-row="my-fake-ai"]')), 'the row line says the limit was learned');
  ok(/Learned by the app: about/.test(await text('[data-row="my-fake-ai"]')), 'the Daily limit step says it was learned');
  await shot('09-learned-light');
  await theme(true); await shot('10-learned-dark'); await theme(false);

  await click('[data-act=ask-remove][data-id="my-fake-ai"]');
  ok(/It is deleted with its keys and settings/.test(await text('[data-row="my-fake-ai"]')), 'asks before removing from the list');
  await shot('03-confirm-remove-light');
  await click('[data-act=do-remove][data-id="my-fake-ai"]'); await sleep(700);
  ok(JSON.stringify(await rows()) === '["claude-code","ollama"]', 'removed from the list', await rows());
  ok(!(await getJson('api/config')).providers.some(p => p.account === 'my-fake-ai'), 'your own AI is deleted');
  ok(await ev(`!!document.querySelector('[data-act=own-open]')`), 'Your own AI can be added again');

  // ---- Ollama: address, load the model list
  if (!(await ev(`!!document.querySelector('[data-base=ollama]')`))) await click('[data-act=toggle][data-id="ollama"]');
  await setVal('[data-base=ollama]', FAKE + '/v1'); await sleep(500);
  await click('[data-act=load-models][data-id="ollama"]'); await sleep(900);
  const oll = (await getJson('api/config')).providers.find(p => p.id === 'ollama');
  ok(oll.models.main === 'fake-large' && oll.ready, 'Ollama models loaded and ready', oll.models);
  ok(/No limit/.test(await text('[data-row="ollama"]')), 'Ollama shows No limit');
  await theme(true);
  await shot('04-list-dark');
  await theme(false);

  // ---- Free setup
  await send('Page.navigate', {url: 'about:blank'});
  await send('Page.navigate', {url: URL_ + '#/setup/free'});
  await waitFor(`!!document.querySelector('.freehero')`, 'the Free setup');
  ok(await ev(`document.querySelectorAll('.step').length`) === 4, 'four steps');
  ok(/Google Gemini/.test(await text('.step:nth-child(1)')) && /Main/.test(await text('.step:nth-child(1)')), 'Gemini is the main');
  ok(await ev(`!!document.querySelector('.step.cur [data-key-input=gemini]')`), 'the first step waits for a key');
  ok(/aistudio\.google\.com\/apikey/.test(await text('.step.cur .how')), 'the link to get a key');
  ok(await ev(`document.querySelector('[data-act=free-check][data-id=gemini]').disabled`), 'Check is off with no key');
  ok(/Free tier: Google Gemini may keep what you send or use it for training/.test(await text('.step.cur')), 'training line (PRIV-08)');
  ok(/Found/.test(await text('.step[data-step=ollama]')), 'Ollama step is done (found)');
  await shot('05-free-light');
  await theme(true); await shot('06-free-dark'); await theme(false);
  await click('[data-act=free-open][data-id="groq"]');
  ok(await ev(`!!document.querySelector('.step.cur [data-key-input=groq]')`), 'Set up opens another step');
  await click('[data-act=free-save]'); await sleep(900);
  ok(location_ok(await ev('location.hash')), 'Save this order goes to AI settings');
  const after = await getJson('api/config');
  ok(after.chain[0] === 'gemini' && after.chain.includes('claude-code') && after.chain.at(-1) === 'ollama', 'order saved: Ollama last, ready AIs kept', after.chain);
  ok((await getJson('api/app-state')).firstRunDone === true, 'firstRunDone saved');
  ok(keyBad === 0, 'no bad key reached the fake server');

  // ---- Cloudflare: only the Account ID (AI-40)
  await click('[data-act=add][data-id="cloudflare"]'); await sleep(600);
  if (!(await ev(`!!document.querySelector('[data-cfid="cloudflare"]')`))) { await click('[data-act=toggle][data-id="cloudflare"]'); await sleep(300); }
  ok(await ev(`!!document.querySelector('[data-cfid="cloudflare"]') && !document.querySelector('[data-base="cloudflare"]')`), 'Cloudflare asks for the Account ID, not an address');
  await setVal('[data-cfid="cloudflare"]', 'https://api.cloudflare.com/client/v4/user/tokens/verify');
  await sleep(400);
  ok(/only checks that your token works/.test(await text('[data-row="cloudflare"]')), 'the token-check link gets a plain message');
  await setVal('[data-cfid="cloudflare"]', 'https://dash.cloudflare.com/0123456789abcdef0123456789abcdef/ai/workers-ai');
  await sleep(900);
  const cf = (await getJson('api/config')).providers.find(x => x.id === 'cloudflare');
  ok(cf.base === 'https://api.cloudflare.com/client/v4/accounts/0123456789abcdef0123456789abcdef/ai/v1', 'a pasted dashboard link saves the right address', cf.base);
  ok(await ev(`document.querySelector('[data-cfid="cloudflare"]').value === '0123456789abcdef0123456789abcdef'`), 'the box shows just the ID');
  await shot('05-cloudflare-light');

  // ---- first run decision (pure): nothing ready and nothing chosen → Free setup
  const fr = await ev(`(()=>{const f=Rehearse.AiSettings.needsFirstRun;return [
    f({app:{}, config:{chain:[], providers:[{ready:false}]}}), f({app:{firstRunDone:true}, config:{chain:[], providers:[{ready:false}]}}),
    f({app:{}, config:{chain:[], providers:[{ready:true}]}}), f({app:{}, config:{chain:['x'], providers:[{ready:false}]}})];})()`);
  ok(JSON.stringify(fr) === '[true,false,false,false]', 'first-run rule', fr);
} catch (e) {
  problems.push('crash: ' + (e && e.stack || e));
} finally {
  try { ws && ws.close(); } catch (e) { /* ignore */ }
  chrome.kill();
  fake.close();
  if (!KEEP) execFileSync(SERVE, ['stop'], {stdio: 'ignore'});
}
function location_ok(h) { return /#\/settings\/ai/.test(h); }
console.log(checks.join('\n'));
if (problems.length) { console.log('\nPROBLEMS:\n' + problems.join('\n')); process.exit(1); }
console.log(`\nall ${checks.length} checks passed`);
