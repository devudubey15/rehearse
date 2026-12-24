// The API client's logic (docs/api/README.md, 14-migration.md). Pure: fetch, timers and what to show
// come in through createApi's options, so node tests drive it with a fake fetch. app/10-api.js wires it
// to the page (the "open in another window" screen, "Not saved", the Undo toast).

/** An error reply as {code, message, reason?, retryAt?, status}. err.gone is true for 404 not_found. */
class ApiError extends Error {
  constructor(j, status) {
    super(j && j.message ? j.message : 'Something went wrong.');
    this.name = 'ApiError';
    this.code = (j && j.code) || 'server_error';
    this.status = status || 0;
    if (j && j.reason) this.reason = j.reason;
    if (j && Number.isFinite(j.retryAt)) this.retryAt = j.retryAt;
    if (j && typeof j.text === 'string') this.text = j.text;   // chat: the text that came before the error
    for (const k of Object.keys(j || {})) if (!(k in this) && k !== 'message') this[k] = j[k];
  }
  get gone() { return this.status === 404 && this.code === 'not_found'; }
}

const WRITE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
// Writes that store nothing, so need no writer role and are never held back (README "Which window may write").
const NO_STORE = [/^\/api\/chat(\/|$)/, /^\/api\/pdf(\/|$)/, /^\/api\/run\//, /^\/api\/tts(\/|$)/, /^\/api\/models/,
  /^\/api\/window$/, /^\/api\/data-folder\/open$/];
const needsWriter = (method, path) => WRITE.has(method) && !NO_STORE.some(re => re.test(path));

/** Waits between tries of a write that got 507 save_failed (REL-09): 3 s, 10 s, then every 30 s. */
const SAVE_RETRY_MS = [3000, 10000, 30000];

/** The JSON of an error reply, or a made-up one when the body is not JSON. */
async function errorJson(res) {
  let j = null;
  try { j = await res.json(); } catch (e) { /* not JSON */ }
  if (!j || typeof j !== 'object') j = {code: res.status === 404 ? 'not_found' : 'server_error', message: `The server answered ${res.status}.`};
  return j;
}

/**
 * createApi({fetch, token, windowId, hooks, sleep, retryMs}) → the client.
 * hooks (all optional):
 *   badToken()                 a 403: the token is old, the page reloads (SEC-02)
 *   notWriter()                another window is the writer (REL-08); writes wait until takeOver() works
 *   writer()                   this window is the writer again
 *   saving({failed, message, tries, retryIn, tryNow})  a write got 507 and waits for its next try (REL-09)
 *   saved()                    every failed write went through
 *   readOnly(message)          409 data_too_new (REL-07)
 */
