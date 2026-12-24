// Tests for the API client (src/js/core/20-api.js) with a fake fetch: headers, 204/404, 403, the writer
// role (REL-08), 507 retries (REL-09), Undo (REL-06), and chat streaming with the \u0000 error tail.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {buildCore} from '../build.mjs';

const ctx = {TextDecoder, setTimeout, clearTimeout};
vm.createContext(ctx);
vm.runInContext(buildCore(), ctx);
const C = ctx.RehearseCore;

const json = (status, body, headers = {}) => new Response(body === undefined ? null : JSON.stringify(body),
  {status, headers: {'Content-Type': 'application/json', ...headers}});

/** A fake fetch: handler(req) → Response. Records every request as {method, url, headers, body}. */
function fake(handler) {
  const calls = [];
  const fn = async (url, init = {}) => {
    const req = {method: init.method || 'GET', url, headers: init.headers || {}, body: init.body, signal: init.signal};
    if (typeof req.body === 'string') { try { req.json = JSON.parse(req.body); } catch (e) { /* raw */ } }
    calls.push(req);
    if (init.signal && init.signal.aborted) throw new DOMException('aborted', 'AbortError');
    return handler(req, calls);
  };
  return {fn, calls};
}

function client(handler, extra = {}) {
  const f = fake(handler);
  const events = [];
  const hooks = {};
  for (const k of ['badToken', 'notWriter', 'writer', 'saving', 'saved', 'readOnly']) hooks[k] = a => events.push([k, a]);
  const api = C.createApi({fetch: f.fn, token: 'tok', windowId: 'win-0123456789abcdef', hooks, sleep: () => Promise.resolve(), ...extra});
  return {api, calls: f.calls, events};
}

/** A Response whose body comes in the given pieces. */
function streamed(pieces, headers = {}) {
  const enc = new TextEncoder();
  const body = new ReadableStream({start(c) { for (const p of pieces) c.enqueue(enc.encode(p)); c.close(); }});
  return new Response(body, {status: 200, headers: {'Content-Type': 'text/plain; charset=utf-8', ...headers}});
}

test('every request sends the token and the window id; JSON bodies get a content type', async () => {
  const {api, calls} = client(() => json(200, {ok: true}));
  assert.deepEqual({...(await api.get('/api/ping'))}, {ok: true});
  await api.put('/api/settings', {a: 1});
  assert.equal(calls[0].headers['X-MI-Token'], 'tok');
  assert.equal(calls[0].headers['X-MI-Window'], 'win-0123456789abcdef');
  assert.equal(calls[0].headers['Content-Type'], undefined);
  assert.equal(calls[1].method, 'PUT');
  assert.match(calls[1].headers['Content-Type'], /^application\/json/);
  assert.deepEqual(calls[1].json, {a: 1});
});

test('query values are encoded, empty ones dropped, arrays joined with commas', async () => {
  const {api, calls} = client(() => json(200, []));
  await api.get('/api/sections', {query: {ids: ['a-0001', 'b-0002'], text: 1, x: '', y: null, q: 'a&b'}});
  assert.equal(calls[0].url, '/api/sections?ids=a-0001%2Cb-0002&text=1&q=a%26b');
});

test('204 is null; 404 is an ApiError with gone; find() reads both as null', async () => {
  const {api} = client(req => req.url === '/api/resume' ? new Response(null, {status: 204})
    : json(404, {code: 'not_found', message: 'Not found.'}));
  assert.equal(await api.get('/api/resume'), null);
  await assert.rejects(api.get('/api/notes/x'), e => e.name === 'ApiError' && e.gone && e.code === 'not_found' && e.status === 404);
  assert.equal(await api.find('/api/notes/x'), null);
  assert.equal(await api.find('/api/resume'), null);
});

test('errors keep code, message, reason and retryAt', async () => {
  const {api} = client(() => json(429, {code: 'rate_limited', message: 'Limit reached.', reason: 'requests', retryAt: 1766300000000}));
  await assert.rejects(api.get('/api/x'), e => e.code === 'rate_limited' && e.message === 'Limit reached.' && e.reason === 'requests' && e.retryAt === 1766300000000 && !e.gone);
});

test('a reply that is not JSON still becomes {code, message}', async () => {
  const {api} = client(() => new Response('oops', {status: 500}));
  await assert.rejects(api.get('/api/x'), e => e.code === 'server_error' && /500/.test(e.message));
});

test('a server that does not answer is no_server', async () => {
  const {api} = client(() => { throw new TypeError('Failed to fetch'); });
  await assert.rejects(api.get('/api/x'), e => e.code === 'no_server');
});

