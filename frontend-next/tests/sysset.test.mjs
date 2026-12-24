// Tests for core/69-sysset.js: mic verdict, voice options, data tiles, paths, the System check view.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {buildCore} from '../build.mjs';

const ctx = {};
vm.createContext(ctx);
vm.runInContext(buildCore(), ctx);
const C = ctx.RehearseCore;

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
