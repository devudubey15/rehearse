// Home's pure parts (core/76-home.js): tiles, calendar, streak week, revision path, today's focus, topics covered.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {buildCore} from '../build.mjs';

const ctx = {};
vm.createContext(ctx);
vm.runInContext(buildCore(), ctx);
const C = ctx.RehearseCore;
const J = x => JSON.parse(JSON.stringify(x));
const at = (y, m, d, h = 12) => new Date(y, m - 1, d, h).getTime();

test('scoreTile: empty, one interview, rising and falling', () => {
  assert.equal(C.scoreTile([], 'overall').has, false);
  const one = C.scoreTile([{scorecard: 'a', at: at(2026, 12, 1), overall: 6.4}], 'overall');
  assert.equal(one.text, '6.4'); assert.equal(one.trend, 'Your first one'); assert.equal(one.n, 1);
  const up = C.scoreTile([{at: at(2026, 12, 1), overall: 4.8}, {at: at(2026, 12, 20), overall: 6.4}], 'overall');
  assert.equal(up.dir, 'up'); assert.match(up.trend, /^▲ from 4\.8 on 1 Dec$/);
  const down = C.scoreTile([{at: at(2026, 12, 1), english: 6}, {at: at(2026, 12, 2), english: 5.5}], 'english');
  assert.equal(down.dir, 'down'); assert.equal(down.text, '5.5');
  // an entry without the figure (no voice, no English score) is skipped
  assert.equal(C.scoreTile([{at: 1, overall: 5}, {at: 2, overall: 6, english: null}], 'english').has, false);
  assert.equal(C.scoreTile([{at: 1, overall: 6}, {at: 2, overall: 6.04}], 'overall').dir, 'same');
});

test('sparkline: spreads x, flat data still draws, one value is one dot', () => {
  const s = C.sparkline([4, 5, 6]);
  assert.equal(s.dots.length, 3); assert.equal(s.dots[0].x, 8); assert.equal(s.dots[2].x, 352);
  assert.ok(s.dots[0].y > s.dots[2].y, 'higher score is higher on screen');
  const flat = C.sparkline([5, 5, 5]); assert.ok(flat.dots.every(d => d.y === flat.dots[0].y));
  assert.equal(C.sparkline([6]).dots.length, 1);
  assert.equal(C.sparkline([]).last, null);
});

test('month helpers', () => {
  assert.equal(C.monthTitle(2026, 11), 'December 2026');
  assert.deepEqual(J(C.shiftMonth(2026, 0, -1)), {year: 2025, month: 11});
  assert.deepEqual(J(C.monthRange(2026, 1)), {from: '2026-02-01', to: '2026-02-28'});
});

test('monthGrid: Monday first, interview links, other practice, today, future, figures', () => {
  const days = {
    '2026-12-01': {interviews: 1, fix: false, revision: 0, explain: false},
    '2026-12-02': {interviews: 0, fix: true, revision: 0, explain: false},
    '2026-12-03': {interviews: 0, fix: false, revision: 5, explain: true},
    '2026-12-04': {interviews: 1, fix: false, revision: 0, explain: false},
    '2026-12-06': {interviews: 0, fix: false, revision: 0, explain: false},
  };
  const entries = [{scorecard: 'sc1', at: at(2026, 12, 1), overall: 4.8, round: 'technical', minutes: 20}, {scorecard: 'sc4', at: at(2026, 12, 4), overall: 5, round: 'hr', minutes: 40}];
  const g = C.monthGrid({year: 2026, month: 11, days, entries, todayKey: '2026-12-04'});
  assert.equal(g.title, 'December 2026');
  // 1 Dec 2026 is a Tuesday: one blank cell first
  assert.equal(g.cells[0].n, ''); assert.equal(g.cells[1].n, 1);
  assert.equal(g.cells.length, 1 + 31);
  const c = n => g.cells.find(x => x.n === n);
  assert.match(c(1).cls, /^on/); assert.equal(c(1).href, '#/reports/sc1'); assert.match(c(1).tip, /1 Dec · Technical · 4\.8/);
  assert.match(c(2).cls, /^fx/); assert.equal(c(2).href, null); assert.match(c(2).tip, /fixed mistakes/);
  assert.match(c(3).tip, /revision, explain practice/);
  assert.match(c(4).cls, /^td on/); assert.match(c(4).tip, /^Today · HR/);
  assert.match(c(5).cls, /^fu/); assert.equal(c(5).href, null);
  assert.equal(c(6).cls.trim().replace(/ tip[lr]/, ''), 'fu');
  // 4 days in a row (1–4), 4 of the 4 days up to today
  assert.deepEqual(J(g.figures.map(f => f.value)), ['4 of 4', '4 days', '2', '1 h 0 min']);
  assert.equal(g.hasToday, true);
  // another month: no today, no future
  const nov = C.monthGrid({year: 2026, month: 10, days: {}, entries, todayKey: '2026-12-04'});
  assert.equal(nov.hasToday, false); assert.equal(nov.figures[0].value, '0 of 30');
  assert.ok(nov.cells.every(x => !/fu/.test(x.cls)));
});