test('403 calls badToken (the page reloads) and throws', async () => {
  const {api, events} = client(() => json(403, {code: 'bad_token', message: 'Reload the app window.'}));
  await assert.rejects(api.get('/api/ping'), e => e.code === 'bad_token');
  assert.deepEqual(events.map(e => e[0]), ['badToken']);
});

test('claim: 200 makes this window the writer; 409 not_writer reports another window', async () => {
  let busy = true;
  const {api, calls, events} = client(req => {
    if (req.url !== '/api/window') return json(200, {});
    if (busy && !(req.json && req.json.takeOver)) return json(409, {code: 'not_writer', message: 'Rehearse is already open in another window.'});
    return json(200, {writer: true});
  });
  assert.equal(await api.claim(), false);
  assert.equal(api.writer, false);
  assert.deepEqual(events.map(e => e[0]), ['notWriter']);
  assert.equal(await api.claim(true), true);
  assert.deepEqual(calls[1].json, {takeOver: true});
  assert.equal(api.writer, true);
  assert.deepEqual(events.map(e => e[0]), ['notWriter', 'writer']);
});

test('while another window writes, data writes wait (nothing is sent) and go out after Use this window', async () => {
  let writer = 'other';
  const {api, calls, events} = client(req => {
    if (req.url === '/api/window') {
      if (req.json && req.json.takeOver) { writer = 'me'; return json(200, {writer: true}); }
      return writer === 'me' ? json(200, {writer: true}) : json(409, {code: 'not_writer', message: 'x'});
    }
    if (req.method !== 'GET' && req.url === '/api/settings' && writer !== 'me') return json(409, {code: 'not_writer', message: 'x'});
    return req.method === 'GET' ? json(200, {read: true}) : new Response(null, {status: 204});
  });
  assert.equal(await api.claim(), false);
  let done = false;
  const write = api.put('/api/settings', {a: 1}).then(v => { done = v === null; });
  await new Promise(r => setTimeout(r, 10));
  assert.equal(done, false);
  assert.equal(calls.filter(c => c.url === '/api/settings').length, 0, 'nothing is written while not the writer');
  assert.deepEqual({...(await api.get('/api/settings'))}, {read: true}, 'reads still work');
  // Writes that store nothing are never held back.
  await api.del('/api/chat/c1');
  await api.claim(true);
  await write;
  assert.equal(done, true);
  assert.equal(calls.filter(c => c.url === '/api/settings' && c.method === 'PUT').length, 1);
  assert.deepEqual(events.map(e => e[0]), ['notWriter', 'writer']);
});

test('a write that gets 409 not_writer from the server reports it and is sent again after takeover', async () => {
  let writer = 'me';
  const {api, calls, events} = client(req => {
    if (req.url === '/api/window') { writer = 'me'; return json(200, {writer: true}); }
    if (writer !== 'me') return json(409, {code: 'not_writer', message: 'x'});
    return new Response(null, {status: 204});
  });
  await api.claim();
  writer = 'other';   // another window took over
  const p = api.put('/api/interview/turns/3', {q: 'x'});
  await new Promise(r => setTimeout(r, 10));
  assert.deepEqual(events.map(e => e[0]), ['notWriter']);
  await api.claim(true);
  assert.equal(await p, null);
  assert.equal(calls.filter(c => c.url === '/api/interview/turns/3').length, 2);
});

test('needsWriter: data writes yes; reads, chat, PDF, runs, voice and the window claim no', () => {
  assert.equal(C.needsWriter('PUT', '/api/settings'), true);
  assert.equal(C.needsWriter('POST', '/api/notes'), true);
  assert.equal(C.needsWriter('DELETE', '/api/scorecards/x'), true);
  assert.equal(C.needsWriter('POST', '/api/tts/config'), false); // config.json, not the data folder
  assert.equal(C.needsWriter('GET', '/api/notes'), false);
  for (const p of ['/api/chat', '/api/chat/c1', '/api/pdf', '/api/pdf/j/images', '/api/run/java', '/api/run/sql', '/api/tts', '/api/window', '/api/data-folder/open']) {
    assert.equal(C.needsWriter('POST', p), false, p);
  }
});

