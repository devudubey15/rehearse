// Tests for explain practice (core/86-explain.js): picking the prompts, the check prompt and reply, resume, summary, patterns window groups.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {buildCore} from '../build.mjs';

const ctx = {};
vm.createContext(ctx);
vm.runInContext(buildCore(), ctx);
const C = ctx.RehearseCore;
const J = v => JSON.parse(JSON.stringify(v));

const sc = (id, qs) => ({id, at: 1766300000000, evaluation: {questions: qs}});
const q = (n, text, score, star = null) => ({n, q: text, star, explain: score === null ? null : {score}});
const FOCUS = {habit: {id: 'answer_first', label: 'Answer first, then explain'}, patterns: [{id: 'past_tense_projects', label: 'Past tense for projects'}, {id: 'filler_basically', label: 'Saying "basically"'}]};

test('pickPrompts: weak answer, My answers, recent topic', () => {
  const o = {
    day: '2026-12-23',
    cards: [sc('s2', [q(0, 'What is an index?', 4), q(1, 'Explain hashing', 1)]), sc('s1', [q(0, 'What is a thread?', 2)])],
    answers: [{id: 'a1', question: 'Tell me about yourself', kind: 'intro'}, {id: 'a2', question: 'Tell me about a deadline', kind: 'story'}],
    progress: {topics: [{id: 't1', name: 'HashMap', subject: 'Java'}], entries: [{questions: [{n: 0, topic: 't1', score: 2, kind: 'question'}]}]},
  };
  const p = J(C.pickPrompts(o));
  assert.equal(p.length, 3);
  assert.equal(p[0].from.kind, 'answer');
  assert.equal(p[0].text, 'Explain hashing');
  assert.deepEqual(p[0].from, {kind: 'answer', ref: 's2', question: 1});
  assert.ok(['my_answer', 'story'].includes(p[1].from.kind));
  assert.equal(p[2].from.kind, 'topic');
  assert.match(p[2].text, /HashMap/);
  assert.ok(p.every(x => Array.isArray(x.seconds) && x.seconds[0] < x.seconds[1]));
});

test('pickPrompts: a story gets the longer length, intro the longest', () => {
  const p = J(C.pickPrompts({day: '2026-12-23', cards: [], answers: [{id: 'a1', question: 'Tell me about yourself', kind: 'intro'}], progress: {}}));
  assert.deepEqual(p[0].seconds, [90, 120]);
  const s = J(C.pickPrompts({day: '2026-12-23', cards: [], answers: [{id: 'a1', question: 'A time you led', kind: 'story'}], progress: {}}));
  assert.equal(s[0].from.kind, 'story');
  assert.deepEqual(s[0].seconds, [60, 120]);
});

test('pickPrompts: before the first interview, a project and starter concepts, always 3 different', () => {
  const p = J(C.pickPrompts({day: '2026-12-23', cards: [], answers: [], progress: {}}));
  assert.equal(p.length, 3);
  assert.equal(p[0].from.ref, 'project');
  assert.equal(new Set(p.map(x => x.text)).size, 3);
  assert.ok(p.every(x => x.from.kind === 'starter'));
});

test('pickPrompts: the My answers prompt changes with the day', () => {
  const answers = ['a', 'b', 'c'].map(id => ({id, question: 'Q ' + id, kind: 'common'}));
  const seen = new Set();
  for (const d of ['2026-12-21', '2026-12-22', '2026-12-23']) seen.add(C.pickPrompts({day: d, cards: [], answers, progress: {}})[0].text);
  assert.equal(seen.size, 3);
});

