// The SQL round (SQL-01 … SQL-07, SCORE-13), pure logic: which topics get a query problem, picking problems from the
// bank, the run request and the short form of a run, what the interviewer is told (SQL-07), the key rules are the
// coding editor's (editorKey), and the scorecard's SQL entry. No DOM, no network.
import * as RC from '../../logic.js';

const {str, num, clip, isObj, roundOf, isNotes, untimed} = RC;

const SQL_LIMIT = 20000;          // the API's limit for one query
const SQL_TIME_MS = 2000;
const SQL_BANK_EXP = {fresher: 'fresher', junior: '1-3', mid: '3-6', senior: '6+'};
const SQL_DIFF = {easy: 0, medium: 1, hard: 2};
const COVER_LABEL = {nulls: 'NULLs', ties: 'Ties', duplicates: 'Duplicate rows', empty: 'Empty tables', no_match: 'Rows with no match'};
const coverLabel = c => COVER_LABEL[c] || String(c || 'Other data').replace(/_/g, ' ');

/** SQL problems can come in From my notes and in Industry Technical and Mixed rounds (SQL-01). */
const sqlWanted = s => isNotes(s) || ['technical', 'mixed'].includes(roundOf(s));
/** At most one query problem per SQL topic; how many in the whole interview: 1 up to 30 minutes, 2 up to 60, then 3. */
const sqlProblemCount = s => untimed(s) ? 2 : s.mins < 30 ? 1 : s.mins < 60 ? 2 : 3;
const isSqlTopic = t => !!t && t.kind === 'sql' && !!t.sql;
/** A topic the plan named by title only (when the AI forgot "kind": "sql"). */
const SQL_TITLE = /\b(sql|mysql|postgres(?:ql)?|queries|query writing)\b/i;
/** The indexes of the plan's SQL topics, in order (the AI's kind, or a title that is clearly about SQL). */
function sqlTopicIndexes(plan) {
  const idx = ((plan && plan.topics) || []).map((t, i) => t.kind === 'sql' || (t.kind === 'talk' && SQL_TITLE.test(t.title || '')) ? i : -1).filter(i => i >= 0);
  return RC.isPoints(plan) ? idx.filter(i => RC.isTopicEnd(plan, i)) : idx;   // INT-38: in the last part of its topic
}

/**
 * Picks `count` SQL problems for the plan (SQL-01). list: the rows of GET /api/problems?kind=sql; o: {exp (a settings
 * key; From my notes has none, so "junior"), count, exclude: recent ids, rand}. By experience, recent ones left out,
 * easier first.
 */
