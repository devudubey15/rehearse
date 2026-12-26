#!/usr/bin/env node
// Checks the problem bank (problems/coding/*.json, problems/sql/*.json) without the bwrap sandbox,
// so it can run where the sandbox cannot start. It runs only the bank's own reference code.
//
//   node tools/bank-check/bank-check.mjs [id…] [--fill] [--no-scale] [--keep] [--tmp DIR] [--bank DIR]
//
// Coding: the fields of ProblemBankTest.CODING_FIELDS (in the bank's order), v, difficulty, checker,
// sample and hidden tests, every example is a sample test; the starter, both references and the size
// generator compile (with the same javac options as JavaRunService); brute and optimal pass every test with
// the comparison of Checker.java, each test under 2 s (the sandbox's limit per test), killed at 10 s;
// the optimal one runs under 2 s at every `scale` size (the fastest of several runs, like the
// harness), and the brute one is timed at the same sizes for comparison. Times are printed.
// SQL: the fields of ProblemBankTest.SQL_FIELDS, data set ids, covers, sample rows; schema + data set +
// both reference queries run in H2 (MySQL mode, the settings of SqlHarness), compared like
// SqlChecker.same; every example equals the reference's result, and the `tables` rows equal the sample data.
//
// --fill    write the outputs from the references into the file first: coding tests' `expected` and
//           examples' `output` from the optimal solution (only when brute agrees on every test); SQL
//           examples and `tables` rows from the reference query (only when both queries agree).
//           The file is written in the bank's format (2-space indent, newline at the end).
// --no-scale  skip the size measurements.
// --keep    keep the temp folder (printed). --tmp DIR (or BANK_CHECK_TMP): where the temp folder goes.
// --bank DIR  check another bank folder (with coding/ and sql/) instead of problems/.
//
// Java 17: $BANK_JAVA_HOME, else ~/.sdkman/candidates/java/current, else $JAVA_HOME, else `java` on PATH.
// H2: the version in backend/pom.xml, from ~/.m2. Exit 1 on any failure, one line per failure.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
let BANK = path.join(ROOT, 'problems');
const HELPER_SRC = path.join(ROOT, 'tools', 'bank-check', 'BankRun.java');

const CODING_FIELDS = ['v', 'id', 'kind', 'title', 'difficulty', 'topics', 'exp', 'statement', 'inputFormat',
  'outputFormat', 'constraints', 'examples', 'starter', 'tests', 'checker', 'complexity', 'solveMinutes',
  'reference', 'mistakes', 'edgeCases', 'followUp'];
const SQL_FIELDS = ['v', 'id', 'kind', 'title', 'difficulty', 'topics', 'exp', 'statement', 'outputFormat',
  'schema', 'tables', 'datasets', 'examples', 'ordered', 'check', 'solveMinutes', 'reference', 'mistakes',
  'edgeCases', 'followUp'];
const COVERS = ['nulls', 'ties', 'duplicates', 'empty'];
const CHECKERS = ['exact', 'tokens', 'float', 'lines-unordered'];
const DIFFICULTIES = ['easy', 'medium', 'hard'];
const EXP = ['fresher', '1-3', '3-6', '6+'];
const TOPICS = ['arrays', 'strings', 'hashing', 'two pointers', 'sliding window', 'stack', 'queue', 'linked list',
  'trees', 'binary search', 'heap', 'graphs', 'bfs', 'dfs', 'dynamic programming', 'greedy', 'sorting', 'intervals',
  'prefix sums', 'recursion', 'bit manipulation', 'math', 'design', 'topological sort'];
const ID = /^[a-z0-9][a-z0-9-]{0,79}$/;
const MAX_DATASETS = 20;
const TEST_LIMIT_MS = 2000; // JavaRunRequest's default timeMs, which ProblemBankTest uses
const KILL_MS = 10_000;
const SCALE_LIMIT_MS = 2000; // the plan's bar for the optimal solution at every size
const BRUTE_SCALE_MS = 3000;
const SQL_LIMIT_MS = 2000; // SqlRunRequest's default timeMs
const MINUTES = { coding: { easy: [15, 20], medium: [25, 35], hard: [40, 50] }, sql: { easy: [8, 10], medium: [12, 15], hard: [18, 20] } };
const MARK = '@@BANK@@';

// ---------- arguments ----------

