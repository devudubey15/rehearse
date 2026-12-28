// Tests for features/settings/system.logic.js: mic verdict, voice options, data tiles, paths, the System check view.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../../src/logic.js';

test('micTest: listening, writing, heard; quiet; no words (VOICE-09)', () => {
  const t = o => C.micTest(Object.assign({peak: 0, ms: 0, sinceSound: -1, words: '', quietMs: 0, canWrite: true, onDevice: false}, o));
  assert.equal(t({}), 'listening');
  assert.equal(t({ms: 6500}), 'quiet');
  assert.equal(t({peak: 0.3, ms: 2000, sinceSound: 1000}), 'listening');
  assert.equal(t({peak: 0.3, ms: 2000, words: 'I worked', quietMs: 300}), 'writing');
  assert.equal(t({peak: 0.3, ms: 4000, words: 'I worked on a Java project', quietMs: 2600}), 'heard');
  assert.equal(t({peak: 0.3, ms: 15000, words: 'I worked', quietMs: 100}), 'heard');
  assert.equal(t({peak: 0.3, ms: 6000, sinceSound: 5200, onDevice: true}), 'nowords-local');
  assert.equal(t({peak: 0.3, ms: 6000, sinceSound: 5200}), 'listening');
  assert.equal(t({peak: 0.3, ms: 9000, sinceSound: 8100}), 'nowords');
  assert.equal(t({peak: 0.3, ms: 500, canWrite: false}), 'ok');
  assert.ok(C.MIC_TEXTS.listening.includes(C.MIC_PHRASE));
});

test('voiceOption marks online voices', () => {
  assert.equal(C.voiceOption({name: 'Heera', lang: 'en-IN', localService: true}), 'Heera · en-IN · this computer');
  assert.equal(C.voiceOption({name: 'Google', lang: 'en-IN', localService: false}), 'Google · en-IN · (online)');
});

test('dataTiles leaves out unknown counts; shortPath uses ~', () => {
  assert.equal(C.dataTiles({notes: 3, scorecards: NaN, revision: 0, answers: 2}).map(t => t.label + t.n).join(','), ['notes3', 'revision items0', 'My answers and stories2'].join(','));
  assert.equal(C.shortPath('/home/a/.local/share/rehearse/data', '/home/a'), '~/.local/share/rehearse/data');
  assert.equal(C.shortPath('/srv/x', '/home/a'), '/srv/x');
});

test('apartRows derive from the data folder', () => {
  const r = C.apartRows('/home/a/.local/share/rehearse/data');
  assert.equal(r[0].path, '~/.config/rehearse/config.json');
  assert.equal(r[0].full, '/home/a/.config/rehearse/config.json');
  assert.equal(r[1].path, '~/.local/share/rehearse/server.log', 'shown with ~ like the API keys');
  assert.equal(r[1].full, '/home/a/.local/share/rehearse/server.log');
  assert.equal(r.map(x => x.which).join(), 'config,logs,profile');
  assert.equal(C.apartRows('').length, 1);
  assert.equal(C.homeOf('/srv/rehearse/data'), '');
});

test('systemView: required missing, optional missing, all ready', () => {
  const item = (id, ok, required, install) => ({id, name: id, ok, required, detail: '', neededFor: 'x', install});
  let v = C.systemView([item('chrome', true, true), item('java', false, true, 'sudo apt install jdk'), item('ollama', false, false, 'Install it from ollama.com')]);
  assert.equal(v.missing.length, 1);
  assert.equal(v.allReady, false);
  assert.match(v.banner.a, /java is missing/);
  assert.equal(v.rows[2].label, 'Not found');
  assert.equal(v.rows[2].tone, 'todo');
  assert.equal(v.rows[1].isCmd, true);
  assert.equal(v.rows[2].isCmd, false);
  assert.equal(v.rows[2].state, 'opt');
  v = C.systemView([item('chrome', true, true), {...item('bwrap', false, false, 'sudo apt install bubblewrap'), detail: 'not installed'}]);
  assert.match(v.banner.a, /Run and Submit are off/);
  assert.match(v.banner.b, /until bubblewrap is installed/);
  assert.equal(v.rows[1].state, 'bad', 'without bubblewrap a feature is off, so it is never "Optional"');
  assert.equal(v.rows[1].label, 'Missing');
  const fix = "printf 'abi <abi/4.0>,\\n' | sudo tee /etc/apparmor.d/bwrap >/dev/null && sudo apparmor_parser -r /etc/apparmor.d/bwrap";
  v = C.systemView([item('chrome', true, true), {...item('bwrap', false, false, fix), detail: 'bubblewrap cannot create a sandbox on this computer: bwrap: loopback: Failed RTM_NEWADDR'}]);
  assert.equal(v.rows[1].label, 'Not working');
  assert.equal(v.rows[1].isCmd, true);
  assert.match(v.rows[1].hint, /AppArmor/);
  assert.match(v.banner.b, /until bubblewrap works/);
  assert.equal(v.rows[1].detail, '', 'the technical error is folded away');
  assert.match(v.rows[1].techDetail, /RTM_NEWADDR/);
  assert.equal(v.rows[1].sudo, true);
  assert.equal(v.missing.length, 0);
  v = C.systemView([item('chrome', true, true)]);
  assert.equal(v.allReady, true);
  assert.equal(v.banner, null);
});

