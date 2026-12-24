// AI settings logic: the shown backup list, usage lines, the AI left today chip, default models (core/68-aiset.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {buildCore} from '../build.mjs';

const ctx = {};
vm.createContext(ctx);
vm.runInContext(buildCore(), ctx);
const C = ctx.RehearseCore;
const P = (id, o = {}) => Object.assign({id, account: id, name: id.toUpperCase(), ready: true, notReady: null, free: 'yes', vision: true}, o);
const J = x => JSON.parse(JSON.stringify(x));
const NOW = Date.UTC(2026, 11, 22, 10, 0, 0);

test('effectiveChain: saved chain, else the ready providers with Ollama last', () => {
  const cfg = {providers: [P('a'), P('ollama'), P('b', {ready: false}), P('c')], chain: []};
  assert.deepEqual(J(C.effectiveChain(cfg)), ['a', 'c', 'ollama']);
  assert.deepEqual(J(C.effectiveChain({...cfg, chain: ['c', 'b', 'zzz']})), ['c', 'b']);
});

test('moveInChain keeps Ollama last and ignores bad moves', () => {
  assert.deepEqual(J(C.moveInChain(['a', 'b', 'ollama'], 'a', 2)), ['b', 'a', 'ollama']);
  assert.deepEqual(J(C.moveInChain(['a', 'b', 'ollama'], 'ollama', 0)), ['a', 'b', 'ollama']);
  assert.deepEqual(J(C.moveInChain(['a', 'b'], 'b', 5)), ['a', 'b']);
  assert.deepEqual(J(C.moveInChain(['a', 'b', 'c'], 'c', 0)), ['c', 'a', 'b']);
});

test('roles: Main, Backup, Last resort', () => {
  assert.deepEqual(J([0, 1, 2].map(i => C.roleOf(i, 3))), ['Main', 'Backup', 'Last resort']);
  assert.equal(C.roleOf(0, 1), 'Main');
});

test('statusOf: ready, needs a key, limit reached', () => {
  assert.equal(C.statusOf(P('a'), null, NOW), '✓ Ready');
  assert.equal(C.statusOf(P('a', {ready: false, notReady: 'no_key'}), null, NOW), 'Needs a key');
  assert.equal(C.statusOf(P('a'), {pausedUntil: NOW + 5000}, NOW), 'Limit reached');
  assert.equal(C.statusOf(P('a'), {pausedUntil: NOW - 5000}, NOW), '✓ Ready');
  // 402 (AI-38): the account needs a plan or a card, something for the user to do, not a broken key
  assert.equal(C.statusOf(P('a', {check: 'needs_plan'}), null, NOW), 'Needs a plan or card');
  assert.equal(C.statusTone('Needs a plan or card'), 'todo');
});

test('usageInfo: the tighter metric shows with a bar; no limit gives a line', () => {
  const u = {requests: 100, tokens: 0, limit: {requests: 250, tokens: 1000000}, remaining: {requests: 150, tokens: 900000, source: 'count'}, resetAt: NOW + 3600000};
  const i = C.usageInfo(P('gemini', {name: 'Gemini'}), u, NOW);
  assert.equal(i.label, 'Requests: ');
  assert.equal(i.strong, '150 of 250 left today');
  assert.ok(i.rest.includes('counted by the app'));
  assert.ok(Math.abs(i.share - 0.6) < 1e-9);
  const g = C.usageInfo(P('groq', {name: 'Groq'}), {limit: {requests: null, tokens: 500000}, remaining: {requests: null, tokens: 300000, source: 'provider'}, tokens: 200000}, NOW);
  assert.equal(g.strong, '300k of 500k left today');
  assert.ok(g.rest.includes('reported by Groq'));
  assert.match(C.usageInfo(P('ollama'), null, NOW).line, /No limit/);
  assert.match(C.usageInfo(P('claude-code'), {pausedUntil: NOW + 60000}, NOW).line, /^Limit reached, opens at \d\d:\d\d/);
  assert.match(C.usageInfo(P('openai', {free: 'no'}), {requests: 3}, NOW).line, /Used 3 requests today · you pay/);
});

