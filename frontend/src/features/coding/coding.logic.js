// The coding round (CODE-01 … CODE-13), pure logic: picking problems from the bank, the run requests, the
// short form of a run kept in the interview, what the interviewer is told about the code (CODE-07), the simple
// editor's key rules (CODE-04) and the scorecard's coding entry (SCORE-11). No DOM, no network.
import * as RC from '../../logic.js';

const {str, num, clip, isObj, roundOf, isNotes} = RC;

const BANK_EXP = {fresher: 'fresher', junior: '1-3', mid: '3-6', senior: '6+'};
const DIFF_RANK = {easy: 0, medium: 1, hard: 2};
const DIFF_LABEL = {easy: 'Easy', medium: 'Medium', hard: 'Hard'};
const CODE_LIMIT = 200000;       // the API's limit for one file
const SAMPLE_TIME_MS = 2000;

/** The coding round is an Industry interview (SETUP-13); the problems come from the bank. */
const isCodingRound = s => !isNotes(s) && roundOf(s) === 'coding';
/** The topic the code belongs to: a coding topic with a problem. */
const isCodingTopic = t => !!t && t.kind === 'coding' && !!t.problem;

/**
 * Picks `count` problems for the plan (CODE-01). list: the rows of GET /api/problems; o: {exp (settings key),
 * count, exclude: [recent ids], rand}. Problems for the experience first, recent ones left out (unless too few
 * remain), different topics preferred, then easier before harder.
 */