const args = process.argv.slice(2);
const opt = { fill: false, scale: true, keep: false, tmp: process.env.BANK_CHECK_TMP || os.tmpdir(), ids: [] };
// (the --fill pass skips the size measurements: the check after it measures them)
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--fill') opt.fill = true;
  else if (a === '--no-scale') opt.scale = false;
  else if (a === '--keep') opt.keep = true;
  else if (a === '--tmp') opt.tmp = args[++i];
  else if (a === '--bank') BANK = path.resolve(args[++i]);
  else if (a === '-h' || a === '--help') {
    console.log('node tools/bank-check/bank-check.mjs [id…] [--fill] [--no-scale] [--keep] [--tmp DIR] [--bank DIR]');
    process.exit(0);
  } else if (a.startsWith('-')) {
    console.error(`unknown option ${a}`);
    process.exit(2);
  } else opt.ids.push(a.replace(/\.json$/, '').replace(/^.*\//, ''));
}

// ---------- output ----------

let failures = 0;
let warnings = 0;
// With --fill, a first pass only fills the files and shows only what is about filling; then the
// whole check runs again on the written files.
const aboutFill = (msg) => !opt.fill || msg.startsWith('--fill') || msg === 'written (--fill)';
function fail(p, msg) {
  if (!aboutFill(msg)) return;
  failures++;
  p.failed = true;
  console.log(`FAIL ${p.kind}/${p.id}: ${msg}`);
}
function warn(p, msg) {
  if (!aboutFill(msg)) return;
  warnings++;
  console.log(`warn ${p.kind}/${p.id}: ${msg}`);
}
function info(p, msg) {
  if (!aboutFill(msg)) return;
  console.log(`     ${p.kind}/${p.id}: ${msg}`);
}
const ms = (x) => (x >= 100 ? Math.round(x) : Math.round(x * 10) / 10) + ' ms';

// ---------- Java ----------

function javaHome() {
  const tries = [process.env.BANK_JAVA_HOME, path.join(os.homedir(), '.sdkman/candidates/java/current'), process.env.JAVA_HOME];
  for (const t of tries) {
    if (t && fs.existsSync(path.join(t, 'bin', 'javac'))) return path.join(t, 'bin');
  }
  return '';
}
const JBIN = javaHome();
const JAVA = JBIN ? path.join(JBIN, 'java') : 'java';
const JAVAC = JBIN ? path.join(JBIN, 'javac') : 'javac';

function h2Jar() {
  const pom = fs.readFileSync(path.join(ROOT, 'backend', 'pom.xml'), 'utf8');
  const m = /<artifactId>h2<\/artifactId>\s*<version>([^<]+)<\/version>/.exec(pom);
  const v = m ? m[1].trim() : '2.4.240';
  return path.join(os.homedir(), '.m2/repository/com/h2database/h2', v, `h2-${v}.jar`);
}

const JVM = ['-Xmx256m', '-XX:+UseSerialGC', '-XX:-UsePerfData', '-XX:MaxMetaspaceSize=128m', '-Duser.language=en', '-Dfile.encoding=UTF-8'];
let TMP;
let HELPER;

function helper(extraJvm, cp, helperArgs, timeoutMs) {
  const r = spawnSync(JAVA, [...JVM, ...extraJvm, '-cp', cp, 'BankRun', ...helperArgs],
    { encoding: 'utf8', timeout: timeoutMs, maxBuffer: 512 << 20, killSignal: 'SIGKILL' });
  const lines = [];
  for (const line of (r.stdout || '').split('\n')) {
    const at = line.indexOf(MARK);
    if (at < 0) continue;
    try {
      const o = JSON.parse(line.slice(at + MARK.length));
      if (o.kind === 'helper') throw new Error(`the checker's Java helper failed: ${o.error}`);
      lines.push(o);
    } catch (e) {
      if (e.message.startsWith('the checker')) throw e;
      // a line cut when the JVM was killed
    }
  }
  const timedOut = r.error?.code === 'ETIMEDOUT' || r.signal === 'SIGKILL';
  const why = timedOut ? 'timeout' : `exit ${r.status}${r.signal ? ' ' + r.signal : ''}: ${(r.stderr || '').trim().split('\n')[0] || 'no message'}`;
  return { lines, timedOut, why, stderr: r.stderr || '' };
}

/** Runs COUNT steps, restarting after a step that timed out or a JVM that died (like the sandbox runner). */
function steps(count, argsFrom, budgetFrom, cp) {
  const out = new Array(count).fill(null);
  let next = 0;
  while (next < count) {
    const r = helper([], cp, argsFrom(next), budgetFrom(next));
    for (const l of r.lines) {
      if (Number.isInteger(l.i) && l.i >= next && l.i < count) out[l.i] = l;
    }
    let k = next;
    while (k < count && out[k]) k++;
    if (k >= count) break;
    if (k > next && out[k - 1].kind === 'timeout') {
      next = k;
      continue;
    }
    out[k] = { i: k, kind: r.timedOut ? 'timeout' : 'crash', error: r.why };
    next = k + 1;
  }
  return out;
}

// ---------- Checker.java, ported ----------

// Character.isWhitespace (String.strip) and the regex \s (split("\\s+")) of Java.
const JWS = '\\t\\n\\u000B\\f\\r\\u001C-\\u001F \\u1680\\u2000-\\u2006\\u2008-\\u200A\\u2028\\u2029\\u205F\\u3000';
const stripTrailing = (s) => s.replace(new RegExp(`[${JWS}]+$`), '');
const strip = (s) => s.replace(new RegExp(`^[${JWS}]+|[${JWS}]+$`, 'g'), '');

function checkerLines(s) {
  const out = s.replaceAll('\r\n', '\n').split('\n').map(stripTrailing);
  while (out.length && out[out.length - 1] === '') out.pop();
  return out;
}
function tokens(s) {
  const t = strip(s);
  return t === '' ? [] : t.split(/[ \t\n\u000B\f\r]+/);
}
function javaDouble(s) {
  const m = /^[+-]?(NaN|Infinity|(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?)[fFdD]?$/.exec(s);
  if (!m) return null;
  return Number(s.replace(/[fFdD]$/, ''));
}
function floats(want, got) {
  if (want.length !== got.length) return false;
  for (let i = 0; i < want.length; i++) {
    if (want[i] === got[i]) continue;
    const a = javaDouble(want[i]);
    const b = javaDouble(got[i]);
    if (a === null || b === null || Number.isNaN(a) || Number.isNaN(b)) return false;
    if (Math.abs(a - b) > 1e-6 * Math.max(1, Math.abs(a))) return false;
  }
  return true;
}
function sameOutput(checker, expected, actual) {
  switch (checker) {
    case 'tokens': return isDeepStrictEqual(tokens(expected), tokens(actual));
    case 'float': return floats(tokens(expected), tokens(actual));
    case 'lines-unordered': {
      const sorted = (s) => checkerLines(s).map(strip).filter((l) => l !== '').sort();
      return isDeepStrictEqual(sorted(expected), sorted(actual));
    }
    default: return isDeepStrictEqual(checkerLines(expected), checkerLines(actual));
  }
}

// ---------- SqlChecker.same and canonical, ported ----------

/** A number as its value (BigDecimal, 6 decimal places HALF_UP, no trailing zeros); other text as it is. */
function canonical(v) {
  const t = strip(v);
  if (t === '' || !/[0-9.]$/.test(t)) return v;
  const m = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(t);
  if (!m || (m[2] === '' && !m[3])) return v;
  const exp = m[4] ? Number(m[4]) : 0;
  if (Math.abs(exp) > 1000) return v;
  const frac = m[3] || '';
  let unscaled = BigInt((m[1] === '-' ? '-' : '') + ((m[2] + frac) || '0'));
  let scale = frac.length - exp;
  if (scale <= 6) {
    unscaled *= 10n ** BigInt(6 - scale);
  } else {
    const d = 10n ** BigInt(scale - 6);
    const neg = unscaled < 0n;
    const abs = neg ? -unscaled : unscaled;
    let q = abs / d;
    if ((abs % d) * 2n >= d) q += 1n; // HALF_UP: halves go away from zero
    unscaled = neg ? -q : q;
  }
  scale = 6;
  if (unscaled === 0n) return '0';
  while (unscaled % 10n === 0n) {
    unscaled /= 10n;
    scale--;
  }
  const neg = unscaled < 0n;
  let digits = (neg ? -unscaled : unscaled).toString();
  if (scale <= 0) digits += '0'.repeat(-scale);
  else {
    if (digits.length <= scale) digits = '0'.repeat(scale - digits.length + 1) + digits;
    digits = digits.slice(0, digits.length - scale) + '.' + digits.slice(digits.length - scale);
  }
  return (neg ? '-' : '') + digits;
}
const asText = (v) => (typeof v === 'string' ? v : JSON.stringify(v));
function rowKeys(rows) {
  return rows.map((row) => row.map((v) => (v === null ? '\u0000NULL' : canonical(asText(v))) + '\u0001').join(''));
}
function sameResult(yours, expected, ordered) {
  const yt = Array.isArray(yours.columns);
  const et = Array.isArray(expected.columns);
  if (!yt || !et) return !yt && !et && yours.updated === expected.updated;
  if (yours.columns.length !== expected.columns.length) return false;
  const a = rowKeys(yours.rows);
  const b = rowKeys(expected.rows);
  if (!ordered) {
    a.sort();
    b.sort();
  }
  return isDeepStrictEqual(a, b);
}

/** SqlRunRequest.oneStatement: the statement without its closing semicolon, or null when there are two. */
function oneStatement(sql) {
  const n = sql.length;
  let i = 0;
  let end = -1;
  while (i < n) {
    const c = sql[i];
    if (c === "'" || c === '"' || c === '`') {
      let j = i + 1;
      while (j < n) {
        if (sql[j] === c) {
          if (j + 1 < n && sql[j + 1] === c) {
            j += 2;
            continue;
          }
          break;
        }
        j++;
      }
      i = j + 1;
    } else if (sql.startsWith('--', i)) {
      const j = sql.indexOf('\n', i);
      i = j < 0 ? n : j + 1;
    } else if (sql.startsWith('/*', i)) {
      const j = sql.indexOf('*/', i + 2);
      i = j < 0 ? n : j + 2;
    } else if (c === ';') {
      if (end < 0) end = i;
      i++;
    } else {
      if (end >= 0 && !/\s/.test(c)) return null;
      i++;
    }
  }
  return strip(end < 0 ? sql : sql.slice(0, end));
}

// ---------- Complexity.java, ported (printed only) ----------

const CANDIDATES = [
  ['O(1)', () => 0], ['O(log n)', (n) => Math.log(Math.log(n))], ['O(n)', Math.log],
  ['O(n log n)', (n) => Math.log(n) + Math.log(Math.log(n))], ['O(n²)', (n) => 2 * Math.log(n)],
  ['O(n² log n)', (n) => 2 * Math.log(n) + Math.log(Math.log(n))], ['O(n³)', (n) => 3 * Math.log(n)],
  ['O(2ⁿ)', (n) => n * Math.log(2), true]];
function estimate(points, fixedMs) {
  const minMs = Math.min(...points.map((p) => p.ms));
  const fixed = Math.max(0, Math.min(fixedMs, 0.9 * minMs));
  const use = points.filter((p) => p.ms - fixed >= 2 && p.n >= 3).map((p) => ({ n: p.n, ms: p.ms - fixed }));
  if (use.length < 2) return 'too fast to measure';
  const maxN = Math.max(...use.map((p) => p.n));
  let best = null;
  let bestErr = Infinity;
  for (const [name, f, smallOnly] of CANDIDATES) {
    if (smallOnly && maxN > 64) continue;
    let mean = 0;
    for (const p of use) mean += Math.log(p.ms) - f(p.n);
    mean /= use.length;
    let err = 0;
    for (const p of use) err += (Math.log(p.ms) - f(p.n) - mean) ** 2;
    if (err < bestErr - 1e-12) {
      bestErr = err;
      best = name;
    }
  }
  return best;
}

// ---------- loading ----------

function load() {
  const all = [];
  for (const kind of ['coding', 'sql']) {
    const dir = path.join(BANK, kind);
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json')).sort()) {
      const id = f.slice(0, -5);
      if (opt.ids.length && !opt.ids.includes(id)) continue;
      const file = path.join(dir, f);
      const text = fs.readFileSync(file, 'utf8');
      const p = { kind, id, file, text, failed: false };
      try {
        p.json = JSON.parse(text);
      } catch (e) {
        fail(p, `not valid JSON: ${e.message}`);
      }
      all.push(p);
    }
  }
  for (const id of opt.ids) {
    if (!all.some((p) => p.id === id)) {
      failures++;
      console.log(`FAIL ${id}: no problem with this id in problems/coding or problems/sql`);
    }
  }
  return all;
}

function writeProblem(p) {
  const text = JSON.stringify(p.json, null, 2) + '\n';
  if (text === p.text) return;
  const tmp = p.file + '.tmp';
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, p.file);
  p.text = text;
  info(p, 'written (--fill)');
}

