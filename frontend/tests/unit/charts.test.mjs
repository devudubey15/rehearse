// Home windows' pure parts (core/charts.js): score chart, stats, interview rows, speaking figures, confidence, Subjects.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../../src/logic.js';
const J = x => JSON.parse(JSON.stringify(x));
const at = (d, h = 12) => new Date(2026, 11, d, h).getTime();
const E = (id, d, overall, extra = {}) => ({scorecard: id, at: at(d), round: 'technical', type: 'industry', minutes: 30, overall, english: overall - 1, communication: overall - 2, speaking: {fillersPerMin: 12 - d / 5, pauseBeforeSecs: 4, wpm: 100 + d, hedges: 2}, questions: [], ...extra});

test('scoreChart: empty gives null, dots are in order, inside the plot, with a Strong line', () => {
  assert.equal(C.scoreChart([], 'overall'), null);
  const m = C.scoreChart([E('a', 1, 4.8), E('b', 5, 6.4), E('c', 9, 9.5)], 'overall');
  assert.equal(m.points.length, 3);
  assert.ok(m.points[0].x < m.points[1].x && m.points[1].x < m.points[2].x);
  assert.ok(m.points[2].y < m.points[0].y, 'a higher score is higher up');
  assert.ok(m.strongY > m.points[2].y && m.strongY < m.points[0].y);
  for (const p of m.points) { assert.ok(p.x >= m.left && p.x <= m.right); assert.ok(p.box.x >= 0 && p.box.x + p.box.w <= m.w); }
  assert.equal(m.points[0].label.includes('Open its scorecard'), true);
});

test('scoreChart: one interview is drawn in the middle, many get thinned x labels', () => {
  const one = C.scoreChart([E('a', 1, 5)], 'overall');
  assert.equal(one.points.length, 1);
  const many = C.scoreChart(Array.from({length: 40}, (_, i) => E('s' + i, 1 + (i % 28), 5)), 'overall');
  assert.ok(many.xlabels.length <= 11 && many.xlabels.length >= 5);
  assert.equal(many.xlabels[many.xlabels.length - 1].x, many.points[39].x);
});

test('scoreStats: change since first, how far Strong is', () => {
  assert.equal(C.scoreStats([], 'overall'), null);
  const s = C.scoreStats([E('a', 1, 4.8), E('b', 5, 6.4)], 'overall');
  assert.equal(s.now, '6.4'); assert.equal(s.change, '▲ 1.6'); assert.equal(s.togo, '1.6 to go');
  const down = C.scoreStats([E('a', 1, 6), E('b', 5, 5)], 'overall');
  assert.equal(down.change, '▼ 1');
  assert.equal(C.scoreStats([E('a', 1, 8.5)], 'overall').togo, 'Strong');
  assert.equal(C.scoreStats([E('a', 1, 8.5)], 'overall').change, 'First interview');
});

test('interviewRows: newest first, with the change from the one before', () => {
  const rows = C.interviewRows([E('a', 1, 4.8), E('b', 5, 6.4, {round: 'hr', type: null})], 'overall');
  assert.deepEqual(rows.map(r => r.scorecard), ['b', 'a']);
  assert.equal(rows[0].delta, '▲ 1.6'); assert.equal(rows[0].dir, 'up'); assert.equal(rows[1].delta, '');
  assert.equal(rows[0].main, 'HR'); assert.equal(rows[0].sub, 'Resume · 30 min');
  const n = C.interviewRows([E('a', 1, 5, {type: 'notes', round: 'technical'})], 'overall')[0];
  assert.equal(n.main, 'From my notes'); assert.equal(n.sub, '30 min');
});