test('buildPracticePrompt: asks for the fields, keeps the answer as data, better only on the first try', () => {
  const prompt = {text: 'Explain hashing', seconds: [30, 90]};
  const p0 = C.buildPracticePrompt({prompt, story: false, answer: 'It is basically a hash', seconds: 40, via: 'voice', focus: FOCUS, n: 0, prev: null});
  assert.match(p0, /<try>\nIt is basically a hash\n<\/try>/);
  assert.match(p0, /Answer, Reason, Example, Close/);
  assert.match(p0, /"hindi"/);
  const p1 = C.buildPracticePrompt({prompt, story: true, answer: 'x', seconds: 40, via: 'typed', focus: FOCUS, n: 1, prev: {score: 2, fix: 'Start with the answer.'}});
  assert.match(p1, /second try/);
  assert.match(p1, /Start with the answer\./);
  assert.match(p1, /better: \[\]/);
});

test('normalizePracticeCheck: length measured by the app, corrections carry the pattern, focus map', () => {
  const prompt = {text: 'Q', seconds: [30, 90]};
  const reply = {score: 2.4, checks: {answerFirst: false, order: true, example: false, close: false, onQuestion: true, length: false},
    why: 'no answer first', fix: 'Start with the answer.', english: [{said: 'I am building', better: 'I built', why: 'past', pattern: 'past_tense_projects'}, {said: 'x', better: 'y', why: 'z', pattern: 'nope'}],
    hindi: [{said: 'matlab', english: 'that means'}], fact: '', better: [{label: 'Answer', text: 'An index speeds reads.'}, {label: 'Close', text: 'So, in short, it trades writes for reads.'}]};
  const c = J(C.normalizePracticeCheck(reply, prompt, 45, FOCUS));
  assert.equal(c.score, 2);
  assert.equal(c.checks.length, true);
  assert.equal(c.checks.answerFirst, false);
  assert.equal(c.corrections[0].pattern, 'past_tense_projects');
  assert.ok(c.corrections[0].label && c.corrections[0].rule);
  assert.equal(c.corrections[1].pattern, null);
  assert.deepEqual(c.focus, {answer_first: false, past_tense_projects: false, filler_basically: true});
  assert.equal(c.better, 'An index speeds reads. So, in short, it trades writes for reads.');
  assert.equal(c.betterParts.length, 2);
  assert.equal(c.fact, null);
  assert.deepEqual(c.hindi, [{said: 'matlab', english: 'that means'}]);
  assert.equal(C.normalizePracticeCheck(reply, prompt, 100, FOCUS).checks.length, false);
  assert.equal(C.normalizePracticeCheck({}, prompt, 45, FOCUS), null);
  assert.equal(C.normalizePracticeCheck(null, prompt, 45, FOCUS), null);
});

const day = (tries, status = 'in_progress') => ({date: '2026-12-23', status, focus: {habit: 'answer_first', patterns: []},
  prompts: [{text: 'A', from: {kind: 'answer'}, seconds: [30, 90]}, {text: 'B', from: {kind: 'my_answer'}, seconds: [30, 90]}, {text: 'C', from: {kind: 'topic'}, seconds: [30, 90]}], tries});
const t = (prompt, n, check, o = {}) => ({prompt, n, answer: 'x', seconds: 40, voice: false, check, ...o});
const ck = (score, o = {}) => ({score, checks: {}, corrections: [], focus: {}, ...o});

test('resumeAt: first prompt, result of a half-done prompt, next prompt, all done', () => {
  assert.deepEqual(J(C.resumeAt(day([]))), {index: 0, view: 'ask'});
  assert.deepEqual(J(C.resumeAt(day([t(0, 0, ck(2))]))), {index: 0, view: 'result'});
  assert.deepEqual(J(C.resumeAt(day([t(0, 0, ck(2)), t(0, 1, ck(4))]))), {index: 1, view: 'ask'});
  assert.deepEqual(J(C.resumeAt(day([t(0, 0, null)]))), {index: 1, view: 'ask'});
  assert.deepEqual(J(C.resumeAt(day([t(0, 0, ck(2)), t(1, 0, ck(3)), t(2, 0, ck(3), {})].map((x, i) => i === 2 ? t(2, 1, ck(5)) : x).concat([t(2, 0, ck(3))])))).index, -1);
});