test('interviewsLeft: counts limited providers, others are listed', () => {
  const cfg = {providers: [P('gemini'), P('groq'), P('ollama')], chain: ['gemini', 'groq', 'ollama']};
  const usage = {providers: [
    {account: 'gemini', requests: 100, tokens: 0, limit: {requests: 250, tokens: null}, remaining: {requests: 150}},
    {account: 'groq', requests: 0, tokens: 0, limit: {requests: null, tokens: 500000}, remaining: {tokens: 300000}},
    {account: 'ollama', requests: 0, tokens: 0, limit: null, remaining: null},
  ]};
  const r = C.interviewsLeft(cfg, usage, NOW);
  assert.equal(r.mode, 'count');
  assert.equal(r.left, 6);   // 150/50 + 300k/100k = 3 + 3
  assert.equal(r.total, 10); // 250/50 + 500k/100k
  assert.deepEqual(J(r.rows.map(x => x.role)), ['Main', 'Backup', 'Last resort']);
  assert.equal(r.rows[0].share, 0.6);
});

test('dailyTotal (AI-41): all the AIs together, each with where its number comes from', () => {
  const cfg = {providers: [P('groq'), P('cloudflare', {name: 'Cloudflare'}), P('cohere'), P('ollama')], chain: ['groq', 'cloudflare', 'cohere', 'ollama']};
  const usage = {providers: [
    {account: 'groq', requests: 10, tokens: 0, limit: {requests: 1000, tokens: null, source: 'provider'}},
    {account: 'cloudflare', requests: 0, tokens: 0, limit: {requests: 180, tokens: 400000, source: 'learned', samples: 3}},
    {account: 'cohere', requests: 0, tokens: 0, limit: null},
    {account: 'ollama', requests: 0, tokens: 0, limit: null},
  ]};
  const d = C.dailyTotal(cfg, usage);
  assert.equal(d.total, 24); // 1000/50 = 20, then min(180/50, 400k/100k) = 3.6
  assert.deepEqual(J(d.rows.map(r => r.from)), ['its own numbers', 'learned from 3 days', 'not known yet', 'no limit, on this computer']);
  assert.equal(d.rows[1].perDay, 3.6);
  assert.equal(d.unknown, 1);
  // the row's lines say it was learned
  assert.match(C.limitText(P('cloudflare', {name: 'Cloudflare'}), usage.providers[1]), /^Learned by the app: about 180 requests and 400,000 tokens a day\. .*3 days/);
  assert.match(C.usageInfo(P('cloudflare'), usage.providers[1], NOW).rest, /learned from 3 days it ran out/);
});

test('interviewsLeft: no limits known, none ready, all paused', () => {
  assert.equal(C.interviewsLeft({providers: [P('ollama')], chain: []}, {providers: []}, NOW).mode, 'free');
  assert.equal(C.interviewsLeft({providers: [P('a', {ready: false})], chain: ['a']}, null, NOW).mode, 'none');
  const cfg = {providers: [P('claude-code')], chain: []};
  const r = C.interviewsLeft(cfg, {providers: [{account: 'claude-code', pausedUntil: NOW + 60000}]}, NOW);
  assert.equal(r.mode, 'out');
  assert.match(r.rows[0].text, /Limit reached/);
});

test('interviewsLeft: a paused limited provider counts as zero left', () => {
  const cfg = {providers: [P('gemini')], chain: ['gemini']};
  const usage = {providers: [{account: 'gemini', requests: 0, limit: {requests: 250}, remaining: {requests: 250}, pausedUntil: NOW + 60000}]};
  const r = C.interviewsLeft(cfg, usage, NOW);
  assert.equal(r.left, 0);
  assert.equal(r.mode, 'out');
});

