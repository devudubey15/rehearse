// Tests for the scorecard screen's pure parts (features/reports/scorecard.logic.js): list rows, since chips, areas, revision picks, Recheck.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../../src/logic.js';
const J = v => JSON.parse(JSON.stringify(v));

const NOW = new Date(2026, 11, 22, 21, 0).getTime();
const q = (n, score, extra = {}) => Object.assign({n, q: 'Question ' + n, gist: 'g', score, missed: [], better: '', revise: 'Java › T' + n, subject: 'Java', topic: 'T' + n, kind: 'question', star: null, explain: {score: 3, checks: {}, seconds: 30, fix: 'f', better: null}}, extra);
const card = (over = {}) => Object.assign({
  id: 'abc', at: NOW - 40 * 60000, minutes: 22, settings: {type: 'industry', role: 'Java Developer', round: 'technical', exp: 'fresher'},
  interviewer: {name: 'Neha Sharma', title: 'Engineer'}, ai: [], turns: [],
  evaluation: {overall: 6.4, verdict: 'Lean hire', communication: {score: 7, habits: [{id: 'example', count: 2, of: 8}]}, english: {score: 5, patterns: [{}], corrections: [{said: 'a', better: 'b', count: 2}, {said: 'c', better: 'd'}]},
    questions: [q(0, 4), q(1, 3), q(2, 1), q(3, 2), q(4, 0)], competencies: [], redFlags: []},
}, over);

test('listRow: day label, kind and the Mistakes label on today only', () => {
  const r = C.listRow({id: 'a', at: NOW - 60000, minutes: 22, type: 'industry', role: 'Java Developer', round: 'technical', exp: 'fresher', verdict: 'Hire', overall: 7, fix: {done: 1, total: 2}}, NOW);
  assert.match(r.title, /^Today, \d{1,2}:\d\d [AP]M · Hire$/);
  assert.equal(r.score, '7');
  assert.equal(r.small, 'Java Developer · Technical · Fresher · 22 min');
  assert.equal(r.fix, 'Mistakes: 1 of 2 steps done');
  const old = C.listRow({id: 'b', at: NOW - 3 * 86400000, minutes: 20, type: 'notes', verdict: 'Lean hire', overall: 5.9}, NOW);
  assert.equal(old.fix, '');
  assert.equal(old.small, 'From my notes · 20 min');
  assert.match(old.title, /^\d+ Dec, \d{1,2}:\d\d [AP]M · Lean hire$/);
  assert.match(C.listRow({id: 'c', at: NOW - 86400000 + 1000, verdict: 'Hire', overall: 6}, NOW).title, /^Yesterday, .+ · Hire$/);
  assert.equal(C.fixLabel(null), 'Mistakes: not started');
  assert.equal(C.fixLabel({done: 2, total: 2}), 'Mistakes: both steps done ✓');
});

test('a summary without type but with a round is an industry interview (HR rounds)', () => {
  assert.equal(C.kindLine({type: null, role: 'Java Developer', round: 'hr', exp: 'junior'}), 'Java Developer · HR · 1–3 years');
});

test('sinceChips: marks from the saved items, plain chips from an old line', () => {
  const a = C.sinceChips({sinceLastItems: [{what: 'overall', label: 'Overall', from: 6, to: 7, dir: 'better'}, {what: 'fillers', label: 'filler words per minute', from: 1, to: 2, dir: 'worse'}]});
  assert.deepEqual(J(a.map(x => [x.mark, x.dir, x.text])), [['↑', 'better', 'Overall 6 → 7'], ['↓', 'worse', 'filler words per minute 1 → 2']]);
  const b = C.sinceChips({sinceLast: 'Since last time: HashMap 3 → 6, filler words 12 → 7'});
  assert.deepEqual(J(b.map(x => x.text)), ['HashMap 3 → 6', 'filler words 12 → 7']);
  assert.equal(b[0].mark, '');
  assert.deepEqual(J(C.sinceChips({})), []);
  assert.equal(C.sinceTitle({sinceLast: 'Since 12 Dec: Overall 6 → 7'}), 'Since 12 Dec');
  assert.equal(C.sinceTitle({}), 'Since last time');
});

