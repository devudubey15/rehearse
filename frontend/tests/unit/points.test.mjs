// From my notes until the whole text is covered: parts of the text (NOTE-23), their points (NOTE-24), the moves and
// what counts as covered (INT-38), the count on screen (INT-39), the break offers (INT-31).
import test from 'node:test';
import assert from 'node:assert/strict';

import * as C from '../../src/logic.js';
const J = v => JSON.parse(JSON.stringify(v));

const S = (o = {}) => C.normalizeSettings({type: 'notes', untilDone: true, style: 'professional', handsOn: false, ...o});
const sentence = (w, n) => 'S' + w + ' ' + 'word '.repeat(n - 2) + 'end.';
const para = (n, tag = 'x') => Array.from({length: Math.ceil(n / 20)}, (_, i) => sentence(tag + i, 20)).join(' ');
const count = t => (t.match(/\S+/g) || []).length;

/** Every part follows the one before it and nothing of the text is left out. */
function whole(text, parts) {
  let at = 0;
  for (const p of parts) { assert.equal(p.range[0], at); assert.ok(p.range[1] > at); assert.equal(p.words, count(text.slice(...p.range))); at = p.range[1]; }
  assert.equal(at, text.length);
}

// ---- cutting

test('a short section is one part; an empty one has none', () => {
  assert.deepEqual(J(C.splitParts('Just a few words.')), [{range: [0, 17], words: 4}]);
  assert.deepEqual(J(C.splitParts('  \n')), []);
  assert.equal(C.splitParts(para(500)).length, 1);
});

test('a long section is cut at paragraph ends into parts of about 300–500 words', () => {
  const text = Array.from({length: 16}, (_, i) => para(120, 'p' + i)).join('\n\n');
  const parts = C.splitParts(text);
  whole(text, parts);
  assert.ok(parts.length >= 4 && parts.length <= 7, String(parts.length));
  for (const p of parts.slice(0, -1)) assert.ok(p.words >= 300 && p.words <= 500, String(p.words));
  for (const p of parts) assert.match(text.slice(...p.range), /^Sp\d+x?0? /);   // starts with a paragraph
});

test('a file without headings or blank lines is cut at sentence ends; text without sentences between words', () => {
  const one = para(3200);
  const parts = C.splitParts(one);
  whole(one, parts);
  for (const p of parts) { assert.ok(p.words >= 150 && p.words <= 650, String(p.words)); assert.match(one.slice(...p.range).trim(), /end\.$/); }
  const flat = 'word '.repeat(1700), cut = C.splitParts(flat);
  whole(flat, cut);
  assert.ok(cut.every(p => p.words <= 650));
  const list = Array.from({length: 90}, (_, i) => '- item ' + i + ' has some more words in it').join('\n'), lp = C.splitParts(list);
  whole(list, lp);
  assert.ok(lp.length > 1 && lp.every(p => list.slice(...p.range).startsWith('- item')), 'a list is cut between its items');
});

test('a last piece under 150 words joins the part before it', () => {
  const text = [para(400, 'a'), para(100, 'b'), para(100, 'c')].join('\n\n');
  const parts = C.splitParts(text);
  whole(text, parts);
  assert.deepEqual(parts.map(p => p.words), [600]);
  assert.equal(C.splitParts([para(400, 'a'), para(100, 'b'), para(160, 'c')].join('\n\n')).length, 2);
});

