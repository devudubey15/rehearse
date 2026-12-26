// Tests for features/voice/voice.logic.js: signs, sleep, breaks, voices, speech chunks.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../../src/logic.js';

test('answerSigns: long answer sign at 2 min, never before', () => {
  assert.equal(C.answerSigns({ansMs: 119000, hasText: true}).long, null);
  assert.equal(C.answerSigns({ansMs: 125000, hasText: true}).long, '2 min on this answer');
  assert.equal(C.answerSigns({ansMs: 190000, hasText: true}).long, '3 min on this answer');
});

test('answerSigns: quiet sign after 20 s of silence, said once, not with text or code', () => {
  assert.deepEqual({...C.answerSigns({ansMs: 21000, hasText: false})}, {long: null, quiet: true, say: true});
  assert.equal(C.answerSigns({ansMs: 21000, hasText: false, said: true}).say, false);
  assert.equal(C.answerSigns({ansMs: 21000, hasText: true}).quiet, false);
  assert.equal(C.answerSigns({ansMs: 60000, hasText: false, code: true}).quiet, false);
  assert.equal(C.answerSigns({ansMs: 60000, silentMs: 5000, hasText: false}).quiet, false);
});

test('sleptMs: the clock gap, or a long silence in the ticks', () => {
  assert.equal(C.sleptMs(700000, 1000, true), 699000);
  assert.equal(C.sleptMs(1000, 1000, true), 0);
  assert.equal(C.sleptMs(120000, 120000, true), 120000);
  assert.equal(C.sleptMs(120000, 120000, false), 0);
  assert.equal(C.sleptMs(15000, 1000, true), 0);
});

test('breakOfferMin: long interviews offer one break', () => {
  assert.equal(C.breakOfferMin({mins: 60}), null);
  assert.equal(C.breakOfferMin({mins: 120}), 60);
  assert.equal(C.breakOfferMin({type: 'notes', untilDone: true, mins: 30}), 90);
});

test('welcome back text and break line', () => {
  assert.equal(C.welcomeBackText('What is a join?'), 'Welcome back. Let\'s continue. What is a join?');
  assert.equal(C.breakLine(4 * 60000 + 1000), 'Break · 4 min');
  assert.equal(C.breakLine(100), 'Break · 1 min');
});

test('voices: Indian first, online marked, saved name wins', () => {
  const vs = [{name: 'Google US English', lang: 'en-US', localService: false}, {name: 'Heera', lang: 'en-IN', localService: true}, {name: 'Lekha', lang: 'hi-IN', localService: true}, {name: 'Zira', lang: 'en-GB', localService: true}];
  assert.equal(C.voiceList(vs)[0].name, 'Heera');
  assert.equal(C.voiceList(vs).map(v => v.name).join(), 'Heera,Lekha,Zira,Google US English', 'Indian English, then Hindi, then other English');
  assert.equal(C.pickVoice(vs).name, 'Heera');
  // no Indian English voice: a Hindi voice speaks (an Indian accent), not a British or American one
  const noIn = vs.filter(v => v.name !== 'Heera');
  assert.equal(C.pickVoice(noIn).name, 'Lekha');
  assert.equal(C.voiceLabel(vs[2]), 'Lekha · Hindi voice, Indian accent');
  assert.equal(JSON.stringify(C.voiceCounts(vs.concat([{name: 'Anna', lang: 'de-DE'}]))), JSON.stringify({all: 5, en: 3, hi: 1, other: 1}));
  assert.equal(JSON.stringify(C.voiceCounts([])), JSON.stringify({all: 0, en: 0, hi: 0, other: 0}));
  assert.equal(C.pickVoice(vs, 'Zira').name, 'Zira');
  assert.equal(C.pickVoice([], 'x'), null);
  assert.equal(C.voiceLabel(vs[0]), 'Google US English (online)');
  assert.equal(C.voiceLabel(vs[1]), 'Heera · Indian');
});

test('clampRate and rateText', () => {
  assert.equal(C.clampRate(2), 1.3);
  assert.equal(C.clampRate(0.1), 0.8);
  assert.equal(C.clampRate('x'), 1);
  assert.equal(C.rateText(0.9), '0.9×');
});

