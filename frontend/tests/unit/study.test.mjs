// Tests for the study timer's rules (features/study/study.logic.js): the hourly rule, blocks from a plan, the fit check,
// moving on, Skip and Previous, the nap, the finish time, study minutes, the bells to come, the words shown.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../../src/logic.js';
const J = v => JSON.parse(JSON.stringify(v));
const MIN = 60000;
/** A moment today at h:mm in the computer's time zone. */
const at = (h, m = 0) => { const d = new Date(); d.setHours(h, m, 0, 0); return d.getTime(); };

test('hourly rule: 55 + 5 per hour, the last hour without a break', () => {
  assert.deepEqual(J(C.studyAutoSubs(180)), [[55, 5], [55, 5], [60, 0]]);
  assert.deepEqual(J(C.studyAutoSubs(60)), [[60, 0]]);
  assert.deepEqual(J(C.studyAutoSubs(90)), [[55, 5], [30, 0]]);
});

test('defaults are the old timer\'s day, and normalize fills and fixes a saved setup', () => {
  const d = C.studyDefaults();
  assert.equal(d.plan.mode, 'day');
  assert.deepEqual(J(d.plan.day.sessions.map(s => s.total)), [120, 180, 240]);
  assert.deepEqual(J(d.plan.day.gaps), [{m: 120, wait: true}, {m: 15, wait: false}]);
  assert.equal(Object.keys(d.sounds.events).length, 8);
  const n = C.normalizeStudySetup({plan: {mode: 'day', deadline: '99:00', day: {sessions: [{total: 60, subs: [[60, 0]]}, {total: 90, subs: [[500, 5]]}], gaps: []}}, sounds: {vol: 3, events: {day: {on: false, tone: 'drum'}}}});
  assert.equal(n.plan.deadline, '23:00');
  assert.deepEqual(J(n.plan.day.gaps), [{m: 15, wait: false}]);
  assert.deepEqual(J(n.plan.day.sessions[1].subs), [[240, 5]]);
  assert.equal(n.sounds.vol, 1);
  assert.deepEqual(J(n.sounds.events.day), {on: false, tone: 'fanfare'});
  assert.deepEqual(J(C.normalizeStudySetup(null)), J(C.studyDefaults()));
});

test('blocks: stretch breaks inside a session, gap and wait-for-me breaks between sessions', () => {
  const plan = C.studyDefaults().plan;
  const b = C.buildBlocks(plan);
  assert.deepEqual(J(b.slice(0, 4)), [{k: 's', m: 55, sess: 0, sub: 0}, {k: 'b', m: 5, sess: 0, sub: 0}, {k: 's', m: 60, sess: 0, sub: 1}, {k: 'main', m: 120, sess: 0}]);
  assert.equal(b.filter(x => x.k === 'gap').length, 1);
  assert.equal(C.sumMin(b), 120 + 180 + 240 + 120 + 15);
  plan.mode = 'single';
  assert.deepEqual(J(C.buildBlocks(plan).map(x => x.k)), ['s', 'b', 's', 'b', 's']);
  const noBreak = C.studyDefaults().plan; noBreak.day.gaps[1].m = 0;
  assert.equal(C.buildBlocks(noBreak).filter(x => x.k === 'gap').length, 0);
});

test('fit: a block is cut so its session never grows; anyOver blocks Start', () => {
  const sess = {total: 60, subs: [[25, 5], [25, 0]]};
  assert.equal(C.planOf(sess.subs), 55);
  assert.equal(C.roomForNew(sess), 5);
  assert.equal(C.fitValue(sess, 1, 0, 40, 1), 30);
  assert.equal(C.fitText(sess)[1], false);
  const plan = C.studyDefaults().plan; plan.mode = 'single'; plan.single = {total: 30, subs: [[40, 0]]};
  assert.equal(C.anyOver(plan), true);
  assert.equal(C.studyView({plan}, null, Date.now()).startOff, true);
});