// ---------- field checks ----------

const isStr = (v) => typeof v === 'string' && v.trim() !== '';
const isList = (v) => Array.isArray(v) && v.length > 0;

function common(p, fields) {
  const j = p.json;
  if (!j || typeof j !== 'object' || Array.isArray(j)) return fail(p, 'the file is not a JSON object');
  if (!ID.test(p.id)) fail(p, 'the file name is not a valid id (lower-case letters, digits and -)');
  if (j.id !== p.id) fail(p, `id "${j.id}" is not the file name`);
  if (j.kind !== p.kind) fail(p, `kind "${j.kind}" is not the folder ${p.kind}`);
  for (const f of fields) if (!(f in j)) fail(p, `missing ${f}`);
  const order = p.kind === 'coding' && 'scale' in j ? [...fields.slice(0, 15), 'scale', ...fields.slice(15)] : fields;
  for (const k of Object.keys(j)) {
    if (k === 'practiceLink') fail(p, 'leave practiceLink out (the plan, rule 2)');
    else if (!order.includes(k)) fail(p, `unknown field ${k}`);
  }
  const keys = Object.keys(j).filter((k) => order.includes(k));
  if (!isDeepStrictEqual(keys, order.filter((k) => k in j))) fail(p, `fields are not in the bank's order: ${order.join(', ')}`);
  if (p.text !== JSON.stringify(j, null, 2) + '\n') fail(p, "the file is not in the bank's format (2-space indent, newline at the end); --fill rewrites it");
  if (j.v !== 1) fail(p, 'v must be 1');
  if (!DIFFICULTIES.includes(j.difficulty)) fail(p, `difficulty must be one of ${DIFFICULTIES.join(', ')}`);
  for (const f of ['title', 'statement', 'outputFormat', 'followUp']) if (f in j && !isStr(j[f])) fail(p, `${f} must be non-empty text`);
  if (!isList(j.topics) || !j.topics.every(isStr)) fail(p, 'topics must list words');
  else if (p.kind === 'coding') {
    for (const t of j.topics) if (!TOPICS.includes(t)) warn(p, `topic "${t}" is not in the plan's list`);
  }
  if (!isList(j.exp) || !j.exp.every((e) => EXP.includes(e))) fail(p, `exp must list values from ${EXP.join(', ')}`);
  else if (new Set(j.exp).size !== j.exp.length) fail(p, 'exp has a value twice');
  else {
    const fit = { easy: ['fresher', '1-3'], medium: ['fresher', '1-3', '3-6'], hard: ['3-6', '6+'] }[j.difficulty];
    if (fit && !j.exp.every((e) => fit.includes(e))) warn(p, `exp ${j.exp.join(', ')} is unusual for ${j.difficulty}`);
  }
  if (!Number.isInteger(j.solveMinutes) || j.solveMinutes < 1) fail(p, 'solveMinutes must be a whole number of minutes');
  else {
    const r = MINUTES[p.kind][j.difficulty];
    if (r && (j.solveMinutes < r[0] || j.solveMinutes > r[1])) warn(p, `solveMinutes ${j.solveMinutes} is outside ${r[0]}–${r[1]} for ${j.difficulty}`);
  }
  for (const f of ['mistakes', 'edgeCases']) if (!isList(j[f]) || !j[f].every(isStr)) fail(p, `${f} must list texts`);
  if (p.kind === 'coding') {
    if (isList(j.mistakes) && (j.mistakes.length < 3 || j.mistakes.length > 5)) warn(p, `${j.mistakes.length} mistakes (the plan says 3–5)`);
    if (isList(j.edgeCases) && (j.edgeCases.length < 3 || j.edgeCases.length > 6)) warn(p, `${j.edgeCases.length} edge cases (the plan says 3–6)`);
  }
  const ref = j.reference;
  if (!ref || typeof ref !== 'object') fail(p, 'reference must be an object');
  else if (!isStr(ref.explanation)) fail(p, 'reference.explanation must be non-empty text');
}