function pickSqlProblems(list, o) {
  const rand = o.rand || Math.random, count = Math.max(1, o.count || 1), bank = SQL_BANK_EXP[o.exp] || '1-3';
  const all = (Array.isArray(list) ? list : []).filter(p => p && p.id && p.kind === 'sql');
  const ex = new Set(o.exclude || []);
  let pool = all.filter(p => (p.exp || []).includes(bank));
  if (pool.length < count) pool = all;
  const fresh = pool.filter(p => !ex.has(p.id));
  if (fresh.length >= count) pool = fresh;
  pool = pool.map(p => [rand(), p]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
  return pool.slice(0, count).sort((a, b) => (SQL_DIFF[a.difficulty] || 0) - (SQL_DIFF[b.difficulty] || 0));
}

/** The copy kept in the plan and the scorecard: the problem without its data sets (they are fetched by id when a run needs them). */
function sqlPlanCopy(p, i) {
  const c = Object.assign({}, p, {key: 'q' + (i + 1)});
  delete c.datasets;
  return c;
}
/**
 * Gives the SQL topics their problems, in order; a SQL topic left without a problem is only a talk topic. A topic with a
 * problem has no separate hands-on task (HANDS-01). probs: the plan copies. Returns the plan with `sqlProblems` set.
 */
function attachSql(plan, probs) {
  const idx = sqlTopicIndexes(plan), topics = plan.topics.map(t => Object.assign({}, t));
  let next = 0;
  for (const i of idx) {
    const t = topics[i];
    if (next < probs.length) { t.kind = 'sql'; t.sql = probs[next++].key; t.handsOn = false; }
    else if (t.kind === 'sql') t.kind = 'talk';
  }
  return Object.assign({}, plan, {topics, sqlProblems: probs.slice(0, next)});
}
const sqlOfTopic = (plan, topic) => topic && topic.sql ? ((plan && plan.sqlProblems) || []).find(p => p.key === topic.sql) || null : null;

/** The request for POST /api/run/sql (SQL-04). Run: the sample data only. Submit: the hidden data too. p: the whole problem. */
function sqlRunBody(mode, query, p) {
  const sets = (p.datasets || []).filter(d => mode === 'submit' || !d.hidden).map(d => ({id: d.id, sql: d.sql || '', hidden: !!d.hidden}));
  const ref = p.reference && p.reference.query;
  return {mode, schema: p.schema, datasets: sets, query: String(query).slice(0, SQL_LIMIT), reference: ref, ordered: !!p.ordered, check: p.check || null, timeMs: SQL_TIME_MS};
}

/* ---- results ---- */

const SHOW_ROWS = 12;
function cutTable(t) {
  if (!isObj(t)) return null;
  const rows = (Array.isArray(t.rows) ? t.rows : []);
  return {columns: (Array.isArray(t.columns) ? t.columns : []).slice(0, 12).map(c => str(c, 60)),
    rows: rows.slice(0, SHOW_ROWS).map(r => (Array.isArray(r) ? r : []).slice(0, 12).map(v => v == null ? null : clip(String(v), 80))),
    total: rows.length, truncated: !!t.truncated || rows.length > SHOW_ROWS, updated: Number.isFinite(+t.updated) ? +t.updated : null};
}
const rowKey = r => JSON.stringify(r);
/**
 * Which of your rows differ from the expected result (SQL-04). Returns {bad: [per row: the indexes of the cells that
 * differ, or null when the row is right], missing: expected rows you did not give, count: rows that differ}.
 * ordered: the order counts. Numbers compare by value, so 50000 and 50000.00 are equal.
 */
function tableDiff(yours, expected, ordered) {
  const y = (yours && yours.rows) || [], e = (expected && expected.rows) || [];
  const norm = v => { if (v == null) return null; const n = Number(v); return v !== '' && Number.isFinite(n) && /^-?\d+(\.\d+)?$/.test(String(v).trim()) ? String(Math.round(n * 1e6) / 1e6) : String(v); };
  const nrow = r => r.map(norm);
  const left = e.map(r => rowKey(nrow(r)));
  const bad = y.map((r, i) => {
    const k = rowKey(nrow(r));
    if (ordered) return left[i] === k ? null : cellsDiffer(r, e[i], norm);
    const at = left.indexOf(k);
    if (at >= 0) { left[at] = null; return null; }
    return cellsDiffer(r, null, norm);
  });
  if (!ordered) {   // pair the rows that differ with the expected rows left over, to mark the cells
    const rest = e.filter((r, i) => left[i] !== null);
    let k = 0;
    bad.forEach((b, i) => { if (b) bad[i] = cellsDiffer(y[i], rest[k++] || null, norm); });
  }
  const missing = Math.max(0, e.length - y.length);
  const count = bad.filter(Boolean).length + missing;
  return {bad, missing, count};
}
function cellsDiffer(r, e, norm) {
  if (!e || e.length !== r.length) return r.map((_, i) => i);
  const out = r.map((v, i) => norm(v) === norm(e[i]) ? -1 : i).filter(i => i >= 0);
  return out.length ? out : r.map((_, i) => i);
}

/**
 * The short form of a /api/run/sql reply, kept in the interview and told to the AI. Hidden data sets keep only the
 * result and the kind of data they cover (SQL-04). reply: the API reply; p: the whole problem (for each set's `covers`).
 */
function compactSqlRun(reply, mode, p, at) {
  const out = {mode, at: at || Date.now(), sets: [], sample: [0, 0], hidden: [0, 0], failedOn: [], firstHidden: null, error: null};
  if (!isObj(reply)) return out;
  const info = new Map(((p && p.datasets) || []).map(d => [d.id, d]));
  const failed = [];
  for (const r of Array.isArray(reply.results) ? reply.results : []) {
    const d = info.get(r.id) || {}, hidden = !!d.hidden, pass = r.status === 'pass';
    const b = hidden ? out.hidden : out.sample;
    b[1]++; if (pass) b[0]++;
    const set = {id: str(r.id, 60), hidden, covers: Array.isArray(d.covers) ? d.covers.slice(0, 4) : [], status: r.status, error: str(r.error, 400) || null,
      yours: hidden ? null : cutTable(r.yours), expected: hidden ? null : cutTable(r.expected)};
    if (!hidden && set.yours && set.expected) { const df = tableDiff(set.yours, set.expected, !!(p && p.ordered)); set.diff = df.bad; set.differs = df.count; }
    out.sets.push(set);
    if (!pass) {
      for (const c of set.covers.length ? set.covers : ['other']) if (!failed.includes(c)) failed.push(c);
      if (hidden && !out.firstHidden) out.firstHidden = {id: set.id, covers: set.covers, status: r.status, error: set.error};
    }
  }
  out.failedOn = failed;
  return out;
}

/** One sentence about a run, for the interviewer's prompt and the scorecard. */
function sqlSummary(r) {
  if (!r) return 'The candidate has not run the query yet.';
  const what = r.mode === 'submit' ? 'Submit' : 'Run', s0 = r.sets.find(x => !x.hidden);
  const parts = [];
  if (s0 && s0.status === 'error') parts.push(what + ': the database gave an error on the sample data: ' + clip(s0.error || '', 200));
  else if (r.sample[1]) parts.push(what + ': the result ' + (r.sample[0] === r.sample[1] ? 'matched the expected result' : 'did not match the expected result' + (s0 && s0.differs ? ' (' + s0.differs + (s0.differs > 1 ? ' rows differ)' : ' row differs)') : '')) + ' on the sample data');
  if (r.mode === 'submit') {
    parts.push(r.hidden[0] + ' of ' + r.hidden[1] + ' hidden data sets passed');
    if (r.failedOn.length) parts.push('it failed on: ' + r.failedOn.map(coverLabel).join(', '));
  }
  return parts.join('; ') + '.';
}
/** The line the candidate "says" when pressing Submit, shown in the transcript. */
function sqlSubmitLine(r) {
  if (!r || !r.sets.length) return 'I submitted my query.';
  return 'I submitted my query: the sample result ' + (r.sample[0] === r.sample[1] ? 'matches' : 'does not match') + ' and ' + r.hidden[0] + ' of ' + r.hidden[1] + ' hidden data sets passed.';
}
/** The submit is good when every data set passed. */
const sqlAllPassed = r => !!r && r.sets.length > 0 && r.sample[0] === r.sample[1] && r.hidden[0] === r.hidden[1];

/* ---- what the interviewer is told (SQL-07) ---- */

/** The tables as text for the prompt. */
const tablesText = p => (p.tables || []).map(t => t.name + '(' + (t.columns || []).map(c => c.name + ' ' + c.type + (c.key ? ' ' + String(c.key).toUpperCase() : '')).join(', ') + ')').join('\n');
/**
 * The problem (stable, goes first) and the query with the last run (changes every turn). o: {problem, query, run, exp}.
 */
function sqlPrompt(o, maxQuery) {
  const p = o.problem;
  if (!p) return null;
  const ref = p.reference || {};
  const stable = ['', 'The SQL problem on the candidate\'s screen, with its tables (it stays there; never read it out, never write the query, never give a fix or a hint):',
    '<problem>', 'Title: ' + p.title + ' (' + (p.difficulty || '') + ')', clip(p.statement || '', 1500), 'Tables:', clip(tablesText(p), 1500),
    p.outputFormat ? 'Output: ' + p.outputFormat : '',
    ref.query ? 'A correct query (private): ' + clip(ref.query, 600) : '', ref.other ? 'Another correct way (private): ' + clip(ref.other, 600) : '',
    p.mistakes && p.mistakes.length ? 'Common mistakes (private, for your follow-ups): ' + p.mistakes.join(' | ') : '',
    p.edgeCases && p.edgeCases.length ? 'Tricky cases (private): ' + p.edgeCases.join('; ') : '',
    p.followUp ? 'A follow-up you may ask at the end (private): ' + p.followUp : '',
    '</problem>'].filter(x => x !== '');
  const q = String(o.query || ''), dropped = q.length > maxQuery;
  const changing = ['', 'The candidate\'s query right now' + (dropped ? ' (the end is cut)' : '') + ':', '<query>', q.trim() ? clip(q, maxQuery) : '(they have not written anything yet)', '</query>', sqlSummary(o.run)];
  return {stable: stable.join('\n'), changing: changing.join('\n'), dropped};
}

/** What the interviewer does at this moment of an SQL topic (SQL-07). c: {active (the problem is on screen), submitted, senior}. */
function sqlDirective(c) {
  if (!c.active) return ' This topic has a query problem on a screen the candidate will see. When the basics of the topic are covered, choose the move "problem": in your line say in one sentence what the query should return, say that the tables are on their screen (do not read them out), and ask which tables they need and how they will join them, before they write anything. Never write the query.';
  if (c.submitted) return ' The candidate just pressed Submit and the result is in the prompt. Ask ONE question about it: a tricky case ("What if two employees have the same highest salary?", "What about a department with no employees?", NULLs, an empty table), or a difference (INNER and LEFT JOIN, WHERE and HAVING, COUNT(*) and COUNT(column), a subquery and a window function)' + (c.senior ? ', or "Which index would help this query?"' : '') + '. Never say what is wrong and never give the fix.';
  return ' They are writing the query: stay quiet, silence is normal. Answer only what they just said or asked, in one or two short sentences, with no hint and no query. If they explained their approach, you may ask one question about a tricky case.';
}

/* ---- the scorecard (SCORE-13) ---- */

/** The AI's account of the SQL (the piece prompt asks for it). */
function sqlNoteAsk(problem, item, query) {
  const run = item && (item.submit || item.last);
  return ['', 'This part has an SQL query problem: "' + problem.title + '". The candidate\'s final query:', '<query>', clip(query || '(none)', 3000), '</query>', sqlSummary(run),
    'Also add "sqlNote": {"approach": how they approached it, tables and joins they named (one or two lines), "clean": how clean and readable the query is (one line), "answers": how they answered the interviewer\'s questions about it, differences, tricky cases, indexes (one or two lines)}.'].join('\n');
}
const normalizeSqlNote = x => isObj(x) ? {approach: str(x.approach, 500), clean: str(x.clean, 500), answers: str(x.answers, 500)} : null;

/**
 * One entry for scorecard.evaluation.sql (docs/database/01-items.md). o: {problem (plan copy), item (iv.sql.items[id]:
 * {startedMs, endedMs, runs, last, submit, query}), note: the AI's sqlNote or null}.
 */
function sqlEntry(o) {
  const p = o.problem, it = o.item || {}, sub = it.submit || null, last = sub || it.last || null, n = o.note || {}, ref = p.reference || {};
  const taken = it.endedMs != null && it.startedMs != null ? Math.max(0, Math.round((it.endedMs - it.startedMs) / 6000) / 10) : null;
  return {
    problem: p.id, title: p.title, difficulty: p.difficulty || null,
    results: {sample: last ? last.sample.slice() : [0, 0], hidden: sub ? sub.hidden.slice() : null},
    submitted: !!sub, failedOn: sub ? sub.failedOn.slice(0, 6) : [],
    approach: str(n.approach, 500) || null, clean: str(n.clean, 500) || null, minutes: {taken, expected: p.solveMinutes || null}, answers: str(n.answers, 500) || null,
    query: it.query ? String(it.query).slice(0, 20000) : null,
    reference: {query: ref.query || null, explanation: ref.explanation || null, other: ref.other || null},
    practiceLink: p.practiceLink || null,
  };
}

export {
  SQL_LIMIT, coverLabel, sqlWanted, sqlProblemCount, isSqlTopic, sqlTopicIndexes, pickSqlProblems, sqlPlanCopy,
  attachSql, sqlOfTopic, sqlRunBody, tableDiff, compactSqlRun, sqlSummary, sqlSubmitLine, sqlAllPassed,
  sqlPrompt, sqlDirective, sqlNoteAsk, normalizeSqlNote, sqlEntry,
};
