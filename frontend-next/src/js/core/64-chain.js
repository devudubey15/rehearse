// The backup list in action (AI-12 to AI-21, AI-31): one AI job runs on the first ready provider; when it
// fails it runs again on the next one, by itself. Pure: chat, sleep and now are injected.

/** Model tier per job and speed (SETUP-10, AI-06). Jobs: turn, plan, topic, report, ocr, check. */
const TIERS = {
  fast: {turn: 'quick', plan: 'default', topic: 'quick', report: 'default', ocr: 'default', check: 'quick'},
  balanced: {turn: 'default', plan: 'default', topic: 'default', report: 'default', ocr: 'default', check: 'default'},
  best: {turn: 'default', plan: 'complex', topic: 'default', report: 'complex', ocr: 'default', check: 'default'},
};
const tierFor = (speed, job) => (TIERS[speed] || TIERS.fast)[job] || 'default';

/** Waits longer than this are not waited out by themselves (AI-31, draft 15 minutes). */
const AI_WAIT_MAX_MS = 15 * 60 * 1000;
/** A limit that opens within this time is waited for on the same provider (AI-16). */
const AI_SHORT_WAIT_MS = 10 * 1000;

/**
 * The providers to try, in backup order (AI-12): config.chain first, then (when the chain is empty)
 * every ready provider. usage: GET /api/ai/usage (optional) for pausedUntil (AI-17).
 * Returns [{id, name, vision, pausedUntil}] of ready providers only.
 */
function aiOrder(config, usage, need) {
  const providers = (config && Array.isArray(config.providers) ? config.providers : []).filter(p => p && p.ready && (!need || !need.vision || p.vision));
  const chain = config && Array.isArray(config.chain) ? config.chain : [];
  const paused = {};
  for (const u of (usage && Array.isArray(usage.providers) ? usage.providers : [])) if (u && Number.isFinite(u.pausedUntil)) paused[u.account] = u.pausedUntil;
  const key = p => p.account || p.id;
  const inChain = chain.length ? providers.filter(p => chain.includes(key(p))).sort((a, b) => chain.indexOf(key(a)) - chain.indexOf(key(b))) : providers;
  return inChain.map(p => ({id: key(p), name: p.name || p.id, vision: !!p.vision, pausedUntil: paused[key(p)] || null}));
}

/** Errors worth one more try on the same provider (AI-16). */
const shortRetry = (e, now) => (e.code === 'upstream_error' && (e.reason === 'network' || e.reason === 'timeout')) ||
  (e.code === 'rate_limited' && Number.isFinite(e.retryAt) && e.retryAt - now <= AI_SHORT_WAIT_MS);
const isNetworkError = e => !!e && e.code === 'upstream_error' && (e.reason === 'network' || e.reason === 'timeout');

/**
 * createAiRunner({chat, sleep, now}) → {run}. chat is api.chat. run(job):
 *   job = {providers: from aiOrder, tier, prompt | parts, images, signal,
 *          accept(text) → true when the reply is usable (a wrong format counts as a failure, AI-13),
 *          onText({text, provider}) while streaming, onRestart({provider, from}) before another provider starts
 *          (the page drops the unfinished text, AI-15), onPaused(id, until) when a limit is learned (AI-17)}
 * Resolves {text, provider, model, id, tried: [ids], switched: true when not the first provider}.
 * Rejects with the cancelled error as it came, or an Error with code 'all_failed' (AI-21) and
 * {errors: [{provider, code, reason, message}], waitUntil, waitProvider (the earliest limit that opens again, AI-31),
 *  offline: true when every provider failed with a network error, needsSetup: true when no provider was ready}.
 */
function createAiRunner(o) {
  const chat = o.chat, sleep = o.sleep || (ms => new Promise(r => setTimeout(r, ms))), now = o.now || (() => Date.now());
  async function run(job) {
    const list = (job.providers || []).slice();
    const errors = [], tried = [];
    let first = null, started = false;
    const paused = {};
    for (const p of list) {
      if (p.pausedUntil && p.pausedUntil > now() + AI_SHORT_WAIT_MS) { paused[p.id] = p.pausedUntil; errors.push({provider: p.id, code: 'rate_limited', reason: 'paused', message: 'At its limit.'}); continue; }
      for (let attempt = 0; attempt < 2; attempt++) {
        if (job.signal && job.signal.aborted) throw cancelledError();
        if (started && job.onRestart) job.onRestart({provider: p.id, from: tried[tried.length - 1] || null});
        started = true;
        if (!tried.includes(p.id)) tried.push(p.id);
        if (!first) first = p.id;
        try {
          const r = await chat({provider: p.id, tier: job.tier, prompt: job.prompt, parts: job.parts, images: job.images, signal: job.signal,
            onText: job.onText ? (x => job.onText({text: x.text, provider: p.id})) : undefined});
          if (job.accept && !job.accept(r.text)) { errors.push({provider: p.id, code: 'bad_format', message: 'The reply was not in the expected format.'}); break; }
          return {text: r.text, provider: p.id, model: r.model || null, id: r.id || null, tried, switched: p.id !== first};
        } catch (e) {
          if (e && e.code === 'cancelled') throw e;
          const err = {provider: p.id, code: (e && e.code) || 'upstream_error', reason: e && e.reason, message: (e && e.message) || 'The AI did not answer.'};
          if (e && e.code === 'rate_limited' && Number.isFinite(e.retryAt)) {
            paused[p.id] = e.retryAt;
            if (job.onPaused) job.onPaused(p.id, e.retryAt);
          }
          if (attempt === 0 && e && shortRetry(e, now())) {
            const wait = e.code === 'rate_limited' ? Math.max(0, e.retryAt - now()) : 1500;
            await sleep(wait);
            continue;
          }
          errors.push(err);
          break;
        }
      }
    }
    const all = new Error(list.length ? 'Every AI in your list failed.' : 'No AI is set up.');
    all.code = 'all_failed';
    all.errors = errors;
    all.needsSetup = !list.length;
    all.offline = errors.length > 0 && errors.every(isNetworkError);
    let waitUntil = null, waitProvider = null;
    for (const [id, t] of Object.entries(paused)) if (t > now() && (waitUntil === null || t < waitUntil)) { waitUntil = t; waitProvider = id; }
    all.waitUntil = waitUntil;
    all.waitProvider = waitProvider;
    throw all;
  }
  function cancelledError() { const e = new Error('Stopped.'); e.code = 'cancelled'; return e; }
  return {run};
}

/** What to show after every AI failed: 'setup', 'wait' (opens within 15 min), 'long' (later), or 'error' (AI-21, AI-31). */
function failureKind(err, nowMs) {
  if (!err || err.code !== 'all_failed') return 'error';
  if (err.needsSetup) return 'setup';
  if (err.waitUntil && err.waitUntil > nowMs) return err.waitUntil - nowMs <= AI_WAIT_MAX_MS ? 'wait' : 'long';
  return 'error';
}

Object.assign(RC, {TIERS, tierFor, AI_WAIT_MAX_MS, AI_SHORT_WAIT_MS, aiOrder, isNetworkError, createAiRunner, failureKind});