test('507 save_failed keeps the request and sends the same one again until it works (REL-09)', async () => {
  let n = 0;
  const waits = [];
  const {api, calls, events} = client(req => (++n <= 3 ? json(507, {code: 'save_failed', message: 'Could not save. Your disk may be full.'}) : new Response(null, {status: 204})),
    {sleep: ms => { waits.push(ms); return Promise.resolve(); }});
  assert.equal(await api.put('/api/interview', {id: 'i1', big: 'x'.repeat(50)}), null);
  assert.equal(calls.length, 4);
  assert.ok(calls.every(c => c.body === calls[0].body), 'the same body every time');
  assert.deepEqual(waits, [3000, 10000, 30000]);
  const saving = events.filter(e => e[0] === 'saving').map(e => e[1]);
  assert.equal(saving.length, 3);
  assert.equal(saving[0].message, 'Could not save. Your disk may be full.');
  assert.deepEqual(saving.map(s => s.tries), [1, 2, 3]);
  assert.deepEqual(events.map(e => e[0]), ['saving', 'saving', 'saving', 'saved']);
  assert.equal(api.failing, 0);
});

test('Try now ends the wait at once', async () => {
  let n = 0;
  let tryNow = null;
  const {api} = client(() => (++n === 1 ? json(507, {code: 'save_failed', message: 'x'}) : new Response(null, {status: 204})),
    {sleep: () => new Promise(() => {}), hooks: {saving: s => { tryNow = s.tryNow; }}});
  const p = api.patch('/api/notes/a', {use: false});
  await new Promise(r => setTimeout(r, 5));
  assert.equal(typeof tryNow, 'function');
  tryNow();
  assert.equal(await p, null);
  assert.equal(n, 2);
});

test('saved comes once, after the last of several failing writes', async () => {
  const fails = {a: 2, b: 1};
  const {api, events} = client(req => {
    const k = req.url.endsWith('/a') ? 'a' : 'b';
    return fails[k]-- > 0 ? json(507, {code: 'save_failed', message: 'x'}) : new Response(null, {status: 204});
  });
  await Promise.all([api.put('/api/my-answers/a', {}), api.put('/api/my-answers/b', {})]);
  assert.equal(events.filter(e => e[0] === 'saved').length, 1);
  assert.equal(events[events.length - 1][0], 'saved');
});

test('a read that gets 507 is not retried; other errors are not retried either', async () => {
  let n = 0;
  const {api} = client(() => { n++; return json(507, {code: 'save_failed', message: 'x'}); });
  await assert.rejects(api.get('/api/x'), e => e.code === 'save_failed');
  await assert.rejects(api.post('/api/chat', {}), e => e.code === 'save_failed');
  assert.equal(n, 2);
});

test('409 data_too_new reports read-only', async () => {
  const {api, events} = client(() => json(409, {code: 'data_too_new', message: 'This data was saved by a newer Rehearse.'}));
  await assert.rejects(api.put('/api/settings', {}), e => e.code === 'data_too_new');
  assert.deepEqual(events, [['readOnly', 'This data was saved by a newer Rehearse.']]);
});

test('delete returns the undo id; undo posts to /api/undo/{id}', async () => {
  const {api, calls} = client(req => req.method === 'DELETE' ? json(200, {undo: 'u-1'}) : json(200, {restored: 'note', id: 'n1'}));
  const r = await api.del('/api/notes/n1');
  assert.equal(r.undo, 'u-1');
  const u = await api.undo('u-1');
  assert.equal(u.restored, 'note');
  assert.equal(calls[1].method, 'POST');
  assert.equal(calls[1].url, '/api/undo/u-1');
});

test('undo after 10 minutes is undo_expired', async () => {
  const {api} = client(() => json(410, {code: 'undo_expired', message: 'Too late.'}));
  await assert.rejects(api.undo('u-1'), e => e.code === 'undo_expired' && e.status === 410);
});

test('ping: when the server forgot this window (a restart) it claims again; when another took over it says so', async () => {
  let restarted = true;
  const {api, events} = client(req => {
    if (req.url === '/api/ping') return json(200, {ok: true, writer: false});
    return restarted ? json(200, {writer: true}) : json(409, {code: 'not_writer', message: 'x'});
  });
  await api.claim();
  await api.ping();
  assert.equal(api.writer, true);
  assert.deepEqual(events, []);
  restarted = false;
  await api.ping();
  assert.equal(api.writer, false);
  assert.deepEqual(events.map(e => e[0]), ['notWriter']);
});

/* ---- chat ---- */