test('areasOf: technical, explain and English; the weakest is marked; plural words', () => {
  const a = C.areasOf(card());
  assert.deepEqual(J(a.map(x => x.key)), ['qs', 'ex', 'eng']);
  assert.equal(a[0].name, 'Technical');
  assert.equal(a[0].score, 4);            // (4+3+1+2+0)/5 × 2
  assert.equal(a[0].note, '3 of 5 answers weak');
  assert.equal(a.find(x => x.weak).key, 'qs');
  assert.equal(a[2].note, '3 mistakes found');
  assert.equal(a[1].note, 'no problem repeated');
  assert.equal(C.areasOf(byQ()).find(x => x.key === 'ex').note, 'Answer first, then explain · 2 of 3');
});

test('areasOf: an HR round counts competencies and calls the first area Answers', () => {
  const sc = card({settings: {type: 'industry', round: 'hr', exp: 'fresher', role: 'Dev'}});
  sc.evaluation.competencies = [{id: 'teamwork', state: 'shown'}, {id: 'failure', state: 'weak'}, {id: 'conflict', state: 'not_asked'}];
  const a = C.areasOf(sc);
  assert.equal(a[0].name, 'Answers');
  const c = a.find(x => x.key === 'comp');
  assert.equal(c.score, 5);
  assert.equal(c.note, '1 shown · 1 weak');
});

test('revisionPicks: score 3 or below, recommended for 2 or below, inList from the items', () => {
  const sc = card();
  const picks = C.revisionPicks(sc, [{id: 'abc-q2', status: 'pending'}, {id: 'abc-q3', status: 'removed'}]);
  assert.deepEqual(J(picks.map(p => [p.n, p.recommended, p.inList])), [[1, false, false], [2, true, true], [3, true, false], [4, true, false]]);
  assert.equal(picks[0].topic, 'Java › T1');
  const body = C.revisionBody(sc, sc.evaluation.questions[1]);
  assert.deepEqual(J(body), {kind: 'question', question: 1, text: 'Question 1', keyPoints: [], subject: 'Java', topic: 'T1'});
  const story = C.revisionBody(sc, Object.assign(q(5, 1), {star: {action: false}}));
  assert.equal(story.story, true);
});

test('weakTopicsOf: distinct, weakest first, at most max, for Practise weak topics', () => {
  const sc = card();
  sc.evaluation.questions.push(q(5, 1, {topic: 'T2'}));
  const w = C.weakTopicsOf(sc, 3);
  assert.deepEqual(J(w), [{subject: 'Java', topic: 'T4'}, {subject: 'Java', topic: 'T2'}, {subject: 'Java', topic: 'T3'}]);
});

test('answerText finds the user turn that holds the first words, else the same position', () => {
  const sc = card({turns: [{who: 'ai', text: 'Q'}, {who: 'me', text: 'A one'}, {who: 'ai', text: 'Q2'}, {who: 'me', text: 'I think it uses buckets and a linked list.'}]});
  assert.equal(C.answerText(sc, q(0, 3, {said: 'I think it uses buckets'})), 'I think it uses buckets and a linked list.');
  assert.equal(C.answerText(sc, q(0, 3)), 'A one');
  assert.equal(C.answerText(card(), q(7, 3)), 'g');
});

test('Recheck prompt carries the question, the answer and the first score; the reply is a whole 0–5 score', () => {
  const p = C.buildRecheckPrompt({s: {type: 'industry', role: 'Dev', exp: 'fresher'}, q: q(0, 1, {missed: ['hashing']}), answer: 'It hashes the key.', excerpt: 'Notes text'});
  assert.match(p, /Question: Question 0/);
  assert.match(p, /<answer>\nIt hashes the key\.\n<\/answer>/);
  assert.match(p, /first score was 1 out of 5/);
  assert.match(p, /<notes>/);
  assert.deepEqual(J(C.normalizeRecheck({score: 3.6, reason: 'Good.'})), {score: 4, reason: 'Good.'});
  assert.equal(C.normalizeRecheck({score: 9}).score, 5);
  assert.equal(C.normalizeRecheck({reason: 'x'}), null);
  assert.equal(C.normalizeRecheck(null), null);
});