test('hoursText, weekRow, weekLine, streakLine', () => {
  assert.equal(C.hoursText(481), '8 h 1 min'); assert.equal(C.hoursText(35), '35 min'); assert.equal(C.hoursText(0), '0 min');
  // Wednesday 2026-12-23
  const w = C.weekRow(['2026-12-21', '2026-12-22'], '2026-12-23');
  assert.equal(w.length, 7); assert.equal(w[0].key, '2026-12-21'); assert.equal(w[2].today, true);
  assert.deepEqual(J(w.map(d => d.on)), [true, true, false, false, false, false, false]);
  assert.equal(w[3].future, true);
  assert.equal(C.weekLine(w), '2 of 3 days so far this week');
  assert.equal(C.weekLine(C.weekRow(['2026-12-27'], '2026-12-27')), '1 of 7 days this week');
  assert.equal(C.streakLine(8).unit, ' days in a row'); assert.equal(C.streakLine(1).unit, ' day in a row');
  assert.equal(C.streakLine(0).note, 'Practise today to start one');
});

test('dueRows and revisionPath', () => {
  const items = [1, 2, 3, 4, 5, 6].map(i => ({id: 'i' + i, subject: i === 2 ? '' : 'Java', question: 'Q' + i, step: i === 3 ? 9 : 1}));
  const d = C.dueRows(items, 4);
  assert.equal(d.rows.length, 4); assert.equal(d.more, 2); assert.equal(d.rows[1].subject, 'General'); assert.equal(d.rows[2].step, 3);
  const item = {step: 1, status: 'pending', addedAt: at(2026, 12, 9), due: '2026-12-13',
    attempts: [{at: at(2026, 12, 10), counts: true, result: {score: 4}}, {at: at(2026, 12, 11), counts: false, result: {score: 5}}]};
  const p = C.revisionPath(item, '2026-12-13');
  assert.deepEqual(J(p.map(x => x.state)), ['done', 'done', 'now', 'later', 'later']);
  assert.equal(p[0].date, '9 Dec'); assert.equal(p[1].date, '10 Dec ✓'); assert.equal(p[2].date, 'Today');
  const learned = C.revisionPath({step: 3, status: 'learned', attempts: []}, '2026-12-13');
  assert.deepEqual(J(learned.map(x => x.state)), ['done', 'done', 'done', 'done', 'now']);
  assert.deepEqual(J(C.revisionPath(null, '2026-12-13').map(x => x.state)), ['done', 'now', 'later', 'later', 'later']);
});