test('chat streams the text, sends an id, and reads the provider and model headers', async () => {
  const seen = [];
  const {api, calls} = client(() => streamed(['Hel', 'lo, ', 'world.'], {'X-Rehearse-Provider': 'gemini', 'X-Rehearse-Model': 'g-flash'}));
  const r = await api.chat({provider: 'gemini', tier: 'quick', prompt: 'Hi', onText: t => seen.push(t.text)});
  assert.equal(r.text, 'Hello, world.');
  assert.equal(r.provider, 'gemini');
  assert.equal(r.model, 'g-flash');
  assert.deepEqual(seen, ['Hel', 'Hello, ', 'Hello, world.']);
  const b = calls[0].json;
  assert.equal(b.provider, 'gemini');
  assert.equal(b.tier, 'quick');
  assert.equal(b.prompt, 'Hi');
  assert.match(b.id, /^chat-win-0123456789abcdef-\d+$/);
  assert.equal(r.id, b.id);
  assert.match(b.id, /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,127}$/);
});

test('chat sends parts instead of prompt, and images when given', async () => {
  const {api, calls} = client(() => streamed(['ok']));
  await api.chat({provider: 'p', parts: [{text: 'a', stable: true}, {text: 'b'}], images: ['data:image/png;base64,AA']});
  assert.equal(calls[0].json.prompt, undefined);
  assert.equal(calls[0].json.parts.length, 2);
  assert.deepEqual([...calls[0].json.images], ['data:image/png;base64,AA']);
  assert.equal(calls[0].json.tier, 'default');
});

test('chat: an error before the first byte keeps code, reason and retryAt', async () => {
  const {api} = client(() => json(429, {code: 'rate_limited', message: 'Limit.', reason: 'usage_limit', retryAt: 1766300000000}));
  await assert.rejects(api.chat({provider: 'p', prompt: 'x'}), e => e.code === 'rate_limited' && e.reason === 'usage_limit' && e.retryAt === 1766300000000);
});

test('chat: the \\u0000 tail after some text is an error with the unfinished text', async () => {
  const seen = [];
  const {api} = client(() => streamed(['Part one ', 'and two', '\u0000{"code":"upstream_error","reason":"network","message":"Lost."}']));
  await assert.rejects(api.chat({provider: 'p', prompt: 'x', onText: t => seen.push(t.text)}),
    e => e.code === 'upstream_error' && e.reason === 'network' && e.message === 'Lost.' && e.text === 'Part one and two');
  assert.deepEqual(seen, ['Part one ', 'Part one and two']);
});

test('chat: a tail split over several pieces is still read whole', async () => {
  const {api} = client(() => streamed(['abc\u0000{"code":"rate_l', 'imited","message":"L","retryAt":5}']));
  await assert.rejects(api.chat({provider: 'p', prompt: 'x'}), e => e.code === 'rate_limited' && e.retryAt === 5 && e.text === 'abc');
});

test('chat: a reply with no text is empty_completion', async () => {
  const {api} = client(() => streamed(['  ', '\n']));
  await assert.rejects(api.chat({provider: 'p', prompt: 'x'}), e => e.code === 'empty_completion');
});

test('chat: stopping sends DELETE /api/chat/{id} and throws cancelled', async () => {
  const ac = new AbortController();
  let push;
  const {api, calls} = client(req => {
    if (req.method === 'DELETE') return new Response(null, {status: 204});
    const enc = new TextEncoder();
    const body = new ReadableStream({start(c) {
      c.enqueue(enc.encode('First words'));
      push = c;
      req.signal.addEventListener('abort', () => c.error(new DOMException('aborted', 'AbortError')));
    }});
    return new Response(body, {status: 200});
  });
  const p = api.chat({provider: 'p', prompt: 'x', id: 'chat-abc', signal: ac.signal, onText: () => ac.abort()});
  await assert.rejects(p, e => e.code === 'cancelled' && e.text === 'First words');
  await new Promise(r => setTimeout(r, 5));
  const del = calls.find(c => c.method === 'DELETE');
  assert.ok(del, 'DELETE was sent');
  assert.equal(del.url, '/api/chat/chat-abc');
  assert.ok(push);
});

test('chat: a signal that is already stopped sends nothing', async () => {
  const ac = new AbortController();
  ac.abort();
  const {api, calls} = client(() => streamed(['x']));
  await assert.rejects(api.chat({provider: 'p', prompt: 'x', signal: ac.signal}), e => e.code === 'cancelled');
  assert.equal(calls.length, 0);
});

test('chat never waits for the writer role', async () => {
  const {api} = client(req => req.url === '/api/window' ? json(409, {code: 'not_writer', message: 'x'}) : streamed(['ok']));
  await api.claim();
  assert.equal((await api.chat({provider: 'p', prompt: 'x'})).text, 'ok');
});