test('metaLine joins the date, what it was, the length and the interviewer', () => {
  const m = C.metaLine(card());
  assert.match(m, /Java Developer · Technical · Fresher · 22 min · with Neha Sharma, Engineer$/);
});

// ---- the scorecard follows the questions (SCORE-26)
const ck = (o = {}) => Object.assign({answerFirst: true, order: true, example: true, length: true, close: true, onQuestion: true}, o);
const byQ = () => card({evaluation: {
  overall: 6, verdict: 'Lean hire', communication: {score: 5, habits: []}, competencies: [], redFlags: [],
  questions: [
    q(0, 4, {q: 'Tell me about yourself.', explain: {score: 2, checks: ck({answerFirst: false, close: false}), note: 'The main point came at the end.', fix: 'f'},
      english: [{said: 'I am building a chat app', better: 'I built a chat app', why: 'It is finished.', pattern: 'past_tense_projects'}]}),
    q(1, 2, {q: 'What is an index, and why can too many indexes hurt?', explain: {score: 2, checks: ck({answerFirst: false}), fix: 'f'}, english: []}),
    q(2, 1, {q: 'Your last project', topic: 'Projects', explain: {score: 3, checks: ck({example: false}), fix: 'f'},
      english: [{said: 'I am building a chat app', better: 'I built a chat app', why: '', pattern: 'past_tense_projects'}, {said: 'I Redis used', better: 'I used Redis', why: '', pattern: 'word_order'}, {said: 'I done it', better: 'I did it', why: '', pattern: ''}]}),
    q(3, 3, {explain: null}),
  ],
  english: {score: 5.5, hindi: [],
    corrections: [{said: 'I am building a chat app', better: 'I built a chat app', why: 'It is finished.', pattern: 'past_tense_projects', count: 2, questions: [0, 2]},
      {said: 'I Redis used', better: 'I used Redis', why: '', pattern: 'word_order', count: 1, questions: [2]}, {said: 'I done it', better: 'I did it', why: '', pattern: null, count: 1, questions: [2]},
      {said: 'I am basically', better: 'I am', why: '', pattern: 'filler_basically', count: 1, questions: [1]}],
    patterns: [{name: 'Past tense for projects', id: 'past_tense_projects', count: 2, examples: [], tip: ''}]},
}});

test('explainGroups: the same problem named by its questions, most answers first', () => {
  const g = C.explainGroups(byQ());
  assert.deepEqual(J(g.map(x => [x.id, x.qs.map(q => q.n)])), [['answer_first', [0, 1]], ['example', [2]], ['summary', [0]]]);
  assert.equal(g[0].text, 'In Q1 “Tell me about yourself.” and Q2 “What is an index, and why can too many…”, the main point came late.');
  assert.equal(g[0].phrase, 'The short answer is…');
  assert.equal(C.explainLine(byQ()), '5 / 10 · The main point came late in 2 answers');
  assert.equal(C.questionsLine(byQ()), '2 of 4 answers weak · Projects, T1');
  assert.equal(C.questionNames([1, 2, 3, 4].map(n => ({n, q: 'x'}))), '4 answers (Q2, Q3, Q4, Q5)');
});