test('speechChunks keeps sentences whole and short', () => {
  const t = 'One short one. ' + 'Word '.repeat(60).trim() + '. Last one!';
  const ch = C.speechChunks(t, 100);
  assert.ok(ch.every(c => c.length <= 100), JSON.stringify(ch.map(c => c.length)));
  assert.equal(ch.join(' ').replace(/\s+/g, ' ').trim(), t.replace(/\s+/g, ' '));
  assert.deepEqual([...C.speechChunks('Hi there.')], ['Hi there.']);
  assert.deepEqual([...C.speechChunks('')], []);
});

test('micResults joins the pieces of one event with spaces', () => {
  const r = (t, isFinal) => Object.assign([{transcript: t}], {isFinal});
  assert.equal(JSON.stringify(C.micResults([r('old', true), r('hashCode', true), r('It uses the hash', true), r(' to pick', false), r('a bucket', false)], 1)),
    JSON.stringify({fin: 'hashCode It uses the hash', interim: 'to pick a bucket', unsure: []}));
  assert.equal(JSON.stringify(C.micResults([r(' one', true), r(' two', true)], 0)), JSON.stringify({fin: 'one two', interim: '', unsure: []}));
  assert.equal(JSON.stringify(C.micResults([], 0)), JSON.stringify({fin: '', interim: '', unsure: []}));
});

test('micJoin joins typed and heard text', () => {
  assert.equal(C.micJoin('I would', 'use a join'), 'I would use a join');
  assert.equal(C.micJoin('', ' hello '), 'hello');
  assert.equal(C.micJoin('abc ', ''), 'abc ');
});

test('offline waiting lines', () => {
  const w = C.waitLines('offline', {}, '', 0);
  assert.equal(w.title, 'You are offline.');
  assert.match(w.text, /continue when the internet is back/);
});

test('pieceTurns leaves fixed lines out', () => {
  const turns = [{who: 'ai', phase: 'topics', topic: 0, text: 'Q'}, {who: 'ai', fixed: 'quiet', phase: 'topics', topic: 0, text: 'Take your time.'}, {who: 'me', phase: 'topics', topic: 0, text: 'A'}];
  assert.equal(C.pieceTurns(turns, 0).length, 2);
});

// ---- E3: unsure pieces (VOICE-06) and pauses (SCORE-05)

const J = x => JSON.parse(JSON.stringify(x));
const R = (text, conf, isFinal = true) => Object.assign([{transcript: text, confidence: conf}], {isFinal});

test('micResults marks final pieces under the confidence limit, not interim ones or ones with no confidence', () => {
  const res = [R('I n from Mumbai', 0.55), R(' and I work', 0.93), R('at a bank', 0, true), R('now', 0, false)];
  const h = C.micResults(res, 0);
  assert.equal(h.fin, 'I n from Mumbai and I work at a bank');
  assert.equal(h.interim, 'now');
  assert.deepEqual(J(h.unsure), ['I n from Mumbai']);
  assert.equal(C.UNSURE_BELOW, 0.8);
  assert.deepEqual(J(C.micResults([R('x', 0.79)], 0).unsure), ['x']);
  assert.deepEqual(J(C.micResults([R('x', 0.8)], 0).unsure), []);
});

test('unsureRanges: found in order, an edited piece loses its underline, typed text has none', () => {
  const value = 'I am Dev. I n from Mumbai and I like it';
  assert.deepEqual(J(C.unsureRanges(value, ['I n from Mumbai'])), [{start: 10, end: 25}]);
  assert.deepEqual(J(C.unsureRanges('I am Dev. I am from Mumbai and I like it', ['I n from Mumbai'])), []);   // fixed by typing
  assert.deepEqual(J(C.unsureRanges('aa bb aa', ['aa', 'aa'])), [{start: 0, end: 2}, {start: 6, end: 8}]);
  assert.deepEqual(J(C.unsureRanges('', ['x'])), []);
  assert.deepEqual(J(C.unsureRanges('abc', null)), []);
  assert.deepEqual(J(C.unsureSegments(value, ['I n from Mumbai']).map(g => [g.text, g.unsure])),
    [['I am Dev. ', false], ['I n from Mumbai', true], [' and I like it', false]]);
  assert.deepEqual(J(C.unsureSegments('plain', [])), [{text: 'plain', unsure: false}]);
  assert.equal(C.unsureSegments(value, ['I n from Mumbai']).map(g => g.text).join(''), value);
});

