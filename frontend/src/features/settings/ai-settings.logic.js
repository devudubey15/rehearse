// AI settings (AI-03, AI-12, AI-32, AI-33, PRIV-08): the backup list as shown, usage lines, the AI left today
// chip, default models, free-setup texts. Pure: now is passed in.
import * as RC from '../../logic.js';

const {str} = RC;
const n0 = v => (Number.isFinite(Number(v)) && v !== null && v !== "" ? Number(v) : 0);

/** Draft cost of one interview with its scorecard (AI-34: under ~100k tokens; calls are a guess until AI-23 is measured). */
const INTERVIEW_COST = {tokens: 100000, requests: 50};

const ADD_DESC = {
  'claude-code': 'Claude Code found on this computer · no key needed',
  anthropic: 'Needs a key · you pay for what you use',
  openai: 'Needs a key · you pay for what you use',
  gemini: 'Free tier, a key from Google AI Studio',
  groq: 'Free tier, a key from Groq',
  openrouter: 'Needs a key · one key for models from many companies',
  ollama: 'AI on this computer · works offline',
  custom: 'Your own server, such as LM Studio · needs its address',
};
const FREE_DESC = {
  gemini: 'Free, with a daily limit. Also reads scanned PDFs.',
  groq: 'Free, with a daily limit. Very fast.',
  openrouter: 'One key for models from many companies. Some models are free, with a daily limit.',
  ollama: 'Runs on this computer: no limit, works without the internet. Slow on a laptop without a GPU.',
};
/** AI-10 (decided on 2026-12-24): "Ready" only after a check passed. */
const CHECK_STATUS = {ok: '✓ Ready', not_checked: 'Not checked yet', bad_key: 'Key does not work', needs_plan: 'Needs a plan or card', failed: 'No model works'};
const NOT_READY = {no_key: 'Needs a key', no_model: 'Needs a model', no_base: 'Needs an address', cli_missing: 'Not installed'};

const keyOf = p => (p && (p.account || p.id)) || '';
const provById = (config, id) => ((config && config.providers) || []).find(p => keyOf(p) === id) || null;
const usageById = (usage, id) => ((usage && usage.providers) || []).find(u => u.account === id) || null;

/** The short tag next to a provider's name (the "Free?" column, AI-33). */
function providerTag(p) {
  if (p.id === 'claude-code') return 'Subscription';
  if (p.id === 'ollama') return 'On this computer';
  if (p.free === 'yes') return 'Free';
  if (p.free === 'some') return 'Some models free';
  if (p.free === 'trial') return 'Free trial';
  if (p.free === 'depends') return 'Depends';
  return 'Pay per use';
}
const providerDesc = p => ADD_DESC[p.id] || p.freeNote || '';
const freeDesc = p => FREE_DESC[p.id] || p.freeNote || '';

/** Free tiers may train on data (PRIV-08): the server's line once the policy is checked, else a neutral pointer. */
function trainingNote(p) {
  if ((p.free !== 'yes' && p.free !== 'some' && p.free !== 'trial') || p.id === 'ollama') return '';
  return p.training || `Free tier: ${p.name} may keep what you send or use it for training. Read its terms before you send your notes.`;
}

/** The "Good to know" lines of a provider: {note (highlighted), extra}. */
function goodToKnow(p) {
  const out = {note: trainingNote(p), extra: []};
  if (p.id === 'claude-code') out.extra.push('Uses Claude Code on this computer. There is nothing to enter here.');
  out.extra.push(p.vision ? 'Reads images: yes, so scanned PDFs work.' : 'Reads images: no. Scanned PDFs go to the next AI that can.');
  return out;
}

/** Ollama is the last resort (AI-20): it always stays at the end. */
function ollamaLast(list) {
  const out = list.filter(id => id !== 'ollama');
  return list.includes('ollama') ? out.concat('ollama') : out;
}

