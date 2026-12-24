// Small text helpers shared by the engine: safe field readers, loose JSON, filler words, token estimates.

/** A trimmed string of at most n chars (numbers become strings), else ''. */
const str = (v, n) => typeof v === 'string' ? v.trim().slice(0, n) : typeof v === 'number' && Number.isFinite(v) ? String(v) : '';
/** At most n non-empty strings of at most m chars each. */
const arr = (v, n, m) => (Array.isArray(v) ? v : []).filter(x => typeof x === 'string' && x.trim()).slice(0, n).map(x => x.trim().slice(0, m));
/** A number clamped to lo…hi, or null when missing or not a number. */
const num = (v, lo, hi) => {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null;
  const x = Number(v);
  return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : null;
};
const bool = v => v === true || v === 'true';
const round1 = x => Math.round(x * 10) / 10;
const words = t => (String(t || '').match(/\S+/g) || []).length;
/** Cuts text to n chars with an ellipsis. */
const clip = (t, n) => { t = String(t || ''); return t.length > n ? t.slice(0, Math.max(0, n - 1)).trimEnd() + '…' : t; };
/** Rough token count: 1 token ≈ 4 characters (docs/product/03-notes.md). */
const estimateTokens = t => Math.ceil(String(t || '').length / 4);
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);

const FILLERS = ['um', 'umm', 'uh', 'uhh', 'erm', 'basically', 'actually', 'like', 'you know', 'i mean', 'kind of', 'sort of', 'so yeah', 'matlab'];
const FILLER_RES = FILLERS.map(f => [f, new RegExp('(^|[^a-z\'])' + f.replace(/ /g, '\\s+') + '(?=$|[^a-z\'])', 'g')]);
const HEDGES = ['i think', 'maybe', 'i guess', 'probably', 'not sure', 'i am not sure', 'i believe', 'perhaps'];
const HEDGE_RES = HEDGES.map(f => new RegExp('(^|[^a-z\'])' + f.replace(/ /g, '\\s+') + '(?=$|[^a-z\'])', 'g'));

/** Filler words in a text: {total, by: {word: count}}. */
function countFillers(t) {
  const s = String(t || '').toLowerCase(), by = {};
  let total = 0;
  for (const [f, re] of FILLER_RES) {
    const n = (s.match(re) || []).length;
    if (n) { by[f] = n; total += n; }
  }
  return {total, by};
}

/** Unsure phrases ("I think", "maybe"), for the confidence figures (PROG-08). */
function countHedges(t) {
  const s = String(t || '').toLowerCase();
  return HEDGE_RES.reduce((n, re) => n + (s.match(re) || []).length, 0);
}

/** JSON from an AI reply: plain, in a ``` fence, or the first {…} / […] inside other text. Null if none. */
function parseJSONLoose(s) {
  s = String(s || '').trim();
  const tries = [s];
  const f = /```(?:json)?\s*([\s\S]*?)```/i.exec(s);
  if (f) tries.push(f[1]);
  const a = s.search(/[[{]/), b = Math.max(s.lastIndexOf('}'), s.lastIndexOf(']'));
  if (a >= 0 && b > a) tries.push(s.slice(a, b + 1));
  for (const t of tries) { try { return JSON.parse(t); } catch (e) { /* try the next form */ } }
  return null;
}

/** Spoken text without markdown marks and wrapping quotes. */
const cleanSay = t => String(t || '').replace(/\*\*|__|`/g, '').replace(/^\s*["“]|["”]\s*$/g, '').trim();

Object.assign(RC, {str, arr, num, bool, round1, words, clip, estimateTokens, isObj, FILLERS, countFillers, countHedges, parseJSONLoose, cleanSay});
