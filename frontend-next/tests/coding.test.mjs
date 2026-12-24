// Tests for the coding round (core/92-coding.js): picking problems, run requests, run summaries, the editor keys,
// the interviewer's prompt, the scorecard entry.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {buildCore} from '../build.mjs';

const ctx = {};
vm.createContext(ctx);
vm.runInContext(buildCore(), ctx);
const C = ctx.RehearseCore;
const J = v => JSON.parse(JSON.stringify(v));

const bank = [
  {id: 'a', kind: 'coding', difficulty: 'hard', topics: ['dp'], exp: ['3-6', '6+']},
  {id: 'b', kind: 'coding', difficulty: 'easy', topics: ['arrays'], exp: ['fresher', '1-3']},
  {id: 'c', kind: 'coding', difficulty: 'medium', topics: ['arrays', 'hashing'], exp: ['fresher', '1-3']},
  {id: 'd', kind: 'coding', difficulty: 'medium', topics: ['graphs'], exp: ['fresher']},
  {id: 'e', kind: 'sql', difficulty: 'easy', topics: ['joins'], exp: ['fresher']},
];
const first = () => 0.5;

test('pickProblems: for the experience, no SQL, easier first, different topics', () => {
  const r = C.pickProblems(bank, {exp: 'fresher', count: 2, rand: first});
  assert.equal(r.length, 2);
  assert.ok(r.every(p => p.kind === 'coding' && p.exp.includes('fresher')));
  assert.ok(C.pickProblems(bank, {exp: 'fresher', count: 3, rand: first}).map(p => p.difficulty).join() .startsWith('easy'));
  const three = C.pickProblems(bank, {exp: 'fresher', count: 3, rand: first});
  assert.deepEqual(J(three.map(p => p.id).sort()), ['b', 'c', 'd']);
  // with only 2 wanted, the topics differ (c shares 'arrays' with b, so d is preferred)
  const two = C.pickProblems(bank, {exp: 'fresher', count: 2, rand: first});
  assert.equal(new Set(two.flatMap(p => p.topics)).size, two.flatMap(p => p.topics).length);
});
test('pickProblems: recent problems are left out unless too few remain; a thin bank falls back to all', () => {
  assert.ok(!C.pickProblems(bank, {exp: 'fresher', count: 1, exclude: ['b', 'c'], rand: first}).some(p => ['b', 'c'].includes(p.id)));
  assert.equal(C.pickProblems(bank, {exp: 'fresher', count: 3, exclude: ['b', 'c', 'd'], rand: first}).length, 3);
  assert.equal(C.pickProblems(bank, {exp: 'senior', count: 3, rand: first}).length, 3);   // only 'a' fits 6+: falls back to the whole bank
  assert.deepEqual(J(C.pickProblems([], {exp: 'fresher', count: 2})), []);
});

test('attachProblems: every problem gets its topic, in order; a missing coding topic is added', () => {
  const probs = [{key: 'p1', title: 'One'}, {key: 'p2', title: 'Two'}];
  const plan = {interviewer: {name: 'A'}, curveball: null, problems: [], topics: [
    {title: 'T1', kind: 'coding', problem: 'zz', questions: ['q'], sections: [], keyPoints: [], part: 'tech', handsOn: false, ready: true},
    {title: 'Talk', kind: 'talk', questions: ['q'], sections: [], keyPoints: [], part: 'tech', handsOn: false, ready: true}]};
  const r = C.attachProblems(plan, probs);
  assert.equal(r.topics[0].problem, 'p1');
  assert.equal(r.topics[1].problem, undefined);
  assert.equal(r.topics[2].problem, 'p2');
  assert.equal(r.topics[2].kind, 'coding');
  assert.equal(r.problems.length, 2);
  const none = C.attachProblems({interviewer: {name: 'A'}, curveball: null, problems: [], topics: [{title: 'X', kind: 'coding', questions: ['q'], sections: [], keyPoints: [], part: 'tech', handsOn: false, ready: true}]}, []);
  assert.equal(none.topics[0].kind, 'talk');   // a coding topic with no problem is only talk
  assert.equal(C.problemOfTopic(r, r.topics[2]).title, 'Two');
});