function createApi(o) {
  const doFetch = o.fetch;
  const hooks = o.hooks || {};
  const wait = o.sleep || (ms => new Promise(r => setTimeout(r, ms)));
  const retryMs = o.retryMs || SAVE_RETRY_MS;
  const call = (name, ...a) => { try { if (hooks[name]) hooks[name](...a); } catch (e) { /* a hook never breaks a request */ } };

  let isWriter = null;         // null until the first claim, then true or false
  let gate = null;             // while not the writer: {promise, open}
  let failing = 0;             // writes waiting after 507
  let chatSeq = 0;

  function closeGate() {
    if (gate) return;
    let open;
    const promise = new Promise(r => { open = r; });
    gate = {promise, open};
  }
  function openGate() { if (gate) { gate.open(); gate = null; } }
  function setWriter(v) {
    const was = isWriter;
    isWriter = v;
    if (v) { openGate(); if (was === false) call('writer'); }
    else { closeGate(); if (was !== false) call('notWriter'); }
  }

  function headers(extra, json) {
    const h = {'X-MI-Token': o.token, 'X-MI-Window': o.windowId};
    if (json) h['Content-Type'] = 'application/json; charset=utf-8';
    return Object.assign(h, extra || {});
  }

  /** One fetch, mapped to a reply or an ApiError. Never retries. */
  async function once(method, path, opts) {
    const isJson = opts.body !== undefined && !opts.rawBody;
    let res;
    try {
      res = await doFetch(path, {
        method, headers: headers(opts.headers, isJson), signal: opts.signal,
        body: opts.rawBody !== undefined ? opts.rawBody : isJson ? JSON.stringify(opts.body) : undefined,
      });
    } catch (e) {
      if (opts.signal && opts.signal.aborted) throw new ApiError({code: 'cancelled', message: 'Stopped.'}, 0);
      throw new ApiError({code: 'no_server', message: 'The Rehearse server is not answering. Close the window and open Rehearse again.'}, 0);
    }
    if (res.status === 403) { call('badToken'); throw new ApiError(await errorJson(res), 403); }
    if (res.ok) {
      if (opts.stream) return res;
      if (res.status === 204) return null;
      const t = await res.text();
      if (!t) return null;
      try { return JSON.parse(t); } catch (e) { return t; }
    }
    const err = new ApiError(await errorJson(res), res.status);
    if (err.code === 'data_too_new') call('readOnly', err.message);
    throw err;
  }

  /**
   * request(method, path, {body, rawBody, headers, signal, query}) → the JSON reply, null for 204.
   * A data write waits while another window is the writer, and is sent again after 507 until it works.
   */
  async function request(method, path, opts = {}) {
    method = method.toUpperCase();
    if (opts.query) {
      const q = Object.entries(opts.query).filter(([, v]) => v !== undefined && v !== null && v !== '')
        .map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(Array.isArray(v) ? v.join(',') : String(v)));
      if (q.length) path += (path.includes('?') ? '&' : '?') + q.join('&');
    }
    const guarded = needsWriter(method, path.split('?')[0]);
    let tries = 0, counted = false;
    try {
      for (;;) {
        if (guarded && gate) await gate.promise;
        try {
          return await once(method, path, opts);
        } catch (err) {
          if (guarded && err.code === 'not_writer') { setWriter(false); continue; }
          if (!(guarded && err.code === 'save_failed')) throw err;
          if (!counted) { counted = true; failing++; }
          const ms = retryMs[Math.min(tries, retryMs.length - 1)];
          tries++;
          let skip;
          const nap = new Promise(r => { skip = r; });
          call('saving', {failed: true, message: err.message, tries, retryIn: ms, tryNow: () => skip()});
          await Promise.race([wait(ms), nap]);
        }
      }
    } finally {
      if (counted && --failing === 0) call('saved');
    }
  }

  /** Claims the writer role (POST /api/window). Returns true or false; throws only when the server fails. */
  async function claim(takeOver = false) {
    try {
      await once('POST', '/api/window', {body: takeOver ? {takeOver: true} : {}});
      setWriter(true);
      return true;
    } catch (err) {
      if (err.code === 'not_writer') { setWriter(false); return false; }
      throw err;
    }
  }

  /** The ping every minute (APP-03). If the server forgot us (a restart), claim again; if another took over, say so. */
  async function ping() {
    const r = await once('GET', '/api/ping', {});
    if (r && r.writer === false && isWriter) await claim(false);
    return r;
  }

  /**
   * chat({provider, tier, prompt | parts, images, id, signal, onText}) → {text, provider, model, id}.
   * Streams the reply; onText({text}) gets the text so far. An error before or after the first byte is an
   * ApiError with the AI codes of docs/api/07-chat.md (rate_limited has retryAt); err.text is the unfinished
   * text. Aborting the signal stops the call at the server too (DELETE /api/chat/{id}) and throws cancelled.
   */
  async function chat(req) {
    const id = req.id || `chat-${o.windowId}-${++chatSeq}`;
    const body = {provider: req.provider, tier: req.tier || 'default', id};
    if (req.parts) body.parts = req.parts; else body.prompt = req.prompt;
    if (req.images && req.images.length) body.images = req.images;
    const signal = req.signal;
    const stop = () => { once('DELETE', '/api/chat/' + encodeURIComponent(id), {}).catch(() => {}); };
    if (signal) {
      if (signal.aborted) throw new ApiError({code: 'cancelled', message: 'Stopped.'}, 499);
      signal.addEventListener('abort', stop, {once: true});
    }
    let text = '';
    try {
      const res = await once('POST', '/api/chat', {body, signal, stream: true});
      const out = {id, provider: res.headers.get('X-Rehearse-Provider') || req.provider, model: res.headers.get('X-Rehearse-Model') || null};
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      for (;;) {
        let chunk;
        try { chunk = await reader.read(); } catch (e) {
          if (signal && signal.aborted) throw new ApiError({code: 'cancelled', message: 'Stopped.', text}, 499);
          throw new ApiError({code: 'upstream_error', reason: 'network', message: 'The reply stopped coming.', text}, 0);
        }
        if (chunk.done) { text += dec.decode(); break; }
        text += dec.decode(chunk.value, {stream: true});
        const k = text.indexOf('\u0000');
        if (k >= 0) {
          let j = null;
          try { j = JSON.parse(text.slice(k + 1)); } catch (e) { /* the tail may still be coming */ }
          if (!j) {
            // Read the rest of the tail, then parse it.
            for (;;) { const c = await reader.read(); if (c.done) break; text += dec.decode(c.value, {stream: true}); }
            text += dec.decode();
            try { j = JSON.parse(text.slice(k + 1)); } catch (e) { j = {}; }
          }
          throw new ApiError(Object.assign({code: 'upstream_error', message: 'The AI stopped with an error.'}, j, {text: text.slice(0, k)}), 200);
        }
        if (req.onText && text.trim()) req.onText({text});
      }
      if (!text.trim()) throw new ApiError({code: 'empty_completion', message: 'The AI sent an empty reply.'}, 200);
      out.text = text;
      return out;
    } catch (err) {
      if (signal && signal.aborted && err.code !== 'cancelled') throw new ApiError({code: 'cancelled', message: 'Stopped.', text}, 499);
      throw err;
    } finally {
      if (signal) signal.removeEventListener('abort', stop);
    }
  }

  return {
    request,
    get: (path, opts) => request('GET', path, opts),
    put: (path, body, opts) => request('PUT', path, Object.assign({}, opts, {body})),
    post: (path, body, opts) => request('POST', path, Object.assign({}, opts, {body: body === undefined ? {} : body})),
    patch: (path, body, opts) => request('PATCH', path, Object.assign({}, opts, {body})),
    del: (path, opts) => request('DELETE', path, opts),
    /** GET that reads a missing item (204 or 404) as null. */
    find: (path, opts) => request('GET', path, opts).catch(e => { if (e.gone) return null; throw e; }),
    /** POST /api/undo/{undoId} (REL-06). */
    undo: id => request('POST', '/api/undo/' + encodeURIComponent(id), {body: {}}),
    claim, ping, chat,
    get writer() { return isWriter; },
    get failing() { return failing; },
    windowId: o.windowId,
  };
}

RC.ApiError = ApiError;
RC.createApi = createApi;
RC.needsWriter = needsWriter;
RC.SAVE_RETRY_MS = SAVE_RETRY_MS;
