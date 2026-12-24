// Tests for building the scorecard around the pieces (core/72-report.js) and the transcript it saves.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {buildCore} from '../build.mjs';

const ctx = {};
vm.createContext(ctx);
vm.runInContext(buildCore(), ctx);
const C = ctx.RehearseCore;
const J = v => JSON.parse(JSON.stringify(v));

const plan = {interviewer: {name: 'Neha Sharma', title: 'Engineer'}, topics: [
  {title: 'OOP', subject: 'Java', keyPoints: [], questions: [], sections: []},
  {title: 'HashMap', subject: 'Java', keyPoints: [], questions: [], sections: []},
  {title: 'Indexing', subject: 'SQL', keyPoints: [], questions: [], sections: []},
]};
const turns = [
  {n: 0, who: 'ai', text: 'Tell me about yourself.', phase: 'opening', topic: -1},
  {n: 1, who: 'me', text: 'I am a Java developer.', via: 'typed', phase: 'opening', topic: -1},
  {n: 2, who: 'ai', text: 'Take your time.', fixed: 'quiet', move: 'repeat', phase: 'topics', topic: 0},
  {n: 3, who: 'ai', text: 'What is polymorphism?', phase: 'topics', topic: 0},
  {n: 4, who: 'me', text: 'One name, many forms.', via: 'voice', seconds: 20, phase: 'topics', topic: 0},
  {n: 5, who: 'ai', text: 'How does a HashMap find a key?', phase: 'topics', topic: 1},
  {n: 6, who: 'me', text: '', via: 'skip', phase: 'topics', topic: 1},
  {n: 7, who: 'ai', text: 'Any questions for me?', phase: 'questions', topic: 1},
  {n: 8, who: 'me', text: 'What does the team build?', via: 'typed', phase: 'questions', topic: 1},
];

test('nothing to score without an answer or a skip', () => {
  assert.equal(C.hasAnswers([]), false);
  assert.equal(C.hasAnswers([turns[0], turns[2]]), false);
  assert.equal(C.hasAnswers([turns[7], turns[8]]), false, 'own questions at the end are not answers');
  assert.equal(C.hasAnswers(turns), true);
  assert.equal(C.hasAnswers([turns[5], turns[6]]), true, 'a skip is scored 0');
});

test('pieces in order with titles, fixed lines ignored', () => {
  const p = C.reportPieces(plan, turns);
  assert.deepEqual(J(p.map(x => [x.key, x.title])), [['opening', 'Introduction'], ['topic-0', 'OOP'], ['topic-1', 'HashMap'], ['final', 'Score, verdict and Top 3']]);
});

test('steps: figures first, finished topics with their score, the rest folded', () => {
  const p = C.reportPieces({...plan, topics: plan.topics}, [...turns, {n: 9, who: 'ai', text: 'Q', phase: 'topics', topic: 2}, {n: 10, who: 'me', text: 'A B-tree.', via: 'typed', phase: 'topics', topic: 2}]);
  const s = C.reportSteps(p, {opening: {score: 6}}, 'topic-0', false);
  assert.deepEqual(J(s.map(x => x.state)), ['done', 'done', 'doing', 'todo', 'todo']);
  assert.equal(s[1].text, 'Topic 1 of 4 · Introduction');
  assert.equal(s[1].score, 6);
  assert.equal(s[2].text, 'Scoring topic 2 of 4 · OOP');
  assert.equal(s[3].text, 'Topics 3 to 4');
  assert.equal(s[4].text, 'Score, verdict, Top 3 and "Since last time"');
  const f = C.reportSteps(p, {opening: {score: 6}, 'topic-0': {score: 5}, 'topic-1': {score: 2}, 'topic-2': {score: 7}}, 'final', true);
  assert.deepEqual(J(f.map(x => x.state)), ['done', 'done', 'done', 'done', 'done', 'failed']);
  assert.match(f[5].text, /^Not done yet/);
  const one = C.reportSteps(p, {}, 'opening', false);
  assert.equal(one[2].text, 'Topics 2 to 4');
  const last = C.reportSteps(p, {opening: {score: 1}, 'topic-0': {score: 1}, 'topic-1': {score: 1}}, null, false);
  assert.equal(last[4].text, 'Topic 4 of 4 · Indexing');
});

test('since last time comes from GET /api/progress, topic scores on the 0–10 scale', () => {
  const progress = {
    topics: [{id: 't1', name: 'HashMap', subject: 'Java'}, {id: 't2', name: 'Indexing', subject: 'SQL'}],
    entries: [
      {scorecard: 'old', at: 1000, overall: 5, english: 6, speaking: {fillersPerMin: 1.4}, questions: [{topic: 't1', score: 1}, {topic: 't1', score: 2}, {topic: 't2', score: 4}]},
      {scorecard: 'newer', at: 2000, overall: 6.2, english: null, speaking: {}, questions: [{topic: 't2', score: 3}]},
      {scorecard: 'cur', at: 3000, overall: 9, questions: []},
    ],
  };
  const past = C.pastFromProgress(progress, 'cur');
  assert.deepEqual(J(past.map(p => p.at)), [2000, 1000], 'newest first, the scorecard being built is left out');
  assert.deepEqual(J(past[1].topics), [{title: 'HashMap', score: 3}, {title: 'Indexing', score: 8}]);
  assert.equal(past[1].fillersPerMin, 1.4);
  assert.equal(past[0].fillersPerMin, null);
  const sl = C.sinceLast({overall: 7, english: 6, fillersPerMin: 0.8, topics: [{title: 'hashmap', score: 6}]}, past, 3000);
  assert.match(sl.line, /hashmap 3 → 6/);
  assert.match(sl.line, /Overall 6.2 → 7/);
  assert.deepEqual(J(C.pastFromProgress(null)), []);
});

test('own questions, minutes and figures', () => {
  assert.deepEqual(J(C.ownQuestions(turns).map(t => t.n)), [8]);
  assert.equal(C.reportMinutes(0), 1);
  assert.equal(C.reportMinutes(18.4 * 60000), 18);
  const st = C.answerStats(turns.filter(t => !t.fixed));
  const f = C.reportFigures(st);
  assert.deepEqual(J(f.map(x => x.label)), ['Answers', 'Talk time', 'Filler words', 'Spoken']);
  assert.equal(f[0].value, '3');
  assert.equal(f[0].note, '1 skipped');
  assert.equal(f[3].value, '50%');
  assert.equal(C.reportFigures({answers: 2, skipped: 0, avgSecs: 30, avgWords: 60, fillers: 0, fillersPerMin: 0, top: [], voicePct: 0})[3].value, 'Typed');
  assert.deepEqual(J(C.reportFigures(null)), []);
});

test('the saved transcript leaves out the fixed lines', () => {
  const out = C.assembleScorecard({id: 'x', at: 1, minutes: 3, settings: C.normalizeSettings({}), plan, pieces: [], final: null, stats: C.answerStats([]), turns});
  assert.equal(out.scorecard.turns.length, turns.length - 1);
  assert.ok(!out.scorecard.turns.some(t => t.text === 'Take your time.'));
});
