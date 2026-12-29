// The Study tab end to end (STUDY-01 to STUDY-17) against the night test server on fresh scratch data:
// the plan, Start, the chip on other screens, blocks moving on, nap, pause, the quiet interview and its missed
// bells, saved plans with Undo, Reset, and the study minutes on Home's calendar. Time is moved on by shifting
// the page's Date.now, so the flow takes seconds. Screenshots in light and dark.
//   ~/rehearse-front-night/serve.sh start --fresh && node frontend/tests/e2e/study-flow.mjs <out-dir>
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
const ui = args.indexOf('--url');
const URL_ = (ui >= 0 ? args.splice(ui, 2)[1] : 'http://127.0.0.1:42017/').replace(/\/?$/, '/');
const [OUT] = args;
if (!OUT) { console.error('usage: node study-flow.mjs <out-dir> [--url …]'); process.exit(2); }
fs.mkdirSync(OUT, {recursive: true});
const sleep = ms => new Promise(r => setTimeout(r, ms));
const problems = [], checks = [];
const ok = (cond, what, extra) => { checks.push((cond ? 'ok   ' : 'FAIL ') + what + (cond || extra === undefined ? '' : ' → ' + JSON.stringify(extra))); if (!cond) problems.push('check failed: ' + what); };

// The page's clock can be moved on: Date.now() and new Date() follow window.__shift. It starts at 9:00 AM today
// whatever the real time is: a Full day waits for its start time (8:00 AM unless chosen, STUDY-06), so before 8:00
// Start would wait instead of run, and late in the evening the flow would cross midnight.
const SHIFT = `(() => {
  const RealDate = Date, realNow = RealDate.now.bind(RealDate);
  window.__shift = new RealDate(realNow()).setHours(9, 0, 0, 0) - realNow();
  class D extends RealDate { constructor(...a) { if (a.length) super(...a); else super(realNow() + window.__shift); } static now() { return realNow() + window.__shift; } }
  window.Date = D;
})();`;

const port = 9600 + Math.floor(Math.random() * 300);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'study-flow-'));
const chrome = spawn('google-chrome', ['--headless=new', '--remote-debugging-port=' + port, '--user-data-dir=' + profile, '--no-first-run',
  '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars', '--autoplay-policy=no-user-gesture-required', '--mute-audio', '--window-size=1280,800', 'about:blank'], {stdio: 'ignore'});