function codingFields(p) {
  const j = p.json;
  common(p, CODING_FIELDS);
  if (!j || typeof j !== 'object') return;
  if (!isStr(j.inputFormat)) fail(p, 'inputFormat must be non-empty text');
  if (!isList(j.constraints) || !j.constraints.every(isStr)) fail(p, 'constraints must list texts');
  if (!CHECKERS.includes(j.checker)) fail(p, `checker must be one of ${CHECKERS.join(', ')}`);
  const tests = Array.isArray(j.tests) ? j.tests : [];
  if (!tests.length) fail(p, 'tests must list tests');
  const ids = new Set();
  for (const t of tests) {
    if (!t || !isStr(t.id) || typeof t.input !== 'string' || typeof t.expected !== 'string' || typeof t.hidden !== 'boolean') {
      fail(p, `test ${JSON.stringify(t?.id)} needs id, input, expected and hidden`);
      continue;
    }
    if (ids.has(t.id)) fail(p, `test id ${t.id} is used twice`);
    ids.add(t.id);
  }
  const samples = tests.filter((t) => t && t.hidden === false).length;
  const hidden = tests.length - samples;
  if (samples < 1 || hidden < 3) fail(p, `needs at least 1 sample and 3 hidden tests (has ${samples} and ${hidden})`);
  else if (samples > 3 || hidden < 5 || hidden > 9) warn(p, `${samples} samples and ${hidden} hidden tests (the plan says 1–3 and 5–9)`);
  const examples = Array.isArray(j.examples) ? j.examples : [];
  if (!examples.length) fail(p, 'examples must list examples');
  examples.forEach((e, k) => {
    if (!e || typeof e.input !== 'string' || typeof e.output !== 'string' || !isStr(e.explain)) {
      return fail(p, `example ${k + 1} needs input, output and explain`);
    }
    const shown = tests.some((t) => t && t.hidden === false && t.input === e.input && typeof t.expected === 'string'
      && sameOutput(j.checker, t.expected, e.output));
    if (!shown) fail(p, `example ${k + 1} is not also a sample test (same input, same output)`);
  });
  const ref = j.reference || {};
  for (const f of ['brute', 'optimal']) if (!isStr(ref[f])) fail(p, `reference.${f} must be Java code`);
  if (isStr(ref.brute) && ref.brute === ref.optimal) fail(p, 'reference.brute and reference.optimal are the same code');
  if (!isStr(j.starter)) fail(p, 'starter must be Java code');
  else if (!j.starter.includes('Write your code here')) fail(p, 'the starter has no "Write your code here" comment');
  for (const [name, code] of [['starter', j.starter], ['reference.brute', ref.brute], ['reference.optimal', ref.optimal]]) {
    if (isStr(code) && !/\bpublic\s+(final\s+)?class\s+Main\b/.test(code)) fail(p, `${name} has no public class Main`);
  }
  const c = j.complexity;
  for (const w of ['optimal', 'brute']) {
    if (!c || !c[w] || !isStr(c[w].time) || !isStr(c[w].space)) fail(p, `complexity.${w} needs time and space`);
  }
  if ('scale' in j) {
    const s = j.scale;
    if (!s || !isStr(s.generator) || !/\bpublic\s+(final\s+)?class\s+Gen\b/.test(s.generator)) fail(p, 'scale.generator must be Java code with public class Gen');
    if (!s || !Array.isArray(s.sizes) || !s.sizes.length || s.sizes.length > 8 || !s.sizes.every((n) => Number.isInteger(n) && n >= 1 && n <= 10_000_000)) {
      fail(p, 'scale.sizes must list 1 to 8 whole numbers from 1 to 10,000,000');
    } else if (s.sizes.length !== 3 || !s.sizes.every((n, k) => k === 0 || n > s.sizes[k - 1])) {
      warn(p, 'scale.sizes: the plan asks for 3 growing sizes');
    }
    if (s && isStr(s.generator) && /new\s+(java\.util\.)?Random\s*\(\s*\)/.test(s.generator)) fail(p, 'the generator uses Random without a seed');
  } else {
    warn(p, 'no scale (leave it out only when size makes no sense)');
  }
}

