// Tests for the backup list runner (core/64-chain.js) and the live interview helpers (core/65-live.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {buildCore} from '../build.mjs';

const ctx = {};
vm.createContext(ctx);
vm.runInContext(buildCore(), ctx);
const C = ctx.RehearseCore;
const J = v => JSON.parse(JSON.stringify(v));

const err = (code, extra) => Object.assign(new Error(code), {code}, extra || {});
const cfg = {
  providers: [
    {id: 'gemini', name: 'Google Gemini', ready: true, vision: true},
    {id: 'groq', name: 'Groq', ready: true, vision: false},
    {id: 'openai', name: 'OpenAI', ready: false},
    {id: 'ollama', name: 'Ollama', ready: true},
  ],
  chain: ['groq', 'gemini', 'ollama'],
};

test('aiOrder follows the chain, keeps only ready providers, and reads pausedUntil', () => {
  const now = 1000;
  const o = C.aiOrder(cfg, {providers: [{account: 'groq', pausedUntil: now + 5000}]});
  assert.deepEqual(J(o.map(p => p.id)), ['groq', 'gemini', 'ollama']);
  assert.equal(o[0].pausedUntil, now + 5000);
  assert.deepEqual(J(C.aiOrder(Object.assign({}, cfg, {chain: []})).map(p => p.id)), ['gemini', 'groq', 'ollama']);
  assert.deepEqual(J(C.aiOrder(cfg, null, {vision: true}).map(p => p.id)), ['gemini']);
});

test('tiers follow the speed setting', () => {
  assert.equal(C.tierFor('fast', 'turn'), 'quick');
  assert.equal(C.tierFor('best', 'plan'), 'complex');
  assert.equal(C.tierFor('nope', 'report'), 'default');
});

function runner(script, t0 = 1_000_000) {
  let now = t0;
  const calls = [];
  const r = C.createAiRunner({
    now: () => now,
    sleep: async ms => { now += ms; },
    chat: async req => {
      calls.push(req.provider);
      const step = script[req.provider].shift();
      if (step instanceof Error) {
        if (req.onText && step.partial) req.onText({text: step.partial});
        throw step;
      }
      if (req.onText) req.onText({text: step});
      return {text: step, provider: req.provider, model: 'm-' + req.provider};
    },
  });
  return {r, calls, now: () => now};
}

test('a failure moves the same job to the next provider; an unfinished reply is dropped (AI-13, AI-15)', async () => {
  const {r, calls} = runner({gemini: [err('upstream_error', {reason: 'server', partial: 'SAY: Hel'})], groq: ['SAY: Hello']});
  const seen = [];
  let restarts = 0;
  const out = await r.run({providers: C.aiOrder(Object.assign({}, cfg, {chain: ['gemini', 'groq']})), tier: 'quick', prompt: 'p',
    onText: x => seen.push(x.provider + ':' + x.text), onRestart: () => restarts++});
  assert.equal(out.provider, 'groq');
  assert.equal(out.switched, true);
  assert.deepEqual(calls, ['gemini', 'groq']);
  assert.equal(restarts, 1);
  assert.deepEqual(seen, ['gemini:SAY: Hel', 'groq:SAY: Hello']);
});

test('a reply in the wrong format counts as a failure (AI-13)', async () => {
  const {r, calls} = runner({groq: ['no say here'], gemini: ['SAY: ok']});
  const out = await r.run({providers: C.aiOrder(cfg).slice(0, 2), accept: t => t.includes('SAY:')});
  assert.equal(out.provider, 'gemini');
  assert.deepEqual(calls, ['groq', 'gemini']);
});

test('a short network glitch is tried once more on the same provider (AI-16)', async () => {
  const {r, calls} = runner({groq: [err('upstream_error', {reason: 'network'}), 'SAY: back']});
  const out = await r.run({providers: C.aiOrder(cfg).slice(0, 1)});
  assert.equal(out.provider, 'groq');
  assert.deepEqual(calls, ['groq', 'groq']);
  assert.equal(out.switched, false);
});

