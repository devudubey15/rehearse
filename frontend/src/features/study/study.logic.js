// The study timer (STUDY-01 to STUDY-17): the plan, the blocks it makes, the running timer and its moves,
// the study minutes, which bell rings when, and the words the screen and the chip show.
// Ported from the user's own Study Session Timer app. No DOM, no network: every function takes `now`.
// The server keeps the setup and the running timer as files (/api/study, docs/api/15-study.md).
const NAP_MIN = 20, WARN_MIN = 15, PAUSE_NUDGE_MIN = 10, PAUSE_NUDGES = 6, DEFAULT_START = '08:00', STUDY_DAY_MIN = 30;
const MIN = 60000;
const clone = v => JSON.parse(JSON.stringify(v));
const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
const whole = (v, lo, hi, d) => { v = Math.round(+v); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
const pad2 = n => String(n).padStart(2, '0');

/** Hourly rule (STUDY-04): 55 min study + 5 min stretch per hour, the last hour without a break. */
function studyAutoSubs(total) {
  const subs = []; let t = 0;
  while (total - t > 60) { subs.push([55, 5]); t += 60; }
  subs.push([total - t, 0]);
  return subs;
}

/** The moments that ring (STUDY-13): id, title, when it rings, default tone. */
const STUDY_EVENTS = [
  ['breakStart', 'A break starts', 'Study time is over: a stretch break or a break between sessions begins.', 'gong'],
  ['breakEnd', 'A break ends', 'Back to study. Also rings when a "wait for me" break reaches its planned time.', 'gong'],
  ['done', 'A session ends', 'The last study block of a session is finished.', 'chime'],
  ['day', 'The day ends', 'Everything on the plan is done, or the finish time is reached.', 'fanfare'],
  ['warn', '15 minutes left', '15 minutes before your finish time, only if the plan would still be running then (Full day).', 'twonote'],
  ['begin', 'The day starts', 'The timer was waiting for your start time, and now the first block begins.', 'rising'],
  ['wake', 'Nap alarm', 'Your 20-minute nap is over. Rings 3 times, 20 seconds apart.', 'beeps'],
  ['paused', 'Still paused', 'The timer has been paused for 10 minutes. Rings again every 10 minutes, up to an hour.', 'ding'],
];
const STUDY_TONES = [['gong', 'Gong (low, calm)'], ['chime', 'Chime (bright)'], ['fanfare', 'Long fanfare'], ['beeps', 'Alarm beeps (loud)'],
  ['twonote', 'Two-note bell'], ['rising', 'Rising notes'], ['ding', 'Single soft ding']];
const TONE_IDS = STUDY_TONES.map(t => t[0]);

/** The old timer's defaults: a Full day of 2, 3 and 4 hours, a 2-hour meal break that waits, then 15 minutes. */
function studyDefaults() {
  const events = {};
  for (const [id, , , tone] of STUDY_EVENTS) events[id] = {on: true, tone};
  return {
    plan: {
      mode: 'day', startAt: '', deadline: '23:00',
      single: {total: 180, subs: [[50, 5], [50, 5], [50, 5]]},
      day: {sessions: [2, 3, 4].map(h => ({total: h * 60, subs: studyAutoSubs(h * 60)})), gaps: [{m: 120, wait: true}, {m: 15, wait: false}]},
    },
    sounds: {vol: 0.7, events},
  };
}

const HHMM = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
function normSession(s, fallback) {
  if (!isObj(s)) return clone(fallback);
  const subs = (Array.isArray(s.subs) ? s.subs : []).slice(0, 24)
    .filter(r => Array.isArray(r) && r.length === 2).map(([a, b]) => [whole(a, 1, 240, 55), whole(b, 0, 60, 5)]);
  return {total: whole(s.total, 5, 720, fallback.total), subs: subs.length ? subs : clone(fallback.subs)};
}

/** Makes a saved setup safe to use: every field present and in range, one break per pair of sessions. */
function normalizeStudySetup(raw) {
  const d = studyDefaults();
  const r = isObj(raw) ? raw : {};
  const p = isObj(r.plan) ? r.plan : {};
  const plan = {
    mode: p.mode === 'single' ? 'single' : 'day',
    startAt: typeof p.startAt === 'string' && HHMM.test(p.startAt) ? p.startAt : '',
    deadline: typeof p.deadline === 'string' && HHMM.test(p.deadline) ? p.deadline : d.plan.deadline,
    single: normSession(p.single, d.plan.single),
    day: {sessions: [], gaps: []},
  };
  const day = isObj(p.day) ? p.day : {};
  const ss = Array.isArray(day.sessions) ? day.sessions.slice(0, 12) : [];
  plan.day.sessions = ss.length ? ss.map(s => normSession(s, {total: 60, subs: studyAutoSubs(60)})) : clone(d.plan.day.sessions);
  const gaps = Array.isArray(day.gaps) ? day.gaps : (ss.length ? [] : d.plan.day.gaps);
  plan.day.gaps = gaps.filter(isObj).map(g => ({m: whole(g.m, 0, 300, 15), wait: !!g.wait}));
  syncGaps(plan);
  const s = isObj(r.sounds) ? r.sounds : {};
  const ev = isObj(s.events) ? s.events : {};
  const events = {};
  for (const [id, , , tone] of STUDY_EVENTS) {
    const e = isObj(ev[id]) ? ev[id] : {};
    events[id] = {on: e.on !== false, tone: TONE_IDS.includes(e.tone) ? e.tone : tone};
  }
  const vol = Number(s.vol);
  return {plan, sounds: {vol: Number.isFinite(vol) ? Math.min(1, Math.max(0, vol)) : d.sounds.vol, events}};
}

const newGap = () => ({m: 15, wait: false});
/** One break per pair of neighbouring sessions (STUDY-05). */
function syncGaps(plan) {
  const g = plan.day.gaps, n = Math.max(0, plan.day.sessions.length - 1);
  while (g.length < n) g.push(newGap());
  g.length = n;
  return plan;
}

/** Minutes a list of study blocks takes; the last break never runs. */
const planOf = subs => subs.reduce((a, [s, b], i) => a + s + (i < subs.length - 1 ? b : 0), 0);
/** Minutes left for one more block in a session. */
const roomForNew = sess => sess.total - planOf([...sess.subs, [0, 0]]);
/** A new value for block i's study (k 0) or break (k 1), cut so the session never grows past its total. */
function fitValue(sess, i, k, v, lo) {
  const t = sess.subs.map(r => [...r]); t[i][k] = v;
  const over = planOf(t) - sess.total;
  return over > 0 ? Math.max(lo, v - over) : v;
}
const activeSessions = plan => plan.mode === 'single' ? [plan.single] : plan.day.sessions;
const anyOver = plan => activeSessions(plan).some(s => planOf(s.subs) > s.total);
const gapsMin = plan => plan.day.gaps.slice(0, Math.max(0, plan.day.sessions.length - 1)).reduce((a, g) => a + g.m, 0);

/** The blocks a plan runs: s study, b stretch, gap a counting-down break, main a wait-for-me break. */
function buildBlocks(plan) {
  const out = [];
  const pushSess = (s, si) => s.subs.forEach(([st, b], j) => {
    out.push({k: 's', m: st, sess: si, sub: j});
    if (b > 0 && j < s.subs.length - 1) out.push({k: 'b', m: b, sess: si, sub: j});
  });
  if (plan.mode === 'single') { pushSess(plan.single, 0); return out; }
  const n = plan.day.sessions.length;
  plan.day.sessions.forEach((s, si) => {
    pushSess(s, si);
    if (si < n - 1) {
      const g = plan.day.gaps[si] || newGap();
      if (g.wait) out.push({k: 'main', m: g.m || 15, sess: si});
      else if (g.m > 0) out.push({k: 'gap', m: g.m, sess: si});
    }
  });
  return out;
}
const sumMin = blocks => blocks.reduce((a, b) => a + b.m, 0);
const blockMs = b => b.m * MIN;

/** Today's moment of "HH:MM", in the computer's time zone. */
function todayAt(hhmm, now) { const [h, m] = hhmm.split(':').map(Number); const d = new Date(now); d.setHours(h, m, 0, 0); return d.getTime(); }
/** The finish time today, or null when it has passed. */
function deadlineFrom(plan, now) { const d = todayAt(plan.deadline || '23:00', now); return d > now ? d : null; }
/** The day is planned from its start time, or from now once that time has passed (STUDY-06). */
const planBase = (plan, now) => plan.mode === 'day' ? Math.max(now, todayAt(plan.startAt || DEFAULT_START, now)) : now;
const startsLater = (plan, now) => planBase(plan, now) > now + 30000;
/** "Now" for Start at, rounded up to the next 5 minutes (1:12 → 1:15). */
function nowHHMM(now) { const t = new Date(Math.ceil(now / (5 * MIN)) * 5 * MIN); return `${pad2(t.getHours())}:${pad2(t.getMinutes())}`; }
/** Minutes the plan would run past the finish time if started now (0 when it fits). */
function overByMin(plan, now) {
  const dl = plan.mode === 'day' ? deadlineFrom(plan, now) : null;
  if (!dl) return 0;
  return Math.max(0, Math.ceil((planBase(plan, now) + sumMin(buildBlocks(plan)) * MIN - dl) / MIN));
}
const localDay = t => { const d = new Date(t); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };

/* ---------- the running timer ---------- */

const ACTIVE = ['running', 'paused', 'interrupt'];
const studyActive = run => !!run && ACTIVE.includes(run.state);
/** The plan can be changed only while nothing runs (STUDY-07). */
const studyLocked = run => !!run && (studyActive(run) || run.state === 'waiting');
const curBlock = run => run.blocks[run.i];
const inBlock = (run, now) => run.acc + (run.state === 'running' ? now - run.runStart : 0);

/** Notes the time spent in the block now running, so study minutes never go backwards. */
function settle(run, now) {
  if (!curBlock(run)) return;
  run.spent = run.spent || run.blocks.map(() => 0);
  run.spent[run.i] = Math.max(run.spent[run.i] || 0, Math.min(inBlock(run, now), curBlock(run).k === 'main' ? Infinity : blockMs(curBlock(run))));
}

/** A new run from a plan (Start). It waits for a later start time (STUDY-06). */
function newRun(plan, now, id) {
  const blocks = buildBlocks(plan);
  const run = {id, day: localDay(now), state: 'running', mode: plan.mode, blocks, i: 0, acc: 0, runStart: now, spent: blocks.map(() => 0),
    planStart: now, startAt: null, deadline: plan.mode === 'day' ? deadlineFrom(plan, now) : null,
    pausedAt: null, prev: null, intr: null, lastSkip: null, reason: null, missed: [], warned: false};
  if (startsLater(plan, now)) { run.state = 'waiting'; run.startAt = planBase(plan, now); run.day = localDay(run.startAt); }
  return run;
}

/** The waiting timer begins (at its start time, or "Start now"). */
function beginRun(run, at) { run.state = 'running'; run.acc = 0; run.runStart = at; run.planStart = at; run.startAt = null; return run; }
function pauseRun(run, now) { settle(run, now); run.acc = inBlock(run, now); run.state = 'paused'; run.pausedAt = now; return run; }
function resumeRun(run, now) { run.state = 'running'; run.runStart = now; run.pausedAt = null; return run; }
function finishRun(run, reason, now) { settle(run, now); if (run.state === 'running') run.acc = inBlock(run, now); run.state = 'done'; run.reason = reason; return run; }

/** Skip block (STUDY-09). Remembers where the block was left, so Previous can go back to it. */
function skipBlock(run, now) {
  settle(run, now);
  const wasRunning = run.state === 'running';
  run.lastSkip = {from: run.i, acc: inBlock(run, now)};
  run.i++; run.acc = 0; run.runStart = now;
  if (run.i >= run.blocks.length) { run.i = run.blocks.length; run.state = 'done'; run.reason = 'plan'; return run; }
  if (!wasRunning && curBlock(run).k === 'main') run.state = 'running';
  return run;
}

/** Previous block: right after a skip, back to where that block was left; otherwise it starts again. */
function prevBlock(run, now) {
  const target = Math.min(run.i, run.blocks.length) - 1;
  if (target < 0) return run;
  settle(run, now);
  const s = run.lastSkip;
  run.acc = s && s.from === target ? s.acc : 0;
  run.i = target; run.runStart = now; run.lastSkip = null;
  if (run.state === 'done') { run.state = 'running'; run.reason = null; }
  return run;
}

/** Jump to block k, `acc` ms into it (All blocks, STUDY-12). */
function jumpTo(run, k, acc, now) {
  if (!canJump(run) || k < 0 || k >= run.blocks.length) return run;
  settle(run, now);
  run.lastSkip = run.i < run.blocks.length ? {from: run.i, acc: inBlock(run, now)} : null;
  run.i = k; run.acc = acc || 0; run.runStart = now;
  if (run.state === 'done') { run.state = 'running'; run.reason = null; }
  return run;
}
const canJump = run => !!run && (run.state === 'running' || run.state === 'paused' || (run.state === 'done' && run.reason === 'plan'));

/** Nap or Other break (STUDY-10): the plan stops where it is. */
function interruptRun(run, k, now) {
  settle(run, now);
  run.acc = inBlock(run, now); run.prev = run.state; run.state = 'interrupt'; run.intr = {k, start: now, rang: 0};
  return run;
}
function backFromInterrupt(run, now) {
  run.state = run.prev === 'paused' ? 'paused' : 'running'; run.runStart = now; run.intr = null;
  if (run.state === 'paused') run.pausedAt = now;
  return run;
}

/**
 * Cuts `min` minutes off the end of the plan, so it ends at the finish time (STUDY-06), never the block now
 * running. A break left after the last study goes too, and its minutes count as cut, so no more study is cut
 * than needed. The plan never ends on a break.
 */
function trimTail(run, min) {
  const b = run.blocks; let need = min;
  const drop = () => { b.pop(); if (run.spent) run.spent.pop(); };
  while (need > 0 && b.length - 1 > run.i) {
    const last = b[b.length - 1];
    if (last.k !== 's') { need -= last.m; drop(); continue; }
    const cut = Math.min(need, last.m); last.m -= cut; need -= cut;
    if (last.m <= 0) drop();
  }
  while (b.length - 1 > run.i && b[b.length - 1].k !== 's') drop();
  return run;
}

/** The milliseconds left in the whole plan. */
function remainingMs(run, now) {
  const b = curBlock(run); if (!b) return 0;
  let r = Math.max(0, blockMs(b) - inBlock(run, now));
  for (let k = run.i + 1; k < run.blocks.length; k++) r += blockMs(run.blocks[k]);
  if (run.state === 'interrupt' && run.intr.k === 'nap') r += Math.max(0, NAP_MIN * MIN - (now - run.intr.start));
  return r;
}

/** The bell after block b when nx comes next. */
function tuneAfter(run, b, nx) {
  if (!nx) return run.mode === 'day' ? 'day' : 'done';
  if (b.k === 's' && (nx.k === 'gap' || nx.k === 'main')) return 'done';
  return nx.k === 's' ? 'breakEnd' : 'breakStart';
}

/**
 * Moves the clock on (the 250 ms tick, and after the window was closed): the start time came, the finish
 * time came, blocks ended. Returns the moments that happened, [{event, at}], for the missed bells
 * (STUDY-14), and whether anything changed so the page saves the run.
 */
function advanceRun(run, now) {
  const events = [];
  let changed = false;
  if (!run) return {events, changed};
  if (run.state === 'waiting' && now >= run.startAt) { const at = run.startAt; beginRun(run, at); events.push({event: 'begin', at}); changed = true; }
  const dl = run.deadline;
  if (studyActive(run) && dl && !run.warned && remainingMs(run, now) + now > dl - WARN_MIN * MIN && now >= dl - WARN_MIN * MIN) {
    run.warned = true; changed = true;
    if (now < dl) events.push({event: 'warn', at: dl - WARN_MIN * MIN});
  }
  if (studyActive(run) && dl && now >= dl) { finishRun(run, 'deadline', dl); events.push({event: 'day', at: dl}); return {events, changed: true}; }
  if (run.state === 'interrupt' && run.intr.k === 'nap' && !run.intr.rang && now - run.intr.start >= NAP_MIN * MIN) {
    run.intr.rang = 1; events.push({event: 'wake', at: run.intr.start + NAP_MIN * MIN}); changed = true;
  }
  if (run.state === 'running') {
    while (true) {
      const b = curBlock(run);
      if (!b || b.k === 'main') break;
      const e = inBlock(run, now), d = blockMs(b);
      if (e < d) break;
      const at = now - (e - d);
      run.spent = run.spent || run.blocks.map(() => 0);
      run.spent[run.i] = d;
      const nx = run.blocks[run.i + 1];
      events.push({event: tuneAfter(run, b, nx), at});
      run.i++; run.acc = e - d; run.runStart = now; changed = true;
      if (run.i >= run.blocks.length) { run.i = run.blocks.length; run.state = 'done'; run.reason = 'plan'; run.acc = 0; break; }
    }
    const b = curBlock(run);
    if (run.state === 'running' && b && b.k === 'main' && !b.rang && inBlock(run, now) >= blockMs(b)) {
      b.rang = 1; events.push({event: 'breakEnd', at: now - (inBlock(run, now) - blockMs(b))}); changed = true;
    }
  }
  return {events, changed};
}

/** Study minutes of the run so far (STUDY-15): time spent in study blocks. */
function studyMinutes(run, now) {
  if (!run) return 0;
  let ms = 0;
  run.blocks.forEach((b, k) => {
    if (b.k !== 's') return;
    let t = (run.spent && run.spent[k]) || 0;
    if (k === run.i && studyActive(run)) t = Math.max(t, Math.min(inBlock(run, now), blockMs(b)));
    ms += t;
  });
  return Math.floor(ms / MIN);
}

/**
 * The bells still to come, [{event, ms}] from now, so the page can queue them on the audio clock and they
 * ring on time in a hidden window (STUDY-13). Ported from the old timer's scheduleSounds.
 */
function bellPlan(run, now) {
  const out = [];
  if (!run) return out;
  if (run.state === 'waiting') { out.push({event: 'begin', ms: Math.max(0, run.startAt - now)}); return out; }
  if (!studyActive(run)) return out;
  const end = now + remainingMs(run, now), dl = run.deadline;
  const before = ms => !dl || now + ms < dl;
  if (dl && !run.warned && end > dl - WARN_MIN * MIN && dl - WARN_MIN * MIN > now) out.push({event: 'warn', ms: dl - WARN_MIN * MIN - now});
  if (dl && end >= dl) out.push({event: 'day', ms: dl - now});
  if (run.state === 'interrupt') {
    if (run.intr.k === 'nap') {
      const r = NAP_MIN * MIN - (now - run.intr.start);
      [0, 20000, 40000].forEach(d => { if (r + d > 0 && before(r + d)) out.push({event: 'wake', ms: Math.max(0, r + d)}); });
    }
    return out;
  }
  if (run.state === 'paused') {
    const since = now - (run.pausedAt || now);
    for (let k = 1; k <= PAUSE_NUDGES; k++) { const d = k * PAUSE_NUDGE_MIN * MIN - since; if (d > 0 && before(d)) out.push({event: 'paused', ms: d}); }
    return out;
  }
  let i = run.i, b = curBlock(run);
  if (!b) return out;
  let t = blockMs(b) - inBlock(run, now);
  if (b.k === 'main') { if (t > 0 && before(t)) out.push({event: 'breakEnd', ms: t}); return out; }
  while (before(t)) {
    const nx = run.blocks[i + 1];
    out.push({event: tuneAfter(run, run.blocks[i], nx), ms: Math.max(0, t)});
    if (!nx) break;
    if (nx.k === 'main') { if (before(t + blockMs(nx))) out.push({event: 'breakEnd', ms: t + blockMs(nx)}); break; }
    t += blockMs(nx); i++;
  }
  return out.sort((a, b) => a.ms - b.ms);
}

/** Where the timer is against the plan that began at planStart (All blocks, STUDY-12). */
function studySchedule(run, now) {
  const cumBefore = k => run.blocks.slice(0, k).reduce((a, b) => a + blockMs(b), 0);
  const planStart = run.planStart || now - cumBefore(run.i) - inBlock(run, now);
  const shouldBe = now - planStart, at = cumBefore(Math.min(run.i, run.blocks.length)) + (run.i < run.blocks.length ? inBlock(run, now) : 0);
  let p = 0, acc = 0;
  while (p < run.blocks.length && acc + blockMs(run.blocks[p]) <= shouldBe) { acc += blockMs(run.blocks[p]); p++; }
  return {planStart, delay: shouldBe - at, p, pAcc: shouldBe - acc};
}

/* ---------- words ---------- */

const hm = m => `${Math.floor(m / 60)}h ${m % 60}m`;
const shortLen = m => m >= 60 ? (m % 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m / 60}h`) : `${m} min`;
/** 1:05:09 or 05:09. */
function fmtLeft(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60;
  return h ? `${h}:${pad2(m)}:${pad2(x)}` : `${pad2(m)}:${pad2(x)}`;
}
/** 9:05 AM. */
function clock12(t) { const d = new Date(t); const h = d.getHours(); return `${h % 12 || 12}:${pad2(d.getMinutes())} ${h < 12 ? 'AM' : 'PM'}`; }
const to12 = hhmm => { const [h, m] = hhmm.split(':').map(Number); return `${h % 12 || 12}:${pad2(m)} ${h < 12 ? 'AM' : 'PM'}`; };
const rowName = b => b.k === 's' ? `Study ${b.sub + 1}` : b.k === 'b' ? 'Stretch break' : b.k === 'main' ? 'Break · wait for me' : 'Break';
const gapLabel = g => g.m === 0 ? 'No break' : `Break · ${g.m >= 60 ? hm(g.m) : g.m + ' min'}${g.wait ? ' · wait for me' : ''}`;
const sessCount = run => run.blocks.reduce((a, b) => Math.max(a, b.sess + 1), 0);
const subCount = (run, si) => run.blocks.filter(b => b.k === 's' && b.sess === si).length;
/** "1 h 40 m" for the calendar and the line under the timer. */
const studyTime = min => min >= 60 ? `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} m` : ''}` : `${min} min`;