const prob = {id: 'p', title: 'T', checker: 'tokens', tests: [{id: 's1', input: '1', expected: '1', hidden: false}, {id: 's2', input: '2', expected: '4', hidden: false}, {id: 'h1', input: '9', expected: '81', hidden: true}],
  scale: {generator: 'public class Gen{}', sizes: [10, 100]}};

test('runBody: Run sends only the samples; Submit all tests and the measuring', () => {
  const run = C.runBody('run', 'code', prob);
  assert.deepEqual(run.tests.map(t => t.id), ['s1', 's2']);
  assert.equal(run.scale, undefined);
  const sub = C.runBody('submit', 'code', prob);
  assert.deepEqual(sub.tests.map(t => t.id), ['s1', 's2', 'h1']);
  assert.deepEqual(J(sub.scale.sizes), [10, 100]);
  assert.equal(sub.checker, 'tokens');
  assert.equal(C.runBody('run', 'x'.repeat(300000), prob).code.length, C.CODE_LIMIT);
});

test('compactRun: hidden tests keep only counts and the first failure (CODE-05)', () => {
  const reply = {compile: {ok: true, ms: 9, errors: []}, tests: [
    {id: 's1', status: 'pass', output: '1\n', ms: 3}, {id: 's2', status: 'wrong', output: '3\n', ms: 4}, {id: 'h1', status: 'time_limit', output: '', ms: 2000}],
    passed: 1, total: 3, complexity: {points: [{n: 10, ms: 3}], estimate: 'O(n²)', slope: 2.0}};
  const r = C.compactRun(reply, 'submit', prob, 5);
  assert.deepEqual(J(r.sample), [1, 2]);
  assert.deepEqual(J(r.hidden), [0, 1]);
  assert.equal(r.tests.length, 2);                       // the hidden test is not listed
  assert.equal(r.firstHidden.input, '9');
  assert.equal(r.complexity.estimate, 'O(n²)');
  const text = C.runSummary(r);
  assert.match(text, /1 of 2 sample tests passed/);
  assert.match(text, /0 of 1 hidden/);
  assert.match(text, /first failed sample/);
  assert.match(C.submitLine(r), /1 of 2 sample tests and 0 of 1 hidden/);
  assert.equal(C.allPassed(r), false);
});
test('compactRun: a compile error shows its line and counts all the tests', () => {
  const r = C.compactRun({compile: {ok: false, errors: [{line: 12, message: "';' expected"}]}, tests: [], passed: 0, total: 0}, 'submit', prob, 1);
  assert.equal(r.compile.ok, false);
  assert.deepEqual(J(r.sample), [0, 2]);
  assert.deepEqual(J(r.hidden), [0, 1]);
  assert.match(C.runSummary(r), /line 12: ';' expected/);
  assert.match(C.submitLine(r), /does not compile/);
  assert.match(C.runSummary(null), /not run/);
  const ok = C.compactRun({compile: {ok: true}, tests: [{id: 's1', status: 'pass'}, {id: 's2', status: 'pass'}, {id: 'h1', status: 'pass'}]}, 'submit', prob);
  assert.equal(C.allPassed(ok), true);
});

test('editorKey: Tab indents, Enter keeps the indent and adds one after {, Shift+Tab outdents lines', () => {
  assert.deepEqual(J(C.editorKey('ab', 1, 1, 'Tab', false)), {value: 'a    b', start: 5, end: 5});
  assert.deepEqual(J(C.editorKey('  x', 3, 3, 'Enter', false)), {value: '  x\n  ', start: 6, end: 6});
  const brace = C.editorKey('if (a) {', 8, 8, 'Enter', false);
  assert.equal(brace.value, 'if (a) {\n    ');
  const sel = C.editorKey('a\nb\nc', 0, 3, 'Tab', false);   // lines a and b
  assert.equal(sel.value, '    a\n    b\nc');
  const back = C.editorKey(sel.value, 0, sel.end, 'Tab', true);
  assert.equal(back.value, 'a\nb\nc');
  assert.equal(C.editorKey('  a', 3, 3, 'Tab', true).value, 'a');
  assert.equal(C.editorKey('x', 0, 0, 'a', false), null);
  assert.equal(C.lineCount('a\nb\n'), 3);
});

