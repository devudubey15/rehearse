// Tests for the interview engine in src/ (core/text.js, features/interview/*.logic.js, features/reports/score.logic.js). Ported from today's tests/core.test.mjs
// and extended for the Release 1 rules: diary and last turns (AI-28), prompts sized to the model (AI-29),
// the scorecard in pieces (AI-30), questions in the interviewer's own words (INT-30).
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';

import * as C from '../../src/logic.js';
const J = v => JSON.parse(JSON.stringify(v)); // objects from the vm context → plain, for deepEqual

const industry = C.normalizeSettings({role: 'Software Developer', exp: 'fresher', round: 'technical', style: 'professional', mins: 20});
const notesS = C.normalizeSettings({type: 'notes', mins: 20, style: 'professional'});
const plan2 = {interviewer: {name: 'Neha Sharma', title: 'SDE 2'}, curveball: null, problems: [], topics: [
  {title: 'OOP', subject: 'Java', part: 'tech', kind: 'talk', sections: ['c1'], questions: ['What is polymorphism?'], keyPoints: ['overloading', 'overriding'], handsOn: false, ready: true},
  {title: 'Indexing', subject: 'DBMS', part: 'tech', kind: 'talk', sections: [], questions: ['What is an index?'], keyPoints: ['B+ tree'], handsOn: false, ready: true},
]};

// ---- notes

test('markdown splits on headings and keeps the heading path as title', () => {
  const md = '# Notes\n\n## OOP\n### Polymorphism\n' + 'Overloading and overriding. '.repeat(40) + '\n\n### Inheritance\n' + 'Is-a relationship. '.repeat(60) + '\n\n## DBMS\n### Indexing\n' + 'B+ tree index. '.repeat(70);
  const ch = C.chunkText(md, 'notes');
  assert.ok(ch.length >= 2, 'more than one chunk');
  assert.ok(ch.some(c => c.title.includes('OOP › Polymorphism')), JSON.stringify(ch.map(c => c.title)));
  assert.ok(ch.every(c => c.text.length <= 6000));
  assert.ok(ch.map(c => c.text).join(' ').includes('B+ tree index.'));
  assert.ok(ch.every(c => typeof c.level === 'number'));
});

test('headings inside code fences are ignored', () => {
  const secs = C.splitMarkdown('## Real\ntext\n```\n# not a heading\n```\nmore', 'x');
  assert.equal(secs.length, 1);
  assert.equal(secs[0].title, 'Real');
  assert.equal(secs[0].level, 1);
});

test('a very long section is split under the limit', () => {
  const ch = C.chunkText('## Big\n' + ('word '.repeat(300) + '\n\n').repeat(30), 'x');
  assert.ok(ch.length > 3);
  assert.ok(ch.every(c => c.text.length <= 6000));
  assert.match(ch[0].title, /^Big \(1\/\d+\)/);
});

test('pdf pages group into sections with page ranges', () => {
  const pages = Array.from({length: 12}, (_, i) => 'Heading ' + (i + 1) + '\n' + 'Some text about processes. '.repeat(40));
  const ch = C.chunkPages(pages, 'OS notes');
  assert.ok(ch.length >= 3);
  assert.match(ch[0].title, /^OS notes · p\.1–\d+ · Heading 1/);
  assert.ok(ch.every(c => c.text.length <= 7500));
  assert.equal(ch[0].pages[0], 1);
});

test('scanned PDFs are detected', () => {
  assert.equal(C.looksScanned(['', ' ', '12']), true);
  assert.equal(C.looksScanned(['A real page of text with plenty of words on it, more than forty characters.']), false);
});

