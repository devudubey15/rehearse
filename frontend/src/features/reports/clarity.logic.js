// Words that were not clear (ENG-07): after the interview, the mic on local system listens to each recorded answer
// again (POST /api/speech/listen), and the page compares three texts of the answer: what was sent, what the mic wrote
// before the user typed into it (heard), and what the second listen heard. No AI. The accent is never judged, it is
// never an English mistake and it lowers no score. All rules here are drafts (2026-12-28).
import * as RC from '../../logic.js';

const {str, isObj} = RC;
const list = v => (Array.isArray(v) ? v : []);

/** At most this many words are shown and saved (the most frequent first). */
const CLARITY_MAX = 10;
/** A word the second listen heard with less confidence than this counts as unsure (draft). */
const UNCLEAR_BELOW = 0.5;
/** A changed place longer than this many words is a rewrite, not one unclear word (draft). */
const BLOCK_MAX = 3;
/** The longest answer compared, in words (the comparison grows with the square of it). */
const WORDS_MAX = 1500;

const FILLERS = new Set(('um umm uh uhh er erm ah aah hmm mm like basically actually so okay ok yeah yes no right well ' +
  'means matlab toh haan na ki hai').split(' '));
/** Short common words: the mic often drops or swaps them, so they say little about how clear a word was. */
const SMALL = new Set(('a an the is are was were be been am to of in on at it its and or but if i we you he she they ' +
  'them this that these those for with as by do did does has have had my me our your his her their not can will ' +
  'would there here then than from what which who how when where why all any some one').split(' '));

