// Prepare logic: ratings, weak-topic lists, estimate, why Start is off (features/prepare/setup.logic.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../../src/logic.js';
const J = x => JSON.parse(JSON.stringify(x));

const progress = {
  topics: [{id: 't1', name: 'Joins', subject: 'SQL'}, {id: 't2', name: 'HashMap', subject: 'Java'}, {id: 't3', name: 'Indexes', subject: 'SQL'},
    {id: 't4', name: 'Old', subject: 'SQL', mergedInto: 't1'}, {id: 't5', name: 'Streams', subject: 'Java'}],
  entries: [
    {scorecard: 'a', at: 1000, questions: [{topic: 't1', score: 1}, {topic: 't2', score: 4}, {topic: 't4', score: 0}]},
    {scorecard: 'b', at: 2000, questions: [{topic: 't1', score: 2}, {topic: 't2', score: 5}, {topic: 't3', score: 2}, {topic: 't5', score: 3}]},
  ],
};

test('ratings: out of 10, newer weighs more, merged topics left out, weakest first', () => {
  const r = C.topicRatings(progress);
  assert.deepEqual(J(r.map(t => t.topic)), ['Joins', 'Indexes', 'Streams', 'HashMap']);
  const joins = r[0];
  assert.equal(joins.label, 'weak');
  assert.equal(joins.rating, 3.1);   // (1×0.85 + 2×1) / 1.85 × 2: the newer 2 weighs more than the plain 3.0
  assert.equal(joins.n, 2); assert.equal(joins.little, true);
  assert.equal(r[3].label, 'strong');
  assert.equal(C.topicRatings(null).length, 0);
});

test('weak lists: weakest first, then recent ones not already listed', () => {
  const w = C.weakCandidates(progress);
  assert.deepEqual(J(w.weakest.map(t => t.topic)), ['Joins', 'Indexes']);
  assert.deepEqual(J(w.recent), []);
  const p2 = {topics: progress.topics, entries: [1, 2, 3].map(i => ({scorecard: 'c' + i, at: i * 1000, questions: [{topic: 't2', score: i === 3 ? 2 : 5}]}))};
  const w2 = C.weakCandidates(p2);
  assert.deepEqual(J(w2.recent.map(t => t.topic)), ['HashMap']);
  assert.equal(w2.recent[0].score10, 4);
});

test('estimate and Start rules', () => {
  const n = C.normalizeSettings({type: 'notes', ask: 'notes', untilDone: true});
  // From my notes always runs until every point is covered (SETUP-14): ~2 minutes a point, whatever length is saved
  assert.equal(C.lengthEstimate({...n, ask: 'notes'}, {points: 45, weak: 2}), 'About 90 minutes (45 points)');
  assert.equal(C.lengthEstimate({...n, ask: 'notes', untilDone: false, mins: 5}, {points: 45}), 'About 90 minutes (45 points)');
  assert.equal(C.lengthEstimate({...n, ask: 'notes'}, {points: 1}), 'About 5 minutes (1 point)');
  assert.equal(C.lengthEstimate({...n, ask: 'notes'}, {points: 210}), 'About 7 hours (210 points)');
  assert.equal(C.lengthEstimate({...n, ask: 'weak'}, {points: 45, weak: 2}), 'About 20 minutes (10 points)');
  assert.equal(C.lengthEstimate({...n, ask: 'both'}, {points: 65, weak: 2}), 'About 2.5 hours (75 points)');
  assert.equal(C.lengthEstimate({...n, ask: 'weak'}, {points: 0, weak: 0}), '');
  assert.equal(C.lengthEstimate({...n, ask: 'notes'}, {points: 0, weak: 0}), '');
  assert.equal(C.startReason({...n, ask: 'weak'}, {weak: 0}), 'Choose at least one weak topic.');
  assert.equal(C.startReason(n, {sections: 0, weak: 0}), 'Tick at least one note on the left.');
  assert.equal(C.startReason(n, {sections: 6, reading: true}), 'Wait until your notes are read.');
  assert.equal(C.startReason({...n, ask: 'notes'}, {sections: 900}), '', 'no upper limit (SETUP-14)');
  assert.equal(C.startReason({...n, ask: 'weak'}, {weak: 1, sections: 0}), '');
  const i = C.normalizeSettings({type: 'industry', round: 'hr'});
  assert.match(C.startReason(i, {hasResume: false}), /need your resume/);
  assert.equal(C.startReason(i, {hasResume: true, useResume: true}), '');
  assert.match(C.startReason({...i, role: '  '}, {}), /role/); // empty role falls back to the default: still fine
});

test('start labels', () => {
  const n = C.normalizeSettings({type: 'notes', ask: 'both', untilDone: true});
  assert.equal(C.startLabels(n, {notes: 2, topics: 5, weak: 3}).text, 'Start interview · 3 weak topics + notes');
  assert.equal(C.startLabels({...n, ask: 'notes'}, {notes: 1}).note, 'From 1 note · until every point is covered');
  assert.equal(C.startLabels({...n, ask: 'both'}, {notes: 2, weak: 1}).note, '1 weak topic, then 2 notes · until every point is covered');
  assert.equal(C.startLabels(C.normalizeSettings({type: 'industry', role: 'Java Developer', round: 'design', mins: 45}), {hasResume: true, useResume: true}).text, 'Start System design interview');
});
