// Tests for the SQL round (core/94-sql.js): which topics get a problem, picking, run requests, run summaries, the
// table diff, the interviewer's prompt and directive, the scorecard entry.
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
  {id: 'a', kind: 'sql', difficulty: 'hard', topics: ['window'], exp: ['3-6']},
  {id: 'b', kind: 'sql', difficulty: 'easy', topics: ['joins'], exp: ['fresher', '1-3']},
  {id: 'c', kind: 'sql', difficulty: 'medium', topics: ['group'], exp: ['fresher', '1-3']},
  {id: 'd', kind: 'coding', difficulty: 'easy', topics: ['arrays'], exp: ['fresher']},
];
const full = {id: 'q', title: 'Second highest', difficulty: 'easy', statement: 'Return it.', outputFormat: 'One row.', schema: 'CREATE TABLE employee (id INT, salary INT);', ordered: false, check: null,
  tables: [{name: 'employee', columns: [{name: 'id', type: 'INT', key: 'primary'}, {name: 'salary', type: 'INT'}], rows: [[1, 10]]}],
  datasets: [{id: 'sample', hidden: false, covers: ['duplicates'], sql: 'INSERT INTO employee VALUES (1, 10);'}, {id: 'tie', hidden: true, covers: ['ties'], sql: 'INSERT INTO employee VALUES (1, 5);'}, {id: 'empty', hidden: true, covers: ['empty'], sql: ''}],
  reference: {query: 'SELECT 1', other: 'SELECT 2', explanation: 'Because.'}, mistakes: ['No DISTINCT.'], edgeCases: ['ties'], followUp: 'N-th?', solveMinutes: 10, practiceLink: 'https://example.invalid/x'};

test('sqlWanted: notes, technical and mixed only', () => {
  const s = o => Object.assign({}, C.DEFAULT_SETTINGS, o);
  assert.equal(C.sqlWanted(s({type: 'notes'})), true);
  assert.equal(C.sqlWanted(s({type: 'industry', round: 'technical'})), true);
  assert.equal(C.sqlWanted(s({type: 'industry', round: 'mixed'})), true);
  for (const r of ['hr', 'managerial', 'coding', 'design', 'screening']) assert.equal(C.sqlWanted(s({type: 'industry', round: r})), false, r);
});

test('sqlProblemCount: 1 up to 30 minutes, 2 up to 60, then 3', () => {
  assert.equal(C.sqlProblemCount({mins: 20}), 1);
  assert.equal(C.sqlProblemCount({mins: 45}), 2);
  assert.equal(C.sqlProblemCount({mins: 90}), 3);
});

test('sqlTopicIndexes: by kind, or a title clearly about SQL', () => {
  const plan = {topics: [{kind: 'talk', title: 'Core Java'}, {kind: 'sql', title: 'Queries'}, {kind: 'talk', title: 'SQL joins'}, {kind: 'talk', title: 'Joins in Spring Data'}, {kind: 'talk', title: 'Normalization'}, {kind: 'coding', title: 'SQL'}]};
  assert.deepEqual(J(C.sqlTopicIndexes(plan)), [1, 2]);
});

test('pickSqlProblems: only SQL, for the experience, recent left out, easier first', () => {
  const first = () => 0.5;
  const r = C.pickSqlProblems(bank, {exp: 'fresher', count: 2, rand: first});
  assert.deepEqual(r.map(p => p.id).sort(), ['b', 'c']);
  assert.equal(r[0].difficulty, 'easy');
  assert.deepEqual(C.pickSqlProblems(bank, {exp: 'fresher', count: 1, exclude: ['b', 'c'], rand: first}).map(p => p.id), ['b'], 'recent ones come back only when nothing else is left');
  assert.deepEqual(C.pickSqlProblems(bank, {exp: 'fresher', count: 1, exclude: ['b'], rand: first}).map(p => p.id), ['c']);
  assert.deepEqual(C.pickSqlProblems([], {exp: 'fresher'}), []);
});

test('attachSql: gives topics their problems; a topic without one becomes a talk topic', () => {
  const plan = {topics: [{kind: 'talk', title: 'Java', handsOn: false}, {kind: 'sql', title: 'Queries', handsOn: true}, {kind: 'sql', title: 'More SQL'}]};
  const p1 = C.sqlPlanCopy(full, 0);
  assert.equal(p1.key, 'q1');
  assert.equal(p1.datasets, undefined, 'the data sets stay out of the plan');
  const r = J(C.attachSql(plan, [p1]));
  assert.equal(r.topics[1].sql, 'q1');
  assert.equal(r.topics[1].handsOn, false, 'the query problem is the hands-on part (HANDS-01)');
  assert.equal(r.topics[2].kind, 'talk');
  assert.equal(r.sqlProblems.length, 1);
  assert.equal(C.sqlOfTopic(r, r.topics[1]).id, 'q');
  assert.equal(C.sqlOfTopic(r, r.topics[0]), null);
  assert.equal(J(C.attachSql(plan, [])).topics[1].kind, 'talk');
});