test('pauseMeter: the pause before starting, long pauses inside, mic off and the interviewer speaking', () => {
  const m = C.pauseMeter();
  assert.equal(m.result(), null);
  m.begin(0); m.begin(3000);               // the interviewer spoke until 3 s
  m.heard(5500);                           // first words 2.5 s after that
  m.heard(6000); m.heard(7000);            // 1 s gaps: no pause
  m.heard(10000);                          // 3 s: a long pause
  m.begin(12000);                          // begin after the first words changes nothing
  m.micOff(); m.heard(30000);              // the mic was off for a while: not a pause
  m.heard(32000);                          // exactly 2 s counts
  assert.deepEqual(J(m.result()), {pauseBefore: 2.5, pauseInside: 5, longPauses: 2});
  m.reset();
  assert.equal(m.result(), null);
});

test('pauseMeter: text typed before the mic gives no pause before speaking', () => {
  const m = C.pauseMeter();
  m.heard(9000, true); m.heard(9500); m.heard(12000);
  assert.deepEqual(J(m.result()), {pauseBefore: null, pauseInside: 2.5, longPauses: 1});
});

test('a spoken turn carries its pauses, a typed or skipped one does not; stats add them up', () => {
  const p = {pauseBefore: 1.5, pauseInside: 4, longPauses: 2};
  const v = C.userTurn({n: 1, text: 'hello there', via: 'voice', seconds: 20, pauses: p});
  assert.equal(v.pauseBefore, 1.5); assert.equal(v.pauseInside, 4); assert.equal(v.longPauses, 2);
  assert.equal('pauseBefore' in C.userTurn({n: 1, text: 'hello', via: 'typed', pauses: p}), false);
  assert.equal('pauseBefore' in C.userTurn({n: 1, via: 'skip', pauses: p}), false);
  const u = C.userTurn({n: 2, text: 'again here', via: 'voice', seconds: 20, pauses: {pauseBefore: null, pauseInside: 0, longPauses: 0}});
  assert.equal('pauseBefore' in u, false);
  const st = C.answerStats([v, C.userTurn({n: 3, text: 'one more answer', via: 'voice', seconds: 20, pauses: {pauseBefore: 3.5, pauseInside: 1, longPauses: 1}}), u]);
  assert.equal(st.pauseBeforeSecs, 2.5); assert.equal(st.pauseInsideSecs, 1.7); assert.equal(st.longPauses, 3);
  const f = C.reportFigures(Object.assign({answers: 3, skipped: 0, avgSecs: 20, avgWords: 5, fillers: 0, fillersPerMin: 0, top: [], voicePct: 100}, st));
  assert.equal(f[4].label, 'Pauses'); assert.equal(f[4].value, '2.5 s');
  assert.match(f[4].note, /3 long pauses/);
});

test('settings: the on-device mic switch is off unless it is exactly true', () => {
  assert.equal(C.normalizeSettings({}).micOnDevice, false);
  assert.equal(C.normalizeSettings({micOnDevice: 'yes'}).micOnDevice, false);
  assert.equal(C.normalizeSettings({micOnDevice: true}).micOnDevice, true);
});

test('statusTone: Ready, something to do, not working and for now look different (2026-12-24)', () => {
  assert.equal(C.statusTone('✓ Ready'), 'ok');
  for (const t of ['Needs a key', 'Needs a model', 'Needs a region', 'Not checked yet', 'Not installed']) assert.equal(C.statusTone(t), 'todo', t);
  for (const t of ['Key does not work', 'Not working', 'No model works', 'No voice found']) assert.equal(C.statusTone(t), 'bad', t);
  for (const t of ['Checking…', 'Limit reached', 'Free amount used']) assert.equal(C.statusTone(t), 'wait', t);
});