function sqlFields(p) {
  const j = p.json;
  common(p, SQL_FIELDS);
  if (!j || typeof j !== 'object') return;
  if (!isStr(j.schema)) fail(p, 'schema must be the CREATE TABLE statements');
  const schema = (j.schema || '').toLowerCase();
  const tables = Array.isArray(j.tables) ? j.tables : [];
  if (!tables.length) fail(p, 'tables must list the tables to show');
  for (const t of tables) {
    if (!t || !isStr(t.name)) {
      fail(p, 'each table needs a name');
      continue;
    }
    if (!schema.includes(t.name.toLowerCase())) fail(p, `table ${t.name} is not in the schema`);
    if (!isList(t.columns) || !t.columns.every((c) => c && isStr(c.name) && isStr(c.type))) fail(p, `table ${t.name}: columns need a name and a type`);
    if (!isList(t.rows)) fail(p, `table ${t.name} has no sample rows to show`);
    else {
      t.rows.forEach((row, k) => {
        if (!Array.isArray(row) || row.length !== (t.columns || []).length) fail(p, `table ${t.name}, row ${k + 1}: not one value per column`);
      });
    }
  }
  const ds = Array.isArray(j.datasets) ? j.datasets : [];
  const ids = new Set();
  for (const d of ds) {
    if (!d || !isStr(d.id) || typeof d.sql !== 'string' || typeof d.hidden !== 'boolean' || !Array.isArray(d.covers)) {
      fail(p, `data set ${JSON.stringify(d?.id)} needs id, sql, hidden and covers`);
      continue;
    }
    if (ids.has(d.id)) fail(p, `data set id ${d.id} is used twice`);
    ids.add(d.id);
    for (const c of d.covers) if (!COVERS.includes(c)) fail(p, `data set ${d.id}: covers "${c}" is not one of ${COVERS.join(', ')}`);
  }
  const samples = ds.filter((d) => d && d.hidden === false).length;
  const hidden = ds.length - samples;
  if (samples < 1 || hidden < 3) fail(p, `needs at least 1 sample and 3 hidden data sets (has ${samples} and ${hidden})`);
  if (ds.length > MAX_DATASETS) fail(p, `at most ${MAX_DATASETS} data sets`);
  const examples = Array.isArray(j.examples) ? j.examples : [];
  if (!examples.length) fail(p, 'examples must list examples');
  examples.forEach((e, k) => {
    if (!e || !isStr(e.dataset) || !Array.isArray(e.columns) || !Array.isArray(e.rows) || !isStr(e.explain)) {
      return fail(p, `example ${k + 1} needs dataset, columns, rows and explain`);
    }
    const d = ds.find((x) => x && x.id === e.dataset);
    if (!d) fail(p, `example ${k + 1}: no data set ${e.dataset}`);
    else if (d.hidden) fail(p, `example ${k + 1} uses hidden data set ${e.dataset}`);
    e.rows.forEach((row, r) => {
      if (!Array.isArray(row) || row.length !== e.columns.length) fail(p, `example ${k + 1}, row ${r + 1}: not one value per column`);
    });
  });
  if (typeof j.ordered !== 'boolean') fail(p, 'ordered must be true or false');
  if (j.check !== null && typeof j.check !== 'string') fail(p, 'check must be null or a SELECT');
  if (typeof j.check === 'string') warn(p, 'check is set: the plan has only SELECT problems (check null)');
  const ref = j.reference || {};
  for (const f of ['query', 'other']) {
    if (!isStr(ref[f])) fail(p, `reference.${f} must be a query`);
    else if (oneStatement(ref[f]) === null) fail(p, `reference.${f} has more than one statement`);
  }
  const norm = (q) => (q || '').replace(/\s+/g, ' ').trim().toLowerCase();
  if (isStr(ref.query) && norm(ref.query) === norm(ref.other)) fail(p, 'reference.query and reference.other are the same query');
  if (typeof j.check === 'string' && oneStatement(j.check) === null) fail(p, 'check has more than one statement');
}