test('start, the start time, and the fit against the finish time', () => {
  const plan = C.studyDefaults().plan;
  plan.startAt = '09:00'; plan.deadline = '23:00';
  const early = at(7, 30);
  const r = C.newRun(plan, early, 'r1');
  assert.equal(r.state, 'waiting');
  assert.equal(r.startAt, at(9));
  assert.equal(C.studyChip(r, early).text, 'Starts 9:00 AM');
  const {events} = C.advanceRun(r, at(9, 0) + 1000);
  assert.equal(events[0].event, 'begin');
  assert.equal(r.state, 'running');
  // 675 minutes from 9:00 end at 8:15 PM, before 11:00 PM; from 1:00 PM they end at 12:15 AM, 75 minutes past.
  assert.equal(C.overByMin(plan, at(9)), 0);
  assert.equal(C.overByMin(plan, at(13)), 75);
  assert.equal(C.nowHHMM(at(13, 12)), '13:15');
});

test('moving on: blocks end by themselves, a wait-for-me break waits and rings once', () => {
  const plan = C.studyDefaults().plan;
  const t0 = at(8);
  const r = C.newRun(plan, t0, 'r1');
  let ev = C.advanceRun(r, t0 + 55 * MIN + 500).events;
  assert.deepEqual(J(ev.map(e => e.event)), ['breakStart']);
  assert.equal(r.i, 1);
  ev = C.advanceRun(r, t0 + 60 * MIN + 500).events;
  assert.deepEqual(J(ev.map(e => e.event)), ['breakEnd']);
  ev = C.advanceRun(r, t0 + 120 * MIN + 500).events;
  assert.deepEqual(J(ev.map(e => e.event)), ['done']);
  assert.equal(r.blocks[r.i].k, 'main');
  // The wait-for-me break never ends by itself, but rings when its planned time is reached.
  ev = C.advanceRun(r, t0 + 240 * MIN + 500).events;
  assert.deepEqual(J(ev.map(e => e.event)), ['breakEnd']);
  assert.equal(r.blocks[r.i].k, 'main');
  assert.deepEqual(J(C.advanceRun(r, t0 + 300 * MIN).events), []);
  assert.equal(C.studyView({plan}, r, t0 + 250 * MIN).button, 'Back to study');
  C.skipBlock(r, t0 + 250 * MIN);
  assert.equal(r.blocks[r.i].k, 's');
  assert.equal(r.blocks[r.i].sess, 1);
  assert.equal(C.studyMinutes(r, t0 + 250 * MIN), 115);
});

test('a closed window: the timer catches up through several blocks at once', () => {
  const plan = C.studyDefaults().plan; plan.mode = 'single';
  const t0 = at(8);
  const r = C.newRun(plan, t0, 'r1');
  const ev = C.advanceRun(r, t0 + 112 * MIN).events;
  assert.deepEqual(J(ev.map(e => e.event)), ['breakStart', 'breakEnd', 'breakStart', 'breakEnd']);
  assert.equal(r.i, 4);
  assert.equal(C.studyMinutes(r, t0 + 112 * MIN), 102);
  const end = C.advanceRun(r, t0 + 200 * MIN).events;
  assert.deepEqual(J(end.map(e => e.event)), ['done']);
  assert.equal(r.state, 'done');
  assert.equal(r.reason, 'plan');
  assert.equal(C.studyMinutes(r, t0 + 200 * MIN), 150);
  assert.equal(C.studyChip(r, t0 + 200 * MIN), null);
});