const problem = {key: 'p1', id: 'p', title: 'Longest run', difficulty: 'easy', statement: 'Find the longest run of equal numbers.', constraints: ['n up to 10^6'], starter: 'class Main {}',
  complexity: {optimal: {time: 'O(n)', space: 'O(1)'}}, mistakes: ['Forgetting the empty array'], edgeCases: ['n = 0'], followUp: 'What about strings?', solveMinutes: 15,
  reference: {brute: 'b', optimal: 'o', explanation: 'e'}, practiceLink: 'https://example.org/x'};

test('the turn prompt carries the problem, the code and the last run, and the directive follows CODE-07', () => {
  const s = C.normalizeSettings({type: 'industry', round: 'coding', role: 'Java Developer', exp: 'fresher', mins: 45});
  assert.equal(C.isCodingRound(s), true);
  const plan = {interviewer: {name: 'Neha Sharma', title: 'Senior Engineer'}, curveball: null, problems: [problem],
    topics: [{title: 'Longest run', subject: 'Coding', part: 'tech', kind: 'coding', problem: 'p1', sections: [], questions: ['Walk me through your approach.'], keyPoints: [], handsOn: false, ready: true}]};
  const state = Object.assign(C.newState(), {phase: 'topics', topic: 0, follow: 0});
  const turns = [{n: 0, who: 'ai', text: 'Hello', phase: 'topics', topic: 0}, {n: 1, who: 'me', text: 'I loop once.', via: 'typed', phase: 'topics', topic: 0}];
  const d0 = C.directive({settings: s, plan, state, turns: turns.slice(0, 1), coding: {turnsInTopic: 0, submitted: false}}, 3);
  assert.match(d0.text, /walk you through|walk me through|approach/i);
  assert.ok(!d0.allowed.includes('problem'));
  const d1 = C.directive({settings: s, plan, state, turns, coding: {turnsInTopic: 1, submitted: true}}, 10);
  assert.match(d1.text, /pressed Submit/);
  const run = C.compactRun({compile: {ok: true}, tests: [{id: 's1', status: 'wrong', output: '0'}]}, 'run', prob, 1);
  const p = C.buildTurnPrompt({s, plan, state, turns, diary: [], elapsedMin: 10, directive: d1, coding: {problem, code: 'class Main { int x; }', run}});
  assert.match(p.prompt, /<problem>[\s\S]*Longest run/);
  assert.match(p.prompt, /<code>\nclass Main \{ int x; \}/);
  assert.match(p.prompt, /Run: 0 of 1 sample tests passed/);
  assert.match(p.prompt, /Common mistakes \(private/);
  // the stable problem block comes before what changes every turn
  assert.ok(p.prompt.indexOf('<problem>') < p.prompt.indexOf('<code>'));
  const none = C.buildTurnPrompt({s, plan, state, turns, diary: [], elapsedMin: 10, directive: d1});
  assert.ok(!none.prompt.includes('<problem>'));
});

test('codingEntry: tests, the three complexities, minutes, the reference (SCORE-11)', () => {
  const sub = C.compactRun({compile: {ok: true}, tests: [{id: 's1', status: 'pass'}, {id: 's2', status: 'pass'}, {id: 'h1', status: 'wrong', output: '1'}], complexity: {estimate: 'O(n log n)', slope: 1.1, points: []}}, 'submit', prob, 1);
  const e = C.codingEntry({problem, item: {startedMs: 60000, endedMs: 60000 + 9 * 60000, submit: sub, last: sub, code: 'class Main {}'}, note: C.normalizeCodingNote({approach: 'one pass', statedComplexity: 'O(n)', edgeCases: 'missed n = 0'})});
  assert.deepEqual(J(e.tests), {sample: [2, 2], hidden: [0, 1]});
  assert.equal(e.complexity.expected, 'O(n) time, O(1) space');
  assert.equal(e.complexity.stated, 'O(n)');
  assert.equal(e.complexity.measured, 'O(n log n)');
  assert.deepEqual(J(e.minutes), {taken: 9, expected: 15});
  assert.equal(e.reference.optimal, 'o');
  assert.equal(e.practiceLink, 'https://example.org/x');
  assert.equal(e.submitted, true);
  const none = C.codingEntry({problem, item: {startedMs: 0, endedMs: null}, note: null});
  assert.equal(none.submitted, false);
  assert.equal(none.minutes.taken, null);
  assert.deepEqual(J(none.tests.sample), [0, 0]);
  assert.match(C.codingNoteAsk(problem, {submit: sub}, 'class Main {}'), /codingNote/);
});