let ws, seq = 0;
const pending = new Map();
const consoleErrors = [];
try {
  for (let i = 0; i < 50 && !ws; i++) {
    try { const t = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); const p = t.find(x => x.type === 'page'); if (p) ws = new WebSocket(p.webSocketDebuggerUrl); } catch (e) { /* not up yet */ }
    if (!ws) await sleep(200);
  }
  await new Promise(r => { ws.onopen = r; });
  ws.onmessage = m => {
    const d = JSON.parse(m.data);
    if (pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); }
    if (d.method === 'Runtime.exceptionThrown') consoleErrors.push(JSON.stringify(d.params.exceptionDetails).slice(0, 300));
    if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') consoleErrors.push(d.params.args.map(a => a.value || a.description).join(' ').slice(0, 300));
  };
  const send = (method, params = {}) => new Promise(r => { const id = ++seq; pending.set(id, r); ws.send(JSON.stringify({id, method, params})); });
  const ev = async expr => { const r = await send('Runtime.evaluate', {expression: expr, awaitPromise: true, returnByValue: true}); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400)); return r.result.result.value; };
  const waitFor = async (expr, ms = 5000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await ev(expr)) return true; } catch (e) { /* page busy */ } await sleep(100); } return false; };
  const click = sel => ev(`(() => { const b = document.querySelector(${JSON.stringify(sel)}); if (!b) throw new Error('no ' + ${JSON.stringify(sel)}); b.click(); return true; })()`);
  const text = sel => ev(`(document.querySelector(${JSON.stringify(sel)}) || {}).textContent || ''`);
  const shot = async name => { await sleep(400); const s = await send('Page.captureScreenshot', {format: 'png'}); fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(s.result.data, 'base64')); };
  const minutes = m => ev(`(window.__shift += ${m} * 60000, Rehearse.Study.run && true)`);
  const dark = on => ev(`(document.documentElement.classList.toggle('th-dark', ${on}), true)`);

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', {source: SHIFT});
  await send('Page.navigate', {url: URL_ + '#/study'});
  ok(await waitFor(`!!document.querySelector('.st-timer')`, 10000), 'the Study tab opens');
  ok(await ev(`!!document.querySelector('#top a[data-tab="study"].on')`), 'the Study tab is marked in the top bar');
  ok((await text('.st-phase')) === 'Ready', 'the timer is ready', await text('.st-phase'));
  ok(await ev(`document.querySelectorAll('.st-sess').length === 3`), 'the default day has 3 sessions');
  ok(await ev(`document.querySelectorAll('.st-gap').length === 2 && document.querySelector('.st-gap').classList.contains('is-wait')`), 'two breaks, the first waits for me');
  ok(await ev(`document.getElementById('studychip').hidden`), 'no chip while nothing runs');
  await shot('01-ready-light');
  await dark(true); await shot('02-ready-dark'); await dark(false);

  // Edit a session: open it, change a block, the plan is saved
  await click('[data-act="toggle-sess"][data-i="0"]');
  ok(await waitFor(`!!document.querySelector('.st-sess.is-open .st-ed')`), 'a session opens for editing');
  await ev(`(() => { const i = document.querySelector('.st-sess.is-open input[data-f="s"][data-i="0"]'); i.value = 200; i.dispatchEvent(new Event('change', {bubbles: true})); return true; })()`);
  ok(await waitFor(`Rehearse.Study.setup.plan.day.sessions[0].subs[0][0] === 55`), 'a block never grows its session past its length', await ev(`Rehearse.Study.setup.plan.day.sessions[0].subs[0][0]`));
  await shot('03-edit-session');

  // Single session, Start
  await click('[data-act="mode"][data-mode="single"]');
  ok(await waitFor(`Rehearse.Study.setup.plan.mode === 'single'`), 'Single session chosen');
  await sleep(600);
  const saved = await ev(`Rehearse.api.get('/api/study').then(r => r.setup && r.setup.plan.mode)`);
  ok(saved === 'single', 'the setup is saved in the data folder', saved);
  await click('[data-act="main"]');
  ok(await waitFor(`Rehearse.Study.run && Rehearse.Study.run.state === 'running'`), 'Start runs the timer');
  ok(await waitFor(`!document.getElementById('studychip').hidden && document.getElementById('studychip').dataset.tone === 'study'`), 'the chip shows study time');
  ok(/^Study · (49|50):/.test(await text('#studychip .sc-t')), 'the chip counts down the block', await text('#studychip .sc-t'));
  ok(await ev(`!!document.querySelector('.st-lock') && !document.querySelector('[data-act="mode"]') && !document.querySelector('.st-plan input')`), 'the plan is read-only while running');
  ok(await ev(`Rehearse.Study.bellsQueued > 0`), 'the bells are queued on the audio clock', await ev(`Rehearse.Study.bellsQueued`));
  await minutes(12);
  await shot('04-running-light');
  await dark(true); await shot('05-running-dark'); await dark(false);

  // The chip on another screen, and back
  await ev(`(location.hash = '#/home', true)`);
  ok(await waitFor(`location.hash === '#/home' && !document.getElementById('studychip').hidden`), 'the chip stays on Home');
  await shot('06-chip-on-home');
  await click('#studychip');
  ok(await waitFor(`location.hash === '#/study' && !!document.querySelector('.st-timer')`), 'the chip opens Study');

  // A block ends by itself
  await minutes(40);
  ok(await waitFor(`(document.querySelector('.st-phase') || {}).textContent === 'Stretch'`), 'the stretch break starts by itself', await text('.st-phase'));
  ok(await waitFor(`document.querySelector('.st-timer').dataset.tone === 'break' && document.getElementById('studychip').dataset.tone === 'break'`), 'break colours on the timer and the chip');
  ok(await waitFor(`Rehearse.api.get('/api/study').then(r => r.studyToday >= 50)`), 'the study minutes are counted for today');
  const cal = await ev(`Rehearse.api.get('/api/calendar').then(r => r.days[r.today] || null)`);
  ok(cal && cal.study >= 50, 'the calendar counts the day as practised, with its study time', cal);
  await shot('07-stretch');

  // Skip, Previous, Nap, Pause
  await click('[data-act="skip"]');
  ok(await waitFor(`(document.querySelector('.st-phase') || {}).textContent === 'Study'`), 'Skip moves to the next study block');
  await click('[data-act="prev"]');
  ok(await waitFor(`(document.querySelector('.st-phase') || {}).textContent === 'Stretch'`), 'Previous goes back to the stretch');
  await click('[data-act="skip"]');
  await waitFor(`(document.querySelector('.st-phase') || {}).textContent === 'Study'`);
  await click('[data-act="nap"]');
  ok(await waitFor(`(document.querySelector('.st-phase') || {}).textContent === 'Nap'`), 'Nap stops the plan');
  ok(await waitFor(`/^Nap · /.test(document.querySelector('#studychip .sc-t').textContent)`), 'the chip shows the nap');
  await shot('08-nap');
  await click('[data-act="main"]');
  ok(await waitFor(`Rehearse.Study.run.state === 'running'`), 'Back to study carries on');
  await click('[data-act="main"]');
  ok(await waitFor(`(document.querySelector('.st-phase') || {}).textContent === 'Paused'`), 'Pause');
  await minutes(15);
  ok(await waitFor(`/Paused for 15 min/.test(document.querySelector('.st-hint').textContent)`), 'a long pause says the day is moving later', await text('.st-hint'));
  await click('[data-act="main"]');
  ok(await waitFor(`Rehearse.Study.run.state === 'running'`), 'Resume');

  // Quiet during an interview: no bells, the missed ones shown after
  await ev(`Rehearse.Study.setQuietForTest(true)`);
  ok(await ev(`Rehearse.Study.quiet === true && Rehearse.Study.bellsQueued === 0`), 'no bells queued during an interview');
  await minutes(60);
  ok(await waitFor(`(Rehearse.Study.run.missed || []).length >= 1`), 'the bells during the interview are kept as missed', await ev(`Rehearse.Study.run.missed`));
  await ev(`Rehearse.Study.setQuietForTest(false)`);
  ok(await waitFor(`!!document.querySelector('.st-missed')`), 'the Study tab shows the missed bells');
  ok(await ev(`![...document.querySelectorAll('.toast')].some(t => /While you were in the interview/.test(t.textContent))`), 'on Study itself no toast repeats the missed bells (the card says it)');
  ok(await ev(`Rehearse.Study.bellsQueued > 0`), 'the bells are queued again');
  await shot('09-missed');
  await click('[data-act="missed-ok"]');
  ok(await waitFor(`!document.querySelector('.st-missed')`), 'Got it clears them');

  // Windows: All blocks, Sounds
  await click('[data-act="blocks"]');
  ok(await waitFor(`!!document.querySelector('.win .st-now') && document.querySelectorAll('.win .st-tile').length === 5`), 'All blocks lists every block', await ev(`document.querySelectorAll('.win .st-tile').length`));
  await click('.win .st-tile[data-k="0"]');
  ok(await waitFor(`!!document.querySelector('.win [data-act="go"]')`), 'a block can be started from');
  await sleep(600);
  await shot('10-all-blocks');
  await ev(`document.querySelector('.win [data-close]').click()`);
  await sleep(300);
  await click('[data-act="sounds"]');
  ok(await waitFor(`document.querySelectorAll('.win .st-snd').length === 8`), 'Sounds lists the 8 moments');
  await click('.win [data-act="snd-on"][data-id="paused"]');
  ok(await waitFor(`Rehearse.Study.setup.sounds.events.paused.on === false`), 'a moment can be turned off');
  await click('.win [data-act="snd-play"][data-id="breakStart"]');
  await shot('11-sounds');
  await dark(true); await shot('12-sounds-dark'); await dark(false);
  await ev(`document.querySelector('.win [data-close]').click()`);
  await sleep(300);

  // Reset (asks first)
  await click('[data-act="reset"]');
  ok(await waitFor(`!!document.querySelector('.win [data-ok]')`), 'Reset asks first');
  await click('.win [data-ok]');
  ok(await waitFor(`!Rehearse.Study.run && document.getElementById('studychip').hidden`), 'Reset stops the timer and the chip goes');
  ok(await waitFor(`Rehearse.api.get('/api/study').then(r => r.run === null && r.studyToday >= 50)`), 'the study time stays after Reset');

  // Saved plans, delete with Undo
  await ev(`(() => { const i = document.querySelector('[data-f="plan-name"]'); i.value = 'Exam day'; i.dispatchEvent(new Event('input', {bubbles: true})); return true; })()`);
  await click('[data-act="save-plan"]');
  ok(await waitFor(`[...document.querySelectorAll('[data-act="load-plan"]')].some(b => b.textContent === 'Exam day')`), 'a plan is saved under a name');
  await click('[data-act="mode"][data-mode="day"]');
  await waitFor(`Rehearse.Study.setup.plan.mode === 'day'`);
  await click('[data-act="load-plan"]');
  ok(await waitFor(`Rehearse.Study.setup.plan.mode === 'single'`), 'loading a saved plan brings it back');
  await click('[data-act="del-plan"]');
  await waitFor(`!!document.querySelector('.win [data-ok]')`);
  await click('.win [data-ok]');
  ok(await waitFor(`!document.querySelector('[data-act="load-plan"]') && [...document.querySelectorAll('.toast')].some(t => /Undo/.test(t.textContent))`), 'delete offers Undo');
  await ev(`[...document.querySelectorAll('.toast .tbtn')].find(b => /Undo/.test(b.textContent)).click()`);
  ok(await waitFor(`!!document.querySelector('[data-act="load-plan"]')`), 'Undo brings the plan back');

  // The finish time: a Full day started late asks to cut
  await click('[data-act="mode"][data-mode="day"]');
  await ev(`(() => { const p = Rehearse.Study.setup.plan; p.startAt = ''; p.deadline = (() => { const d = new Date(); d.setHours(d.getHours() + 2); return String(d.getHours()).padStart(2, '0') + ':00'; })(); Rehearse.Study.changed(); return true; })()`);
  await sleep(200);
  await click('[data-act="main"]');
  ok(await waitFor(`!!document.querySelector('.win [data-alt]') && /runs past your finish time/.test(document.querySelector('.win h2').textContent)`), 'a plan that runs past the finish time asks first');
  await shot('13-fit');
  await click('.win [data-ok]');
  ok(await waitFor(`Rehearse.Study.run && Rehearse.Study.run.state === 'running' && Rehearse.Study.run.deadline > 0`), 'Cut from the end starts the shortened day');
  const end = await ev(`Date.now() + 0`);
  ok(await ev(`(() => { const r = Rehearse.Study.run; let ms = 0; for (const b of r.blocks) ms += b.m * 60000; return Date.now() + ms <= r.deadline + 60000; })()`), 'the shortened day ends by the finish time', end);
  await ev(`Rehearse.Study.reset()`);

  // Home's calendar shows the study time
  await ev(`(location.hash = '#/home', true)`);
  ok(await waitFor(`[...document.querySelectorAll('[data-tip], .cal *')].some(n => /studied/.test(n.getAttribute && (n.getAttribute('data-tip') || n.getAttribute('aria-label') || '') ))`, 8000), "Home's calendar shows the day's study time");
  ok(consoleErrors.length === 0, 'no errors in the console', consoleErrors);
} catch (e) {
  problems.push('crash: ' + (e && e.stack || e));
} finally {
  try { ws && ws.close(); } catch (e) { /* ignore */ }
  chrome.kill();
  try { fs.rmSync(profile, {recursive: true, force: true}); } catch (e) { /* ignore */ }
}
console.log(checks.join('\n'));
if (problems.length) { console.log('\nPROBLEMS:\n' + problems.join('\n')); process.exit(1); }
console.log(`\nall ${checks.length} checks passed`);