test('sqlRunBody: Run sends the sample data only, Submit all of it', () => {
  const run = C.sqlRunBody('run', 'SELECT 1;', full), sub = C.sqlRunBody('submit', 'SELECT 1;', full);
  assert.deepEqual(J(run.datasets.map(d => d.id)), ['sample']);
  assert.deepEqual(J(sub.datasets.map(d => d.id)), ['sample', 'tie', 'empty']);
  assert.equal(run.reference, 'SELECT 1');
  assert.equal(run.schema, full.schema);
  assert.equal(run.ordered, false);
  assert.equal(run.query.length, 9);
  assert.equal(C.sqlRunBody('run', 'x'.repeat(30000), full).query.length, C.SQL_LIMIT);
});

test('tableDiff: marks the cells that differ; order counts only when asked; 50000 equals 50000.00', () => {
  const t = rows => ({columns: ['a', 'b'], rows});
  assert.equal(C.tableDiff(t([['x', '1']]), t([['x', '1.00']]), false).count, 0);
  const d = J(C.tableDiff(t([['a', '1'], ['b', '5']]), t([['b', '2'], ['a', '1']]), false));
  assert.equal(d.count, 1);
  assert.deepEqual(d.bad, [null, [1]]);
  assert.equal(C.tableDiff(t([['b', '2'], ['a', '1']]), t([['a', '1'], ['b', '2']]), false).count, 0, 'same rows in another order are fine');
  assert.equal(C.tableDiff(t([['b', '2'], ['a', '1']]), t([['a', '1'], ['b', '2']]), true).count, 2, 'unless the order counts');
  assert.equal(J(C.tableDiff(t([['a', '1']]), t([['a', '1'], ['c', '3']]), false)).count, 1, 'a missing row counts');
  assert.equal(C.tableDiff(t([['a', null]]), t([['a', null]]), false).count, 0);
  assert.equal(C.tableDiff(t([['a', null]]), t([['a', '']]), false).count, 1, 'NULL is not empty text');
});

const T = (cols, rows) => ({columns: cols, rows, truncated: false});
const reply = {results: [
  {id: 'sample', status: 'wrong', yours: T(['s'], [['75000.00']]), expected: T(['s'], [['60000.00']])},
  {id: 'tie', status: 'wrong', yours: T(['s'], [[null]]), expected: T(['s'], [['5']])},
  {id: 'empty', status: 'pass', yours: T(['s'], [[null]]), expected: T(['s'], [[null]])}]};

test('compactSqlRun: sample sets keep their tables, hidden sets only their status and what they cover', () => {
  const r = J(C.compactSqlRun(reply, 'submit', full, 5));
  assert.deepEqual(r.sample, [0, 1]);
  assert.deepEqual(r.hidden, [1, 2]);
  assert.deepEqual(r.failedOn, ['duplicates', 'ties']);
  assert.equal(r.sets[0].differs, 1);
  assert.equal(r.sets[1].yours, null, 'hidden data is never kept');
  assert.equal(r.firstHidden.id, 'tie');
  assert.deepEqual(r.firstHidden.covers, ['ties']);
  assert.equal(C.compactSqlRun(null, 'run', full).sets.length, 0);
});

