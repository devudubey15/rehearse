// Tests for hands-on tasks and the System design round (core/96-handson.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {buildCore} from '../build.mjs';

const ctx = {};
vm.createContext(ctx);
vm.runInContext(buildCore(), ctx);
const C = ctx.RehearseCore;
const J = v => JSON.parse(JSON.stringify(v));

const reply = {title: 'Group employees by department', statement: 'Read n, then n lines "name dept". Print each department and its names.', language: 'java', minutes: 10,
  example: {input: '2\nKabir QA\nAsha Dev', output: 'Dev=[Asha]\nQA=[Kabir]'}, starter: 'public class Main { }', checker: 'tokens',
  tests: [{input: '1\nA X', expected: 'X=[A]'}, {input: '2\nB Y\nA Y', expected: 'Y=[A, B]'}, {input: '0', expected: ' '}, {input: '1\nZ Q', expected: 'Q=[Z]'}],
  reference: {code: 'public class Main { public static void main(String[] a) {} }', explanation: 'Group then sort.'}};

test('handsOnWanted: only From my notes with the setting on; the longest task is a third of the interview', () => {
  assert.equal(C.handsOnWanted({type: 'notes', handsOn: true}), true);
  assert.equal(C.handsOnWanted({type: 'notes', handsOn: false}), false);
  assert.equal(C.handsOnWanted({type: 'industry', round: 'technical', handsOn: true}), false);
  assert.equal(C.handsMaxMinutes({type: 'notes', mins: 20}), 6);
  assert.equal(C.handsMaxMinutes({type: 'notes', mins: 45}), 15);
  assert.equal(C.handsMaxMinutes({type: 'notes', mins: 120}), 20);
  assert.equal(C.handsMaxMinutes({type: 'notes', mins: 0, untilDone: true}), 20);
});

test('normalizeTask reads the AI task and keeps two visible tests', () => {
  const t = C.normalizeTask(reply, 2, 15);
  assert.equal(t.id, 'h3'); assert.equal(t.kind, 'hands_on'); assert.equal(t.topicIndex, 2);
  assert.equal(t.minutes, 10); assert.equal(t.language, 'java');
  assert.equal(t.tests.length, 3, 'a test with an empty expected output is left out');
  assert.deepEqual(J(t.tests.map(x => x.hidden)), [false, false, true]);
  assert.equal(t.runnable, true);
  assert.equal(t.examples.length, 1);
  assert.equal(C.normalizeTask({title: 'x'}, 0, 10), null);
  assert.equal(C.normalizeTask(null, 0, 10), null);
});

test('normalizeTask: minutes stay within the limit; a written task has no tests', () => {
  assert.equal(C.normalizeTask(Object.assign({}, reply, {minutes: 90}), 0, 7).minutes, 7);
  const w = C.normalizeTask(Object.assign({}, reply, {language: 'text'}), 0, 15);
  assert.deepEqual(J(w.tests), []); assert.equal(w.runnable, false); assert.equal(w.starter, '');
});

test('the reference check drops wrong tests, and with too few left the task goes on without tests (HANDS-04)', () => {
  const t = C.normalizeTask(reply, 0, 15), body = C.handsRefBody(t);
  assert.equal(body.mode, 'reference'); assert.equal(body.tests.length, 3); assert.equal(body.checker, 'tokens');
  const pass = id => ({id, status: 'pass'}), fail = id => ({id, status: 'wrong'});
  const ok = C.applyRefCheck(t, {compile: {ok: true}, tests: [pass('t1'), pass('t2'), fail('t3')]});
  assert.equal(ok.tests.length, 2); assert.equal(ok.runnable, true); assert.equal(ok.dropped, 1);
  const few = C.applyRefCheck(t, {compile: {ok: true}, tests: [pass('t1'), fail('t2'), fail('t3')]});
  assert.equal(few.runnable, false); assert.deepEqual(J(few.tests), []);
  const bad = C.applyRefCheck(t, {compile: {ok: false, errors: []}, tests: []});
  assert.equal(bad.runnable, false); assert.equal(bad.refFailed, true);
  const none = C.applyRefCheck(t, null);
  assert.equal(none.runnable, false); assert.equal(none.noCheck, true);
  assert.equal(C.taskCopy(ok).tests, undefined); assert.equal(C.taskCopy(ok).reference, undefined);
});