test('speakingFigures: voice-only figures are missing for typed interviews', () => {
  const typed = [{scorecard: 'a', at: at(1), english: 5, communication: 4, speaking: {}}, {scorecard: 'b', at: at(2), english: 6, communication: 6, speaking: {}}];
  const f = C.speakingFigures(typed);
  assert.equal(f.length, 5);
  assert.equal(f[0].chart, null); assert.match(f[0].text, /voice/);
  assert.equal(f[4].text, '4 → 6 out of 10'); assert.ok(f[4].chart);
  assert.equal(f[2].id, 'pauseIn'); assert.match(f[2].text, /voice/);
  const voice = C.speakingFigures([E('a', 1, 5), E('b', 9, 6)]);
  assert.match(voice[0].text, /→/); assert.match(voice[0].hint, /lower is better/); assert.ok(voice[0].chart.dots.length === 2);
  // ENG-07: the words that were not clear show only once an interview has the figure
  const clear = C.speakingFigures([{scorecard: 'a', at: at(1), speaking: {unclearWords: 7}}, {scorecard: 'b', at: at(2), speaking: {unclearWords: 3}}]);
  assert.equal(clear.length, 6);
  assert.deepEqual([clear[5].id, clear[5].text, clear[5].hint], ['unclear', '7 → 3 words', ' · lower is better']);
});

test('confidenceLevel and line: low, medium, high and the change', () => {
  assert.equal(C.confidenceLevel(null), '');
  assert.equal(C.confidenceLevel({}), '');
  assert.equal(C.confidenceLevel({fillersPerMin: 12, pauseBeforeSecs: 6, hedges: 9}), 'Low');
  assert.equal(C.confidenceLevel({fillersPerMin: 8, pauseBeforeSecs: 4, hedges: 5}), 'Medium');
  assert.equal(C.confidenceLevel({fillersPerMin: 3, pauseBeforeSecs: 2, hedges: 1}), 'High');
  const l = C.confidenceLine([{at: at(1), speaking: {fillersPerMin: 12, pauseBeforeSecs: 6, hedges: 9}}, {at: at(20), speaking: {fillersPerMin: 8, pauseBeforeSecs: 4, hedges: 5}}]);
  assert.equal(l.level, 'Medium'); assert.match(l.tail, /up from Low on 1 Dec/);
});

test('subjectsModel: ratings are 0–10, weakest first, untested last, trend and little data', () => {
  const topics = [
    {id: 't1', name: 'HashMap', subject: 'Java'}, {id: 't2', name: 'Streams', subject: 'Java'}, {id: 't3', name: 'Generics', subject: 'Java'},
    {id: 't4', name: 'Joins', subject: 'SQL'}, {id: 't5', name: 'Old', subject: 'SQL', mergedInto: 't4'}, {id: 't6', name: 'Indexes', subject: 'SQL'},
  ];
  const q = (topic, score) => ({n: 0, topic, score, kind: 'question'});
  const entries = [
    {at: at(1), questions: [q('t1', 2), q('t4', 4)]},
    {at: at(5), questions: [q('t1', 4), q('t2', 1), q('t4', 4)]},
  ];
  const s = J(C.subjectsModel({topics, entries}));
  assert.deepEqual(s.map(x => x.name), ['Java', 'SQL'], 'weakest subject first');
  const java = s[0];
  assert.equal(java.total, 3); assert.equal(java.tested, 2); assert.equal(java.label, '2 of 3 tested');
  assert.deepEqual(java.topics.map(t => t.name), ['Streams', 'HashMap', 'Generics'], 'tested weakest first, then not tested');
  assert.equal(java.topics[0].status, 'weak'); assert.equal(java.topics[0].rating, 2); assert.equal(java.topics[0].little, true);
  assert.equal(java.topics[1].trend, 'up'); assert.equal(java.topics[1].arrow, '▲');
  assert.equal(java.topics[2].status, 'none'); assert.equal(java.topics[2].rating, null); assert.equal(java.topics[2].label, 'Not tested');
  assert.equal(s[1].topics.some(t => t.name === 'Old'), false, 'merged topics are left out');
  assert.equal(s[1].topics[0].status, 'strong');
  assert.deepEqual(J(C.subjectsModel(null)), []);
});