test('pause, skip and previous: Previous goes back to where a skipped block was left', () => {
  const plan = C.studyDefaults().plan; plan.mode = 'single';
  const t0 = at(8);
  const r = C.newRun(plan, t0, 'r1');
  C.pauseRun(r, t0 + 10 * MIN);
  assert.equal(C.studyView({plan}, r, t0 + 25 * MIN).phase, 'Paused');
  assert.match(C.studyView({plan}, r, t0 + 25 * MIN).hint, /Paused for 15 min/);
  assert.equal(C.studyMinutes(r, t0 + 60 * MIN), 10);
  C.resumeRun(r, t0 + 30 * MIN);
  C.skipBlock(r, t0 + 35 * MIN); // 15 minutes into block 0
  assert.equal(r.i, 1);
  C.prevBlock(r, t0 + 36 * MIN);
  assert.equal(r.i, 0);
  assert.equal(C.inBlock(r, t0 + 36 * MIN), 15 * MIN);
  C.skipBlock(r, t0 + 37 * MIN); C.skipBlock(r, t0 + 37 * MIN);
  C.prevBlock(r, t0 + 38 * MIN); C.prevBlock(r, t0 + 38 * MIN);
  assert.equal(r.i, 0);
  assert.equal(C.inBlock(r, t0 + 38 * MIN), 0); // not right after its own skip: it starts again
  assert.equal(C.studyMinutes(r, t0 + 38 * MIN), 17); // 16 in block 1, 1 in block 3; minutes never go backwards
});

test('nap: the plan stops, the alarm rings at 20 minutes, Back to study carries on', () => {
  const plan = C.studyDefaults().plan; plan.mode = 'single';
  const t0 = at(8);
  const r = C.newRun(plan, t0, 'r1');
  C.interruptRun(r, 'nap', t0 + 10 * MIN);
  assert.equal(C.studyChip(r, t0 + 15 * MIN).text, 'Nap · 15:00');
  const bells = C.bellPlan(r, t0 + 15 * MIN);
  assert.deepEqual(J(bells.map(b => [b.event, b.ms])), [['wake', 15 * MIN], ['wake', 15 * MIN + 20000], ['wake', 15 * MIN + 40000]]);
  assert.deepEqual(J(C.advanceRun(r, t0 + 31 * MIN).events.map(e => e.event)), ['wake']);
  assert.deepEqual(J(C.advanceRun(r, t0 + 32 * MIN).events), []);
  C.backFromInterrupt(r, t0 + 35 * MIN);
  assert.equal(r.state, 'running');
  assert.equal(C.inBlock(r, t0 + 35 * MIN), 10 * MIN);
  assert.equal(C.studyMinutes(r, t0 + 40 * MIN), 15);
});

test('finish time: 15 minutes left, then the day ends; a cut trims the last study blocks', () => {
  const plan = C.studyDefaults().plan;
  plan.deadline = '12:00';
  const t0 = at(8);
  const r = C.newRun(plan, t0, 'r1');
  const bells = C.bellPlan(r, t0);
  assert.equal(bells.find(b => b.event === 'warn').ms, (4 * 60 - 15) * MIN);
  assert.equal(bells.find(b => b.event === 'day').ms, 4 * 60 * MIN);
  assert.ok(bells.every(b => b.ms <= 4 * 60 * MIN));
  const meta = C.studyMeta({plan}, r, t0 + MIN);
  assert.equal(meta.ok, false);
  assert.ok(meta.cut > 0);
  const before = C.sumMin(r.blocks);
  C.trimTail(r, 30);
  assert.equal(C.sumMin(r.blocks), before - 30);
  assert.equal(r.blocks[r.blocks.length - 1].k, 's');
  const r2 = C.newRun(plan, t0, 'r2');
  r2.blocks[0].m = 600; // one long block, so only the finish time moves things on
  assert.deepEqual(J(C.advanceRun(r2, at(11, 46)).events.map(e => e.event)), ['warn']);
  assert.deepEqual(J(C.advanceRun(r2, at(12, 0)).events.map(e => e.event)), ['day']);
  assert.equal(r2.state, 'done');
  assert.equal(r2.reason, 'deadline');
  assert.equal(C.studyMinutes(r2, at(13)), 240);
  assert.equal(C.studyView({plan}, r2, at(13)).phase, "Time's up");
});