test('taskClock counts from the start and stops at the end', () => {
  const t = {minutes: 10};
  assert.equal(C.taskClock(t, {startedMs: 60000, endedMs: null}, 360000).left, 300000);
  assert.equal(C.taskClock(t, {startedMs: 0, endedMs: null}, 700000).over, true);
  assert.equal(C.taskClock(t, {startedMs: 0, endedMs: 120000}, 900000).left, 480000);
});

test('the plan prompt asks for the design problem, and the plan keeps it (SD-02)', () => {
  const s = Object.assign(C.normalizeSettings ? C.normalizeSettings({}) : {}, {type: 'industry', round: 'design', exp: 'fresher', mins: 30, role: 'Java Developer'});
  const p = C.buildPlanPrompt({s, resume: ''});
  assert.match(p, /"design": \{"statement"/); assert.match(p, /low-level design/);
  const raw = {interviewer: {name: 'A B', title: 'T'}, topics: [{title: 'Design a library system', kind: 'design', questions: ['q'], design: {statement: 'A college library lends books.', facts: ['3 books at a time', 'late fee Rs 5 a day'], change: 'Now add a waiting list', concurrency: 'Two members take the last copy'}}]};
  const plan = C.normalizePlan(raw, {notes: false, design: true, lld: true});
  assert.equal(plan.topics[0].design.kind, 'lld'); assert.equal(plan.topics[0].design.facts.length, 2); assert.equal(plan.topics[0].design.deepDive.length, 0);
  const hld = C.normalizePlan(raw, {notes: false, design: true, lld: false});
  assert.equal(hld.topics[0].design.concurrency, '', 'no concurrency question in high-level design');
});

test('a design topic gives no "problem" move, runs long, and the directive follows the order (SD-04, SD-05)', () => {
  const s = Object.assign({}, C.normalizeSettings({}), {type: 'industry', round: 'design', exp: 'junior', mins: 30, style: 'professional'});
  const plan = {interviewer: {name: 'A', title: 'T'}, topics: [{title: 'Design a parking lot', kind: 'design', questions: ['q'], keyPoints: [], sections: [], handsOn: false, ready: true, design: {kind: 'lld', statement: 's', facts: [], change: 'Now add EV spots', concurrency: '', deepDive: []}}, {title: 'B', kind: 'design', questions: ['q'], keyPoints: [], sections: [], handsOn: false, ready: true}]};
  const state = Object.assign(C.newState(), {phase: 'topics', topic: 0, follow: 6});
  const turns = [{who: 'ai', text: 'Design a parking lot.'}, {who: 'me', text: 'Let me ask about requirements.'}];
  const d = C.directive({settings: s, plan, state, turns, design: {lld: true, step: 3, changeDone: false}}, 5);
  assert.ok(!d.allowed.includes('problem'));
  assert.ok(d.allowed.includes('followup'), 'six follow-ups are not too many for a design talk');
  assert.match(d.text, /LOW-LEVEL design/); assert.match(d.text, /step 3/); assert.match(d.text, /Bring the change/);
  const hd = C.directive({settings: Object.assign({}, s, {exp: 'senior'}), plan, state, turns, design: {lld: false, step: 1, changeDone: true}}, 5);
  assert.match(hd.text, /HIGH-LEVEL/); assert.match(hd.text, /already brought/);
});

test('design state: the step never goes back, the change is remembered, a new topic starts again', () => {
  assert.deepEqual(J(C.nextDesignState({designStep: 2}, false, {step: 3})), {designStep: 3, designChange: false});
  assert.deepEqual(J(C.nextDesignState({designStep: 4}, false, {step: 2})), {designStep: 4, designChange: false});
  assert.deepEqual(J(C.nextDesignState({designStep: 3, designChange: true}, false, {})), {designStep: 3, designChange: true});
  assert.deepEqual(J(C.nextDesignState({designStep: 4, designChange: true}, true, {})), {designStep: 1, designChange: false});
  assert.deepEqual(J(C.nextDesignState({designStep: 1}, false, {change: true, step: 9})), {designStep: 1, designChange: true});
});

test('the turn reply of a design topic moves the step and records the change', () => {
  const s = Object.assign({}, C.normalizeSettings({}), {type: 'industry', round: 'design', exp: 'junior', mins: 30});
  const plan = {interviewer: {name: 'A', title: 'T'}, topics: [{title: 'D', kind: 'design', questions: ['q'], keyPoints: [], sections: [], handsOn: false, ready: true}]};
  const state = Object.assign(C.newState(), {phase: 'topics', topic: 0, designStep: 2});
  const turns = [{who: 'ai', text: 'q'}, {who: 'me', text: 'a'}];
  const d = {text: '', allowed: ['followup', 'challenge']};
  const r = C.applyTurnReply({settings: s, plan, state, turns, diary: []}, '{"score":null,"verdict":"n/a","move":"followup","step":3,"change":true}\nSAY: Now add EV spots. What changes?', d, 8);
  assert.equal(r.state.designStep, 3); assert.equal(r.state.designChange, true);
});

test('the prompts: the hands-on task and the design problem go to the interviewer', () => {
  const t = Object.assign(C.normalizeTask(reply, 0, 15), {runnable: true});
  const before = C.handsPrompt({task: t, given: false}, 1000);
  assert.match(before.stable, /you will give soon/); assert.equal(before.changing, '');
  const given = C.handsPrompt({task: t, given: true, code: 'class Main {}', run: null}, 1000);
  assert.match(given.stable, /never read it out/); assert.match(given.stable, /A correct solution \(private\)/); assert.match(given.changing, /class Main/);
  assert.match(C.handsDirective({timeUp: true}), /Let's stop here/);
  assert.match(C.handsDirective({submitted: true}), /ONE question/);
  assert.match(C.handsDirective({runnable: false}), /tell you what they wrote/);
  const dp = C.designPrompt({design: {kind: 'lld', statement: 'A library.', facts: ['3 books'], change: 'waiting list', concurrency: '', deepDive: []}, notes: 'class Book {}'}, 500);
  assert.match(dp.stable, /3 books/); assert.match(dp.changing, /class Book/);
  assert.equal(C.designPrompt({design: null}, 10), null);
});

test('the scorecard entries (SCORE-19, SCORE-12)', () => {
  const t = Object.assign(C.normalizeTask(reply, 0, 15), {runnable: true});
  const note = C.normalizeHandsNote({correct: true, clean: 'Tidy.', missed: '', answers: 'Knew the empty case.', score: 8.4});
  assert.equal(note.score, 8);
  const e = C.handsEntry({task: t, topic: 'Streams', item: {startedMs: 60000, endedMs: 420000, submit: {sample: [2, 2], hidden: [1, 1]}}, note, code: 'x'});
  assert.deepEqual(J(e.tests), {sample: [2, 2], hidden: [1, 1]}); assert.deepEqual(J(e.minutes), {given: 10, taken: 6});
  assert.equal(e.correct, true); assert.equal(e.score, 8); assert.equal(e.reference.explanation, 'Group then sort.'); assert.equal(e.topic, 'Streams');
  const written = C.handsEntry({task: Object.assign({}, t, {runnable: false}), item: {startedMs: 0, endedMs: 60000}, note: null});
  assert.equal(written.tests, null); assert.equal(written.score, null);
  const dn = C.normalizeDesignNote({parts: [{name: 'Requirements asked', score: 4.4, note: 'Asked about limits'}, {name: '', score: 1}], outline: 'class Book'});
  assert.equal(dn.parts.length, 1); assert.equal(dn.parts[0].score, 4);
  const one = C.designEntry([{design: {kind: 'lld'}, title: 'Library', note: dn}]);
  assert.equal(one.kind, 'lld'); assert.equal(one.parts[0].name, 'Requirements asked'); assert.equal(one.outline, 'class Book');
  const two = C.designEntry([{design: {kind: 'hld'}, title: 'A', note: dn}, {design: {kind: 'hld'}, title: 'B', note: dn}]);
  assert.equal(two.parts[1].name, 'Requirements asked (B)'); assert.match(two.outline, /^A\n/);
  assert.equal(C.designEntry([{design: {kind: 'lld'}, title: 'x', note: null}]), null);
  const ask = C.designNoteAsk({kind: 'lld', statement: 's'}, 'notes'); assert.match(ask, /designNote/); assert.match(ask, /One clear job per class/);
  assert.match(C.handsNoteAsk(t, null, 'code'), /handsNote/);
});