test('ttsWarn: from 75% of the free amount (VOICE-07)', () => {
  assert.equal(C.ttsWarn({chars: 740000, free: 1e6}), false);
  assert.equal(C.ttsWarn({chars: 750000, free: 1e6}), true);
  assert.equal(C.ttsWarn({chars: 5, free: null}), false);
  assert.equal(C.ttsWarn(null), false);
});

test('ttsStatus: Ready only after a check passed (VOICE-08, 2026-12-24)', () => {
  assert.equal(C.ttsStatus({hasKey: false}), 'Needs a key');
  assert.equal(C.ttsStatus({hasKey: true, needsRegion: true, region: ''}), 'Needs a region');
  assert.equal(C.ttsStatus({hasKey: true, check: 'not_checked'}), 'Not checked yet');
  assert.equal(C.ttsStatus({hasKey: true, check: 'ok'}), '✓ Ready');
  assert.equal(C.ttsStatus({hasKey: true, check: 'bad_key'}), 'Key does not work');
  assert.equal(C.ttsStatus({hasKey: true, check: 'failed'}), 'Not working');
  assert.equal(C.ttsStatus({hasKey: true, check: 'ok', usage: {chars: 900000, free: 1e6, stopAt: 900000}}), 'Free amount used');
  assert.equal(C.browserVoiceStatus(0), 'No voice found');
  assert.equal(C.browserVoiceStatus(3), '✓ Ready');
});

test('Sarvam AI: a one-time credit, its status and what is left', () => {
  const u = {period: 'once', chars: 88, free: 33333, stopAt: 29999, creditInr: 100, creditGone: false};
  const c = {hasKey: true, check: 'ok', usage: u};
  assert.equal(C.ttsStatus(c), '✓ Ready');
  assert.equal(C.creditLeft(u).left, 33245);
  assert.equal(C.creditLeft(u).interviews, 9);
  assert.equal(C.ttsStatus({...c, usage: {...u, chars: 30000}}), 'Free credit used');
  assert.equal(C.ttsStatus({...c, usage: {...u, creditGone: true}}), 'Credit used up');
  assert.equal(C.statusTone('Credit used up'), 'wait');
  assert.equal(C.creditLeft({...u, creditGone: true}).interviews, 0);
  assert.equal(C.ttsWarn({...u, chars: 25000}), true);
});

test('limitTag: when the free amount comes back (AI-42)', () => {
  assert.deepEqual(C.limitTag('day'), {word: 'Daily limit', short: 'daily'});
  assert.equal(C.limitTag('month').word, 'Monthly limit');
  assert.equal(C.limitTag('once').word, 'One-time credit');
  assert.equal(C.limitTag('none').word, 'No limit');
  assert.equal(C.limitTag(null), null);
  assert.equal(C.limitTag('weird'), null);
});

test('voicesTogether: interviews left per voice and in all (VOICE-08)', () => {
  const sv = [
    {id: 'sarvam', name: 'Sarvam AI', hasKey: true, limitEvery: 'once', usage: {period: 'once', chars: 3000, free: 33333, stopAt: 29999}},
    {id: 'cartesia', name: 'Cartesia', hasKey: true, limitEvery: 'month', usage: {period: 'month', chars: 9000, free: 20000, stopAt: 18000}},
    {id: 'gemini', name: 'Gemini', hasKey: true, limitEvery: 'day', usage: {free: null, chars: 10}},
    {id: 'vartaloop', name: 'Vartaloop', hasKey: true, limitEvery: 'paid', usage: {period: 'prepaid', balanceChars: 9500}},
    {id: 'smallest', name: 'Smallest.ai', hasKey: true, limitEvery: 'paid', usage: {period: 'paid', chars: 0}},
    {id: 'google', name: 'Google', hasKey: false, limitEvery: 'month', usage: {period: 'month', chars: 0, free: 1e6, stopAt: 9e5}},
  ];
  const t = C.voicesTogether(sv, ['sarvam', 'cartesia', 'gemini', 'vartaloop', 'smallest', 'google']);
  assert.deepEqual(t.rows.map(r => [r.id, r.left]), [['sarvam', 8], ['cartesia', 3], ['gemini', null], ['vartaloop', 3], ['smallest', null]]);
  assert.equal(t.total, 14);
  assert.equal(t.rows[2].from, 'daily limit not published');
  assert.equal(C.voicesTogether([{...sv[1], usage: {...sv[1].usage, creditGone: true}}], ['cartesia']).rows[0].left, 0);
  assert.equal(C.voicesTogether(sv, []).known, false);
  assert.equal(C.voicesTogether([{...sv[0], check: 'bad_key'}], ['sarvam']).rows[0].left, null);
});