test('todaysFocus: habit from the last 3 interviews, the 2 busiest patterns (never New ones), starter before any scorecard', () => {
  const entries = [
    {habits: [{id: 'example', count: 5, of: 6}]},
    {habits: [{id: 'answer_first', count: 2, of: 6}, {id: 'short', count: 1, of: 6}]},
    {habits: [{id: 'answer_first', count: 3, of: 5}]},
    {habits: [{id: 'answer_first', count: 4, of: 6}]},
  ];
  const patterns = [
    {id: 'a', label: 'A', status: 'active', level: 'pattern', chart: [0, 0, 1], lastHitAt: 5},
    {id: 'b', label: 'B', status: 'active', level: 'pattern', chart: [9, 3, 2], lastHitAt: 1},
    {id: 'c', label: 'C', status: 'active', level: 'new', chart: [9, 9, 9], lastHitAt: 9},
    {id: 'd', label: 'D', status: 'hidden', level: 'pattern', chart: [9, 9, 9]},
    {id: 'e', label: 'E', status: 'active', level: 'pattern', chart: [], lastHitAt: 9},
  ];
  const f = C.todaysFocus(entries, patterns);
  assert.equal(f.habit.id, 'answer_first'); assert.equal(f.habit.line, 'Habit · missed in 4 of 6 answers last time');
  assert.deepEqual(J(f.patterns.map(p => p.id)), ['b', 'a']);
  assert.equal(f.patterns[0].lately, 'Came up 14 times lately');
  const s = C.todaysFocus([], []);
  assert.equal(s.starter, true); assert.equal(s.habit.id, C.STARTER_HABIT); assert.deepEqual(J(s.patterns), []);
});

test('lastPractice: first and second try averages, newest done day', () => {
  assert.equal(C.lastPractice([], '2026-12-22'), null);
  assert.equal(C.lastPractice([{date: '2026-12-21', status: 'stopped', scores: [[2, null]]}], '2026-12-22'), null);
  const l = C.lastPractice([{date: '2026-12-21', status: 'done', scores: [[2, 4], [3, 4], [4, null]]}], '2026-12-22');
  assert.equal(l.when, 'Yesterday'); assert.equal(l.first, '3.0'); assert.equal(l.second, '4.0'); assert.equal(l.last, '4.0');
  const only = C.lastPractice([{date: '2026-12-10', status: 'done', scores: [[3, null]]}], '2026-12-22');
  assert.equal(only.second, null); assert.equal(only.last, '3.0'); assert.equal(only.when, '10 Dec');
});

test('topicsCovered counts topics with a scored question, per subject; merged topics are left out', () => {
  const progress = {
    topics: [{id: 't1', name: 'HashMap', subject: 'Java'}, {id: 't2', name: 'Streams', subject: 'Java'}, {id: 't3', name: 'Joins', subject: 'SQL'},
      {id: 't4', name: 'Old', subject: 'SQL', mergedInto: 't3'}, {id: 't5', name: 'X', subject: ''}],
    entries: [{at: at(2026, 12, 1), questions: [{topic: 't1', score: 3}, {topic: 't3', score: 0}]}, {at: at(2026, 12, 5), questions: [{topic: 't1', score: 4}, {topic: 't2', score: null}]}],
  };
  const c = C.topicsCovered(progress);
  assert.equal(c.tested, 2); assert.equal(c.total, 4); assert.equal(c.interviews, 2); assert.equal(c.since, '1 Dec');
  assert.deepEqual(J(c.subjects.map(g => [g.name, g.tested, g.total])), [['Java', 1, 2], ['SQL', 1, 1], ['Other', 0, 1]]);
  assert.match(c.subjects[0].title, /Java: 1 topic tested, 1 not tested/);
  assert.equal(C.isEmptyHome({entries: []}), true); assert.equal(C.isEmptyHome(null), true); assert.equal(C.isEmptyHome(progress), false);
  assert.equal(C.greetingFor(9), 'Good morning.'); assert.equal(C.greetingFor(13), 'Good afternoon.'); assert.equal(C.greetingFor(20), 'Good evening.');
});
