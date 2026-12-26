// AI calls on the page: the backup list (AI-12, AI-13), limits learned on the way (AI-17), and the count of
// calls per AI for the scorecard (AI-19). Every screen that calls the AI for a job uses AI.run.
import * as C from '../../logic.js';
import {api} from '../../shared/api.js';
import {setAiChip} from '../../shared/shell.js';


export const AI = (() => {
  const runner = C.createAiRunner({chat: req => api.chat(req)});
  let cfg = null, usage = null, loadedAt = 0;
  const paused = {};   // provider → until (learned in this page; the server also stores it)

  /** Reads the providers and limits again when older than 30 s (or always with force). */
  async function load(force) {
    if (!force && cfg && Date.now() - loadedAt < 30000) return cfg;
    const [c, u] = await Promise.all([api.get('/api/config'), api.get('/api/ai/usage').catch(() => null)]);
    cfg = c; usage = u; loadedAt = Date.now();
    return cfg;
  }

  /** The ready providers in backup order, with what this page learned about limits. */
  function order(need) {
    return C.aiOrder(cfg, usage, need).map(p => Object.assign({}, p, {pausedUntil: Math.max(p.pausedUntil || 0, paused[p.id] || 0) || null}));
  }

  const nameOf = id => {
    const p = cfg && (cfg.providers || []).find(x => (x.account || x.id) === id);
    return p ? p.name : id;
  };

  /**
   * Runs one job on the backup list. job: {job: 'turn'|'plan'|…, speed, prompt|parts, images, signal, accept,
   * onText, onRestart, calls (an object counting calls per provider)}. Resolves {text, provider, model, switched}.
   */
  async function run(job) {
    await load();
    const r = await runner.run({
      providers: order(job.images ? {vision: true} : null), tier: C.tierFor(job.speed, job.job),
      prompt: job.prompt, parts: job.parts, images: job.images, signal: job.signal, accept: job.accept,
      onText: job.onText, onRestart: job.onRestart,
      onPaused: (id, until) => { paused[id] = until; },
    }).catch(e => {
      if (e && e.code === 'all_failed') loadedAt = 0; // read the limits again before the next try
      throw e;
    });
    scheduleChip();
    if (job.calls) {
      // one entry per AI and model, so the scorecard lists each model (AI-19)
      const k = r.model ? r.provider + ' ' + r.model : r.provider;
      const c = job.calls[k] || (job.calls[k] = {provider: r.provider, model: r.model, calls: 0});
      c.calls++;
      if (r.model) c.model = r.model;
    }
    return r;
  }

  /** Reads the limits again a moment after an AI call and updates the top bar chip (AI-32). */
  let chipTimer = 0;
  function scheduleChip() {
    clearTimeout(chipTimer);
    chipTimer = setTimeout(() => refreshAiChip(true), 4000);
  }

  return {
    load, run, order, nameOf,
    get usage() { return usage; },
    /** The first ready provider (the main AI), or null. */
    main: () => (order()[0] || null),
    get config() { return cfg; },
  };
})();

/** Updates the AI left today chip from GET /api/config and /api/ai/usage (cached 30 s unless force). */
export async function refreshAiChip(force) {
  try {
    await AI.load(force);
    setAiChip(C.interviewsLeft(AI.config, AI.usage, Date.now()));
  } catch (e) { /* the chip keeps its last state */ }
}