/**
 * What the timer shows (STUDY-09): {phase, big, sub, hint, frac, tone: study|break|done|idle, button, canSkip,
 * canPrev, canReset, showBreakRow}. Ported from the old timer's render.
 */
function studyView(setup, run, now) {
  const plan = setup.plan;
  const st = run ? run.state : 'idle';
  const b = run ? curBlock(run) : null;
  let phase, big, sub = '', hint = '', frac = 0, tone = 'study';
  if (st === 'idle') {
    const first = buildBlocks(plan)[0], n = plan.day.sessions.length;
    tone = 'idle'; phase = 'Ready'; big = fmtLeft(first ? blockMs(first) : 0);
    sub = plan.mode === 'day' ? `${n} session${n === 1 ? '' : 's'} today` : `${plan.single.subs.length} part${plan.single.subs.length === 1 ? '' : 's'}`;
  } else if (st === 'waiting') {
    tone = 'idle'; phase = 'Waiting'; big = fmtLeft(run.startAt - now);
    sub = `Starts at ${clock12(run.startAt)}`; hint = 'Press Start now to begin early.';
  } else if (st === 'done') {
    tone = 'done'; frac = 1; big = '00:00';
    phase = run.reason === 'deadline' ? "Time's up" : run.mode === 'day' ? 'Day done' : 'Session done';
    hint = run.reason === 'deadline' ? `It's ${clock12(run.deadline)}. Stop for today.` : 'Well done. Everything on the plan is complete.';
  } else if (st === 'interrupt') {
    tone = 'break';
    const el = now - run.intr.start;
    if (run.intr.k === 'nap') {
      const rem = NAP_MIN * MIN - el;
      phase = 'Nap'; big = fmtLeft(rem); frac = Math.min(1, el / (NAP_MIN * MIN));
      sub = `Alarm at ${clock12(run.intr.start + NAP_MIN * MIN)}`;
      hint = rem > 0 ? 'Rest. The alarm will wake you.' : 'Time to wake up. Press Back to study.';
    } else { phase = 'Break'; big = fmtLeft(el); sub = 'Counting up'; hint = "Press Back to study when you're ready."; }
  } else {
    const e = inBlock(run, now);
    if (b.k === 'main') {
      tone = 'break'; phase = 'Break'; big = fmtLeft(e); frac = Math.min(1, e / blockMs(b));
      sub = `Wait for me · planned ${shortLen(b.m)}`;
      hint = e < blockMs(b) ? "Press Back to study when you're ready." : 'The planned break is over. Press Back to study.';
    } else {
      big = fmtLeft(blockMs(b) - e); frac = e / blockMs(b);
      if (b.k === 's') {
        phase = 'Study';
        sub = run.mode === 'day' ? `Session ${b.sess + 1} of ${sessCount(run)} · block ${b.sub + 1} of ${subCount(run, b.sess)}` : `Block ${b.sub + 1} of ${subCount(run, b.sess)}`;
      } else if (b.k === 'b') { tone = 'break'; phase = 'Stretch'; sub = `${shortLen(b.m)} reset`; hint = 'Drink water, roll your neck and shoulders, walk for 2–3 minutes.'; }
      else { tone = 'break'; phase = 'Break'; sub = `Session ${b.sess + 2} next`; }
    }
    if (st === 'paused') {
      phase = 'Paused';
      const pm = Math.floor((now - (run.pausedAt || now)) / MIN);
      hint = pm >= 1 ? `Paused for ${shortLen(pm)}. The day's finish time is moving later. Press Resume to continue.` : 'Press Resume to continue.';
    }
  }
  const backMode = st === 'interrupt' || (st === 'running' && b && b.k === 'main');
  const button = st === 'waiting' ? 'Start now' : backMode ? 'Back to study' : st === 'running' ? 'Pause' : st === 'paused' ? 'Resume' : st === 'done' ? 'Start again' : 'Start';
  return {
    state: st, phase, big, sub, hint, frac: Math.min(1, Math.max(0, frac)), tone, button,
    startOff: (st === 'idle' || st === 'done') && anyOver(plan),
    canSkip: (st === 'running' || st === 'paused') && !!b && b.k !== 'main',
    canPrev: ((st === 'running' || st === 'paused') && run.i > 0) || (st === 'done' && run.reason === 'plan' && run.blocks.length > 0),
    canReset: st !== 'idle',
    showBreakRow: (st === 'running' || st === 'paused') && !!b && b.k !== 'main',
  };
}