test('Cut from the end: the plan then ends at the finish time, and the breaks cut count as cut', () => {
  const plan = C.studyDefaults().plan;
  plan.deadline = '13:00';
  const t0 = at(11, 7);
  const r = C.newRun(plan, t0, 'r1');
  const cut = C.studyMeta({plan}, r, t0).cut;
  assert.ok(cut > 0, 'the full day runs past 1:00 PM');
  const studyBefore = C.sumMin(r.blocks.filter(b => b.k === 's'));
  C.trimTail(r, cut);
  const left = C.remainingMs(r, t0) / MIN;
  // Ends at 1:00 PM, at most one break early (the plan never ends on a break).
  assert.ok(left <= 113 && left >= 113 - 10, `the plan has ${left} minutes left, not about 113`);
  assert.equal(r.blocks[r.blocks.length - 1].k, 's');
  assert.equal(C.studyMeta({plan}, r, t0).ok, true);
  assert.ok(studyBefore - C.sumMin(r.blocks.filter(b => b.k === 's')) <= cut, 'no more study is cut than asked');
});

test('bells to come while running, paused and waiting', () => {
  const plan = C.studyDefaults().plan; plan.mode = 'single';
  const t0 = at(8);
  const r = C.newRun(plan, t0, 'r1');
  assert.deepEqual(J(C.bellPlan(r, t0).map(b => [b.event, b.ms / MIN])), [['breakStart', 50], ['breakEnd', 55], ['breakStart', 105], ['breakEnd', 110], ['done', 160]]);
  C.pauseRun(r, t0 + 5 * MIN);
  assert.deepEqual(J(C.bellPlan(r, t0 + 5 * MIN).map(b => b.ms / MIN)), [10, 20, 30, 40, 50, 60]);
  const day = C.studyDefaults().plan; day.startAt = '09:00';
  const w = C.newRun(day, at(8), 'w');
  assert.deepEqual(J(C.bellPlan(w, at(8))), [{event: 'begin', ms: 60 * MIN}]);
});

test('All blocks: how far behind the plan, and jumping to a block', () => {
  const plan = C.studyDefaults().plan; plan.mode = 'single';
  const t0 = at(8);
  const r = C.newRun(plan, t0, 'r1');
  C.pauseRun(r, t0 + 10 * MIN);
  C.resumeRun(r, t0 + 30 * MIN);
  const s = C.studySchedule(r, t0 + 60 * MIN);
  assert.equal(Math.round(s.delay / MIN), 20);
  assert.equal(s.p, 2);
  C.jumpTo(r, s.p, s.pAcc, t0 + 60 * MIN);
  assert.equal(r.i, 2);
  assert.equal(r.lastSkip.from, 0);
  C.prevBlock(r, t0 + 61 * MIN);
  assert.equal(r.i, 1);
});

test('words: the chip, the summary line, the missed bells', () => {
  const plan = C.studyDefaults().plan; plan.mode = 'single';
  const t0 = at(8);
  const r = C.newRun(plan, t0, 'r1');
  assert.deepEqual(J(C.studyChip(r, t0 + 10 * MIN)), {text: 'Study · 40:00', tone: 'study'});
  C.advanceRun(r, t0 + 51 * MIN);
  assert.deepEqual(J(C.studyChip(r, t0 + 51 * MIN)), {text: 'Stretch · 04:00', tone: 'break'});
  assert.equal(C.studyView({plan}, r, t0 + 51 * MIN).tone, 'break');
  assert.equal(C.studyChip(null, t0), null);
  const sum = C.planSummary({plan: C.studyDefaults().plan}, null, at(7));
  assert.equal(sum.study, '9h');
  assert.equal(sum.breaks, '2h 15m');
  assert.equal(sum.ends, '7:15 PM');
  assert.equal(sum.ok, true);
  assert.deepEqual(J(C.missedLines([{event: 'breakStart', at: at(10, 55)}])), ['A break started at 10:55 AM']);
  assert.equal(C.studyTime(220), '3 h 40 m');
  assert.equal(C.studyTime(25), '25 min');
  assert.equal(C.fmtLeft(3723000), '1:02:03');
});