/** The list the page shows: the saved chain, or (nothing saved yet) every ready provider in table order. */
function effectiveChain(config) {
  const have = new Set(((config && config.providers) || []).map(keyOf));
  const chain = ((config && config.chain) || []).filter(id => have.has(id));
  if (chain.length) return chain;
  return ollamaLast(((config && config.providers) || []).filter(p => p.ready).map(keyOf));
}

/** Moves id to position `to` (0-based). Ollama stays last. Returns a new list. */
function moveInChain(list, id, to) {
  const from = list.indexOf(id);
  if (from < 0 || to < 0 || to >= list.length || from === to) return list.slice();
  const out = list.slice();
  out.splice(from, 1);
  out.splice(to, 0, id);
  return ollamaLast(out);
}

/** Role of the row at index i of n: Main, Backup, or Last resort (the last of several). */
const roleOf = (i, n) => (i === 0 ? 'Main' : (i === n - 1 && n > 1 ? 'Last resort' : 'Backup'));

const hhmm = ts => { const d = new Date(ts); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
const fmtNum = n => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
function fmtShort(n, tokens) {
  if (!tokens) return fmtNum(n);
  if (n >= 1000000) return (Math.round(n / 100000) / 10) + 'M';
  if (n >= 1000) return Math.round(n / 1000) + 'k';
  return String(Math.round(n));
}

/** One short line when no daily number is known (AI-32): what the AI tells, or that it tells nothing. */
function shortLimit(p) {
  if (p.id === 'gemini') return 'Gemini tells its daily limit when it is reached';
  if (p.id === 'cohere') return 'trial key: 1,000 calls a month';
  return p.limitNote && /tells/.test(p.limitNote) ? p.name + ' tells its limit in its replies' : p.name + ' does not tell its limit, the app counts what you use';
}
/** The Daily limit step under Open (AI-32): where the number comes from. Nothing is typed. */
function limitText(p, u) {
  const lim = u && u.limit;
  const n = (v, w) => Number.isFinite(v) && v > 0 ? fmtNum(v) + ' ' + w : '';
  const nums = lim ? [n(lim.requests, 'requests'), n(lim.tokens, 'tokens')].filter(Boolean).join(' and ') + ' a day' : '';
  if (lim && lim.source === 'provider') return p.name + ' told the app its limit: ' + nums + '.';
  if (lim && lim.source === 'user') return 'Your own limit: ' + nums + '.';
  if (lim && lim.source === 'learned') {
    const d = n0(lim.samples) || 1;
    return `Learned by the app: about ${nums}. That is what you used on the ${d === 1 ? 'day' : d + ' days'} ${p.name} said its limit ran out, in the last 7 days.`;
  }
  if (p.limitNote) return p.limitNote;
  return p.name + ' does not tell its limit. The app counts the requests and tokens you use.';
}

/** The status chip of a row (AI-10). */
function statusOf(p, u, now) {
  if (u && Number.isFinite(u.pausedUntil) && u.pausedUntil > now) return 'Limit reached';
  if (p.ready) return CHECK_STATUS[p.check] || '✓ Ready';
  if (p.notReady === 'no_base' && isCloudflare(p)) return 'Needs an account ID';
  return NOT_READY[p.notReady] || 'Not ready';
}

/* Cloudflare Workers AI (AI-40, decided on 2026-12-24): the user types only the Account ID; the app builds the address. */
const isCloudflare = p => String((p && (p.provider || p.id)) || '').split('.')[0] === 'cloudflare';
const cfBase = id => 'https://api.cloudflare.com/client/v4/accounts/' + id + '/ai/v1';
/** The account ID in a saved address, or "". */
const cfIdOfBase = base => (String(base || '').match(/\/accounts\/([0-9a-f]{32})\/ai\/v1\/?$/i) || ['', ''])[1].toLowerCase();
/** The account ID from what was typed: the ID itself, or any Cloudflare link that holds it. {id} or {error}. */
function cfAccountId(text) {
  const t = String(text || '').trim();
  if (/^[0-9a-f]{32}$/i.test(t)) return {id: t.toLowerCase()};
  const m = t.match(/(?:\/accounts\/|dash\.cloudflare\.com\/)([0-9a-f]{32})(?![0-9a-f])/i);
  if (m) return {id: m[1].toLowerCase()};
  const where = 'Find it in the Cloudflare dashboard: AI › Workers AI › Use REST API › Account ID.';
  if (/tokens\/verify/i.test(t)) return {error: 'That link only checks that your token works. The app needs your Account ID instead. ' + where};
  if (!t) return {error: 'Enter your Account ID. ' + where};
  return {error: 'An Account ID is 32 letters and numbers (0–9 and a–f). ' + where};
}

/** What is left today for one provider: the metrics that have a limit, with remaining and share. */
function metricsOf(u) {
  const out = [];
  if (!u || !u.limit) return out;
  for (const [k, label, tokens] of [['requests', 'Requests', false], ['tokens', 'Tokens', true]]) {
    const lim = u.limit[k];
    if (!Number.isFinite(lim) || lim <= 0) continue;
    const rem = u.remaining && Number.isFinite(u.remaining[k]) ? u.remaining[k] : Math.max(0, lim - n0(u[k]));
    out.push({k, label, tokens, lim, rem: Math.max(0, Math.min(lim, rem))});
  }
  return out;
}

/**
 * The usage line of a provider (AI-32): {share, label, strong, rest} with a bar, or {line} without one.
 */
function usageInfo(p, u, now) {
  const paused = u && Number.isFinite(u.pausedUntil) && u.pausedUntil > now ? u.pausedUntil : 0;
  const ms = metricsOf(u);
  if (ms.length) {
    const m = ms.slice().sort((a, b) => a.rem / a.lim - b.rem / b.lim)[0];
    const refill = u.resetAt ? ' · refills at ' + hhmm(u.resetAt) : '';
    const learned = u.limit && u.limit.source === 'learned' ? n0(u.limit.samples) || 1 : 0;
    const src = u.remaining && u.remaining.source === 'provider' ? ' · reported by ' + p.name : u.limit && u.limit.source === 'published' ? ' · ' + p.name + '\'s published free limit'
      : learned ? ` · learned from ${learned === 1 ? '1 day' : learned + ' days'} it ran out` : ' · counted by the app';
    if (paused) return {line: 'Limit reached, opens at ' + hhmm(paused)};
    return {share: m.rem / m.lim, label: m.label + ': ', strong: fmtShort(m.rem, m.tokens) + ' of ' + fmtShort(m.lim, m.tokens) + ' left today', rest: refill + src};
  }
  if (paused) return {line: 'Limit reached, opens at ' + hhmm(paused) + (p.id === 'claude-code' ? ' · uses your Claude subscription, no key needed' : '')};
  if (p.id === 'ollama') return {line: 'No limit · works without the internet · slow on a laptop without a GPU'};
  if (p.id === 'claude-code') return {line: 'Uses your Claude subscription, no key needed · it shows only when the limit is reached'};
  const used = u ? n0(u.requests) : 0;
  return {line: (used ? `Used ${used} request${used === 1 ? '' : 's'} today` : 'Not used yet') + (p.free === 'no' ? ' · you pay for what you use' : ' · ' + shortLimit(p))};
}

/**
 * How much all the AIs together give in a day (AI-41): each ready AI of the list, how many 20-minute interviews its
 * daily limit allows (INTERVIEW_COST), and where that number comes from. perDay is null when it is not known.
 * Returns {total, rows: [{id, name, perDay, from}], unknown}.
 */
function dailyTotal(config, usage) {
  const rows = [];
  let total = 0, unknown = 0;
  effectiveChain(config).map(id => provById(config, id)).filter(p => p && p.ready).forEach(p => {
    const u = usageById(usage, keyOf(p));
    const ms = metricsOf(u);
    let perDay = null, from;
    if (ms.length) {
      perDay = Math.min(...ms.map(m => m.lim / (m.tokens ? INTERVIEW_COST.tokens : INTERVIEW_COST.requests)));
      total += perDay;
      const src = u.limit.source, d = n0(u.limit.samples) || 1;
      from = src === 'provider' ? 'its own numbers' : src === 'learned' ? `learned from ${d === 1 ? '1 day' : d + ' days'}` : src === 'published' ? 'its published free limit' : 'your own limit';
    } else if (p.id === 'ollama') from = 'no limit, on this computer';
    else if (p.id === 'claude-code') from = 'your subscription, not told';
    else if (p.free === 'no') from = 'you pay for what you use';
    else { from = 'not known yet'; unknown++; }
    rows.push({id: keyOf(p), name: p.name, perDay, from});
  });
  return {total: Math.round(total), rows, unknown};
}

/**
 * The AI left today chip (AI-32): interviews left of the interviews today's limits allow, worked out from the
 * limits and INTERVIEW_COST. Only providers that are ready and have a known limit are counted.
 * Returns {left, total, rows, mode: 'count'|'free'|'none'|'out'}.
 */
function interviewsLeft(config, usage, now) {
  const ids = effectiveChain(config);
  const ready = ids.map(id => provById(config, id)).filter(p => p && p.ready);
  const rows = [];
  let left = 0, total = 0, counted = 0, open = 0;
  ready.forEach((p, i) => {
    const u = usageById(usage, keyOf(p));
    const info = usageInfo(p, u, now);
    const ms = metricsOf(u);
    const paused = u && Number.isFinite(u.pausedUntil) && u.pausedUntil > now;
    if (ms.length) {
      counted++;
      const per = k => ms.map(m => (k === 'lim' ? m.lim : m.rem) / (m.tokens ? INTERVIEW_COST.tokens : INTERVIEW_COST.requests));
      total += Math.min(...per('lim'));
      left += paused ? 0 : Math.min(...per('rem'));
    } else if (!paused) open++;
    rows.push({name: p.name, role: roleOf(i, ready.length), share: info.share != null ? info.share : null,
      text: info.line || (info.label + info.strong + info.rest)});
  });
  const L = Math.floor(left + 1e-9), T = Math.max(Math.round(total), L);
  if (!ready.length) return {left: null, total: 0, rows, mode: 'none'};
  if (counted) return {left: L, total: T, rows, mode: L > 0 || open ? 'count' : 'out'};
  return {left: null, total: 0, rows, mode: open ? 'free' : 'out'};
}

/** A whole number from 1 up, or null (the limit boxes: empty clears). */
function parseCount(s) {
  const n = parseInt(String(s == null ? '' : s).replace(/[^0-9]/g, ''), 10);
  return Number.isFinite(n) && n >= 1 && n <= 1e12 ? n : null;
}
const keyLooksOk = s => str(s).trim().length >= 8;

const NOISE = /preview|exp|tts|image|audio|embed|guard|whisper|moderation|realtime|transcribe|vision|search|instruct-\d|thinking/i;
function choose(list, re, not) {
  const ok = list.filter(m => re.test(m) && !(not && not.test(m)));
  const clean = ok.filter(m => !NOISE.test(m));
  return (clean.length ? clean : ok).slice().sort().reverse()[0] || '';
}

/**
 * Default models for the slots still empty (AI-04): from the provider's model list, by plain name rules.
 * current = {fast, main, best}. Returns the full {fast, main, best}; filled slots are kept.
 */
function pickModels(id, list, current) {
  list = (list || []).map(String);
  const cur = Object.assign({fast: '', main: '', best: ''}, current || {});
  let fast = '', main = '', best = '';
  if (id === 'gemini') {
    fast = choose(list, /flash-lite/); main = choose(list, /flash/, /lite/); best = choose(list, /pro/);
  } else if (id === 'groq') {
    fast = choose(list, /8b/); main = choose(list, /70b/); best = choose(list, /gpt-oss-120b|120b|70b/);
  } else if (id === 'openai') {
    fast = choose(list, /mini|nano/, /^o\d/); main = choose(list, /^gpt-4o$|^gpt-4\.1$|^gpt-5$/); best = choose(list, /^gpt-4\.1$|^gpt-5$|^o\d$/);
  } else if (id === 'anthropic') {
    fast = choose(list, /haiku/); main = choose(list, /sonnet/); best = choose(list, /opus/);
  }
  const any = list.find(m => !NOISE.test(m)) || list[0] || '';
  main = main || fast || best || any;
  fast = fast || main;
  best = best || main;
  return {fast: cur.fast || fast, main: cur.main || main, best: cur.best || best};
}

/**
 * Fast, Main and Best from the models a key check found working (AI-38): Fast is the quickest light model, Main the
 * newest full model (a final one before a preview), Best a Pro or larger one, else Main. A slot whose current model
 * works is kept. ok = [{model, ms}], current = {fast, main, best}, works = model → true.
 */
/** What kind a model is by its name (AI-38): 'light' (lite, mini, 8b…), 'big' (pro, large, 70b…) or 'full'. */
const KIND_LIGHT = /(^|[-_/.:])(lite|mini|small|nano|instant|[1-9]b)(?=[-_.:]|$)/i;
const KIND_BIG = /(^|[-_/.:])(pro|large|opus|ultra|max|70b|120b|235b|405b)(?=[-_.:]|$)/i;
const modelKind = m => (KIND_LIGHT.test(m) ? 'light' : KIND_BIG.test(m) ? 'big' : 'full');

function pickWorking(ok, current, works) {
  const cur = Object.assign({fast: '', main: '', best: ''}, current || {});
  const list = (ok || []).filter(r => r && r.model);
  if (!list.length) return cur;
  const ver = m => { const x = /(\d+(?:\.\d+)?)/.exec(m); return x ? parseFloat(x[1]) : 0; };
  const ms = r => (Number.isFinite(r.ms) ? r.ms : 1e9);
  // whole name parts only: "gemini" holds "mini"
  const LIGHT = KIND_LIGHT, BIG = KIND_BIG, PREVIEW = /preview|exp|beta/i;
  const byFast = (a, b) => ms(a) - ms(b);
  const byNew = (a, b) => (PREVIEW.test(a.model) ? 1 : 0) - (PREVIEW.test(b.model) ? 1 : 0) || ver(b.model) - ver(a.model) || ms(a) - ms(b);
  const light = list.filter(r => LIGHT.test(r.model)), big = list.filter(r => BIG.test(r.model) && !LIGHT.test(r.model));
  const full = list.filter(r => !LIGHT.test(r.model) && !BIG.test(r.model));
  const fast = (light.length ? light : list).slice().sort(byFast)[0].model;
  const main = (full.length ? full : list.filter(r => !LIGHT.test(r.model)).length ? list.filter(r => !LIGHT.test(r.model)) : list).slice().sort(byNew)[0].model;
  const best = big.length ? big.slice().sort(byNew)[0].model : main;
  const pick = {fast, main, best};
  // a working model already in a slot stays only when it is the kind that slot wants
  const keep = k => cur[k] && works && works[cur[k]] && modelKind(cur[k]) === modelKind(pick[k]);
  return {fast: keep('fast') ? cur.fast : fast, main: keep('main') ? cur.main : main, best: keep('best') ? cur.best : best};
}

export {
  isCloudflare, cfBase, cfIdOfBase, cfAccountId, INTERVIEW_COST, pickWorking, modelKind, keyOf as aiKey,
  provById, usageById, providerTag, providerDesc, freeDesc, trainingNote, goodToKnow, dailyTotal, ollamaLast,
  effectiveChain, moveInChain, roleOf, hhmm, statusOf, usageInfo, limitText, shortLimit, interviewsLeft,
  parseCount, keyLooksOk, pickModels,
};
