// Tests for My answers and My stories (core/88-answers.js): the lists, the competency grid, the prompts and replies.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {buildCore} from '../build.mjs';

const ctx = {};
vm.createContext(ctx);
vm.runInContext(buildCore(), ctx);
const C = ctx.RehearseCore;
const J = v => JSON.parse(JSON.stringify(v));
const NOW = Date.parse('2026-12-22T12:00:00');

test('resumeProjects: headings under a Projects heading', () => {
  const secs = [{title: 'Skills', level: 1}, {title: 'Projects', level: 1}, {title: 'Chat app | React, Node', level: 2}, {title: 'Payment APIs', level: 2}, {title: 'Education', level: 1}, {title: 'B.Tech', level: 2}];
  assert.deepEqual(J(C.resumeProjects(secs)), ['Chat app', 'Payment APIs']);
  assert.deepEqual(J(C.resumeProjects([{title: 'Skills', level: 1}])), []);
});

test('answerItems: fixed questions, resume projects, saved extras; status and meta', () => {
  const saved = [
    {id: 'a1', kind: 'intro', question: 'Tell me about yourself', draft: 'x', answer: 'I am a developer. '.repeat(10), keyPoints: ['a'], practice: [{n: 0}, {n: 1}]},
    {id: 'a2', kind: 'project', project: 'chat app', question: 'Tell me about the chat app', draft: 'words', answer: '', keyPoints: []},
    {id: 'a3', kind: 'weaknesses', question: 'What is your biggest weakness?', draft: '', answer: 'x', keyPoints: []},
  ];
  const it = J(C.answerItems({saved, projects: ['Chat App', 'Payment APIs'], company: ''}));
  assert.deepEqual(it.map(i => i.key), ['intro', 'project:chat app', 'project:payment apis', 'why_change', 'strengths', 'salary', 'why_company', 'id:a3']);
  assert.equal(it[0].status, 'Ready');
  assert.match(it[0].meta, /practised 2×/);
  assert.equal(it[1].status, 'Draft');
  assert.equal(it[1].rec.id, 'a2');
  assert.equal(it[2].status, 'Not started');
  assert.equal(it[2].rec, null);
  assert.equal(it[6].meta, 'Add the company name first');
  assert.equal(C.readyLine(it), '2 of 8 ready');
});

test('storyItems: 8 kinds, Ready needs Action and Result', () => {
  const full = {id: 's1', kind: 'story', storyKind: 'deadline', question: 'q', answer: 'a b c', parts: {situation: 's', task: 't', action: 'a', result: 'r', learning: 'l'}, competencies: ['pressure']};
  const thin = {id: 's2', kind: 'story', storyKind: 'failure', question: 'q', answer: 'a b', parts: {situation: 's', task: null, action: 'a', result: null, learning: 'l'}};
  const odd = {id: 's3', kind: 'story', storyKind: 'other', question: 'My own', answer: '', draft: 'x', parts: null};
  const it = J(C.storyItems([full, thin, odd, {id: 'a9', kind: 'intro'}]));
  assert.equal(it.length, 9);
  assert.equal(it[0].status, 'Ready');
  assert.equal(it[1].status, 'Draft');
  assert.equal(it[2].status, 'Not started');
  assert.equal(it[8].status, 'Draft');
  assert.equal(C.storyReadyLine(it), '1 of 9 ready');
});

test('competencyRows: story state and how interviews went', () => {
  const stories = J(C.storyItems([
    {id: 's1', kind: 'story', storyKind: 'deadline', question: 'q', answer: 'a', parts: {action: 'a', result: 'r'}, competencies: ['pressure', 'ownership']},
    {id: 's2', kind: 'story', storyKind: 'failure', question: 'q', answer: 'a', parts: {action: 'a', result: null}, competencies: ['failure']},
  ]));
  const entries = [{at: NOW - 86400000, competencies: [{id: 'pressure', state: 'shown'}, {id: 'failure', state: 'weak'}]}, {at: NOW, competencies: [{id: 'pressure', state: 'weak'}]}];
  const rows = J(C.competencyRows(stories, entries, NOW));
  assert.equal(rows.length, 10);
  const by = id => rows.find(r => r.id === id);
  assert.equal(by('pressure').story, 'ready');
  assert.equal(by('pressure').line, 'Shown 1×, weak 1× · last Today');
  assert.equal(by('failure').storyText, 'Draft only');
  assert.equal(by('leadership').storyText, 'No story yet');
  assert.equal(by('leadership').line, 'Not asked yet');
});

