// Tests for features/voice/pcm.worklet.js (VOICE-16): the mic as 16 kHz mono 16-bit PCM in parts of 250 ms.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const SRC = new URL('../../src/features/voice/pcm.worklet.js', import.meta.url);

/** Runs the worklet file with the audio thread's globals and gives back the processor class. */
function load(rate) {
  let cls = null;
  const ctx = {
    sampleRate: rate,
    AudioWorkletProcessor: class { constructor() { this.port = {posted: [], onmessage: null, postMessage(m) { this.posted.push(m); }}; } },
    registerProcessor: (name, c) => { assert.equal(name, 'pcm16k'); cls = c; },
  };
  vm.runInNewContext(fs.readFileSync(SRC, 'utf8'), ctx);
  return cls;
}

for (const rate of [48000, 44100]) {
  test(`one second of a ${rate} Hz mic becomes about 16,000 samples in parts of 4,000`, () => {
    const P = load(rate);
    const p = new P({processorOptions: {rate: 16000, partMs: 250}});
    const block = new Float32Array(128);
    let t = 0;
    for (let n = 0; n < rate / 128; n++) {
      for (let i = 0; i < 128; i++, t++) block[i] = 0.5 * Math.sin(2 * Math.PI * 440 * t / rate);
      assert.equal(p.process([[block]]), true);
    }
    p.port.onmessage({data: 'flush'});
    const parts = p.port.posted.filter(m => typeof m !== 'string');   // ArrayBuffers of the worklet's own realm
    assert.equal(p.port.posted.at(-1), 'flushed');
    const samples = parts.reduce((a, b) => a + b.byteLength / 2, 0);
    const want = t * 16000 / rate;   // whole blocks of 128: one second and a little more
    assert.ok(Math.abs(samples - want) <= 2, `samples: ${samples}, want ${want}`);
    assert.ok(parts.slice(0, -1).every(b => b.byteLength === 8000), 'full parts of 250 ms');
    const peak = Math.max(...parts.flatMap(b => Array.from(new Int16Array(b), Math.abs)));
    assert.ok(peak > 15000 && peak < 16500, `a 0.5 sine stays about half loud: ${peak}`);
  });
}

test('no input (the mic not yet started) and flush with nothing left post no audio', () => {
  const P = load(48000);
  const p = new P({});
  assert.equal(p.process([[]]), true);
  assert.equal(p.process([]), true);
  p.port.onmessage({data: 'flush'});
  assert.deepEqual(p.port.posted, ['flushed']);
});