// ---------- coding runs ----------

function compileAll(coding) {
  const jobs = [];
  for (const p of coding) {
    const j = p.json;
    const ref = j.reference || {};
    const add = (what, file, code) => {
      if (!isStr(code)) return;
      const src = path.join(p.dir, `${what}-src`, file);
      fs.mkdirSync(path.dirname(src), { recursive: true });
      fs.writeFileSync(src, code);
      jobs.push({ p, what, src, out: path.join(p.dir, what) });
    };
    add('starter', 'Main.java', j.starter);
    add('brute', 'Main.java', ref.brute);
    add('optimal', 'Main.java', ref.optimal);
    if (j.scale && isStr(j.scale.generator)) add('gen', 'Gen.java', j.scale.generator);
  }
  if (!jobs.length) return;
  const list = path.join(TMP, 'compile.txt');
  fs.writeFileSync(list, jobs.map((x) => `${x.src}\t${x.out}`).join('\n') + '\n');
  const r = helper(['-Xmx512m'], HELPER, ['compile', list], 60_000 + jobs.length * 10_000);
  const done = new Map(r.lines.map((l) => [l.i, l]));
  jobs.forEach((x, i) => {
    const l = done.get(i);
    const name = x.what === 'gen' ? 'the size generator' : x.what === 'starter' ? 'the starter' : `reference.${x.what}`;
    if (!l) fail(x.p, `${name}: compiling stopped (${r.why})`);
    else if (!l.ok) fail(x.p, `${name} does not compile: ${l.error.replaceAll(path.dirname(x.src) + path.sep, '').replace(/\n/g, ' | ')}`);
    else x.p.compiled = { ...(x.p.compiled || {}), [x.what]: x.out };
  });
}

function runTests(p, what) {
  const tests = p.json.tests;
  const dir = path.join(p.dir, `tests-${what}`);
  fs.mkdirSync(dir, { recursive: true });
  tests.forEach((t, i) => fs.writeFileSync(path.join(dir, `${i}.in`), t.input));
  const res = steps(tests.length, (from) => ['tests', p.compiled[what], dir, String(from), String(tests.length), String(KILL_MS)],
    (from) => 15_000 + (tests.length - from) * (KILL_MS + 500), HELPER);
  return res.map((r, i) => ({ ...r, out: fs.existsSync(path.join(dir, `${i}.out`)) ? fs.readFileSync(path.join(dir, `${i}.out`), 'utf8') : '' }));
}

function checkCoding(p) {
  const j = p.json;
  if (!p.compiled?.brute || !p.compiled?.optimal || !Array.isArray(j.tests) || !j.tests.length) return;
  const runs = {};
  for (const what of ['brute', 'optimal']) runs[what] = runTests(p, what);
  const runsOk = (what) => runs[what].every((r) => r.kind === 'ok');
  if (opt.fill) {
    if (!runsOk('brute') || !runsOk('optimal')) fail(p, '--fill: a reference did not run on every test, so nothing was filled');
    else {
      const differ = j.tests.findIndex((t, i) => !sameOutput(j.checker, runs.optimal[i].out, runs.brute[i].out));
      if (differ >= 0) fail(p, `--fill: brute and optimal disagree on test ${j.tests[differ].id}, so nothing was filled`);
      else {
        j.tests.forEach((t, i) => { t.expected = runs.optimal[i].out; });
        for (const e of j.examples || []) {
          const t = j.tests.find((x) => x.hidden === false && x.input === e.input);
          if (t) e.output = t.expected;
        }
        writeProblem(p);
      }
    }
  }
  const summary = [];
  for (const what of ['brute', 'optimal']) {
    let passed = 0;
    let max = 0;
    j.tests.forEach((t, i) => {
      const r = runs[what][i];
      if (r.kind === 'timeout') return fail(p, `reference.${what} took over ${KILL_MS / 1000} s on test ${t.id}`);
      if (r.kind !== 'ok') return fail(p, `reference.${what} failed on test ${t.id}: ${r.kind}${r.error ? ' ' + r.error : ''}`);
      max = Math.max(max, r.ms);
      if (r.ms > TEST_LIMIT_MS) fail(p, `reference.${what} took ${ms(r.ms)} on test ${t.id}; the sandbox's limit per test is ${TEST_LIMIT_MS / 1000} s`);
      if (!sameOutput(j.checker, t.expected, r.out)) {
        const show = (s) => JSON.stringify(s.length > 80 ? s.slice(0, 80) + '…' : s);
        return fail(p, `reference.${what} gives a wrong answer on test ${t.id}: expected ${show(t.expected)}, got ${show(r.out)}`);
      }
      passed++;
    });
    summary.push(`${what} ${passed}/${j.tests.length} (slowest ${ms(max)})`);
  }
  info(p, `tests: ${summary.join(', ')}`);
  if (opt.scale && !opt.fill && j.scale && p.compiled.gen) checkScale(p);
}

function scaleRun(p, what, mode, limit) {
  const sizes = [...p.json.scale.sizes].sort((a, b) => a - b);
  const r = helper([], HELPER, ['scale', p.compiled[what], p.compiled.gen, String(limit), sizes.join(','), mode],
    15_000 + sizes.length * (mode === 'fastest' ? 4 : 1) * (limit + 2000) + sizes.length * 20_000);
  const base = r.lines.find((l) => 'base' in l);
  return { sizes, points: r.lines.filter((l) => 'n' in l), base: base ? base.base : 0, why: r.why };
}