const key = w => String(w || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
/** A word without the marks around it: "buckets," → "buckets". */
const bare = w => String(w || '').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');

/** The words of a text: [{raw, k, start}] where start is true at the start of a sentence. */
function tokensOf(text) {
  const out = [];
  let start = true;
  for (const raw of str(text, 100000).split(/\s+/)) {
    if (!raw) continue;
    const k = key(raw);
    if (k) out.push({raw: bare(raw), k, start});
    start = /[.!?]["')\]]*$/.test(raw);
    if (out.length >= WORDS_MAX) break;
  }
  return out;
}

/**
 * Names, numbers and filler words are left out (ENG-07), and short common words too. A word in Title case inside a
 * sentence is taken as a name, unless the interviewer said it (so "Java" in a Java question stays).
 */
function leftOut(t, asked) {
  if (t.k.length < 2 || /\d/.test(t.k) || FILLERS.has(t.k) || SMALL.has(t.k)) return true;
  return !t.start && /^\p{Lu}\p{Ll}+$/u.test(t.raw) && !asked.has(t.k);
}

/**
 * Lines up two lists of keys (the longest common part). → [{a: [i…], b: [j…]}], one entry per place: equal places
 * have one index on each side; changed places have the indexes of both sides (either may be empty).
 */
function align(a, b) {
  const n = a.length, m = b.length;
  const L = Array.from({length: n + 1}, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = [];
  let i = 0, j = 0, open = null;
  const close = () => { if (open) { out.push(open); open = null; } };
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) { close(); out.push({a: [i], b: [j], same: true}); i++; j++; continue; }
    if (!open) open = {a: [], b: [], same: false};
    if (j >= m || (i < n && L[i + 1][j] >= L[i][j + 1])) open.a.push(i++);
    else open.b.push(j++);
  }
  close();
  // "hash map" and "hashmap" are the same words
  for (const p of out) if (!p.same && p.a.length && p.b.length && p.a.map(x => a[x]).join('') === p.b.map(x => b[x]).join('')) p.same = true;
  return out;
}

/** Where each sent word is in the recording: index → {start, end}, from the second listen; neighbours fill gaps. */
function timesOf(sentTokens, places, heardWords) {
  const at = new Array(sentTokens.length).fill(null);
  for (const p of places) {
    if (!p.b.length) continue;
    const s = heardWords[p.b[0]], e = heardWords[p.b[p.b.length - 1]];
    for (const i of p.a) at[i] = {start: s.start, end: e.end};
  }
  for (let i = 0; i < at.length; i++) {
    if (at[i]) continue;
    let before = null, after = null;
    for (let k = i - 1; k >= 0 && !before; k--) before = at[k];
    for (let k = i + 1; k < at.length && !after; k++) after = at[k];
    if (before || after) at[i] = {start: before ? before.end : Math.max(0, after.start - 1), end: after ? after.start : before.end + 1};
  }
  return at;
}

const round2 = x => Math.round(x * 100) / 100;

/**
 * One spoken answer's unclear words. turn: the scorecard's user turn ({n, text, heard?}); heard: the second listen's
 * words [{w, start, end, c?}]; asked: the keys of the interviewer's words. → [{i, w, heard, start, end, why}]
 */
function unclearOfAnswer(turn, heard, asked) {
  const sent = tokensOf(turn.text);
  if (!sent.length) return [];
  const words = list(heard).filter(w => isObj(w) && key(w.w) && Number.isFinite(w.start) && Number.isFinite(w.end)).slice(0, WORDS_MAX);
  const places = align(sent.map(t => t.k), words.map(w => key(w.w)));
  const at = timesOf(sent, places, words);
  const found = new Map();
  const add = (i, why, heardAs) => {
    if (found.has(i) || leftOut(sent[i], asked) || !at[i]) return;
    found.set(i, {i, w: sent[i].raw, heard: heardAs, start: round2(at[i].start), end: round2(Math.max(at[i].end, at[i].start)), why});
  };
  // 1. typed: the user changed the mic's word by typing (the word sent is what was meant)
  const mic = typeof turn.heard === 'string' ? tokensOf(turn.heard) : null;
  if (mic && mic.length) {
    for (const p of align(sent.map(t => t.k), mic.map(t => t.k))) {
      if (p.same || !p.a.length || !p.b.length || p.a.length > BLOCK_MAX || p.b.length > BLOCK_MAX) continue;
      const as = p.b.map(j => mic[j].raw).join(' ');
      for (const i of p.a) add(i, 'typed', as);
    }
  }
  // 2. differs: the second listen heard another word in that place
  for (const p of places) {
    if (p.same || !p.a.length || !p.b.length || p.a.length > BLOCK_MAX || p.b.length > BLOCK_MAX) continue;
    const as = p.b.map(j => bare(words[j].w)).join(' ');
    for (const i of p.a) add(i, 'differs', as);
  }
  // 3. unsure: the same word, heard with low confidence
  for (const p of places) {
    if (!p.same || p.a.length !== 1 || p.b.length !== 1) continue;
    const c = words[p.b[0]].c;
    if (Number.isFinite(c) && c < UNCLEAR_BELOW) add(p.a[0], 'unsure', '');
  }
  return [...found.values()].sort((x, y) => x.i - y.i);
}

/**
 * The PUT /api/scorecards/{id}/clarity body. sc: the scorecard; listens: Map of turn number → the second listen's
 * words; qOf: Map of turn number → question index. Words are counted once per answer place; the same word in
 * several places is one item with its count (times), the most frequent first. → {words, count}
 */
function clarityOf(sc, listens, qOf) {
  const asked = new Set();
  for (const t of list(sc && sc.turns)) if (t && t.who !== 'me') for (const w of tokensOf(t.text)) asked.add(w.k);
  const items = new Map();
  let order = 0;
  for (const t of list(sc && sc.turns)) {
    if (!t || t.who !== 'me' || t.via !== 'voice' || !Number.isInteger(t.n) || !listens.has(t.n)) continue;
    for (const u of unclearOfAnswer(t, listens.get(t.n), asked)) {
      const k = key(u.w), had = items.get(k);
      if (had) { had.times++; continue; }
      const item = {w: str(u.w, 100), q: qOf.has(t.n) ? qOf.get(t.n) : 0, n: t.n, start: u.start, end: u.end, why: u.why, times: 1, order: order++};
      if (u.heard && key(u.heard) !== k) item.heard = str(u.heard, 200);
      items.set(k, item);
    }
  }
  const all = [...items.values()].sort((a, b) => b.times - a.times || a.order - b.order);
  return {words: all.slice(0, CLARITY_MAX).map(({order: _o, ...w}) => w), count: all.length};
}

/** The answers the second listen can hear: spoken, numbered and with a saved recording. recs: Set of turn numbers. */
function clarityTurns(sc, recs) {
  return list(sc && sc.turns).filter(t => t && t.who === 'me' && t.via === 'voice' && Number.isInteger(t.n) && recs && recs.has(t.n));
}

/** The words around an unclear word in its answer, for the list: "… keeps the keys in a HashMap so the lookup …". */
function clarityLine(sc, item) {
  const t = list(sc && sc.turns).find(x => x && x.who === 'me' && x.n === item.n);
  const words = str(t && t.text, 100000).split(/\s+/).filter(Boolean);
  const k = key(item.w), at = words.findIndex(w => key(w) === k);
  if (at < 0) return '';
  const from = Math.max(0, at - 6), to = Math.min(words.length, at + 7);
  return (from > 0 ? '… ' : '') + words.slice(from, to).join(' ') + (to < words.length ? ' …' : '');
}

const WHY_TEXT = {typed: 'You fixed it by typing', differs: 'The second listen heard', unsure: 'Heard, but not clearly'};

/** "Words that were not clear" for the scorecard (null when there is nothing to show: no second listen yet). */
function clarityView(sc) {
  const c = (((sc || {}).evaluation || {}).english || {}).clarity;
  if (!isObj(c) || !Array.isArray(c.words)) return null;
  return {count: Number(c.count) || 0, words: c.words.filter(isObj).map((w, i) => ({...w, i, line: clarityLine(sc, w),
    note: w.why === 'unsure' ? WHY_TEXT.unsure : WHY_TEXT[w.why] ? WHY_TEXT[w.why] + (w.heard ? ' “' + w.heard + '”' : '') : ''}))};
}

/** The section's line: "3 words" or "All clear". */
function clarityLineOf(view) {
  if (!view) return '';
  return view.count ? view.count + (view.count === 1 ? ' word' : ' words') : 'All clear';
}

export {CLARITY_MAX, UNCLEAR_BELOW, clarityOf, clarityTurns, clarityLine, clarityView, clarityLineOf, unclearOfAnswer};