/** The two facts under the timer: what comes next or when it starts, and when it ends against the finish time. */
function studyMeta(setup, run, now) {
  const plan = setup.plan;
  const st = run ? run.state : 'idle', idle = st === 'idle', waiting = st === 'waiting';
  if (st === 'done') return null;
  let aLabel, aText;
  if (idle || waiting) {
    aLabel = 'Starts';
    aText = waiting ? clock12(run.startAt) : startsLater(plan, now) ? clock12(planBase(plan, now)) : 'When you press Start';
  } else {
    const nx = run.blocks[run.i + 1];
    aLabel = 'Up next';
    aText = nx ? `${rowName(nx)} · ${shortLen(nx.m)}` : 'End of plan';
  }
  const dl = idle ? (plan.mode === 'day' ? deadlineFrom(plan, now) : null) : run.deadline;
  const end = idle ? planBase(plan, now) + sumMin(buildBlocks(plan)) * MIN : waiting ? run.startAt + remainingMs(run, now) : now + remainingMs(run, now);
  let note = '', ok = true, over = 0;
  if (dl) {
    const spare = dl - end;
    if (spare >= 0) note = `${shortLen(Math.floor(spare / MIN))} spare before ${clock12(dl)}`;
    else { over = Math.ceil(-spare / MIN); ok = false; note = `${shortLen(over)} past ${clock12(dl)}`; }
  }
  const cut = !idle && !waiting && over && run.blocks.slice(run.i + 1).some(x => x.k === 's') ? over : 0;
  return {aLabel, aText, ends: clock12(end), note, ok, cut};
}