test('sqlSummary and sqlSubmitLine', () => {
  const r = C.compactSqlRun(reply, 'submit', full, 5);
  const s = C.sqlSummary(r);
  assert.match(s, /did not match the expected result \(1 row differs/);
  assert.match(s, /1 of 2 hidden data sets passed/);
  assert.match(s, /failed on: Duplicate rows, Ties/);
  assert.match(C.sqlSubmitLine(r), /1 of 2 hidden data sets passed/);
  assert.equal(C.sqlSummary(null), 'The candidate has not run the query yet.');
  const err = C.compactSqlRun({results: [{id: 'sample', status: 'error', error: 'Column "X" not found', expected: T(['s'], [])}]}, 'run', full, 1);
  assert.match(C.sqlSummary(err), /the database gave an error on the sample data: Column "X" not found/);
  assert.equal(C.sqlAllPassed(C.compactSqlRun({results: [{id: 'sample', status: 'pass'}, {id: 'tie', status: 'pass'}, {id: 'empty', status: 'pass'}]}, 'submit', full)), true);
  assert.equal(C.sqlAllPassed(r), false);
});

test('sqlPrompt: the problem, the tables and the private reference come first, the query and the result last; no data', () => {
  const p = C.sqlPlanCopy(full, 0), r = C.compactSqlRun(reply, 'submit', full, 5);
  const o = C.sqlPrompt({problem: p, query: 'SELECT 1', run: r}, 1000);
  assert.match(o.stable, /never write the query/);
  assert.match(o.stable, /employee\(id INT PRIMARY, salary INT\)/);
  assert.match(o.stable, /A correct query \(private\): SELECT 1/);
  assert.doesNotMatch(o.stable, /INSERT INTO/);
  assert.match(o.changing, /SELECT 1/);
  assert.match(o.changing, /failed on/);
  assert.equal(o.dropped, false);
  assert.equal(C.sqlPrompt({problem: p, query: 'x'.repeat(2000)}, 1000).dropped, true);
  assert.equal(C.sqlPrompt({problem: null}, 10), null);
});

test('sqlDirective: give the problem, stay quiet while writing, ask about tricky cases after Submit', () => {
  assert.match(C.sqlDirective({active: false}), /choose the move "problem"/);
  assert.match(C.sqlDirective({active: true}), /stay quiet/);
  assert.match(C.sqlDirective({active: true, submitted: true}), /tricky case/);
  assert.doesNotMatch(C.sqlDirective({active: true, submitted: true}), /index/);
  assert.match(C.sqlDirective({active: true, submitted: true, senior: true}), /Which index would help/);
});

test('the engine: the problem move is offered in an SQL topic until it is given, and not when time is nearly up', () => {
  const s = Object.assign({}, C.DEFAULT_SETTINGS, {type: 'industry', round: 'technical', mins: 20});
  const plan = {topics: [{title: 'SQL', kind: 'sql', sql: 'q1', questions: ['q'], keyPoints: [], sections: []}, {title: 'Next', kind: 'talk', questions: ['q'], keyPoints: [], sections: []}], sqlProblems: [{key: 'q1'}]};
  const turns = [{who: 'ai', text: 'Hi', n: 0, phase: 'topics', topic: 0}, {who: 'me', text: 'ok', n: 1, phase: 'topics', topic: 0, via: 'typed'}];
  const st = Object.assign(C.newState(), {phase: 'topics', topic: 0, follow: 1});
  const d = C.directive({settings: s, plan, state: st, turns, sql: {active: false}}, 5);
  assert.ok(d.allowed.includes('problem'));
  assert.match(d.text, /query problem on a screen/);
  const late = C.directive({settings: s, plan, state: st, turns, sql: {active: false}}, 16);
  assert.ok(!late.allowed.includes('problem'), 'with little time left the query question does not come (SQL-01)');
  const given = C.directive({settings: s, plan, state: Object.assign({}, st, {problemTopics: [0]}), turns, sql: {active: true}}, 5);
  assert.ok(!given.allowed.includes('problem'));
  assert.match(given.text, /writing the query/);
});

test('sqlEntry and sqlNoteAsk: the scorecard account', () => {
  const p = C.sqlPlanCopy(full, 0), sub = C.compactSqlRun(reply, 'submit', full, 5);
  const item = {startedMs: 60000, endedMs: 540000, runs: 2, submits: 1, last: sub, submit: sub, query: 'SELECT 1'};
  const e = J(C.sqlEntry({problem: p, item, note: C.normalizeSqlNote({approach: 'a', clean: 'c', answers: 'x'})}));
  assert.equal(e.problem, 'q');
  assert.deepEqual(e.results, {sample: [0, 1], hidden: [1, 2]});
  assert.deepEqual(e.failedOn, ['duplicates', 'ties']);
  assert.equal(e.minutes.taken, 8);
  assert.equal(e.minutes.expected, 10);
  assert.equal(e.approach, 'a');
  assert.equal(e.query, 'SELECT 1');
  assert.deepEqual(e.reference, {query: 'SELECT 1', explanation: 'Because.', other: 'SELECT 2'});
  const none = J(C.sqlEntry({problem: p, item: {startedMs: 0, endedMs: null, query: null}, note: null}));
  assert.equal(none.results.hidden, null);
  assert.equal(none.submitted, false);
  assert.match(C.sqlNoteAsk(p, item, 'SELECT 1'), /"sqlNote"/);
  assert.equal(C.normalizeSqlNote('x'), null);
});

test('the scorecard piece prompt asks for sqlNote only for an SQL part, and assembleScorecard keeps the entries', () => {
  const s = Object.assign({}, C.DEFAULT_SETTINGS, {type: 'industry', round: 'technical', mins: 20});
  const plan = {interviewer: {name: 'Neha', title: 'Engineer'}, topics: [{title: 'SQL', kind: 'sql', sql: 'q1', part: 'tech', questions: ['q'], keyPoints: [], sections: []}]};
  const base = {s, plan, topic: 0, turns: [{who: 'ai', text: 'Q?', n: 0, phase: 'topics', topic: 0}, {who: 'me', text: 'A.', n: 1, phase: 'topics', topic: 0, via: 'typed'}], maxChars: 50000};
  assert.match(C.buildPiecePrompt(Object.assign({sqlAsk: 'ASK-SQL'}, base)), /ASK-SQL[\s\S]*"sqlNote"/);
  assert.doesNotMatch(C.buildPiecePrompt(base), /sqlNote/);
});