test('englishView: Your patterns, New this time with its samples, other corrections, hidden left out', () => {
  const pats = [{id: 'past_tense_projects', status: 'active', level: 'pattern', sampleCount: 7}, {id: 'word_order', status: 'active', level: 'new', sampleCount: 2},
    {id: 'filler_basically', status: 'hidden', level: 'pattern', sampleCount: 9}];
  const v = C.englishView(byQ(), pats);
  assert.deepEqual(J(v.yours.map(g => [g.id, g.count, g.qs.map(q => q.n)])), [['past_tense_projects', 2, [0, 2]]]);
  assert.deepEqual(J(v.fresh.map(g => [g.id, g.sampleCount])), [['word_order', 2]]);
  assert.equal(C.samplesText(v.fresh[0]), '2 of 5 samples');
  assert.equal(v.others.length, 1);
  assert.equal(v.others[0].qs[0].n, 2);
  assert.equal(v.count, 5);
  assert.equal(v.old, false);
  assert.equal(v.yours[0].text, 'In Q1 “Tell me about yourself.” and Q3 “Your last project”.');
  assert.equal(C.englishLine(byQ(), v), '5.5 / 10 · Past tense for projects in 2 answers');
  // patterns not readable: everything is new, counted in this interview
  const n = C.englishView(byQ(), null);
  assert.equal(n.yours.length, 0);
  assert.equal(C.samplesText(n.fresh[0]), '2 times in this interview');
  assert.deepEqual(J(C.answerEnglish(byQ().evaluation.questions[1])), []);
  assert.equal(C.answerEnglish(q(0, 1)), null);
});

test('englishView: a scorecard saved before 2026-12-23 still reads (no questions, patterns by name)', () => {
  const old = card({evaluation: {overall: 5, verdict: 'Lean hire', questions: [q(0, 2)], communication: {}, english: {score: 4,
    corrections: [{said: 'I am having 2 projects', better: 'I have 2 projects', why: 'w', kind: 'grammar', count: 2}],
    patterns: [{name: 'Past tense for projects', count: 3, examples: [{said: 'I am building a chat app', better: 'I built a chat app'}], tip: 't'}]}}});
  const v = C.englishView(old, [{id: 'past_tense_projects', status: 'active', level: 'new', sampleCount: 4}]);
  assert.equal(v.old, true);
  assert.deepEqual(J(v.fresh.map(g => [g.id, g.count, g.samples.length, g.text])), [['past_tense_projects', 3, 1, '']]);
  assert.equal(v.others[0].qs.length, 0);
  assert.equal(C.samplesText(v.fresh[0]), '4 of 5 samples');
  assert.equal(C.explainGroups(old).length, 0);
});

test('SCORE-29: a spoken answer with a saved recording gets Play and its length; others get none', () => {
  const sc = {turns: [
    {who: 'ai', text: 'Tell me about HashMap.'},
    {who: 'me', n: 1, text: 'A HashMap stores keys and values.', via: 'voice', recordedMs: 42400},
    {who: 'ai', text: 'And a TreeMap?'},
    {who: 'me', n: 3, text: 'It keeps the keys sorted.', via: 'typed'},
    {who: 'me', n: 5, text: 'Spoken, but its file was not saved.', via: 'voice', recordedMs: 3000},
    {who: 'me', text: 'An old scorecard: no turn number.', via: 'voice'},
  ]};
  const recs = new Set([1, 3, 9]);
  assert.deepEqual(C.answerRecording(sc, {n: 0, said: 'stores keys'}, recs), {n: 1, len: '0:42'});
  assert.equal(C.answerRecording(sc, {n: 1}, recs), null, 'typed');
  assert.equal(C.answerRecording(sc, {n: 2}, recs), null, 'no file');
  assert.equal(C.answerRecording(sc, {n: 3}, recs), null, 'no turn number');
  assert.equal(C.answerRecording(sc, {n: 0}, null), null);
  assert.deepEqual(C.answerRecording({turns: [{who: 'me', n: 0, via: 'voice', text: 'x'}]}, {n: 0}, new Set([0])), {n: 0, len: ''});
  assert.equal(C.answerText(sc, {n: 0, said: 'stores keys'}), 'A HashMap stores keys and values.');
  assert.equal(C.answerTurn(sc, {n: 9}), null);
});

test('SCORE-29: saving recordings is on by default and can be turned off', () => {
  assert.equal(C.normalizeSettings({}).saveRecordings, true);
  assert.equal(C.normalizeSettings({saveRecordings: false}).saveRecordings, false);
  assert.equal(C.normalizeSettings({saveRecordings: 'no'}).saveRecordings, true);
});