/** The top bar chip (STUDY-02): {text, tone} or null when nothing runs. */
function studyChip(run, now) {
  if (!run || run.state === 'done') return null;
  if (run.state === 'waiting') return {text: `Starts ${clock12(run.startAt)}`, tone: 'idle'};
  if (run.state === 'paused') return {text: 'Paused', tone: 'idle'};
  if (run.state === 'interrupt') {
    const el = now - run.intr.start;
    return run.intr.k === 'nap' ? {text: `Nap · ${fmtLeft(NAP_MIN * MIN - el)}`, tone: 'break'} : {text: `Break · ${fmtLeft(el)}`, tone: 'break'};
  }
  const b = curBlock(run);
  if (!b) return null;
  const e = inBlock(run, now);
  if (b.k === 'main') return {text: `Break · ${fmtLeft(e)}`, tone: 'break'};
  return {text: `${b.k === 's' ? 'Study' : b.k === 'b' ? 'Stretch' : 'Break'} · ${fmtLeft(blockMs(b) - e)}`, tone: b.k === 's' ? 'study' : 'break'};
}

/** The summary beside "Sessions": study and break totals, and when the day ends against the finish time. */
function planSummary(setup, run, now) {
  const plan = setup.plan, ss = plan.day.sessions;
  const study = ss.reduce((a, s) => a + s.total, 0), brk = gapsMin(plan);
  const end = run && run.state === 'waiting' ? run.startAt + remainingMs(run, now) : studyActive(run) ? now + remainingMs(run, now) : planBase(plan, now) + (study + brk) * MIN;
  const dl = studyLocked(run) ? run.deadline : deadlineFrom(plan, now);
  return {study: shortLen(study), breaks: shortLen(brk), ends: clock12(end), ok: !dl || end <= dl, past: dl && end > dl ? `${shortLen(Math.ceil((end - dl) / MIN))} past ${clock12(dl)}` : ''};
}