function checkScale(p) {
  const o = scaleRun(p, 'optimal', 'fastest', KILL_MS);
  const good = [];
  for (const n of o.sizes) {
    const l = o.points.find((x) => x.n === n);
    if (!l) {
      fail(p, `scale: the run stopped before n = ${n} (${o.why})`);
      break;
    }
    if (l.gen) {
      fail(p, `scale: the generator failed at n = ${n}: ${l.kind}${l.error ? ' ' + l.error : ''}`);
      break;
    }
    if (l.kind !== 'ok') {
      fail(p, `scale: reference.optimal failed at n = ${n}: ${l.kind}${l.error ? ' ' + l.error : ''}`);
      break;
    }
    if (l.ms > SCALE_LIMIT_MS) fail(p, `scale: reference.optimal takes ${ms(l.ms)} at n = ${n} (the bar is ${SCALE_LIMIT_MS / 1000} s)`);
    good.push({ n, ms: l.ms, bytes: l.bytes });
  }
  if (good.length !== o.sizes.length) return;
  const declared = p.json.complexity?.optimal?.time;
  info(p, `scale optimal: ${good.map((g) => `${g.n} → ${ms(g.ms)}`).join(', ')} (estimate ${estimate(good, o.base)}, declared ${declared}; largest input ${(good[good.length - 1].bytes / 1e6).toFixed(1)} MB)`);
  const b = scaleRun(p, 'brute', 'once', BRUTE_SCALE_MS);
  const parts = [];
  let slower = false;
  for (const n of b.sizes) {
    const l = b.points.find((x) => x.n === n);
    if (!l) break;
    if (l.kind === 'timeout') {
      parts.push(`${n} → over ${BRUTE_SCALE_MS / 1000} s`);
      slower = true;
      break;
    }
    if (l.kind !== 'ok') {
      parts.push(`${n} → ${l.kind}`);
      break;
    }
    parts.push(`${n} → ${ms(l.ms)}`);
    const g = good.find((x) => x.n === n);
    if (g && l.ms >= 3 * g.ms && l.ms >= 20) slower = true;
  }
  info(p, `scale brute (one run each): ${parts.join(', ') || 'no point'}`);
  if (!slower) warn(p, 'scale: the brute solution is not clearly slower at these sizes; pick bigger sizes');
}

// ---------- SQL runs ----------

function checkSql(p) {
  const j = p.json;
  const ds = j.datasets;
  const ref = j.reference || {};
  const q1 = oneStatement(ref.query || '');
  const q2 = oneStatement(ref.other || '');
  if (!isStr(j.schema) || !isList(ds) || !isStr(q1) || !isStr(q2) || !ds.every((d) => d && typeof d.sql === 'string')) return;
  const dir = path.join(p.dir, 'sql');
  fs.mkdirSync(path.join(dir, 'data'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'query'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'schema.sql'), j.schema);
  ds.forEach((d, i) => fs.writeFileSync(path.join(dir, 'data', `${i}.sql`), d.sql));
  fs.writeFileSync(path.join(dir, 'query', 'query.sql'), q1);
  fs.writeFileSync(path.join(dir, 'query', 'other.sql'), q2);
  const check = typeof j.check === 'string' && j.check.trim() ? oneStatement(j.check) : null;
  if (check) fs.writeFileSync(path.join(dir, 'query', 'check.sql'), check);
  const chk = check ? 'query/check.sql' : '-';
  const jobs = [];
  ds.forEach((d, i) => {
    jobs.push({ d: i, which: 'query', line: `${i}\tquery/query.sql\t${chk}` });
    jobs.push({ d: i, which: 'other', line: `${i}\tquery/other.sql\t${chk}` });
  });
  const sample = ds.findIndex((d) => d.id === 'sample' && !d.hidden) >= 0 ? ds.findIndex((d) => d.id === 'sample') : ds.findIndex((d) => !d.hidden);
  const tables = (Array.isArray(j.tables) ? j.tables : []).filter((t) => t && /^[A-Za-z_][A-Za-z0-9_]*$/.test(t.name || ''));
  tables.forEach((t, k) => {
    fs.writeFileSync(path.join(dir, 'query', `table-${k}.sql`), `SELECT * FROM ${t.name}`);
    jobs.push({ d: sample, which: 'table', t, line: `${sample}\tquery/table-${k}.sql\t-` });
  });
  fs.writeFileSync(path.join(dir, 'jobs'), jobs.map((x) => x.line).join('\n') + '\n');
  const cp = `${HELPER}${path.delimiter}${h2Jar()}`;
  const res = steps(jobs.length, (from) => ['sql', dir, String(from), String(jobs.length), String(SQL_LIMIT_MS)],
    (from) => 20_000 + (jobs.length - from) * (SQL_LIMIT_MS + 1000), cp);
  const result = (which, i) => res[jobs.findIndex((x) => x.which === which && x.d === i)];
  const err = (r) => (r.kind === 'timeout' ? `time limit (${SQL_LIMIT_MS / 1000} s)` : `${r.where ? r.where + ': ' : ''}${r.error || r.kind}`);

  let agree = true;
  let slowest = 0;
  ds.forEach((d, i) => {
    const a = result('query', i);
    const b = result('other', i);
    if (a.kind !== 'ok') {
      agree = false;
      return fail(p, `reference.query fails on data set ${d.id}: ${err(a)}`);
    }
    if (b.kind !== 'ok') {
      agree = false;
      return fail(p, `reference.other fails on data set ${d.id}: ${err(b)}`);
    }
    slowest = Math.max(slowest, a.ms || 0, b.ms || 0);
    if (!sameResult(b, a, j.ordered === true)) {
      agree = false;
      fail(p, `the two reference queries differ on data set ${d.id}: query gives ${JSON.stringify(a.rows).slice(0, 120)}, other gives ${JSON.stringify(b.rows).slice(0, 120)}`);
    }
  });

  const typed = (r) => r.rows.map((row) => row.map((v, k) => (v === null ? null : r.kinds?.[k] === 'int' && /^-?\d{1,15}$/.test(v) ? Number(v) : v)));
  if (opt.fill) {
    if (!agree) fail(p, '--fill: the reference queries do not agree on every data set, so nothing was filled');
    else {
      for (const e of j.examples || []) {
        const i = ds.findIndex((d) => d.id === e.dataset);
        if (i < 0) continue;
        const r = result('query', i);
        e.columns = r.columns;
        e.rows = typed(r);
      }
      tables.forEach((t) => {
        const r = res[jobs.findIndex((x) => x.which === 'table' && x.t === t)];
        if (r && r.kind === 'ok') t.rows = typed(r);
      });
      writeProblem(p);
    }
  }

  for (const [k, e] of (j.examples || []).entries()) {
    const i = ds.findIndex((d) => d.id === e?.dataset);
    if (i < 0 || !Array.isArray(e.columns) || !Array.isArray(e.rows)) continue;
    const r = result('query', i);
    if (r.kind !== 'ok') continue;
    if (!isDeepStrictEqual(r.columns, e.columns)) fail(p, `example ${k + 1}: columns ${JSON.stringify(e.columns)}, but the reference gives ${JSON.stringify(r.columns)}`);
    else if (!sameResult(e, r, j.ordered === true)) fail(p, `example ${k + 1}: the rows are not the reference's result ${JSON.stringify(r.rows).slice(0, 200)}`);
  }
  for (const t of tables) {
    const r = res[jobs.findIndex((x) => x.which === 'table' && x.t === t)];
    if (r.kind !== 'ok') {
      fail(p, `table ${t.name}: SELECT * on the sample data set fails: ${err(r)}`);
      continue;
    }
    const names = (t.columns || []).map((c) => String(c?.name).toLowerCase());
    if (!isDeepStrictEqual(names, r.columns.map((c) => c.toLowerCase()))) fail(p, `table ${t.name}: the columns shown are ${names.join(', ')}, the schema has ${r.columns.join(', ')}`);
    else if (Array.isArray(t.rows) && !sameResult({ columns: names, rows: t.rows }, r, false)) fail(p, `table ${t.name}: the rows shown are not the rows of data set ${ds[sample].id}`);
  }
  const covers = [...new Set(ds.flatMap((d) => d.covers || []))];
  const missing = COVERS.filter((c) => !covers.includes(c));
  info(p, `${ds.length} data sets, both queries agree${agree ? '' : ' NOT everywhere'} (slowest ${ms(slowest)}); covers ${covers.join(', ') || 'nothing'}${missing.length ? `; not covered: ${missing.join(', ')}` : ''}`);
}

