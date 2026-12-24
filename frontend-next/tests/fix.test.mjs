// Tests for Fix my mistakes (core/78-fix.js): cards, steps, saved body, check prompt and reply, notes marking.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {buildCore} from '../build.mjs';

const ctx = {};
vm.createContext(ctx);
vm.runInContext(buildCore(), ctx);
const C = ctx.RehearseCore;
const J = v => JSON.parse(JSON.stringify(v));

const sc = {
  id: 's1', settings: {type: 'notes'},
  evaluation: {
    questions: [
      {n: 0, q: 'What is an index?', gist: 'It is fast.', score: 1, missed: ['B+ tree', 'write cost'], revise: 'Indexes', subject: 'SQL', sections: ['a1'], missedPart: 'every insert updates each index',
        explain: {score: 1, checks: {answerFirst: false}, fix: 'Answer first.', seconds: 40, better: {parts: [{label: 'Answer', text: 'An index is a sorted copy.'}], changes: ['answer first']}}},
      {n: 1, q: 'Explain map vs flatMap', gist: 'Same.', score: 4, missed: [], subject: 'Java', sections: [], explain: {score: 4, checks: {}, fix: '', seconds: 50, better: null}},
    ],
    learn: [
      {kind: 'question', question: 0, point: null, yourExample: null, exampleWrong: null, explanation: 'An index is a B+ tree.', example: 'Say 6 indexes.', model: 'Good answer.'},
      {kind: 'missed', question: 1, point: 'flatMap flattens', yourExample: 'x', exampleWrong: 'wrong', explanation: 'flatMap joins streams.', example: 'e', model: 'm'},
      {kind: 'question', question: 9, explanation: 'no such question'},
    ],
    english: {corrections: [{said: 'it is fast', better: 'it is fast.', why: '', pattern: null}]},
  },
  turns: [{who: 'me', text: 'It is fast, it is fast really.'}, {who: 'me', text: 'Same.'}],
};

test('learnCards: one per learn item, skipping unknown questions', () => {
  const cards = C.learnCards(sc);
  assert.equal(cards.length, 2);
  assert.equal(cards[0].kindLabel, 'Question');
  assert.equal(cards[0].yourExample, 'You did not give an example.');
  assert.equal(cards[0].missed, 'B+ tree; write cost');
  assert.equal(cards[1].kind, 'missed');
  assert.equal(cards[1].said, 'You did not cover this point.');
  assert.equal(cards[1].missed, 'flatMap flattens');
});

test('explainItems: only answers told better, with their corrections', () => {
  const items = C.explainItems(sc);
  assert.equal(items.length, 1);
  assert.equal(items[0].n, 0);
  assert.equal(items[0].len, '30–90 s');
  assert.equal(items[0].corrections.length, 1);
  assert.equal(items[0].told[0].part, 'Answer');
  // SCORE-26: a newer scorecard keeps each answer's own mistakes, so they are used instead of matching words
  const sc2 = JSON.parse(JSON.stringify(sc));
  sc2.evaluation.questions[0].english = [{said: 'I am having', better: 'I have', why: 'w', pattern: 'have_continuous'}];
  assert.deepEqual(J(C.explainItems(sc2)[0].corrections.map(c => c.said)), ['I am having']);
});

test('fixSteps and fixBody', () => {
  assert.deepEqual(J(C.fixSteps(null)), [false, false]);
  assert.deepEqual(J(C.fixSteps({learn: {cards: 2, seen: [0, 1], position: 1}})), [true, false]);
  assert.deepEqual(J(C.fixSteps({learn: {cards: 0, seen: [], position: 0}})), [true, false]);
  assert.deepEqual(J(C.fixSteps({learn: {cards: 2, seen: [0], position: 0}, explainAgain: {answers: 1, results: [{question: 0, scores: [1, 3]}]}})), [false, true]);
  const body = C.fixBody({learn: {cards: 2, seen: [0, 1], position: 1}}, 'explainAgain', {answers: 1, results: [{question: 0, scores: [1, 3]}], position: 0}, 5);
  assert.equal(body.stepsDone, 2); assert.equal(body.steps, 2); assert.equal(body.at, 5);
  assert.equal(body.learn.cards, 2);
});

test('markNote marks the sentence that fits the missed part', () => {
  const p = C.markNote('First para here.\n\nIndexes are fast. On every insert each index is updated. The end.', 'every insert updates each index');
  assert.equal(p.length, 2);
  assert.equal(p[1].hl, 'On every insert each index is updated.');
  assert.equal(p[0].hl, '');
  assert.equal(C.markNote('Nothing here', 'zzz qqq')[0].hl, '');
});

test('pickSection takes the best fitting section, null when gone', () => {
  const card = C.learnCards(sc)[0];
  const secs = [{id: 'a1', title: 'Cost of indexes', text: 'every insert updates each index'}, {id: 'zz', title: 'x', text: ''}];
  assert.equal(C.pickSection(card, secs).id, 'a1');
  assert.equal(C.pickSection(card, [{id: 'zz'}]), null);
});

test('check prompt and reply', () => {
  const it = C.explainItems(sc)[0];
  const prompt = C.buildExplainCheckPrompt({s: sc.settings, item: it, answer: 'An index is a sorted copy.', seconds: 40, via: 'typed', prev: {score: 1, fix: 'Answer first.'}, corrections: it.corrections});
  assert.match(prompt, /<try>/); assert.match(prompt, /1\. said "it is fast"/);
  const out = C.normalizeExplainCheck({score: 4.2, checks: {answerFirst: true, order: true, example: false, close: true, onQuestion: true}, why: 'answer first now', fix: 'Add an example.', fixed: [1, 7], english: [{said: 'a', better: 'b', pattern: 'plural'}, {said: 'c', better: 'c'}]}, it, 40, 1);
  assert.equal(out.score, 4); assert.equal(out.checks.length, true); assert.deepEqual(J(out.fixed), [0]); assert.equal(out.english.length, 1);
  assert.equal(C.normalizeExplainCheck({score: 'x'}, it, 40, 0), null);
  assert.equal(C.normalizeExplainCheck({score: 2, checks: {}}, it, 200, 0).checks.length, false);
});

test('patternsBody counts patterns once per try', () => {
  const b = C.patternsBody('s1', 0, 1, [{said: 'x', better: 'y', pattern: 'plural'}, {said: 'x2', better: 'y2', pattern: 'plural'}, {said: 'q', better: 'r', pattern: null}]);
  assert.equal(b.key, 'q0-t1'); assert.equal(b.patterns.length, 1); assert.equal(b.patterns[0].hits, 2); assert.equal(b.where, 'explain_again');
  assert.equal(b.question, 0);
  assert.deepEqual(J(b.patterns[0].samples), [{said: 'x', better: 'y', why: null}, {said: 'x2', better: 'y2', why: null}]);
  assert.equal(C.patternsBody('s1', 2, 0, [{said: 'a', better: 'b', why: 'c', pattern: 'plural'}]).patterns[0].samples[0].why, 'c');
  const p = C.buildExplainCheckPrompt({s: sc.settings, item: C.explainItems(sc)[0], answer: 'x', seconds: 40, via: 'voice', prev: {score: 1}, corrections: []});
  assert.match(p, /comes from speech recognition, so it has no punctuation: missing punctuation is not a mistake/);
});

test('markWords underlines each correction once', () => {
  const m = C.markWords('So it is fast really', [{said: 'it is fast'}]);
  assert.equal(m.marks, 1); assert.equal(m.parts.find(p => p.mk).t, 'it is fast');
});