test('the computer\'s robotic voices are never listed or counted (VOICE-10, dropped)', () => {
  const g = [{name: 'Google US English', lang: 'en-US', localService: false}, {name: 'Google हिन्दी', lang: 'hi-IN', localService: false}];
  const robo = [{name: 'English (Great Britain)', lang: 'en-GB', localService: true}, {name: 'Hindi+female1', lang: 'hi', localService: true}, {name: 'espeak-ng English (America)+male1', lang: 'en-US', localService: true}];
  const vs = g.concat(robo);
  assert.equal(C.voiceList(vs).map(v => v.name).join(), 'Google हिन्दी,Google US English');
  assert.equal(C.pickVoice(vs, 'Hindi+female1').name, 'Google हिन्दी', 'a saved robotic voice is not used');
  assert.equal(JSON.stringify(C.voiceCounts(vs)), JSON.stringify({all: 2, en: 1, hi: 1, other: 0}));
  assert.equal(C.isRoboticVoice({name: 'Heera', lang: 'en-IN', localService: true}), false, 'a good local voice (Windows) is not robotic');
});

// ---- VOICE-12: the mic's speech service (Deepgram) ----

test('sttLine: guesses, final lines with unsure words, and errors', () => {
  assert.deepEqual(C.sttLine({text: ' a hash  map ', final: false, words: [{w: 'a', c: 0.1}]}), {fin: '', interim: 'a hash map', unsure: [], error: null});
  const fin = C.sttLine({text: 'a HashMap stores keys in buckets', final: true, words: [
    {w: 'a', c: 0.4}, {w: 'HashMap', c: 0.97}, {w: 'stores', c: 0.5}, {w: 'keys', c: 0.6}, {w: 'in', c: 0.99}, {w: 'buckets', c: 0.95}]});
  assert.equal(fin.fin, 'a HashMap stores keys in buckets');
  assert.deepEqual(fin.unsure, ['stores keys'], 'next to each other: one piece; "a" alone is too short');
  assert.deepEqual(C.sttLine({error: {code: 'upstream_error', message: 'x'}}).error, {code: 'upstream_error', message: 'x'});
  assert.deepEqual(C.sttLine(null), {fin: '', interim: '', unsure: [], error: null});
  assert.deepEqual(C.sttLine({text: 'ok', final: true, words: [{w: 'ok', c: 'x'}]}).unsure, []);
});

test('sttLine: an unsure piece is found in the answer box text', () => {
  const h = C.sttLine({text: 'I worked on Kafka', final: true, words: [{w: 'I', c: 0.9}, {w: 'worked', c: 0.9}, {w: 'on', c: 0.9}, {w: 'Kafka', c: 0.3}]});
  assert.deepEqual(C.unsureRanges('Hello. I worked on Kafka', h.unsure), [{start: 19, end: 24}]);
});

test('micKeyterms: topic, subject, titles and the technical words of the question', () => {
  const t = C.micKeyterms({topic: 'Java Collections', subject: 'Java', titles: ['HashMap internals', '', undefined, 'x'.repeat(61)],
    question: 'How does a HashMap handle collisions in Java 8? Compare it with ConcurrentHashMap, Node.js and C++ maps. What is O(1)?'});
  assert.deepEqual(t, ['Java Collections', 'Java', 'HashMap internals', 'HashMap', 'ConcurrentHashMap', 'Node.js', 'C++'], 'a lone letter such as O(1) is not a term');
  assert.ok(!t.includes('How') && !t.includes('Compare') && !t.includes('What'), 'a word that only starts a sentence is not a term');
  const many = C.micKeyterms({titles: Array.from({length: 80}, (_, i) => 'Topic ' + i)});
  assert.equal(many.length, 50);
  assert.deepEqual(C.micKeyterms(), []);
});

test('sttCredit: one credit for the mic and the voice, the exact balance, and no credit', () => {
  const u = {seconds: 5400, creditUsd: 200, usdPerMinute: 0.0061, voiceChars: 10000, voiceUsdPer1000: 0.03, creditGone: false};
  const e = C.sttCredit(u);
  assert.equal(e.usedHours, 1.5);
  assert.equal(e.usedUsd, 0.85, '90 mic minutes and 10,000 voice characters');
  assert.equal(e.leftUsd, 199.15);
  assert.equal(e.leftHours, 544);
  assert.equal(e.exact, false);
  assert.ok(e.interviews > 1600);
  const x = C.sttCredit(Object.assign({}, u, {balanceUsd: 61}));
  assert.equal(x.exact, true);
  assert.equal(x.leftUsd, 61);
  assert.equal(x.leftHours, 167);
  assert.equal(C.sttCredit(Object.assign({}, u, {creditGone: true})).interviews, 0);
  assert.equal(C.sttCredit(undefined).leftHours, 0);
});