test('tryRows: newest first, missed key points and story parts', () => {
  const rec = {kind: 'story', keyPoints: ['a', 'b', 'c'], practice: [{n: 0, at: NOW - 2 * 86400000, seconds: 125, keyPointsHit: [0], fillers: 5, partsHit: ['situation']}, {n: 1, at: NOW, seconds: 40, keyPointsHit: [0, 2, 9], fillers: 1, partsHit: ['situation', 'action']}]};
  const r = J(C.tryRows(rec, NOW));
  assert.equal(r[0].n, 2);
  assert.equal(r[0].when, 'Today');
  assert.equal(r[0].time, '40 s');
  assert.equal(r[0].hit, 2);
  assert.deepEqual(r[0].missed, ['b']);
  assert.deepEqual(r[0].missedParts, ['task', 'result', 'learning']);
  assert.equal(r[1].time, '2 min 05 s');
});

test('buildAnswerPrompt and normalizeAnswer', () => {
  const p = C.buildAnswerPrompt({item: {kind: 'intro', question: 'Tell me about yourself'}, draft: 'Main Java developer hoon', exp: '2 years', company: '', resume: 'Skills: Java'});
  assert.match(p, /Main Java developer hoon/);
  assert.match(p, /Never invent/);
  assert.match(p, /<resume>/);
  assert.doesNotMatch(p, /Company:/);
  assert.deepEqual(J(C.normalizeAnswer({answer: ' I am. ', keyPoints: ['a', '', 'b']})), {answer: 'I am.', keyPoints: ['a', 'b']});
  assert.equal(C.normalizeAnswer({answer: ''}), null);
  assert.equal(C.normalizeAnswer(null), null);
});

test('buildStoryPrompt and normalizeStory: questions first, then the story', () => {
  const item = C.storyItems([])[0];
  const first = C.buildStoryPrompt({item, draft: 'demo ka din', followUps: [], allowQuestions: true});
  assert.match(first, /at most 3 short/);
  const second = C.buildStoryPrompt({item, draft: 'demo', followUps: [{q: 'What did you do?', a: 'fix kiya'}], allowQuestions: false});
  assert.match(second, /Do not ask more questions/);
  assert.match(second, /fix kiya/);
  assert.deepEqual(J(C.normalizeStory({questions: ['a?', 'b?', 'c?', 'd?']}, true)), {questions: ['a?', 'b?', 'c?']});
  assert.equal(C.normalizeStory({questions: ['a?']}, false), null);
  const st = J(C.normalizeStory({parts: {situation: 'S.', task: '', action: 'A.', result: 'R 30 to 0.', learning: null}, keyPoints: ['k'], competencies: ['pressure', 'nope']}, false));
  assert.equal(st.parts.task, null);
  assert.equal(st.answer, 'S. A. R 30 to 0.');
  assert.deepEqual(st.competencies, ['pressure']);
});

test('buildTryPrompt, normalizeTry and tryBody', () => {
  const rec = {kind: 'story', question: 'q', keyPoints: ['a', 'b']};
  assert.match(C.buildTryPrompt({rec, said: 'I did it', via: 'voice'}), /partsHit/);
  assert.doesNotMatch(C.buildTryPrompt({rec: {kind: 'intro', keyPoints: ['a']}, said: 'x'}), /partsHit/);
  const ck = J(C.normalizeTry({keyPointsHit: [1, 1, 5, 'x', 0], partsHit: ['Action', 'zzz']}, 2, true));
  assert.deepEqual(ck, {keyPointsHit: [0, 1], partsHit: ['action']});
  assert.equal(C.normalizeTry({}, 2, false), null);
  const b = J(C.tryBody(61.4, 'um I basically did it', ck, true));
  assert.equal(b.seconds, 61);
  assert.equal(b.fillers, 2);
  assert.deepEqual(b.partsHit, ['action']);
  assert.equal('partsHit' in J(C.tryBody(5, 'x', ck, false)), false);
});

test('competencyShort: short tag names, capitalised', () => {
  assert.equal(C.competencyShort('pressure'), 'Pressure');
  assert.equal(C.competencyShort('stakeholders'), 'Stakeholders');
  assert.equal(C.competencyShort('conflict'), 'Conflict');
  assert.equal(C.competencyShort('unknown_id'), 'Unknown_id');
});