function pickProblems(list, o) {
  const rand = o.rand || Math.random, count = Math.max(1, o.count || 1), bank = BANK_EXP[o.exp] || 'fresher';
  const all = (Array.isArray(list) ? list : []).filter(p => p && p.id && p.kind !== 'sql');
  const ex = new Set(o.exclude || []);
  let pool = all.filter(p => (p.exp || []).includes(bank));
  if (pool.length < count) pool = all;
  const fresh = pool.filter(p => !ex.has(p.id));
  if (fresh.length >= count) pool = fresh;
  pool = pool.map(p => [rand(), p]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
  const out = [], seen = new Set();
  while (out.length < count && pool.length) {
    let i = pool.findIndex(p => (p.topics || []).every(t => !seen.has(t)));
    if (i < 0) i = 0;
    const p = pool.splice(i, 1)[0];
    out.push(p);
    for (const t of p.topics || []) seen.add(t);
  }
  return out.sort((a, b) => (DIFF_RANK[a.difficulty] || 0) - (DIFF_RANK[b.difficulty] || 0));
}

/** The copy kept in the plan (plan.problems) and in the scorecard: the whole problem without its tests and its
 *  generator (those are fetched again by id when needed), with the key the plan's topics use (p1, p2…). */
function planCopy(p, i) {
  const c = Object.assign({}, p, {key: 'p' + (i + 1)});
  delete c.tests; delete c.scale;
  return c;
}
/**
 * Makes sure every problem has its coding topic, in order (the AI's plan may miss one or name a wrong key).
 * plan: from normalizePlan; probs: the plan copies (with keys). Returns the plan with `problems` set.
 */
function attachProblems(plan, probs) {
  const topics = plan.topics.map(t => Object.assign({}, t, {problem: undefined}));
  let next = 0;
  for (const t of topics) {
    if (t.kind !== 'coding') continue;
    if (next < probs.length) t.problem = probs[next++].key;
  }
  // Coding topics the AI forgot, or a plan with no coding topic at all.
  for (; next < probs.length; next++) {
    const p = probs[next];
    topics.push({title: p.title, subject: 'Coding', part: 'tech', kind: 'coding', sections: [], questions: ['Walk me through your approach before you start coding.'], keyPoints: [], handsOn: false, problem: p.key, ready: true});
  }
  // A coding topic with no problem is only a talk topic.
  for (const t of topics) { if (t.kind === 'coding' && !t.problem) t.kind = 'talk'; if (t.problem === undefined) delete t.problem; }
  return Object.assign({}, plan, {topics, problems: probs});
}
const problemOfTopic = (plan, topic) => topic && topic.problem ? ((plan && plan.problems) || []).find(p => p.key === topic.problem) || null : null;
/** The index of the coding topic on screen: the current one, the first before the topics start, the last after. */
const codingIndex = (plan, state) => !plan || !plan.topics.length ? -1 : Math.min(plan.topics.length - 1, Math.max(0, state.topic));

/** The request for POST /api/run/java (CODE-05). Run: the sample tests only. Submit: all the tests, and the
 *  complexity measuring when the problem has a generator (CODE-13). */
function runBody(mode, code, problem) {
  const tests = (problem.tests || []).filter(t => mode === 'submit' || !t.hidden)
    .map(t => ({id: t.id, input: t.input, expected: t.expected, hidden: !!t.hidden}));
  const body = {mode, code: String(code).slice(0, CODE_LIMIT), tests, checker: problem.checker || 'tokens', timeMs: SAMPLE_TIME_MS};
  if (mode === 'submit' && problem.scale && problem.scale.generator && (problem.scale.sizes || []).length) {
    body.scale = {generator: problem.scale.generator, sizes: problem.scale.sizes, timeMs: problem.scale.timeMs || 10000};
  }
  return body;
}

const statusWord = {pass: 'Passed', wrong: 'Wrong answer', time_limit: 'Time limit exceeded', memory_limit: 'Memory limit exceeded', output_limit: 'Too much output', runtime_error: 'Runtime error'};

/**
 * The short form of a run reply (kept in the interview, shown on screen, told to the AI). For hidden tests only the
 * count and the input of the first failure are kept (CODE-05).
 * reply: the /api/run/java reply, body: what was sent, problem: its tests (for the inputs).
 */
function compactRun(reply, mode, problem, at) {
  const out = {mode, at: at || Date.now(), compile: {ok: true, errors: []}, sample: [0, 0], hidden: [0, 0], tests: [], firstHidden: null, complexity: null, error: null};
  if (!isObj(reply)) return out;
  const c = isObj(reply.compile) ? reply.compile : {ok: true};
  out.compile = {ok: c.ok !== false, errors: (Array.isArray(c.errors) ? c.errors : []).slice(0, 6).map(e => ({line: num(e.line, 0, 1e6) || null, message: str(e.message, 300)}))};
  const byId = new Map(((problem && problem.tests) || []).map(t => [t.id, t]));
  for (const r of Array.isArray(reply.tests) ? reply.tests : []) {
    const t = byId.get(r.id) || {}, hidden = !!t.hidden, ok = r.status === 'pass';
    const b = hidden ? out.hidden : out.sample;
    b[1]++; if (ok) b[0]++;
    if (!hidden) out.tests.push({id: r.id, status: r.status, ms: r.ms || 0, input: clip(t.input || '', 600), expected: clip(t.expected || '', 600), output: clip(r.output || '', 600), error: str(r.error, 300) || null, line: r.line || null});
    else if (!ok && !out.firstHidden) out.firstHidden = {id: r.id, status: r.status, input: clip(t.input || '', 400), error: str(r.error, 300) || null, line: r.line || null};
  }
  if (!out.compile.ok) {   // nothing ran: the totals still say how many tests there were
    for (const t of (problem && problem.tests) || []) { if (t.hidden) out.hidden[1]++; else out.sample[1]++; }
    if (mode !== 'submit') out.hidden = [0, 0];
  }
  const k = reply.complexity;
  if (isObj(k)) out.complexity = {estimate: str(k.estimate, 60) || null, slope: k.slope == null ? null : Number(k.slope), points: (Array.isArray(k.points) ? k.points : []).slice(0, 6).map(p => ({n: p.n, ms: p.ms})), error: str(k.error, 200) || null};
  return out;
}

/** One sentence about a run, for the interviewer's prompt and the scorecard. */
function runSummary(r) {
  if (!r) return 'The candidate has not run the code yet.';
  const what = r.mode === 'submit' ? 'Submit' : 'Run';
  if (!r.compile.ok) return what + ': the code did not compile' + (r.compile.errors[0] ? ' (line ' + (r.compile.errors[0].line || '?') + ': ' + r.compile.errors[0].message + ')' : '') + '.';
  const parts = [what + ': ' + r.sample[0] + ' of ' + r.sample[1] + ' sample tests passed'];
  if (r.mode === 'submit') parts.push(r.hidden[0] + ' of ' + r.hidden[1] + ' hidden tests passed');
  const bad = r.tests.find(t => t.status !== 'pass');
  if (bad) parts.push('first failed sample: input ' + JSON.stringify(clip(bad.input, 120)) + ', expected ' + JSON.stringify(clip(bad.expected, 80)) + ', got ' + (bad.error ? bad.error : JSON.stringify(clip(bad.output, 80))));
  else if (r.firstHidden) parts.push('a hidden test failed (' + (statusWord[r.firstHidden.status] || r.firstHidden.status) + ') on input ' + JSON.stringify(clip(r.firstHidden.input, 120)));
  if (r.complexity && r.complexity.estimate) parts.push('measured time looks like ' + r.complexity.estimate + ' (an estimate)');
  return parts.join('; ') + '.';
}

/** The line the candidate "says" when pressing Submit, shown in the transcript. */
function submitLine(r) {
  if (!r || !r.compile.ok) return 'I submitted my solution, but it does not compile.';
  return 'I submitted my solution: ' + r.sample[0] + ' of ' + r.sample[1] + ' sample tests and ' + r.hidden[0] + ' of ' + r.hidden[1] + ' hidden tests passed.';
}
/** The submit result is good when every test passed. */
const allPassed = r => !!r && r.compile.ok && r.sample[0] === r.sample[1] && r.hidden[0] === r.hidden[1] && r.sample[1] + r.hidden[1] > 0;

/**
 * What the interviewer is told about the code (CODE-07): the problem (stable, goes first) and the code with
 * the last run (changes every turn). lv: the prompt level, {code: max chars of code}.
 */
function codingPrompt(o, maxCode) {
  const p = o.problem;
  if (!p) return null;
  const stable = ['', 'The coding problem on the candidate\'s screen (it stays there; never read it out, never give the solution, a fix or a hint):',
    '<problem>', 'Title: ' + p.title + ' (' + (p.difficulty || '') + ')', clip(p.statement || '', 1500),
    p.constraints && p.constraints.length ? 'Constraints: ' + p.constraints.join('; ') : '',
    p.complexity && p.complexity.optimal ? 'Best known solution (private): time ' + p.complexity.optimal.time + ', space ' + p.complexity.optimal.space + '.' : '',
    p.mistakes && p.mistakes.length ? 'Common mistakes (private, for your follow-ups): ' + p.mistakes.join(' | ') : '',
    p.edgeCases && p.edgeCases.length ? 'Edge cases (private): ' + p.edgeCases.join('; ') : '',
    p.followUp ? 'A follow-up you may ask at the end (private): ' + p.followUp : '',
    '</problem>'].filter(x => x !== '');
  const code = String(o.code || '');
  const dropped = code.length > maxCode;
  const changing = ['', 'The candidate\'s code right now' + (dropped ? ' (the end is cut)' : '') + ':', '<code>', code.trim() ? clip(code, maxCode) : '(they have not changed the starter code)', '</code>',
    runSummary(o.run)];
  return {stable: stable.join('\n'), changing: changing.join('\n'), dropped};
}

/** What the interviewer does at this moment of a coding topic (CODE-07). c: {turnsInTopic: the candidate's answers
 *  in this topic, submitted: a Submit just happened (not yet answered), canRun}. */
function codingDirective(c) {
  if (c.submitted) return ' The candidate just pressed Submit and the result is below. Ask ONE question about it: a dry run on a small input, the time and space complexity, an edge case, or, if a test failed, "What does your code return for that input?". Never say what is wrong and never give the fix.';
  if (!c.turnsInTopic) return ' The problem is on their screen: do not read it out. Before they write code, ask them to walk you through their approach (once).';
  return ' They are coding: stay quiet. Answer only what they just said or asked, in one or two short sentences, with no hint and no solution. If they explained the approach, you may ask one question about its complexity or an edge case.';
}

/* ---- the simple editor (CODE-04): Tab, Enter with the same indent, line numbers ---- */

const INDENT = '    ';
const lineCount = text => String(text).split('\n').length;
/**
 * The key rules of the editor. value, start, end: the text and the selection; key: 'Tab' or 'Enter'; shift for Shift+Tab.
 * Returns {value, start, end} or null when the key keeps its normal meaning.
 */
function editorKey(value, start, end, key, shift) {
  const lineStart = value.lastIndexOf('\n', start - 1) + 1;
  if (key === 'Enter') {
    const line = value.slice(lineStart, start), ind = (line.match(/^[ \t]*/) || [''])[0];
    const extra = /\{\s*$/.test(line) ? INDENT : '';
    const ins = '\n' + ind + extra;
    return {value: value.slice(0, start) + ins + value.slice(end), start: start + ins.length, end: start + ins.length};
  }
  if (key !== 'Tab') return null;
  if (start === end && !shift) return {value: value.slice(0, start) + INDENT + value.slice(end), start: start + INDENT.length, end: start + INDENT.length};
  // Several lines (or Shift+Tab): indent or outdent every line the selection touches.
  const blockEnd = (() => { const i = value.indexOf('\n', end > start && value[end - 1] === '\n' ? end - 1 : end); return i < 0 ? value.length : i; })();
  const lines = value.slice(lineStart, blockEnd).split('\n');
  let first = 0, total = 0;
  const changed = lines.map((l, i) => {
    let n = l;
    if (shift) { const m = l.match(/^( {1,4}|\t)/); if (m) n = l.slice(m[0].length); } else n = INDENT + l;
    if (i === 0) first = n.length - l.length;
    total += n.length - l.length;
    return n;
  });
  return {value: value.slice(0, lineStart) + changed.join('\n') + value.slice(blockEnd), start: Math.max(lineStart, start + first), end: end + total};
}

/* ---- the scorecard (SCORE-11) ---- */

/** The three complexities side by side (CODE-13): what was expected, what the candidate said, what was measured. */
function complexityLine(c) {
  const exp = c && c.expected, got = c && c.measured;
  return {expected: exp || null, stated: (c && c.stated) || null, measured: got || null};
}

/**
 * One coding entry for scorecard.evaluation.coding. o: {problem (the plan copy), item (iv.coding.items[id]:
 * {startedMs, endedMs, runs, submit: compactRun, last: compactRun}), note: the AI's codingNote or null,
 * minutes: {taken}}.
 */
function codingEntry(o) {
  const p = o.problem, it = o.item || {}, sub = it.submit || null, last = sub || it.last || null, n = o.note || {};
  const taken = it.endedMs != null && it.startedMs != null ? Math.max(0, Math.round((it.endedMs - it.startedMs) / 6000) / 10) : null;
  const opt = p.complexity && p.complexity.optimal;
  return {
    problem: p.id, title: p.title, difficulty: p.difficulty || null,
    tests: {sample: last ? last.sample.slice() : [0, 0], hidden: sub ? sub.hidden.slice() : null},
    submitted: !!sub,
    approach: str(n.approach, 500) || null,
    complexity: {expected: opt ? opt.time + ' time, ' + opt.space + ' space' : null, stated: str(n.statedComplexity, 120) || null,
      measured: sub && sub.complexity && sub.complexity.estimate ? sub.complexity.estimate : null},
    minutes: {taken, expected: p.solveMinutes || null},
    edgeCases: str(n.edgeCases, 500) || null, quality: str(n.quality, 500) || null, explained: str(n.explained, 500) || null,
    code: it.code ? String(it.code).slice(0, 20000) : null,
    reference: p.reference ? {brute: p.reference.brute || null, optimal: p.reference.optimal || null, explanation: p.reference.explanation || null} : null,
    practiceLink: p.practiceLink || null,
  };
}

/** The AI's account of the coding (the piece prompt asks for it): what to ask, and how to read the reply. */
function codingNoteAsk(problem, item, code) {
  const run = item && (item.submit || item.last);
  return ['', 'This part is a coding problem: "' + problem.title + '". The candidate\'s final code:', '<code>', clip(code || '(none)', 4000), '</code>', runSummary(run),
    'Also add "codingNote": {"approach": how they approached it (one or two lines), "statedComplexity": the time and space complexity they SAID, or "" if they did not say, "edgeCases": which edge cases they handled or missed, "quality": the code quality in one line, "explained": how well they explained the code, one line}.'].join('\n');
}
function normalizeCodingNote(x) {
  return isObj(x) ? {approach: str(x.approach, 500), statedComplexity: str(x.statedComplexity, 120), edgeCases: str(x.edgeCases, 500), quality: str(x.quality, 500), explained: str(x.explained, 500)} : null;
}

export {
  BANK_EXP, DIFF_LABEL, CODE_LIMIT, isCodingRound, isCodingTopic, pickProblems, attachProblems, planCopy,
  problemOfTopic, codingIndex, runBody, statusWord, compactRun, runSummary, submitLine, allPassed,
  codingPrompt, codingDirective, INDENT, lineCount, editorKey, complexityLine, codingEntry, codingNoteAsk,
  normalizeCodingNote,
};
