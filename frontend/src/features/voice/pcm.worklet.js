// The mic on local system (VOICE-16): runs on the audio thread (an AudioWorklet, loaded by features/voice/voice.js with
// audioWorklet.addModule, so it imports nothing). It turns the mic into 16 kHz mono 16-bit PCM and posts one part
// every 250 ms; "flush" posts what is left, then "flushed".
/* global AudioWorkletProcessor, registerProcessor, sampleRate */

class Pcm16k extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const o = (options && options.processorOptions) || {};
    const rate = o.rate || 16000;
    this.step = sampleRate / rate;   // mic samples in one output sample (3 at 48 kHz)
    this.pos = 0;
    this.sum = 0;
    this.n = 0;
    this.part = new Int16Array(Math.round(rate * (o.partMs || 250) / 1000));
    this.len = 0;
    this.port.onmessage = ev => {
      if (ev.data !== 'flush') return;
      this.send();
      this.port.postMessage('flushed');
    };
  }

  send() {
    if (!this.len) return;
    const buf = this.part.slice(0, this.len).buffer;
    this.port.postMessage(buf, [buf]);
    this.len = 0;
  }

  /** Each output sample is the average of the mic samples it covers: a simple low-pass before the rate drops. */
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    for (let i = 0; i < ch.length; i++) {
      this.sum += ch[i];
      this.n++;
      this.pos += 1;
      if (this.pos < this.step) continue;
      this.pos -= this.step;
      const v = Math.max(-1, Math.min(1, this.sum / this.n));
      this.part[this.len++] = v < 0 ? Math.round(v * 0x8000) : Math.round(v * 0x7fff);
      this.sum = 0;
      this.n = 0;
      if (this.len === this.part.length) this.send();
    }
    return true;
  }
}

registerProcessor('pcm16k', Pcm16k);