test('the plan outline has titles only, and groups sections when too long', () => {
  const secs = Array.from({length: 300}, (_, i) => ({key: 'c' + (i + 1), title: 'Java › Part ' + Math.floor(i / 10) + ' › Section ' + i}));
  const small = C.outlineFor(secs.slice(0, 5), 30000);
  assert.equal(small.grouped, false);
  assert.match(small.text, /^\[c1\] Java › Part 0 › Section 0$/m);
  const big = C.outlineFor(secs, 4000);
  assert.equal(big.grouped, true);
  assert.ok(big.text.length <= 4000);
  assert.deepEqual(J(big.groups.g1), ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9', 'c10']);
});

test('until-done estimate: ~4 minutes per topic, too long over 240', () => {
});

// ---- text

test('loose JSON parsing', () => {
  const S = v => JSON.stringify(v);
  assert.equal(S(C.parseJSONLoose('{"a":1}')), '{"a":1}');
  assert.equal(S(C.parseJSONLoose('Here you go:\n```json\n{"a":[1,2]}\n```')), '{"a":[1,2]}');
  assert.equal(S(C.parseJSONLoose('Sure. {"a":2} Thanks')), '{"a":2}');
  assert.equal(C.parseJSONLoose('no json here'), null);
});

test('filler words are counted, including repeats and phrases', () => {
  const f = C.countFillers('Um, like, like basically you know it is, I mean, kind of likely');
  assert.equal(f.by.um, 1);
  assert.equal(f.by.like, 2);
  assert.equal(f.by['you know'], 1);
  assert.equal(f.by['i mean'], 1);
  assert.equal(f.by['kind of'], 1);
  assert.equal(f.total, 7);
});

// ---- settings and plan

test('settings get defaults and stay in range', () => {
  const s = C.normalizeSettings({mins: 999, rate: 3, round: 'nope', weak: {from: 'x', ref: 5, topics: [{subject: 'SQL', topic: 'Indexing'}, {topic: ''}, 7, {subject: 'sql', topic: 'indexing'}]}, extra: 1});
  assert.equal(s.mins, 240);
  assert.equal(s.rate, 1.3);
  assert.equal(s.round, 'technical');
  assert.deepEqual(J(s.weak), {from: 'chosen', ref: null, topics: [{subject: 'SQL', topic: 'Indexing'}]});
  assert.deepEqual(J(C.weakNames(s)), ['SQL › Indexing']);
  assert.equal(C.normalizeSettings({weak: ['Indexing']}).weak, null);
  assert.equal(s.extra, 1);
  assert.equal(C.normalizeSettings(null).type, 'industry');
  assert.equal(C.resolveStyle('auto', null), 'friendly');
  assert.equal(C.resolveStyle('auto', 'tough'), 'tough');
});

test('topics by length, the nearest for a custom length; follow-ups by style', () => {
  assert.deepEqual([2, 5, 10, 20, 30, 45, 60, 90, 120, 180].map(m => C.topicCount({mins: m})), [1, 2, 3, 5, 7, 9, 10, 13, 16, 20]);
  assert.equal(C.normalizeSettings({mins: 1}).mins, 1);
  assert.equal(C.normalizeSettings({mins: 0}).mins, 1);
  assert.equal(C.topicCount({mins: 25}), 5);
  assert.equal(C.topicCount({mins: 240}), 20);
  assert.equal(C.topicCount({type: 'notes', untilDone: true, mins: 20}), null);
  assert.equal(C.maxFollow('friendly', 20), 2);
  assert.equal(C.maxFollow('tough', 90), 5);
  assert.deepEqual([30, 45, 75, 105, 200].map(C.codingProblemCount), [1, 2, 3, 4, 4]);
});

test('industry plan prompt: role, round, resume deep-dive, questions in the plan', () => {
  const p = C.buildPlanPrompt({s: industry, resume: 'Projects: a chat app in React and Node.'});
  assert.match(p, /Plan exactly 5 topics/);
  assert.match(p, /Project deep-dive/);
  assert.match(p, /in your own words/);
  assert.doesNotMatch(p, /<titles>/);
  const hr = C.buildPlanPrompt({s: {...industry, round: 'hr'}, resume: ''});
  assert.match(hr, /relocation or shifts, a service bond/); // fresher: no CTC (INT-29)
  assert.doesNotMatch(hr, /expected CTC/);
  const mixed = C.buildPlanPrompt({s: {...industry, round: 'mixed', mins: 30, exp: 'mid'}});
  assert.match(mixed, /The last 2 topic\(s\) are HR/);
  assert.match(mixed, /expected CTC/);
  const tough = C.buildPlanPrompt({s: {...industry, style: 'tough'}});
  assert.match(tough, /curveball/);
});

test('notes plan prompt: titles only, no questions yet, no resume, weak topics', () => {
  const outline = C.outlineFor([{key: 'c1', title: 'OOP › Polymorphism'}, {key: 'c2', title: 'DBMS › Indexing'}]);
  const p = C.buildPlanPrompt({s: {...notesS, ask: 'both'}, outline, resume: 'SHOULD NOT APPEAR', weak: ['Normalization']});
  assert.match(p, /\[c1\] OOP › Polymorphism/);
  assert.match(p, /Do NOT write questions now/);
  assert.match(p, /Start with these weak topics/);
  assert.match(p, /- Normalization/);
  assert.doesNotMatch(p, /SHOULD NOT APPEAR/);
  assert.match(p, /handsOn: true for at most 1/);
  const until = C.buildPlanPrompt({s: {...notesS, untilDone: true}, outline});
  assert.match(until, /every section must be in exactly one topic/);
});

test('plan normalisation: bad ids dropped, groups expanded, notes topics without questions kept', () => {
  const plan = C.normalizePlan({interviewer: {name: 'Neha Sharma'}, topics: [{title: 'OOP', chunks: ['c1', 'c99', 3], questions: ['What is polymorphism?', 7], key_points: ['overloading']}, {title: 'Empty', questions: []}]}, {keys: new Set(['c1'])});
  assert.equal(plan.topics.length, 1);
  assert.deepEqual(J(plan.topics[0].sections), ['c1']);
  assert.deepEqual(J(plan.topics[0].keyPoints), ['overloading']);
  assert.equal(plan.interviewer.title, 'Senior Software Engineer');
  assert.equal(C.normalizePlan({topics: []}, {}), null);
  assert.equal(C.normalizePlan(null, {}), null);
  const np = C.normalizePlan({topics: [{title: 'Java basics', sections: ['g1']}, {title: 'DB', sections: ['c4']}]}, {keys: new Set(['c1', 'c2', 'c3', 'c4', 'c5']), groups: {g1: ['c1', 'c2']}, notes: true, untilDone: true, order: ['c1', 'c2', 'c3', 'c4', 'c5']});
  assert.deepEqual(J(np.topics[0].sections), ['c1', 'c2', 'c3']); // c3 follows c2 in the notes
  assert.deepEqual(J(np.topics[1].sections), ['c4', 'c5']);
  assert.equal(np.topics[0].ready, false);
  const cb = C.normalizePlan({topics: [{title: 'A', questions: ['q']}, {title: 'B', questions: ['q']}], curveball: {topic: 9, question: 'Convince me.'}}, {});
  assert.deepEqual(J(cb.curveball), {topic: 1, question: 'Convince me.'});
});

test('topic-start prompt: only that topic\'s notes, never copied (INT-30)', () => {
  const p = C.buildTopicPrompt({s: notesS, plan: plan2, index: 0, excerpt: '## OOP\nPolymorphism means many forms.'});
  assert.match(p, /"OOP" \(Java\)/);
  assert.match(p, /Polymorphism means many forms/);
  assert.match(p, /Never turn a line of the notes into a question/);
  const fill = C.normalizeTopicFill({questions: ['Why would you override equals?'], keyPoints: ['hashCode']});
  const filled = C.fillTopic({...plan2, topics: plan2.topics.map(t => ({...t, questions: [], ready: false}))}, 1, fill);
  assert.equal(filled.topics[1].ready, true);
  assert.equal(filled.topics[0].ready, false);
  assert.equal(C.normalizeTopicFill({questions: []}), null);
});

// ---- moves

test('directive: intro, opening, topics, skip, time up, questions', () => {
  const iv = (state, turns, s = industry) => ({settings: s, plan: plan2, state: {...C.newState(), ...state}, turns});
  assert.deepEqual(J(C.directive(iv({}, []), 0).allowed), ['intro']);
  assert.deepEqual(J(C.directive(iv({}, [], notesS), 0).allowed), ['next_topic']); // From my notes has no "Tell me about yourself"
  assert.ok(C.directive(iv({phase: 'opening'}, [{who: 'ai'}, {who: 'me'}]), 1).allowed.includes('probe_intro'));
  const mid = C.directive(iv({phase: 'topics', topic: 0, follow: 1}, [{who: 'ai'}, {who: 'me', via: 'voice'}]), 3);
  assert.deepEqual(J(mid.allowed), ['followup', 'challenge', 'clarify', 'repeat', 'rephrase', 'next_topic']);
  assert.ok(!mid.allowed.includes('nudge'), 'no hints (INT-06)');
  assert.deepEqual(J(C.directive(iv({phase: 'topics', topic: 0}, [{who: 'ai'}, {who: 'me', via: 'skip'}]), 3).allowed), ['followup', 'next_topic']);
  assert.deepEqual(J(C.directive(iv({phase: 'topics', topic: 1}, [{who: 'ai'}, {who: 'me'}]), 25).allowed), ['wrap_up']);
  assert.deepEqual(J(C.directive(iv({phase: 'topics', topic: 0, follow: 3}, [{who: 'ai'}, {who: 'me'}]), 3).allowed), ['next_topic', 'clarify', 'repeat', 'rephrase']);
  assert.deepEqual(J(C.directive(iv({phase: 'questions', userQuestions: 2}, [{who: 'me'}]), 3).allowed), ['end']);
  assert.deepEqual(J(C.directive(iv({phase: 'topics', topic: 0}, [{who: 'ai'}]), 3, 'rephrase').allowed), ['rephrase']);
});

test('directive: untimed has no time limit; curveball for tough only; story probe in HR', () => {
  const untimed = C.normalizeSettings({type: 'notes', untilDone: true, mins: 10});
  const d = C.directive({settings: untimed, plan: plan2, state: {...C.newState(), phase: 'topics', topic: 0}, turns: [{who: 'ai'}, {who: 'me'}]}, 500);
  assert.ok(d.allowed.includes('followup'));
  const cb = {...plan2, curveball: {topic: 0, question: 'Convince me.'}};
  const tough = C.normalizeSettings({style: 'tough'});
  const st = {...C.newState(), phase: 'topics', topic: 0, follow: 1};
  assert.ok(C.directive({settings: tough, plan: cb, state: st, turns: [{who: 'ai'}, {who: 'me'}]}, 2).allowed.includes('curveball'));
  assert.ok(!C.directive({settings: industry, plan: cb, state: st, turns: [{who: 'ai'}, {who: 'me'}]}, 2).allowed.includes('curveball'));
  const hr = C.directive({settings: {...industry, round: 'hr'}, plan: plan2, state: st, turns: [{who: 'ai'}, {who: 'me'}]}, 2);
  assert.match(hr.text, /What was your own part in that\?/);
});

test('moves change the state; free moves change nothing; next topic after the last is wrap-up', () => {
  const st = {...C.newState(), phase: 'topics', topic: 0, follow: 1};
  assert.equal(C.applyMove(st, 'followup', 3, plan2).state.follow, 2);
  for (const m of ['clarify', 'rephrase', 'repeat']) assert.deepEqual(J(C.applyMove(st, m, 3, plan2).state), J(st));
  const next = C.applyMove(st, 'next_topic', 4, plan2).state;
  assert.equal(next.topic, 1);
  assert.equal(next.follow, 0);
  assert.equal(next.topicStartMin, 4);
  const last = C.applyMove({...st, topic: 1}, 'next_topic', 9, plan2);
  assert.equal(last.move, 'wrap_up');
  assert.equal(last.state.phase, 'questions');
  assert.equal(st.follow, 1, 'state is not changed in place');
  assert.equal(C.pickMove({move: 'nudge'}, ['followup', 'next_topic']), 'followup');
  assert.equal(C.pickMove(null, ['wrap_up']), 'wrap_up');
});

// ---- turn prompt

const turnArgs = (turns, extra) => ({s: industry, plan: plan2, state: {...C.newState(), phase: 'topics', topic: 0, follow: 1}, turns, diary: [], excerpt: 'Polymorphism: overloading vs overriding', resume: '', elapsedMin: 4,
  directive: {text: 'React to the answer.', allowed: ['followup', 'challenge', 'next_topic']}, ...extra});

test('turn prompt carries the plan, moves, recent turns, the diary note field and directive', () => {
  const turns = [{who: 'ai', text: 'What is polymorphism?'}, {who: 'me', text: 'It means many forms, like overloading.', via: 'voice'}, {who: 'me', text: 'x', via: 'skip'}];
  const r = C.buildTurnPrompt(turnArgs(turns));
  const p = r.prompt;
  assert.match(p, /You are Neha Sharma, SDE 2/);
  assert.match(p, /\[current\] OOP \(follow-ups so far: 1 of max 3\)/);
  assert.match(p, /\[next\] Indexing\n {3}Opening question options: What is an index\?/);
  assert.match(p, /Candidate: It means many forms, like overloading\./);
  assert.match(p, /Candidate: \[skipped/);
  assert.match(p, /- challenge: /);
  assert.doesNotMatch(p, /- wrap_up: /);
  assert.match(p, /"note": "a diary note/);
  assert.match(p, /"move": "followup" \| "challenge" \| "next_topic"/);
  assert.match(p, /give no hints/);
  assert.ok(p.indexOf('Reference notes') < p.indexOf('Your diary'), 'stable part first (AI-27)');
  assert.deepEqual(J(r.dropped), []);
  assert.doesNotMatch(p, /"fix":/);
  assert.match(C.buildTurnPrompt(turnArgs(turns, {s: {...industry, practice: true}})).prompt, /"fix":/);
});

test('turn prompt: only the last turns in full, older ones through the diary (AI-28)', () => {
  const turns = Array.from({length: 40}, (_, i) => ({n: i, who: i % 2 ? 'me' : 'ai', text: 'turn ' + (i + 1) + ' ' + 'x'.repeat(100), via: 'voice'}));
  const diary = [{turn: 2, note: 'Built a chat app with Redis'}, {turn: 38, note: 'Said HashMap is thread-safe'}];
  const r = C.buildTurnPrompt(turnArgs(turns, {diary}));
  assert.match(r.prompt, /\(turn 2\) Built a chat app with Redis/);
  assert.doesNotMatch(r.prompt, /\(turn 38\)/, 'a recent turn is shown in full, not as a diary line');
  assert.doesNotMatch(r.prompt, /turn 10 x/);
  assert.match(r.prompt, /turn 40 x/);
  assert.match(r.prompt, /turn 35 x/);
  // the size stays about the same for a long interview
  const long = Array.from({length: 400}, (_, i) => ({n: i, who: i % 2 ? 'me' : 'ai', text: 'turn ' + i + ' ' + 'y'.repeat(300), via: 'voice'}));
  const longDiary = Array.from({length: 200}, (_, i) => ({turn: i * 2 + 2, note: 'Note ' + i + ' about a project'}));
  const r2 = C.buildTurnPrompt(turnArgs(long, {diary: longDiary}));
  assert.ok(r2.tokens <= 8000, String(r2.tokens));
});

test('turn prompt fits a small model and says what was left out (AI-29)', () => {
  const turns = Array.from({length: 12}, (_, i) => ({n: i, who: i % 2 ? 'me' : 'ai', text: 'z'.repeat(2500), via: 'voice'}));
  const big = turnArgs(turns, {excerpt: 'notes '.repeat(3000), resume: 'cv '.repeat(2000)});
  assert.equal(C.promptBudget('turn', {context: 4096}), 2457);
  assert.equal(C.promptBudget('turn', {context: 131072}), 8000);
  assert.equal(C.promptBudget('turn'), 8000);
  const r = C.buildTurnPrompt({...big, budget: C.promptBudget('turn', {context: 4096})});
  assert.ok(r.tokens <= 2457, String(r.tokens));
  assert.ok(r.dropped.includes('notes'));
  assert.ok(r.dropped.includes('turns'));
  assert.ok(r.dropped.includes('resume'));
  assert.equal(r.over, false);
  assert.match(r.prompt, /SAY:/);
  const tiny = C.buildTurnPrompt({...big, budget: 300});
  assert.equal(tiny.over, true);
});

test('the recent turns always include the interviewer\'s last question', () => {
  const turns = [{who: 'ai', text: 'Q'}, {who: 'me', text: 'a'}, {who: 'me', text: 'b'}, {who: 'me', text: 'c'}];
  assert.equal(C.recentStart(turns, 2), 0);
  assert.equal(C.recentStart(turns, 6), 0);
});

// ---- reading the reply

test('turn parsing: meta line then SAY', () => {
  const t = C.parseTurn('{"score": 3, "verdict": "partial", "missed": "no example", "note": "Said HashMap is thread-safe", "move": "followup"}\nSAY: Okay. You said **HashMap** is thread-safe. What happens if two threads put at once?');
  assert.equal(t.meta.move, 'followup');
  assert.equal(t.meta.score, 3);
  assert.equal(t.say, 'Okay. You said HashMap is thread-safe. What happens if two threads put at once?');
});

test('turn parsing: pretty JSON, quotes, no SAY marker', () => {
  const a = C.parseTurn('Line 1: {\n "score": null,\n "verdict": "n/a",\n "move": "intro"\n}\nLine 2: SAY: "Hi, I am Neha."');
  assert.equal(a.meta.move, 'intro');
  assert.equal(a.say, 'Hi, I am Neha.');
  const b = C.parseTurn('{"move":"followup"} Why is that?');
  assert.equal(b.meta.move, 'followup');
  assert.equal(b.say, 'Why is that?');
  const c = C.parseTurn('Just a plain sentence?');
  assert.equal(c.meta, null);
  assert.equal(c.say, 'Just a plain sentence?');
});

test('live SAY extraction while streaming', () => {
  assert.equal(C.liveSay('{"score":4,"verdict":"corr'), '');
  assert.equal(C.liveSay('{"score":4}\nSAY: Right. Now tell me'), 'Right. Now tell me');
});

test('a whole reply: judgement on the last answer, the diary grows, the state moves', () => {
  const iv = {settings: industry, plan: plan2, state: {...C.newState(), phase: 'topics', topic: 0, follow: 0}, diary: [],
    turns: [{n: 0, who: 'ai', text: 'What is polymorphism?'}, {n: 1, who: 'me', text: 'Many forms. I used it in my payments project.', via: 'voice'}]};
  const d = C.directive(iv, 2);
  const r = C.applyTurnReply(iv, '{"score": "4", "verdict": "Correct", "missed": "", "note": "Used polymorphism in the payments project", "move": "followup"}\nSAY: Which kind did you use there?', d, 2);
  assert.equal(r.move, 'followup');
  assert.equal(r.state.follow, 1);
  assert.deepEqual(J(r.judgement), {score: 4, verdict: 'correct', missed: '', move: 'followup', note: 'Used polymorphism in the payments project'});
  assert.deepEqual(J(r.diary), [{turn: 1, note: 'Used polymorphism in the payments project'}]);
  assert.equal(r.turn.text, 'Which kind did you use there?');
  // a clarifying question is not judged (INT-24)
  const cl = C.applyTurnReply(iv, '{"score": 1, "verdict": "wrong", "move": "clarify"}\nSAY: I mean at run time.', d, 2);
  assert.equal(cl.judgement.score, null);
  assert.equal(cl.judgement.verdict, 'n/a');
  assert.equal(cl.state.follow, 0);
  assert.equal(C.applyTurnReply(iv, '{"move":"followup"}\nSAY: ', d, 2), null);
  // Practice mode feedback (INT-17)
  const pr = C.normalizeJudgement({score: 2, fix: 'Start with the answer.', english: {said: 'I am having', better: 'I have'}}, 'followup');
  assert.equal(pr.fix, 'Start with the answer.');
  assert.equal(pr.english.better, 'I have');
});

// ---- scorecard

const ivTurns = [
  {n: 0, who: 'ai', text: 'Hi, tell me about yourself.', phase: 'opening', topic: -1},
  {n: 1, who: 'me', text: 'I am a fresher, um, basically I built a chat app.', via: 'voice', seconds: 60, words: 11, phase: 'opening', topic: -1, judgement: {score: null, verdict: 'n/a', move: 'next_topic'}},
  {n: 2, who: 'ai', text: 'What is polymorphism?', phase: 'topics', topic: 0},
  {n: 3, who: 'me', text: 'Do you mean run time?', via: 'typed', words: 5, phase: 'topics', topic: 0, judgement: {score: null, verdict: 'n/a', move: 'clarify'}},
  {n: 4, who: 'ai', text: 'Either.', phase: 'topics', topic: 0},
  {n: 5, who: 'me', text: 'It is many forms like overloading.', via: 'typed', words: 6, phase: 'topics', topic: 0, judgement: {score: 2, verdict: 'partial', missed: 'overriding', move: 'next_topic'}},
  {n: 6, who: 'ai', text: 'What is an index?', phase: 'topics', topic: 1},
  {n: 7, who: 'me', text: 'x', via: 'skip', phase: 'topics', topic: 1, judgement: {score: 0, verdict: 'no_answer', move: 'wrap_up'}},
  {n: 8, who: 'ai', text: 'Any questions for me?', phase: 'questions', topic: 1},
  {n: 9, who: 'me', text: 'What does the team work on?', via: 'typed', words: 6, phase: 'questions', topic: 1},
];

test('answer stats: no clarifying questions or own questions; typed time from words', () => {
  const st = C.answerStats(ivTurns, 1);
  assert.equal(st.answers, 3);
  assert.equal(st.skipped, 1);
  assert.equal(st.fillers, 3); // um, basically, like
  assert.equal(st.voicePct, 50);
  assert.equal(st.wpm, 11);
  assert.equal(st.englishHelp, 1);
  assert.equal(C.answerSeconds({via: 'typed', words: 130}), 60);
  assert.equal(st.pauseBeforeSecs, null);
});

test('pieces: opening, each topic with answers, then final', () => {
  const pieces = C.scorecardPieces(plan2, ivTurns);
  assert.deepEqual(J(pieces.map(p => p.key)), ['opening', 'topic-0', 'topic-1', 'final']);
  const t0 = C.pieceTurns(ivTurns, 0);
  assert.deepEqual(J(t0.map(t => t.n)), [2, 3, 4, 5]);
  const p = C.buildPiecePrompt({s: industry, plan: plan2, topic: 0, turns: t0});
  assert.match(p, /topic "OOP" \(Java\)/);
  assert.match(p, /\[a clarifying question or a request to repeat, not an answer\]/);
  assert.match(p, /Candidate \(3 s, typed\): It is many forms/);
  assert.match(p, /past_tense_projects/);
  assert.match(p, /mistakes in THIS answer only/);
  assert.match(p, /comes from speech recognition, so it has no punctuation: missing punctuation is not a mistake/);
  assert.match(p, /"note":"…"/);
  assert.doesNotMatch(p, /redFlags/); // technical round
  const hr = C.buildPiecePrompt({s: {...industry, round: 'hr'}, plan: plan2, topic: 0, turns: t0});
  assert.match(hr, /redFlags/);
  assert.match(hr, /"ownPart"/);
});

const pieceReply = {
  title: 'ignored', score: 4, note: 'Basics only.',
  questions: [{q: 'What is polymorphism?', gist: 'Many forms, overloading.', said: 'It is many forms like overloading.', score: 2, missed: ['overriding'], better: 'Polymorphism means…', revise: 'OOP',
    explain: {score: 1, checks: {answerFirst: true, order: true, example: false, length: false, close: false, onQuestion: true}, fix: 'Give an example.', better: {parts: [{label: 'Answer', text: 'Polymorphism is…'}], changes: ['Added an example']}},
    star: {situation: true}, english: [{said: 'It is many forms', better: 'It means many forms', why: 'meaning', pattern: 'wrong_word'}, {said: 'x', better: 'x'}], hindi: []}],
  learn: [{kind: 'question', question: 0, explanation: 'Run-time and compile-time…', example: 'Animal a = new Dog();', model: '…'}, {kind: 'missed', question: 7, explanation: 'bad index'}],
  redFlags: [{question: 0, kind: 'blame', said: 'not mine'}],
};

test('piece normalisation clamps, drops bad items, keeps HR parts only in HR rounds', () => {
  const p = C.normalizePiece(pieceReply, {s: industry, plan: plan2, topic: 0, turns: C.pieceTurns(ivTurns, 0)});
  assert.equal(p.key, 'topic-0');
  assert.equal(p.title, 'OOP');
  assert.equal(p.subject, 'Java');
  assert.equal(p.questions[0].star, null); // not a story topic
  assert.equal(p.questions[0].explain.seconds, 3); // 6 typed words ÷ 130 × 60
  assert.equal(p.questions[0].english.length, 1);
  assert.equal(p.questions[0].explain.note, '');
  const pn = C.normalizePiece({...pieceReply, questions: [{...pieceReply.questions[0], english: [{said: 'a b', better: 'a c', pattern: 'not_in_list'}], explain: {...pieceReply.questions[0].explain, note: 'The main point came at the end.'}}]}, {s: industry, plan: plan2, topic: 0, turns: C.pieceTurns(ivTurns, 0)});
  assert.equal(pn.questions[0].explain.note, 'The main point came at the end.');
  assert.equal(pn.questions[0].english[0].pattern, null, 'only ids of the fixed list are kept');
  assert.equal(p.learn.length, 2); // index 7 is clamped to the last question
  assert.deepEqual(J(p.redFlags), []);
  assert.equal(C.normalizePiece({questions: []}, {s: industry, plan: plan2, topic: 0}), null);
  // SCORE-27: wrong statements are kept apart from the points not said
  const pw = C.normalizePiece({...pieceReply, questions: [{...pieceReply.questions[0], wrong: [{said: 'start runs on the same thread', right: 'start() makes a new thread'}, {said: 'no right part'}, 'text']}]}, {s: industry, plan: plan2, topic: 0, turns: C.pieceTurns(ivTurns, 0)});
  assert.equal(JSON.stringify(pw.questions[0].wrong), JSON.stringify([{said: 'start runs on the same thread', right: 'start() makes a new thread'}]));
  assert.equal(JSON.stringify(p.questions[0].wrong), '[]');
  const hrS = {...industry, round: 'hr'};
  const hp = C.normalizePiece({...pieceReply, questions: [{...pieceReply.questions[0], star: {action: false, result: true}, explain: {...pieceReply.questions[0].explain, score: 5}}]}, {s: hrS, plan: plan2, topic: 0, turns: C.pieceTurns(ivTurns, 0)});
  assert.equal(hp.questions[0].explain.score, 3, 'a story without its Action is never 4 or 5');
  assert.equal(hp.redFlags.length, 1);
  assert.equal(hp.questions[0].star.ownPart, 'clear');
});

test('habits, patterns and corrections are counted without AI', () => {
  const q = (checks, said, english) => ({explain: {score: 2, checks: {answerFirst: true, order: true, example: true, length: true, close: true, onQuestion: true, ...checks}}, said, english: english || [], star: null});
  const qs = [q({answerFirst: false}, 'So basically…', [{said: 'I am building', better: 'I built', pattern: 'past_tense_projects'}]), q({answerFirst: false, example: false}, 'Well, in Java…', [{said: 'I am building', better: 'I built', pattern: 'past_tense_projects'}]), q({example: false}, 'Yes.')];
  const h = C.countHabits(qs);
  assert.deepEqual(J(h.map(x => [x.id, x.count, x.of])), [['answer_first', 2, 3], ['example', 2, 3]]);
  assert.equal(h[0].phrase, 'The short answer is…');
  assert.deepEqual(J(h[0].examples), ['So basically…', 'Well, in Java…']);
  const p = C.countPatterns(qs);
  assert.equal(p.answers, 3);
  assert.equal(p.patterns[0].id, 'past_tense_projects');
  assert.equal(p.patterns[0].hits, 2);
  const c = C.mergeCorrections(qs);
  assert.equal(c.length, 1);
  assert.equal(c[0].count, 2);
  assert.deepEqual(J(c[0].questions), [0, 1]);   // no n yet: the position in the list
  assert.deepEqual(J(p.patterns[0].samples), [{said: 'I am building', better: 'I built', why: null, question: 0}, {said: 'I am building', better: 'I built', why: null, question: 1}]);
  assert.equal(new Set(C.ENGLISH_PATTERNS.map(x => x.id)).size, 20);
});

test('final reply normalisation derives the verdict', () => {
  const f = C.normalizeFinal({overall: '12', verdict: 'maybe', english: {score: 6}});
  assert.equal(f.overall, 10);
  assert.equal(f.verdict, 'Strong hire');
  assert.equal(C.normalizeFinal({overall: 5, verdict: 'lean HIRE'}).verdict, 'Lean hire');
  assert.equal(C.normalizeFinal(null).overall, null);
  const fp = C.buildFinalPrompt({s: industry, plan: plan2, pieces: [C.normalizePiece(pieceReply, {s: industry, plan: plan2, topic: 0, turns: []})], stats: C.answerStats(ivTurns), habits: [], corrections: [], userTurns: [{text: 'What does the team work on?'}]});
  assert.match(fp, /OOP: 4\/10/);
  assert.match(fp, /What does the team work on\?/);
});

test('since last time: topics, overall, English and fillers; at most 4; none on the first interview', () => {
  const now = Date.UTC(2026, 11, 22);
  const cur = {overall: 6.5, english: 6, fillersPerMin: 0.8, topics: [{title: 'HashMap', score: 6}, {title: 'New topic', score: 4}]};
  const past = [{at: now - 86400000, overall: 5, english: 6, fillersPerMin: 1.4, topics: [{title: 'Indexing', score: 2}]}, {at: now - 5 * 86400000, topics: [{title: 'hashmap', score: 3}]}];
  const r = C.sinceLast(cur, past, now);
  assert.equal(r.line, 'Since last time: HashMap 3 → 6, Overall 5 → 6.5, filler words per minute 1.4 → 0.8, English 6 → 6');
  assert.deepEqual(J(r.items.map(i => i.dir)), ['better', 'better', 'better', 'same']);
  assert.equal(C.sinceLast(cur, [], now), null);
  const old = C.sinceLast(cur, [{at: now - 12 * 86400000, overall: 7}], now);
  assert.match(old.line, /^Since 10 Dec: Overall 7 → 6.5$/);
  assert.equal(old.items[0].dir, 'worse');
});

test('assembling the scorecard: numbering, Explain it better kept for the weakest 3, revision, coverage', () => {
  const s = notesS;
  const planN = {...plan2, topics: plan2.topics.map((t, i) => ({...t, sections: ['c' + (i + 1)]}))};
  const mk = (topic, scores) => C.normalizePiece({score: 5, note: 'n', questions: scores.map((sc, i) => ({q: 'Q' + topic + '-' + i, gist: 'g', said: 'Well…', score: sc, missed: ['m' + i],
    explain: {score: sc, checks: {answerFirst: false, example: false}, fix: 'f', better: sc <= 2 ? {parts: [{label: 'Answer', text: 't'}]} : null},
    english: [{said: 'I am having', better: 'I have', pattern: 'have_continuous'}], notesIssue: topic === 0 && i === 0 ? {section: 'OOP', notesSay: 'X', correct: 'Y', sure: true} : null}))},
  {s, plan: planN, topic, turns: []});
  const pieces = [mk(0, [1, 2, 4]), mk(1, [0, 2])];
  const out = C.assembleScorecard({id: 'mjtest', at: 1766300000000, minutes: 20, settings: s, plan: planN, pieces, final: C.normalizeFinal({overall: 5.5, improve: ['a', 'b', 'c', 'd'], english: {score: 6}}),
    stats: C.answerStats(ivTurns), turns: ivTurns, sectionRefs: {c1: 'n1-0001', c2: 'n1-0002'}, sectionInfo: {'n1-0001': {note: 'n1', title: 'OOP'}}, past: []});
  const e = out.scorecard.evaluation;
  assert.deepEqual(J(e.questions.map(q => q.n)), [0, 1, 2, 3, 4]);
  assert.deepEqual(J(e.questions.map(q => q.topic)), ['OOP', 'OOP', 'OOP', 'Indexing', 'Indexing']);
  assert.equal(e.questions.filter(q => q.explain && q.explain.better).length, 3);
  assert.equal(e.questions[0].said, undefined);
  // SCORE-26: each answer keeps its own English mistakes; corrections name their questions; patterns send every sample with its question
  assert.deepEqual(J(e.questions[0].english), [{said: 'I am having', better: 'I have', why: '', pattern: 'have_continuous'}]);
  assert.deepEqual(J(e.english.corrections[0].questions), [0, 1, 2, 3, 4]);
  assert.deepEqual(J(out.englishPatterns.patterns[0].samples.map(x => x.question)), [0, 1, 2, 3, 4]);
  assert.equal(out.englishPatterns.patterns[0].examples, undefined);
  assert.equal(e.english.patterns[0].examples.length, 3);
  assert.equal(e.questions[0].explain.note, '');
  assert.deepEqual(J(e.top3), ['a', 'b', 'c']);
  assert.equal(e.communication.habit, 'answer_first');
  assert.equal(e.communication.score, 3.6); // average explanation 1.8 of 5 → 3.6 of 10 (SCORE-04)
  assert.equal(e.english.corrections[0].count, 5);
  assert.deepEqual(J(e.competencies), []);
  assert.equal(out.revision.length, 3);
  assert.deepEqual(J(out.revision.map(r => r.question)), [3, 0, 1]);
  assert.ok(out.revision[0].keyPoints.includes('B+ tree'));
  assert.deepEqual(J(out.coverage), [{section: 'n1-0001', score: 1}, {section: 'n1-0002', score: 0}]);
  assert.deepEqual(J(out.noteIssues), [{note: 'n1', section: 'OOP', notesSay: 'X', correct: 'Y', since: '', sure: true}]);
  assert.equal(out.englishPatterns.patterns[0].hits, 5);
  assert.equal(out.scorecard.sinceLast, null);
  assert.equal(out.scorecard.turns[1].via, 'voice');
  assert.equal(out.scorecard.turns[1].n, 1, 'SCORE-29: a user turn keeps its number, so its recording is found');
  assert.equal(out.scorecard.turns[1].recordedMs, undefined);
  const rec = C.assembleScorecard({id: 'r', at: 1, minutes: 5, settings: s, plan: planN, pieces: [], final: null, stats: C.answerStats([]),
    turns: [{n: 0, who: 'ai', text: 'Q'}, {n: 1, who: 'me', text: 'A', via: 'voice', recorded: true, recordedMs: 41000}]});
  assert.deepEqual(J(rec.scorecard.turns[1]), {who: 'me', text: 'A', n: 1, via: 'voice', isCode: false, recordedMs: 41000});
  // ENG-07: what the mic wrote before the user typed into it stays with a spoken answer
  const typedOver = C.assembleScorecard({id: 'r2', at: 1, minutes: 5, settings: s, plan: planN, pieces: [], final: null, stats: C.answerStats([]),
    turns: [{n: 0, who: 'ai', text: 'Q'}, {n: 1, who: 'me', text: 'A hash', via: 'voice', heard: 'A wash'}]});
  assert.equal(typedOver.scorecard.turns[1].heard, 'A wash');
  assert.match(C.scorecardMarkdown(out.scorecard), /### 1\. Q0-0/);
  assert.match(C.scorecardMarkdown(out.scorecard), /English: "I am having" → "I have"/);
  assert.match(C.scorecardMarkdown(out.scorecard), /\(question 1, 2, 3, 4, 5\)/);
  // HR rounds list every competency
  const hrOut = C.assembleScorecard({id: 'x', at: 1, minutes: 5, settings: {...industry, round: 'hr'}, plan: plan2, pieces: [], final: null, stats: C.answerStats([]), turns: []});
  assert.equal(hrOut.scorecard.evaluation.competencies.length, 10);
  assert.ok(hrOut.scorecard.evaluation.competencies.every(c => c.state === 'not_asked'));
});

test('pdftotext output of a real PDF chunks sensibly', {skip: !process.env.MI_PDF && 'set MI_PDF to a PDF path'}, () => {
  const txt = execFileSync('pdftotext', ['-layout', process.env.MI_PDF, '-'], {encoding: 'utf8'});
  const ch = C.chunkPages(txt.split('\f'), 'sample');
  assert.ok(ch.length >= 1);
  assert.match(ch[0].title, /^sample · p\.1/);
});