test('waitingTries and daySummary', () => {
  const d = day([
    t(0, 0, ck(2, {corrections: [{pattern: 'past_tense_projects', label: 'Past tense for projects', said: 'a', better: 'b'}], focus: {answer_first: false}})),
    t(0, 1, ck(4, {focus: {answer_first: true}})),
    t(1, 0, ck(3, {corrections: [{pattern: 'past_tense_projects', label: 'Past tense for projects', said: 'c', better: 'd'}, {pattern: null, said: 'e', better: 'f'}]})),
    t(2, 0, null),
  ]);
  d.focus.habit = 'answer_first';
  assert.equal(C.waitingTries(d).length, 1);
  const s = J(C.daySummary(d));
  assert.deepEqual(s.rows.map(r => [r.first, r.second, r.waiting, r.skipped]), [[2, 4, false, false], [3, null, false, false], [null, null, true, false]]);
  assert.equal(s.tally.after, 4);
  assert.equal(s.tally.first, 2);       // only prompts tried twice count for before → after
  assert.equal(s.tally.english, 3);
  assert.deepEqual(s.patterns.map(p => [p.id, p.n]), [['past_tense_projects', 2]]);
  assert.deepEqual(s.habit, {id: 'answer_first', ok: 1, of: 2});
});

test('patternGroups: patterns by lately, Not patterns yet, hidden; no Learned', () => {
  const P = (id, status, level, lately, extra = {}) => ({id, label: id, rule: 'r', status, level, lately, sampleCount: level === 'pattern' ? 6 : 2, chart: [0, lately], samples: [{said: 's', better: 'b'}], lastHitAt: lately, ...extra});
  const g = J(C.patternGroups([P('past_tense_projects', 'active', 'pattern', 1), P('b', 'active', 'pattern', 4), P('c', 'learned', 'pattern', 9), P('d', 'hidden', 'pattern', 2), P('e', 'active', 'new', 0, {sampleCount: 2}), P('f', 'active', 'new', 3, {sampleCount: 4})]));
  assert.deepEqual(g.patterns.map(p => p.id), ['b', 'past_tense_projects']);
  assert.equal(g.patterns[0].lately, 'Came up 4 times lately');
  assert.deepEqual(g.fresh.map(p => [p.id, p.progress]), [['f', '4 of 5 samples'], ['e', '2 of 5 samples']]);
  assert.deepEqual(g.hidden.map(p => p.id), ['d']);
  assert.equal(g.learned, undefined);
  assert.equal(g.patterns[0].said, 's');
  assert.equal(g.patterns[1].frame, 'I built / used / led + the work');
});
test('every pattern of the fixed list has a one-line right pattern (DAILY-17)', () => {
  assert.equal(C.ENGLISH_PATTERNS.length, 20);
  for (const p of C.ENGLISH_PATTERNS) assert.ok(p.frame && p.frame.length < 70 && !p.frame.includes('\n'), p.id);
});
test('patternDetail: samples with question, date and scorecard link; chart needs 2 sessions', () => {
  const d = J(C.patternDetail({chart: [1, 0, 2], samples: [
    {said: 'a', better: 'b', why: 'w', q: 'Q?', where: 'interview', ref: 'sc1', at: Date.UTC(2020, 0, 5)},
    {said: 'c', better: 'd', where: 'practice', ref: '2026-12-21', at: 0}]}));
  assert.deepEqual(d.chart, [1, 0, 2]);
  assert.equal(d.samples[0].href, '#/reports/sc1'); assert.equal(d.samples[0].q, 'Q?'); assert.match(d.samples[0].date, /Jan 2020/);
  assert.equal(d.samples[1].href, ''); assert.equal(d.samples[1].where, 'Explain practice'); assert.equal(d.samples[1].q, '');
  assert.equal(C.patternDetail({chart: [1], samples: []}).chart, null);
});

test('chartWords: the chart in plain words', () => {
  assert.equal(C.chartWords([1, 0, 3, 1]), 'Last time: 1 wrong · most in one session: 3 · 4 sessions');
  assert.equal(C.chartWords([2]), '');
  assert.equal(C.chartWords(null), '');
});