test('a voice at its limit: Limit reached, none left in All your voices together; Gemini: lines a day (VOICE-08, VOICE-14)', () => {
  const c = {id: 'gemini', name: 'Gemini', hasKey: true, check: 'ok', limitEvery: 'day', usage: {period: 'day', perDay: 10, linesToday: 3}};
  assert.equal(C.ttsStatus(c), '✓ Ready');
  assert.equal(C.ttsStatus({...c, limitedUntil: Date.now() + 60000}), 'Limit reached');
  assert.equal(C.statusTone('Limit reached'), 'wait');
  assert.equal(C.ttsStatus({...c, limitedUntil: Date.now() - 1}), '✓ Ready');
  const t = C.voicesTogether([c], ['gemini']);
  assert.equal(t.rows[0].left, 0);
  assert.match(t.rows[0].from, /10 lines a day/);
  assert.match(C.voicesTogether([{...c, limitedUntil: Date.now() + 60000}], ['gemini']).rows[0].from, /^limit reached until /);
});

test('placeVoice: rows, chips and the browser voice moved by drag or arrows (VOICE-08)', () => {
  const o = ['sarvam', 'gemini', 'browser', 'google', 'azure'];
  assert.deepEqual(C.voiceRows(o), ['sarvam', 'gemini', 'browser']);
  assert.deepEqual(C.voiceRows(['google']), ['google', 'browser']);
  // arrows: gemini up; gemini down goes below the browser voice, so it leaves the list
  assert.deepEqual(C.placeVoice(o, 'gemini', 0).order, ['gemini', 'sarvam', 'browser', 'google', 'azure']);
  assert.deepEqual(C.placeVoice(o, 'gemini', 2), {order: ['sarvam', 'browser', 'gemini', 'google', 'azure'], out: ['gemini']});
  // the browser voice up one: the service above it leaves; to the top: every service leaves
  assert.deepEqual(C.placeVoice(o, 'browser', 1), {order: ['sarvam', 'browser', 'gemini', 'google', 'azure'], out: ['gemini']});
  assert.deepEqual(C.placeVoice(o, 'browser', 0).out, ['sarvam', 'gemini']);
  // a chip dropped on a row goes where that row was; dropped below the browser voice it stays a chip
  assert.deepEqual(C.placeVoice(o, 'google', 1).order, ['sarvam', 'google', 'gemini', 'browser', 'azure']);
  assert.deepEqual(C.placeVoice(o, 'google', 2).order, ['sarvam', 'gemini', 'google', 'browser', 'azure']);
  assert.deepEqual(C.placeVoice(o, 'azure', 9), {order: ['sarvam', 'gemini', 'browser', 'azure', 'google'], out: ['azure']});
});

test('the voice and mic on local system: status, no limit, a longer mic test (VOICE-15, VOICE-16)', () => {
  assert.equal(C.ttsStatus({needsKey: false, hasKey: true, check: 'ok'}), '✓ Ready');
  assert.equal(C.ttsStatus({needsKey: false, hasKey: true, check: 'not_set_up'}), 'Not set up');
  assert.equal(C.statusTone('Not set up'), 'todo');
  const svc = [
    {id: 'local', name: 'Rehearse voice (on local system)', needsKey: false, hasKey: true, check: 'ok', limitEvery: 'none'},
    {id: 'sarvam', name: 'Sarvam AI', hasKey: true, check: 'ok', usage: {period: 'once', chars: 0, free: 33333, stopAt: 29999}},
  ];
  const d = C.voicesTogether(svc, ['local', 'sarvam']);
  assert.equal(d.unlimited, true);
  assert.deepEqual(d.rows.map(r => [r.id, r.unlimited, r.from]), [['local', true, 'on local system'], ['sarvam', false, 'one-time credit']]);
  const off = C.voicesTogether([Object.assign({}, svc[0], {check: 'not_set_up'})], ['local']);
  assert.equal(off.unlimited, false);
  assert.equal(off.rows[0].from, 'not set up yet');
  const t = o => C.micTest(Object.assign({peak: 0.3, ms: 0, sinceSound: -1, words: '', quietMs: 0, canWrite: true, onDevice: false}, o));
  assert.equal(t({ms: 10000, sinceSound: 9000}), 'nowords');
  assert.equal(t({ms: 10000, sinceSound: 9000, here: true}), 'listening', 'it loads and waits for a pause');
  assert.equal(t({ms: 17000, sinceSound: 16000, here: true}), 'nowords-here');
  assert.ok(C.MIC_TEXTS['nowords-here']);
});