test('a paused provider is skipped, and when every AI is limited the earliest opening is reported (AI-17, AI-31)', async () => {
  const t0 = 1_000_000;
  const {r, calls} = runner({gemini: [err('rate_limited', {retryAt: t0 + 3 * 60000})], ollama: [err('upstream_error', {reason: 'server'})]}, t0);
  const providers = C.aiOrder(cfg, {providers: [{account: 'groq', pausedUntil: t0 + 30 * 60000}]});
  const learned = [];
  await assert.rejects(r.run({providers, onPaused: (id, until) => learned.push([id, until])}), e => {
    assert.equal(e.code, 'all_failed');
    assert.equal(e.waitProvider, 'gemini');
    assert.equal(e.waitUntil, t0 + 3 * 60000);
    assert.equal(C.failureKind(e, t0), 'wait');
    assert.equal(C.failureKind(Object.assign(e, {waitUntil: t0 + 20 * 60000}), t0), 'long');
    return true;
  });
  assert.deepEqual(calls, ['gemini', 'ollama']);
  assert.deepEqual(learned, [['gemini', t0 + 3 * 60000]]);
});

test('every AI failing with a network error is offline; no providers is setup (AI-21, AI-35)', async () => {
  const {r} = runner({groq: [err('upstream_error', {reason: 'network'}), err('upstream_error', {reason: 'network'})]});
  await assert.rejects(r.run({providers: C.aiOrder(cfg).slice(0, 1)}), e => e.offline === true && C.failureKind(e, 0) === 'error');
  await assert.rejects(r.run({providers: []}), e => e.needsSetup === true && C.failureKind(e, 0) === 'setup');
});

test('cancelled stops the list at once (Stop, INT-14)', async () => {
  const {r, calls} = runner({groq: [err('cancelled')], gemini: ['SAY: never']});
  await assert.rejects(r.run({providers: C.aiOrder(cfg).slice(0, 2)}), e => e.code === 'cancelled');
  assert.deepEqual(calls, ['groq']);
});

test('the clock shows time used of the total, and only time used when untimed (INT-34, SETUP-14)', () => {
  const s = C.normalizeSettings({mins: 20});
  assert.equal(C.clockText(760000, s).text, '12:40 / 20:00');
  assert.equal(C.clockText(760000, s, true).text, '12:40 / 20:00 · paused');
  assert.equal(C.clockText(760000, s, true).label, 'Time: 12:40 of 20:00, paused');
  assert.equal(C.clockText(65000, C.normalizeSettings({type: 'notes', untilDone: true})).text, '1:05');
  assert.equal(C.mmss(3725000), '1:02:05');
  assert.equal(C.elapsedMin(119999), 1);
});

const plan = {interviewer: {name: 'Neha Sharma', title: 'SDE'}, topics: [{title: 'HashMap'}, {title: 'SQL joins'}, {title: 'Exceptions'}]};

test('progress: Introduction, Topic k of n with dots, Wrapping up (INT-16)', () => {
  assert.equal(C.stageOf(plan, C.newState()).label, 'Introduction');
  const mid = C.stageOf(plan, Object.assign(C.newState(), {phase: 'topics', topic: 1}));
  assert.equal(mid.label, 'Topic 2 of 3');
  assert.equal(mid.topic, 'SQL joins');
  assert.deepEqual(J(mid.dots), ['done', 'now', '']);
  const end = C.stageOf(plan, Object.assign(C.newState(), {phase: 'questions', topic: 2}));
  assert.equal(end.label, 'Wrapping up');
  assert.deepEqual(J(end.dots), ['done', 'done', 'done']);
});

test('the End text says how far the interview came', () => {
  assert.equal(C.endText(plan, Object.assign(C.newState(), {phase: 'topics', topic: 1})), 'You have done 1 of 3 topics, and 2 are left. The scorecard uses what you answered so far. Without a scorecard, nothing is counted, but today still counts as practised.');
  assert.equal(C.endText(plan, Object.assign(C.newState(), {phase: 'questions', topic: 2})), 'You have done 3 of 3 topics. The scorecard uses what you answered so far. Without a scorecard, nothing is counted, but today still counts as practised.');
});