// ---------- main ----------

function main() {
  const problems = load();
  fs.mkdirSync(opt.tmp, { recursive: true });
  TMP = fs.mkdtempSync(path.join(opt.tmp, 'bank-check-'));
  try {
    const v = spawnSync(JAVA, ['-version'], { encoding: 'utf8' });
    const ver = /version "(\d+)/.exec(v.stderr || '');
    if (!ver || Number(ver[1]) < 17) {
      console.log(`FAIL: Java 17 or newer is needed (${JAVA}: ${ver ? ver[1] : 'not found'}); set BANK_JAVA_HOME`);
      process.exit(1);
    }
    HELPER = path.join(TMP, 'helper');
    const c = spawnSync(JAVAC, ['-encoding', 'UTF-8', '-nowarn', '-d', HELPER, HELPER_SRC], { encoding: 'utf8' });
    if (c.status !== 0) {
      console.log(`FAIL: the checker's Java helper does not compile: ${c.stderr}`);
      process.exit(1);
    }
    if (problems.some((p) => p.kind === 'sql') && !fs.existsSync(h2Jar())) {
      console.log(`FAIL: the H2 jar is missing: ${h2Jar()} (run mvn package in backend/ once)`);
      process.exit(1);
    }
    for (const p of problems) {
      p.dir = path.join(TMP, p.kind, p.id);
      fs.mkdirSync(p.dir, { recursive: true });
      if (!p.json) continue;
      if (p.kind === 'coding') codingFields(p);
      else sqlFields(p);
    }
    const coding = problems.filter((p) => p.kind === 'coding' && p.json && typeof p.json === 'object');
    compileAll(coding);
    for (const p of problems) {
      if (!p.json || typeof p.json !== 'object') continue;
      try {
        if (p.kind === 'coding') checkCoding(p);
        else checkSql(p);
      } catch (e) {
        fail(p, e.message);
      }
      if (!opt.fill) console.log(`${p.failed ? 'FAIL' : 'ok  '} ${p.kind}/${p.id}`);
    }
    const bad = problems.filter((p) => p.failed).length;
    if (!opt.fill) console.log(`\n${problems.length} problems checked: ${problems.length - bad} ok, ${bad} failed (${failures} failures, ${warnings} warnings)`);
  } finally {
    if (opt.keep) console.log(`temp folder kept: ${TMP}`);
    else fs.rmSync(TMP, { recursive: true, force: true });
  }
  if (opt.fill) {
    // The check itself, on the files as they are now.
    console.log('--fill done; checking:\n');
    const again = spawnSync(process.execPath, [fileURLToPath(import.meta.url), ...args.filter((a) => a !== '--fill')], { stdio: 'inherit' });
    process.exit(failures || again.status !== 0 ? 1 : 0);
  }
  process.exit(failures ? 1 : 0);
}

main();