test('pickModels fills only empty slots and avoids preview models', () => {
  const g = C.pickModels('gemini', ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.5-pro', 'gemini-3-flash-preview'], {});
  assert.deepEqual(J(g), {fast: 'gemini-2.5-flash-lite', main: 'gemini-2.5-flash', best: 'gemini-2.5-pro'});
  const k = C.pickModels('gemini', ['gemini-2.5-flash', 'gemini-2.5-pro'], {main: 'mine'});
  assert.equal(k.main, 'mine');
  const q = C.pickModels('groq', ['llama-3.1-8b-instant', 'llama-3.3-70b-versatile', 'whisper-large-v3'], {});
  assert.equal(q.fast, 'llama-3.1-8b-instant');
  assert.equal(q.main, 'llama-3.3-70b-versatile');
  const o = C.pickModels('ollama', ['llama3.1:8b'], {});
  assert.deepEqual(J(o), {fast: 'llama3.1:8b', main: 'llama3.1:8b', best: 'llama3.1:8b'});
  assert.deepEqual(J(C.pickModels('x', [], {})), {fast: '', main: '', best: ''});
});

test('parseCount, keyLooksOk, training note', () => {
  assert.equal(C.parseCount('1,250'), 1250);
  assert.equal(C.parseCount(''), null);
  assert.equal(C.parseCount('0'), null);
  assert.equal(C.keyLooksOk(' abc '), false);
  assert.equal(C.keyLooksOk('abcdefgh'), true);
  assert.match(C.trainingNote(P('groq', {name: 'Groq'})), /Groq may keep what you send or use it for training\. Read its terms/);
  assert.equal(C.trainingNote(P('openai', {free: 'no'})), '');
  assert.equal(C.trainingNote(P('gemini', {training: 'Google may train on it.'})), 'Google may train on it.');
});

test('statusOf: Ready only after a check passed (AI-10, 2026-12-24)', () => {
  assert.equal(C.statusOf(P('a', {check: 'ok'}), null, NOW), '✓ Ready');
  assert.equal(C.statusOf(P('a', {check: 'not_checked'}), null, NOW), 'Not checked yet');
  assert.equal(C.statusOf(P('a', {check: 'bad_key'}), null, NOW), 'Key does not work');
  assert.equal(C.statusOf(P('a', {check: 'failed'}), null, NOW), 'No model works');
  assert.equal(C.statusOf(P('a', {ready: false, notReady: 'no_key', check: 'not_checked'}), null, NOW), 'Needs a key');
});

test('limitText and the usage line never ask to type a limit (AI-32, 2026-12-24)', () => {
  const p = P('sambanova', {name: 'SambaNova', limitNote: 'SambaNova\'s free tier: 20 requests a day.'});
  assert.equal(C.limitText(p, {limit: {requests: 20, tokens: 200000, source: 'provider'}}), 'SambaNova told the app its limit: 20 requests and 200,000 tokens a day.');
  assert.equal(C.limitText(p, null), 'SambaNova\'s free tier: 20 requests a day.');
  assert.match(C.limitText(P('x', {name: 'X'}), null), /does not tell its limit/);
  const line = C.usageInfo(P('x', {name: 'X'}), {requests: 2}, NOW).line;
  assert.ok(!/type/.test(line) && /does not tell its limit/.test(line));
  assert.match(C.usageInfo(P('gemini', {id: 'gemini', name: 'Gemini'}), null, NOW).line, /tells its daily limit when it is reached/);
  const pub = C.usageInfo(P('s', {name: 'SambaNova'}), {requests: 3, limit: {requests: 20, source: 'published'}, remaining: {requests: 17, source: 'count'}}, NOW);
  assert.match(pub.rest, /SambaNova's published free limit/);
});

test('Cloudflare: only the Account ID is typed, the app builds the address (AI-40)', () => {
  const id = '0123456789abcdef0123456789abcdef';
  assert.equal(C.cfAccountId(id).id, id);
  assert.equal(C.cfAccountId(' ' + id.toUpperCase() + ' ').id, id);
  assert.equal(C.cfAccountId('https://dash.cloudflare.com/' + id + '/ai/workers-ai').id, id, 'a dashboard link');
  assert.equal(C.cfAccountId('https://api.cloudflare.com/client/v4/accounts/' + id + '/ai/v1').id, id, 'a full address');
  assert.match(C.cfAccountId('https://api.cloudflare.com/client/v4/user/tokens/verify').error, /only checks that your token works/);
  assert.match(C.cfAccountId('abc').error, /32 letters and numbers/);
  assert.equal(C.cfBase(id), 'https://api.cloudflare.com/client/v4/accounts/' + id + '/ai/v1');
  assert.equal(C.cfIdOfBase(C.cfBase(id)), id);
  assert.equal(C.cfIdOfBase('https://api.cloudflare.com/client/v4/accounts/<account ID>/ai/v1'), '');
  assert.equal(C.statusOf({id: 'cloudflare', ready: false, notReady: 'no_base'}, null, 0), 'Needs an account ID');
  assert.equal(C.statusOf({id: 'cloudflare.2', ready: false, notReady: 'no_base'}, null, 0), 'Needs an account ID');
  assert.equal(C.statusTone('Needs an account ID'), 'todo');
});