/** The fit line of one session (STUDY-04): [text, over]. */
function fitText(sess) {
  const p = planOf(sess.subs), T = sess.total;
  if (p > T) return [`Blocks add up to ${hm(p)}, ${p - T} min more than the session. Shorten or remove a block before you start.`, true];
  if (roomForNew(sess) < 1) return [`Blocks use ${hm(p)} of ${hm(T)}.`, false];
  return [`Blocks use ${hm(p)} of ${hm(T)}. ${T - p} min is still free.`, false];
}

/** Each session's planned clock times before the day starts: {sessionIndex: [from, to]}. */
function sessionTimes(plan, now) {
  const times = {};
  let t = planBase(plan, now);
  for (const b of buildBlocks(plan)) {
    if (b.k === 's' || b.k === 'b') { times[b.sess] = times[b.sess] || [t]; times[b.sess][1] = t + blockMs(b); }
    t += blockMs(b);
  }
  return times;
}

/** "A break started at 10:55 AM" lines for the bells that stayed silent during an interview (STUDY-14). */
const MISSED_WORDS = {breakStart: 'A break started', breakEnd: 'A break ended', done: 'A session ended', day: 'The day ended', warn: '15 minutes were left',
  begin: 'The day started', wake: 'The nap alarm rang', paused: 'The timer was still paused'};
const missedLines = missed => (Array.isArray(missed) ? missed : []).map(m => `${MISSED_WORDS[m.event] || 'A bell'} at ${clock12(m.at)}`);

export {
  NAP_MIN as STUDY_NAP_MIN, WARN_MIN as STUDY_WARN_MIN, DEFAULT_START as STUDY_DEFAULT_START, STUDY_DAY_MIN,
  STUDY_EVENTS, STUDY_TONES, studyAutoSubs, studyDefaults, normalizeStudySetup, syncGaps, planOf, roomForNew,
  fitValue, anyOver, gapsMin, buildBlocks, sumMin, todayAt, deadlineFrom, planBase, startsLater, nowHHMM,
  overByMin, localDay, studyActive, studyLocked, inBlock, newRun, beginRun, pauseRun, resumeRun, finishRun,
  skipBlock, prevBlock, jumpTo, canJump, interruptRun, backFromInterrupt, trimTail, remainingMs, tuneAfter,
  advanceRun, studyMinutes, bellPlan, studySchedule, hm, shortLen, fmtLeft, clock12, to12, rowName, gapLabel,
  studyTime, studyView, studyMeta, studyChip, planSummary, fitText, sessionTimes, missedLines,
};