test('code and tables stay whole, and a heading stays with its text', () => {
  const code = '```java\n' + Array.from({length: 60}, (_, i) => 'int a' + i + ' = ' + i + ';').join('\n\n') + '\n```';
  const table = Array.from({length: 50}, (_, i) => '| row ' + i + ' | b |').join('\n');
  const text = [para(280, 'a'), 'For example:', code, para(200, 'b'), '#### Next one', table, para(400, 'c')].join('\n\n');
  const parts = C.splitParts(text), pieces = parts.map(p => text.slice(...p.range));
  whole(text, parts);
  assert.ok(pieces.some(t => t.includes(code)), 'the code is in one part');
  assert.ok(pieces.some(t => t.includes(table)), 'the table is in one part');
  assert.ok(pieces.every(t => !/#### Next one\s*$/.test(t)), 'no part ends with a heading');
  const huge = '```\n' + Array.from({length: 400}, (_, i) => 'line ' + i + ' of the code').join('\n') + '\n```', hp = C.splitParts(huge);
  whole(huge, hp);
  assert.ok(hp.length > 1 && hp.every(p => huge[p.range[1] - 1] === '\n' || p.range[1] === huge.length), 'only a block too long for one part is cut, between lines');
});

test('random texts: always whole, in order, never far over the size', () => {
  let seed = 7;
  const rnd = n => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  for (let k = 0; k < 150; k++) {
    const text = Array.from({length: 1 + rnd(25)}, () => [() => para(5 + rnd(700)), () => '```\n' + 'x = 1;\n\n'.repeat(1 + rnd(90)) + '```', () => '### H' + rnd(9), () => '| a | b |\n'.repeat(1 + rnd(200)), () => '- item\n'.repeat(1 + rnd(400))][rnd(5)]()).join('\n'.repeat(1 + rnd(3)));
    const parts = C.splitParts(text);
    whole(text, parts);
    assert.ok(parts.every(p => p.words <= 1000), 'at most one whole block and a short start or end: ' + parts.map(p => p.words));
  }
});

// ---- the plan

const secs = [
  {key: 'c1', title: 'Collections › List', note: 'n1', text: para(200, 'l')},
  {key: 'c2', title: 'Collections › HashMap (1/2)', note: 'n1', text: para(800, 'h')},
  {key: 'c3', title: 'Collections › HashMap (2/2)', note: 'n1', text: para(300, 'i')},
  {key: 'c4', title: 'SQL › Joins', note: 'n2', text: para(100, 'j')},
];
const reply = {interviewer: {name: 'Neha Sharma', title: 'SDE 2'}, topics: [
  {title: 'HashMap', subject: 'Java', sections: ['c2', 'c3'], handsOn: true}, {title: 'List', subject: 'Java', sections: ['c1']}, {title: 'Joins', subject: 'DBMS', sections: ['c4'], kind: 'sql'}]};

test('the plan prompt has titles only and asks for no questions', () => {
  const p = C.buildPointsPlanPrompt({s: S({handsOn: true}), outline: C.outlineFor(secs)});
  assert.match(p, /\[c2\] Collections › HashMap/);
  assert.match(p, /write no questions/);
  assert.match(p, /handsOn: true for at most 1 important topic that suits/);
  assert.doesNotMatch(p, /Sl0 word/);
  assert.doesNotMatch(p, /curveball|"weak"/);
  const w = C.buildPointsPlanPrompt({s: S({ask: 'weak', style: 'tough', weak: {topics: [{subject: 'Java', topic: 'Threads'}]}}), outline: C.outlineFor(secs)});
  assert.match(w, /\[w1\] Java › Threads/);
  assert.match(w, /curveball/);
  assert.doesNotMatch(w, /"topics":/);
});

test('the parts are the whole text in the notes\' order, whatever the reply says', () => {
  const plan = C.normalizePointsPlan(reply, {s: S({handsOn: true}), sections: secs});
  assert.equal(plan.by, 'points');
  assert.deepEqual(J(plan.topics.map(t => [t.title, t.topic, t.sections[0], t.handsOn, t.kind])), [
    ['Collections › List', 'List', 'c1', false, 'talk'],
    ['Collections › HashMap (1/3)', 'HashMap', 'c2', false, 'talk'],
    ['Collections › HashMap (2/3)', 'HashMap', 'c2', false, 'talk'],
    ['Collections › HashMap (3/3)', 'HashMap', 'c3', true, 'talk'],   // the task comes in the last part of its topic
    ['SQL › Joins', 'Joins', 'c4', false, 'sql']]);
  assert.ok(plan.topics.every(t => t.points === null && t.words > 0));
  // A reply that names only some sections: the others are still there, named after their own titles.
  const poor = C.normalizePointsPlan({topics: [{title: 'List', subject: 'Java', sections: ['c1', 'c77']}]}, {s: S(), sections: secs});
  assert.equal(poor.topics.length, 5);
  assert.equal(poor.topics[1].topic, 'HashMap');
  assert.equal(poor.interviewer.name, 'Aditi Rao');
  assert.equal(C.normalizePointsPlan({topics: []}, {s: S(), sections: secs}), null);
  assert.equal(C.normalizePointsPlan(null, {s: S(), sections: secs}), null);
  // 300 sections: none is lost (no cap), also through group ids
  const many = Array.from({length: 300}, (_, i) => ({key: 'c' + (i + 1), title: 'A › B' + Math.floor(i / 10) + ' › S' + i, note: 'n', text: 'Some text here.'}));
  const o = C.outlineFor(many, 2000), big = C.normalizePointsPlan({topics: [{title: 'All', sections: Object.keys(o.groups)}]}, {s: S(), sections: many, groups: o.groups});
  assert.deepEqual(big.topics.map(t => t.sections[0]), many.map(x => x.key));
  assert.ok(big.topics.every(t => t.topic === 'All'));
});

test('weak topics: their sections first, not asked twice; one without notes is a part of its own (SETUP-16)', () => {
  const weak = {topics: [{subject: 'Java', topic: 'HashMap'}, {subject: 'OS', topic: 'Deadlock'}]};
  const r = {...reply, weak: [{id: 'w1', sections: ['c2', 'c3']}, {id: 'w2', sections: []}]};
  const only = C.normalizePointsPlan(r, {s: S({ask: 'weak', weak}), sections: secs});
  assert.deepEqual(J(only.topics.map(t => t.title)), ['Collections › HashMap (1/3)', 'Collections › HashMap (2/3)', 'Collections › HashMap (3/3)', 'OS › Deadlock']);
  assert.equal(only.topics[3].range, null);
  assert.deepEqual(J(only.topics[3].sections), []);
  const both = C.normalizePointsPlan(r, {s: S({ask: 'both', weak}), sections: secs});
  assert.deepEqual(J(both.topics.slice(3).map(t => t.title)), ['OS › Deadlock', 'Collections › List', 'SQL › Joins']);
  assert.equal(C.normalizePointsPlan(reply, {s: S({ask: 'weak', weak}), sections: secs}), null, 'no word on the weak topics: ask the next AI');
});

test('an SQL question only in the last part of its topic', () => {
  const plan = {by: 'points', topics: [{title: 'SQL › Joins (1/2)', topic: 'Joins', kind: 'talk'}, {title: 'SQL › Joins (2/2)', topic: 'Joins', kind: 'talk'}, {title: 'HashMap', topic: 'HashMap', kind: 'talk'}]};
  assert.deepEqual(C.sqlTopicIndexes(plan), [1]);
  assert.deepEqual(C.sqlTopicIndexes({topics: plan.topics}), [0, 1], 'a plan by topics is as before');
});

// ---- points

test('points: only the part\'s own text goes to the AI; the reply is cleaned; they never change', () => {
  const plan = C.normalizePointsPlan(reply, {s: S(), sections: secs}), byKey = Object.fromEntries(secs.map(x => [x.key, x]));
  const p = C.buildPointsPrompt({plan, index: 1, excerpt: C.partExcerpt(plan.topics[1], byKey)});
  assert.match(p, /The next part of the interview starts now: "Collections › HashMap \(1\/3\)"/);
  assert.match(p, /Sh0 word/);
  assert.doesNotMatch(p, /Si0 word|Sl0 word/);
  const [a, b] = [1, 2].map(i => C.partExcerpt(plan.topics[i], byKey).split('\n').slice(1).join('\n'));
  assert.equal(count(a) + count(b), 800, 'two parts of one section share no text');
  assert.ok(C.estimateTokens(p) < 1500);
  assert.match(C.buildPointsPrompt({plan, index: 0, excerpt: ''}), /No notes cover this part/);
  assert.deepEqual(J(C.normalizePoints({points: [' One  fact ', 'one fact', 7, '', {text: 'Two'}]})), [{id: 'p1', text: 'One fact'}, {id: 'p2', text: '7'}, {id: 'p3', text: 'Two'}]);
  assert.equal(C.normalizePoints({points: Array.from({length: 20}, (_, i) => 'f' + i)}).length, 8);
  assert.equal(C.normalizePoints({points: []}), null);
  assert.equal(C.normalizePoints(null), null);
  const filled = C.fillPoints(plan, 1, [{id: 'p1', text: 'A'}]);
  assert.equal(plan.topics[1].points, null);
  assert.equal(C.fillPoints(filled, 1, [{id: 'p1', text: 'B'}]).topics[1].points[0].text, 'A');
  assert.deepEqual(J(C.fillPoints(plan, 0, null).topics[0].points), [{id: 'p1', text: 'Collections › List'}]);
  assert.equal(C.pointsUnusable({code: 'all_failed', errors: [{code: 'rate_limited'}, {code: 'bad_format'}]}), true);
  assert.equal(C.pointsUnusable({code: 'all_failed', errors: [{code: 'rate_limited'}]}), false, 'at the limit: wait, do not give up the points');
  assert.deepEqual([0, 20, 430, 640].map(C.expectedPoints), [5, 3, 6, 8]);
});

// ---- moves

const pts = n => Array.from({length: n}, (_, i) => ({id: 'p' + (i + 1), text: 'fact ' + (i + 1)}));
const part = (o = {}) => ({title: 'A', subject: 'Java', topic: 'A', part: 'tech', kind: 'talk', handsOn: false, sections: ['c1'], range: [0, 9], words: 300, questions: [], keyPoints: [], points: pts(3), ...o});
const mk = (parts, state, last, s) => ({settings: s || S(), diary: [], plan: {by: 'points', interviewer: {name: 'Neha', title: 'SDE'}, curveball: null, topics: parts},
  state: {...C.newState(), ...C.pointsState(), phase: 'topics', topic: 0, point: 'p1', ...state},
  turns: [{n: 0, who: 'ai', text: 'Q'}, {n: 1, who: 'me', text: 'my answer', via: 'voice', ...last}]});
const say = o => JSON.stringify(o) + '\nSAY: Why is that?';
const go = (iv, o) => { const d = C.directive(iv, 5); return {d, ...C.applyTurnReply(iv, say(o), d, 5)}; };

test('the first turn asks the first point of the first part', () => {
  const iv = {...mk([part(), part({title: 'B', topic: 'B', points: null})], {phase: 'opening', topic: -1, point: null}), turns: []};
  const d = C.directive(iv, 0);
  assert.deepEqual(J(d.allowed), ['next_topic']);
  assert.deepEqual(C.partsToFill(iv.plan, iv.state, d.allowed), []);
  assert.deepEqual(C.partsToFill({topics: [part({points: null})]}, iv.state, d.allowed), [0]);
  const r = C.applyTurnReply(iv, say({score: null, move: 'next_topic'}), d, 0);
  assert.deepEqual([r.state.phase, r.state.topic, r.state.point, r.turn.point, r.judgement], ['topics', 0, 'p1', 'p1', null]);
});

test('next_topic only when no other point is open; no limit by time', () => {
  const parts = [part(), part({title: 'B', topic: 'B', points: null})];
  const d = C.directive(mk(parts, {}), 900);
  assert.deepEqual(J(d.allowed), ['followup', 'challenge', 'clarify', 'repeat', 'rephrase', 'next_point']);
  assert.match(d.text, /a question on p2/);
  const end = mk(parts, {point: 'p3', points: {0: {p1: {state: 'covered', turn: 1}, p2: {state: 'missed', turn: 1}}}});
  const de = C.directive(end, 5);
  assert.ok(de.allowed.includes('next_topic') && !de.allowed.includes('next_point'));
  assert.deepEqual(C.partsToFill(end.plan, end.state, de.allowed), [1], 'the next part gets its points only now');
  assert.ok(C.directive(mk([part({points: pts(1)})], {}), 5).allowed.includes('wrap_up'));
});

test('a good answer covers the points it names, also other ones; a weak one covers nothing', () => {
  const r = go(mk([part({points: pts(4)})]), {score: 4, verdict: 'correct', covers: ['p1', 'p3', 'p9'], move: 'next_point'});
  assert.deepEqual(J(r.state.points), {0: {p1: {state: 'covered', turn: 1}, p3: {state: 'covered', turn: 1}}});
  assert.deepEqual(J(r.judgement.covers), ['p1', 'p3']);
  assert.equal(r.state.point, 'p2');
  assert.equal(r.turn.point, 'p2');
  const low = go(mk([part()]), {score: 2, verdict: 'partial', covers: ['p1', 'p2'], move: 'followup'});
  assert.deepEqual(J(low.state.points), {0: {}});
  assert.deepEqual(J(low.judgement.covers), []);
  assert.equal(low.state.follow, 1);
  // the point the question is about is kept when it is open; no other point is lost by it
  const jump = go(mk([part()]), {score: 4, covers: ['p1'], point: 'p3', move: 'next_point'});
  assert.equal(jump.state.point, 'p3');
  assert.match(C.directive({...mk([part()]), state: jump.state}, 5).text, /a question on p2/);
});

test('skipped, not known, or 3 follow-ups used up: missed, and the interviewer goes on', () => {
  const sk = mk([part()], {}, {via: 'skip'});
  assert.deepEqual(J(C.directive(sk, 5).allowed), ['next_point']);
  const r = go(sk, {score: 4, covers: ['p1'], move: 'next_point'});
  assert.deepEqual(J(r.state.points[0]), {p1: {state: 'missed', turn: 1}}, 'a skip covers nothing, whatever the reply says');
  assert.equal(go(mk([part()]), {score: 0, verdict: 'no_answer', covers: [], move: 'next_point'}).state.points[0].p1.state, 'missed');
  for (const style of ['friendly', 'professional', 'tough']) {
    const iv = mk([part()], {follow: 3}, {}, S({style})), d = C.directive(iv, 5);
    assert.deepEqual(J(d.allowed), ['next_point', 'clarify', 'repeat', 'rephrase'], style);
    assert.equal(go(iv, {score: 3, covers: [], move: 'followup'}).state.point, 'p2', 'the app decides, not the reply');
    assert.equal(go(iv, {score: 3, covers: [], move: 'next_point'}).state.points[0].p1.state, 'missed');
    assert.equal(go(iv, {score: 3, covers: ['p1'], move: 'next_point'}).state.points[0].p1.state, 'covered');
  }
  assert.equal(go(mk([part()]), {score: 4, move: 'next_point'}).state.points[0].p1.state, 'covered', 'going on after a good answer means explained well');
});

test('a move that leaves the part too early becomes next_point', () => {
  const r = go(mk([part(), part({title: 'B'})]), {score: 5, covers: ['p1'], move: 'next_topic'});
  assert.deepEqual([r.move, r.state.topic, r.state.point], ['next_point', 0, 'p2']);
  assert.equal(r.judgement.move, 'next_point');
  // one answer finished all the open points: one more question, then the next part
  const all = go(mk([part(), part({title: 'B'})]), {score: 5, covers: ['p1', 'p2', 'p3'], move: 'next_point'});
  assert.deepEqual([all.move, all.state.topic, all.state.point], ['followup', 0, 'p1']);
  const d = C.directive({...mk([part(), part({title: 'B'})]), state: all.state}, 5);
  assert.equal(d.allowed[0], 'next_topic');
  assert.ok(!d.allowed.includes('followup'));
});

test('clarify, repeat and rephrase count for nothing', () => {
  const iv = mk([part()], {follow: 1});
  const r = go(iv, {score: 4, covers: ['p1'], move: 'clarify'});
  assert.equal(r.state.follow, 1);
  assert.deepEqual(J(r.state.points), {});
  assert.equal(r.judgement.score, null);
  assert.deepEqual(J(C.directive(iv, 5, 'rephrase').allowed), ['rephrase']);
});

test('a task comes when no other point is open, and has its own questions', () => {
  const parts = [part({handsOn: true, points: pts(2)}), part({title: 'B', topic: 'B'})];
  assert.ok(!C.directive(mk(parts), 5).allowed.includes('problem'));
  const iv = mk(parts, {point: 'p2', follow: 2, points: {0: {p1: {state: 'covered', turn: 1}}}});
  assert.ok(C.directive(iv, 5).allowed.includes('problem'));
  assert.ok(C.directive({...iv, state: {...iv.state, follow: 3}}, 5).allowed.includes('problem'), 'also when the follow-ups are used up');
  const r = go(iv, {score: 4, covers: ['p2'], move: 'problem'});
  assert.deepEqual([r.state.follow, r.state.point, r.turn.point], [0, null, undefined]);
  assert.deepEqual(J(r.state.problemTopics), [0]);
  assert.equal(r.state.points[0].p2.state, 'covered');
  const t = {...iv, state: r.state, hands: {task: {title: 'T'}, submitted: true}};
  const d = C.directive(t, 5);
  assert.ok(d.allowed.includes('followup') && d.allowed.includes('next_topic') && !d.allowed.includes('problem'));
  assert.match(d.text, /pressed Submit/);
  assert.equal(go({...t, state: {...r.state, follow: 3}}, {score: 3, move: 'followup'}).state.topic, 1);
});

test('after the last point: wrap-up, the user\'s questions, the end', () => {
  const iv = mk([part({points: pts(1)})]);
  const r = go(iv, {score: 4, covers: ['p1'], move: 'wrap_up'});
  assert.deepEqual([r.state.phase, r.state.point], ['questions', null]);
  const q = {...iv, state: r.state};
  assert.deepEqual(J(C.directive(q, 5).allowed), ['answer_question', 'end']);
  assert.equal(go(q, {score: null, move: 'end'}).state.phase, 'done');
});

// ---- the prompt

test('the turn prompt has this part\'s points and the next title, not the other parts; the stable part comes first', () => {
  const parts = Array.from({length: 200}, (_, i) => part({title: 'Part number ' + i, topic: 'T' + i, points: i < 6 ? pts(3).map(p => ({...p, text: 'fact ' + i + '-' + p.id})) : null}));
  const mkp = (state, turns) => { const iv = mk(parts, {topic: 4, ...state}); const d = C.directive(iv, 9);
    return C.buildTurnPrompt({s: iv.settings, plan: iv.plan, state: iv.state, turns: turns || iv.turns, diary: [], excerpt: '## x\nNotes text', elapsedMin: 9, directive: d}).prompt; };
  const p = mkp({});
  assert.match(p, /- p2: fact 4-p2/);
  assert.match(p, /The next part: "Part number 5"/);
  assert.doesNotMatch(p, /Part number (3|6|7|150)\b|fact 5-/);
  assert.match(p, /asking about p1 \(follow-ups so far: 0 of 3\); still open after it: p2, p3/);
  assert.match(p, /"covers": \[/);
  assert.match(p, /next_point: briefly acknowledge, then ask your first question on the next open point/);
  assert.match(p, /no time limit; part 5 of 200/);
  assert.ok(C.estimateTokens(p) < 3000);
  const later = mkp({point: 'p3', points: {4: {p1: {state: 'covered', turn: 1}, p2: {state: 'missed', turn: 1}}}});
  assert.match(later, /explained well: p1; not known: p2; still open after it: none/);
  assert.match(later, /only for the move next_topic\): fact 5-p1/);
  let same = 0;
  while (p[same] === later[same]) same++;
  assert.ok(same > p.indexOf('Your diary'), 'the same text up to the diary, for the prompt cache (AI-27)');
});

test('the prompt of an Industry interview says nothing about points', () => {
  const plan = {interviewer: {name: 'N', title: 'T'}, curveball: null, problems: [], topics: [{title: 'OOP', subject: 'Java', part: 'tech', kind: 'talk', sections: [], questions: ['Q?'], keyPoints: ['k']}]};
  const s = C.normalizeSettings({}), state = {...C.newState(), phase: 'topics', topic: 0}, turns = [{who: 'ai', text: 'Q'}, {who: 'me', text: 'A', via: 'voice'}];
  const d = C.directive({settings: s, plan, state, turns}, 3);
  assert.doesNotMatch(C.buildTurnPrompt({s, plan, state, turns, diary: [], elapsedMin: 3, directive: d}).prompt, /covers"|next_point|"point"/);
  const r = C.applyTurnReply({settings: s, plan, state, turns, diary: []}, say({score: 4, covers: ['p1'], move: 'followup'}), d, 3);
  assert.ok(!('covers' in r.judgement) && !('points' in r.state) && !('point' in r.turn));
});

// ---- a whole interview

/** Runs an interview to its end with an answer(iv, d, i) → the reply's JSON line; after(iv, before) sees every step. Returns {iv, asked: Set "part:point", turns}. */
function run(plan, answer, max = 4000, after = null) {
  const iv = {settings: S(), plan, state: {...C.newState(), ...C.pointsState()}, turns: [], diary: []}, asked = new Set();
  let listed = 0;
  for (let i = 0; i < max && iv.state.phase !== 'done'; i++) {
    let d = C.directive(iv, i);
    for (const k of C.partsToFill(iv.plan, iv.state, d.allowed)) { assert.equal(k, listed++, 'points are listed part by part, in order'); iv.plan = C.fillPoints(iv.plan, k, pts(3 + k % 4)); d = C.directive(iv, i); }
    const r = C.applyTurnReply(iv, say(answer(iv, d, i)), d, i);
    if (r.judgement) iv.turns[iv.turns.length - 1].judgement = r.judgement;
    const before = {state: iv.state, diary: iv.diary};
    Object.assign(iv, {state: r.state, diary: r.diary});
    iv.turns.push({n: iv.turns.length, ...r.turn});
    if (after) after(iv, before);
    if (r.turn.point) asked.add(r.state.topic + ':' + r.state.point);
    iv.turns.push({n: iv.turns.length, who: 'me', text: 'answer ' + i, via: 'voice', phase: r.state.phase, topic: r.state.topic});
  }
  return {iv, asked};
}
const longPlan = () => {
  const sections = Array.from({length: 7}, (_, i) => ({key: 'c' + (i + 1), title: 'Java › Topic ' + i, note: 'n', text: [para(260, 'a' + i), para(260, 'b' + i)].join('\n\n')}));   // 3,640 words
  return C.normalizePointsPlan({topics: [{title: 'Java', sections: ['c1']}]}, {s: S(), sections});
};
/** Every point of every part is finished, before the wrap-up. */
function allDone(iv) {
  assert.equal(iv.state.phase, 'done');
  iv.plan.topics.forEach((t, i) => assert.deepEqual(Object.keys(iv.state.points[i]).sort(), t.points.map(p => p.id), t.title));
  const p = C.pointsProgress(iv.plan, iv.state);
  assert.equal(p.done, p.total);
}

test('a 3,600-word note: every point is asked, in order, before the wrap-up', () => {
  const plan = longPlan();
  assert.equal(plan.topics.length, 14);
  const {iv, asked} = run(plan, (v, d, i) => ({score: 4, covers: [v.state.point], move: i % 3 ? d.allowed.find(m => ['next_point', 'next_topic', 'wrap_up', 'end'].includes(m)) : d.allowed[0]}));
  allDone(iv);
  assert.equal(asked.size, C.pointsProgress(iv.plan, iv.state).total);
  const order = iv.turns.filter(t => t.point).map(t => t.topic * 100 + Number(t.point.slice(1)));
  assert.deepEqual(order, order.slice().sort((a, b) => a - b), 'the notes\' order');
});

test('an AI that never goes on, only wants to end, answers nonsense or claims everything still ends with every point finished', () => {
  let k = 0;
  for (const answer of [
    () => ({score: 1, move: 'followup'}), () => ({score: 5, move: 'wrap_up'}), () => ({move: 'nonsense'}), () => ({score: 'x', covers: 7, move: null}),
    () => ({score: 5, covers: ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7'], move: 'next_topic'}),
    (iv, d) => ({score: k++ % 6, covers: ['p' + (k % 9)], point: 'p' + (k % 5), move: d.allowed[k % d.allowed.length] === 'clarify' ? 'followup' : d.allowed[k % d.allowed.length]}),
  ]) allDone(run(longPlan(), (iv, d) => iv.state.phase === 'questions' ? {move: 'end'} : answer(iv, d)).iv);
});

// ---- after a crash (INT-19)

test('a crash between saving a turn and saving the state loses no point, at any turn of an interview', () => {
  const plan = longPlan();
  plan.topics[3].handsOn = true;   // one part brings a task
  const seen = new Set();
  const same = s => J({phase: s.phase, topic: s.topic, point: s.point || null, follow: s.follow, tasks: s.problemTopics, points: Object.fromEntries(Object.entries(s.points).filter(x => Object.keys(x[1]).length))});
  const {iv} = run(plan, (v, d, i) => {
    const m = d.allowed.includes('problem') ? 'problem' : ['followup', 'clarify', 'next_point', 'next_topic', 'challenge', 'wrap_up'][i % 6];
    return {score: i % 6, covers: i % 4 ? [v.state.point] : ['p1', 'p3'], note: 'note ' + i, move: m};
  }, 4000, (now, before) => {
    assert.equal(C.catchUpPoints(now), null, 'nothing to do when both were saved');
    if (now.state.phase === 'done' || (before.state.phase === 'questions')) return;
    const kept = JSON.stringify(before), r = C.catchUpPoints({plan: now.plan, turns: now.turns, ...before}) || before;
    assert.equal(JSON.stringify(before), kept, 'the saved state itself is not changed');
    const move = now.turns[now.turns.length - 1].move;
    seen.add(move);
    // A next_point that found no open point was saved as a follow-up: that point is asked on, nothing else differs.
    const lost = Object.entries((now.state.points || {})[now.state.topic] || {}).filter(([id, x]) => move === 'followup' && x.state === 'missed' && !((r.state.points[now.state.topic] || {})[id]));
    const want = same(now.state);
    for (const [id] of lost) delete want.points[now.state.topic][id];
    if (want.points[now.state.topic] && !Object.keys(want.points[now.state.topic]).length) delete want.points[now.state.topic];
    assert.deepEqual(same(r.state), want, move);
    assert.deepEqual(J(r.diary), J(now.diary));
  });
  allDone(iv);
  for (const m of ['followup', 'challenge', 'clarify', 'next_point', 'next_topic', 'problem', 'wrap_up']) assert.ok(seen.has(m), m);
});

test('nothing to catch up on: before the first turn, and while the last answer waits for its reply', () => {
  const state = {...C.newState(), ...C.pointsState()}, plan = {by: 'points', topics: [part()]};
  assert.equal(C.catchUpPoints({plan, state, turns: [], diary: []}), null);
  const at = {...state, phase: 'topics', topic: 0, point: 'p1'};
  const q = {n: 0, who: 'ai', move: 'next_topic', phase: 'topics', topic: 0, point: 'p1'};
  // The judgement of the last answer was saved but not the next question: the AI is asked again, so it is not used yet.
  assert.equal(C.catchUpPoints({plan, state: at, diary: [], turns: [q, {n: 1, who: 'me', judgement: {score: 5, covers: ['p1'], note: 'x'}}]}), null);
  assert.deepEqual(J(C.catchUpPoints({plan, state, diary: [], turns: [q]}).state), J(at), 'the first question was saved, its state was not');
});

// ---- the count, breaks, the scorecard

test('progress counts missed points too, and parts not started by their length', () => {
  const plan = {by: 'points', topics: [part(), part({points: null, words: 430})]};
  assert.deepEqual(J(C.pointsProgress(plan, {points: {0: {p1: {state: 'covered'}, p2: {state: 'missed'}}}})), {done: 2, total: 9});
  assert.deepEqual(J(C.pointsProgress(plan, null)), {done: 0, total: 9});
});

test('a break is offered every 45 minutes from the last break or offer; other interviews as before', () => {
  const m = 60000, plan = {by: 'points', topics: []};
  const due = (min, from, offered) => C.breakDue({settings: S(), plan, state: {breakFromMs: from * m}, activeMs: min * m, offered});
  assert.deepEqual([due(44, 0), due(45, 0), due(89, 45, true), due(90, 45, true), due(95, 60, true), due(105, 60, true)], [false, true, false, true, false, true]);
  assert.equal(C.breakDue({settings: S(), plan, state: {}, activeMs: 46 * m}), true);
  const ind = (min, offered) => C.breakDue({settings: C.normalizeSettings({mins: 120}), plan: {topics: []}, state: {}, activeMs: min * m, offered});
  assert.deepEqual([ind(59, false), ind(60, false), ind(110, true)], [false, true, false]);
  assert.equal(C.breakDue({settings: C.normalizeSettings({mins: 30}), plan: {topics: []}, state: {}, activeMs: 29 * m}), false);
  assert.equal(C.breakDue({settings: S(), plan: null, state: {}, activeMs: 91 * m, offered: false}), true, 'an older untimed interview: once after 90 minutes');
});

test('the scorecard piece judges by the part\'s points', () => {
  assert.deepEqual(J(C.keyPointsOf(part())), ['fact 1', 'fact 2', 'fact 3']);
  assert.deepEqual(J(C.keyPointsOf({keyPoints: ['k']})), ['k']);
  const iv = mk([part()]);
  assert.match(C.buildPiecePrompt({s: iv.settings, plan: iv.plan, topic: 0, turns: iv.turns}), /Key points a strong answer covers: fact 1; fact 2; fact 3/);
});

// ---- the screens (INT-39, SETUP-14) and the scorecard by topic (SCORE-28)

test('the estimate from characters is close to the points of the parts really cut', () => {
  assert.equal(C.pointsOfChars(0), 0);
  assert.equal(C.pointsOfChars(60), 3);
  for (const n of [120, 480, 900, 3200]) {
    const text = Array.from({length: Math.ceil(n / 60)}, (_, i) => para(60, 'p' + i)).join('\n\n');
    const real = C.splitParts(text).reduce((a, p) => a + C.expectedPoints(p.words), 0), est = C.pointsOfChars(text.length);
    assert.ok(Math.abs(est - real) <= Math.max(2, real * 0.25), n + ' words: ' + est + ' for ' + real);
  }
});

test('the stage says "Covered N of M points" with the part, never a dot per part; End and the task bar say the same', () => {
  const plan = {by: 'points', topics: [part({title: 'HashMap (1/2)'}), part({title: 'HashMap (2/2)', points: null, words: 430})]};
  const st = {phase: 'topics', topic: 0, points: {0: {p1: {state: 'covered'}, p2: {state: 'missed'}}}};
  assert.deepEqual(J(C.stageOf(plan, st)), {label: 'Covered 2 of 9 points', topic: 'HashMap (1/2)', dots: [], index: 0});
  assert.equal(C.stageOf(plan, {phase: 'opening', topic: -1}).label, 'Covered 0 of 9 points');
  assert.equal(C.stageOf(plan, {...st, phase: 'questions'}).topic, 'Your questions');
  assert.match(C.endText(plan, st), /^You have covered 2 of 9 points, and 7 are left\. The scorecard uses/);
  assert.equal(C.placeText(plan, st, 1), 'Covered 2 of 9 points · HashMap (2/2)');
  assert.equal(C.placeText({topics: [{title: 'A'}, {title: 'Joins'}]}, {phase: 'topics', topic: 1}, 1), 'Topic 2 of 2: Joins');
});

const pieceOf = (topic, plan, score, qs) => ({key: 'topic-' + topic, topic, title: plan.topics[topic].title, subject: plan.topics[topic].subject, score, note: 'note ' + topic,
  questions: qs.map((x, i) => ({q: 'Q' + topic + i, gist: 'g', said: 's', score: x, missed: [], better: 'b', revise: '', wrong: [], star: null, curveball: false, notesIssue: null, english: [], hindi: [],
    explain: {score: 1, checks: {}, note: '', fix: '', better: {parts: [{label: 'Answer', text: 't'}], changes: []}}})),
  learn: [], redFlags: [], competencies: [], pressure: null});

test('parts of one topic are one line in the scorecard and one topic in Progress; parts not reached are not in it', () => {
  const name = (title, topic, key, points) => part({title, topic, subject: 'Java', sections: [key], points: points.map((text, i) => ({id: 'p' + (i + 1), text}))});
  const plan = {by: 'points', interviewer: {name: 'A', title: 'B'}, topics: [name('Map (1/2)', 'HashMap', 'c1', ['buckets']), name('Map (2/2)', 'HashMap', 'c1', ['resizing']), name('List', 'ArrayList', 'c2', ['growth']), name('Set', 'HashSet', 'c3', ['never'])]};
  const pieces = [pieceOf(0, plan, 8, [4]), pieceOf(1, plan, 4, [2, 1, 3]), pieceOf(2, plan, 6, [3])];
  const out = C.assembleScorecard({id: 'x', at: 1, minutes: 9, settings: S(), plan, pieces, final: null, stats: C.answerStats([]), turns: [], sectionRefs: {c1: 's1', c2: 's2', c3: 's3'}});
  const e = out.scorecard.evaluation;
  assert.deepEqual(J(e.topics), [{title: 'HashMap', subject: 'Java', score: 5, note: 'note 1'}, {title: 'ArrayList', subject: 'Java', score: 6, note: 'note 2'}]);
  assert.equal(e.overall, 5.5, 'without a final score: the average of the topics, not of the parts');
  assert.deepEqual(e.questions.map(q => q.topic), ['HashMap', 'HashMap', 'HashMap', 'HashMap', 'ArrayList']);
  assert.ok(e.questions.every(q => !('part' in q)));
  assert.equal(e.questions.filter(q => q.explain.better).length, 2, 'Explain it better: at most one per topic (SCORE-21)');
  assert.deepEqual(J(out.revision[0].keyPoints), ['resizing'], 'the key points of the question\'s own part');
  assert.deepEqual(J(out.coverage.map(c => c.section)), ['s1', 's2']);
});

test('building the scorecard: parts, the finished ones folded; the last call stays small', () => {
  const plan = {by: 'points', interviewer: {name: 'A'}, topics: Array.from({length: 14}, (_, i) => part({title: 'P' + i + ' (1/2)'}))};
  const turns = plan.topics.flatMap((t, i) => [{who: 'ai', phase: 'topics', topic: i, text: 'q'}, {who: 'me', phase: 'topics', topic: i, text: 'an answer', via: 'typed'}]);
  const p = C.reportPieces(plan, turns), done = n => Object.fromEntries(p.slice(0, n).map(x => [x.key, {score: 5}]));
  assert.deepEqual(J(C.reportSteps(p, done(9), 'topic-9').map(x => x.text)).slice(1), ['Parts 1 to 6 of 14', 'Part 7 of 14 · P6 (1/2)', 'Part 8 of 14 · P7 (1/2)', 'Part 9 of 14 · P8 (1/2)', 'Scoring part 10 of 14 · P9 (1/2)', 'Parts 11 to 14', 'Score, verdict, Top 3 and "Since last time"']);
  assert.equal(C.reportSteps(p, done(4), 'topic-4').filter(x => x.state === 'done').length, 5, 'four finished parts are all shown');
  const fin = n => C.buildFinalPrompt({s: S(), plan, pieces: Array.from({length: n}, (_, i) => { const x = pieceOf(i % 14, plan, 5, [2, 4, 4, 4]); x.questions.forEach(q => { q.q = 'why '.repeat(30); }); return x; }), stats: C.answerStats([]), habits: [], corrections: []});
  assert.ok(!fin(3).includes('(1/2)'));
  assert.equal(fin(3).split('   • ').length - 1, 12, 'a short one keeps every question');
  assert.equal(fin(60).split('   • ').length - 1, 60, 'a long one keeps the weak questions');
  assert.ok(fin(1000).length < 30000);
});