test('user turns are saved in the docs shape; Skip uses the fixed line (INT-13, INT-15)', () => {
  const st = Object.assign(C.newState(), {phase: 'topics', topic: 0});
  const t = C.userTurn({n: 3, text: '  It keeps every customer.  ', via: 'typed', seconds: 41.6, state: st, at: 5});
  assert.deepEqual(J(t), {n: 3, who: 'me', text: 'It keeps every customer.', via: 'typed', isCode: false, seconds: 42, words: 4, at: 5, phase: 'topics', topic: 0});
  const k = C.userTurn({n: 4, via: 'skip', isCode: true, state: st});
  assert.equal(k.via, 'skip'); assert.equal(k.text, C.LINES.skip); assert.equal(k.isCode, false); assert.equal(k.words, 0);
  assert.equal(C.viaLabel(k), 'skipped');
});

test('practice feedback shows only for judged answers (INT-17)', () => {
  assert.equal(C.practiceFeedback({score: null, verdict: 'n/a'}), null);
  const fb = C.practiceFeedback({score: 4, missed: 'count the order id', fix: 'Answer first.', english: {said: 'I will use', better: 'I would use'}});
  assert.equal(fb.title, 'Practice feedback · 4 / 5');
  assert.equal(fb.english, '"I will use" → "I would use"');
});

test('the waiting card says which AI opens when (AI-31)', () => {
  const now = Date.UTC(2026, 11, 22, 12, 0, 0);
  const w = C.waitLines('wait', {waitUntil: now + 3 * 60000 - 5000}, 'Gemini', now);
  assert.match(w.title, /^Every AI is busy\. Gemini opens in 3 min\.$/);
  assert.match(w.text, /^The app tries again by itself at \d{1,2}:\d\d [AP]M\. The timer is stopped\.$/);
  assert.match(C.waitLines('long', {waitUntil: now + 48 * 60000}, 'Groq', now).text, /^Groq opens at .+, in 48 min\. Your answers are saved\.$/);
  assert.equal(C.waitWords(80 * 60000), '1 h 20 min');
  const e = C.waitLines('error', {errors: [{message: 'Bad key.'}]}, '', now);
  assert.equal(e.title, 'The AI did not answer.');
});

test('contact details leave the resume before it goes to the AI (PRIV-09)', () => {
  const cv = 'Asha Verma\nEmail: asha.v@example.com | Phone: +91 98765 43210\nAddress: 12 MG Road, Pune\nDate of birth: 01/02/2001\nlinkedin.com/in/asha-v\nSkills: Java, SQL, 2 years at Infosys (2021-2023)';
  const out = C.scrubContacts(cv);
  assert.ok(!out.includes('asha.v@example.com'));
  assert.ok(!out.includes('98765'));
  assert.ok(!/MG Road/.test(out));
  assert.ok(!out.includes('01/02/2001'));
  assert.ok(!out.includes('linkedin.com/in'));
  assert.ok(out.includes('Skills: Java, SQL, 2 years at Infosys (2021-2023)'), out);
  assert.ok(out.startsWith('Asha Verma'));
});

test('the AIs used become the scorecard list (AI-19)', () => {
  assert.deepEqual(J(C.aiUsed({gemini: {model: 'flash', calls: 9}, groq: {calls: 2}})), [{provider: 'gemini', model: 'flash', calls: 9}, {provider: 'groq', model: null, calls: 2}]);
  // one entry per AI and model (AI-19)
  assert.deepEqual(J(C.aiUsed({'gemini a': {provider: 'gemini', model: 'a', calls: 3}, 'gemini b': {provider: 'gemini', model: 'b', calls: 1}})), [{provider: 'gemini', model: 'a', calls: 3}, {provider: 'gemini', model: 'b', calls: 1}]);
});
