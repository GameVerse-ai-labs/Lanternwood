/** Every sound is synthesised, so there are no recordings to license. */
const NOTES = [293.66, 349.23, 392, 440, 523.25];
export class Sound {
  private ctx: AudioContext | null = null; private out!: GainNode; private wet!: GainNode; private wind!: GainNode; private night!: GainNode; private volume = 0.7; private timer = 0;
  setVolume(v: number) { this.volume = v; if (this.ctx) this.out.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05); }
  /** Must run inside a user gesture. */
  start() {
    if (this.ctx) { void this.ctx.resume(); return; }
    const c = (this.ctx = new AudioContext()); this.out = c.createGain(); this.out.gain.value = this.volume;
    const comp = c.createDynamicsCompressor(); this.out.connect(comp).connect(c.destination);
    const ir = c.createBuffer(2, c.sampleRate * 3.2, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 2.6); }
    const rev = c.createConvolver(); rev.buffer = ir; this.wet = c.createGain(); this.wet.gain.value = 0.55; this.wet.connect(rev).connect(this.out);
    const nb = c.createBuffer(1, c.sampleRate * 4, c.sampleRate), nd = nb.getChannelData(0); let b = 0; for (let i = 0; i < nd.length; i++) { b = b * 0.97 + (Math.random() * 2 - 1) * 0.12; nd[i] = b; }
    const n = c.createBufferSource(); n.buffer = nb; n.loop = true; const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 420; f.Q.value = 0.5; this.wind = c.createGain(); this.wind.gain.value = 0.16; n.connect(f).connect(this.wind).connect(this.out); n.start();
    const lfo = c.createOscillator(), lg = c.createGain(); lfo.frequency.value = 0.07; lg.gain.value = 210; lfo.connect(lg).connect(f.frequency); lfo.start();
    this.night = c.createGain(); this.night.gain.value = 1; this.night.connect(this.out);
    this.ambience();
  }
  private ambience() {
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      if (this.ctx?.state === 'running' && !document.hidden) {
        const r = Math.random(), at = this.ctx.currentTime;
        if (r < 0.55) { const f = 3900 + Math.random() * 700, pan = Math.random() * 2 - 1; for (let i = 0; i < 4 + Math.random() * 5; i++) this.tone(f, at + i * 0.075, 0.05, 0.012, 'sine', this.night, pan); }
        else if (r < 0.66) { for (const [d, L] of [[0, 0.28], [0.5, 0.16], [0.72, 0.5]]) this.tone(330, at + d, L, 0.025, 'sine', this.wet, 0.6, 300); }
        else if (r < 0.9) this.pad();
      }
      this.ambience();
    }, 1100 + Math.random() * 2600);
  }
  private pad() { const at = this.ctx!.currentTime, root = [73.42, 87.31, 98, 110][Math.floor(Math.random() * 4)]; for (const k of [1, 1.5, 2, 3]) this.tone(root * k, at, 6, 0.028 / k ** 0.4, 'triangle', this.wet, Math.random() - 0.5, undefined, 2.2); }
  private tone(f: number, at: number, len: number, vol: number, type: OscillatorType, to: AudioNode, pan = 0, slide?: number, attack = 0.012) {
    const c = this.ctx; if (!c) return; const o = c.createOscillator(), g = c.createGain(), p = c.createStereoPanner(); o.type = type; o.frequency.setValueAtTime(f, at); if (slide) o.frequency.exponentialRampToValueAtTime(slide, at + len);
    p.pan.value = Math.max(-1, Math.min(1, pan)); g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(vol, at + attack); g.gain.exponentialRampToValueAtTime(0.0001, at + attack + len); o.connect(g).connect(p).connect(to); o.start(at); o.stop(at + attack + len + 0.05);
  }
  note(i: number, dist = 0, pan = 0, delay = 0) {
    if (!this.ctx) return; const at = this.ctx.currentTime + delay, v = 0.2 / (1 + dist * dist * 0.004), f = NOTES[i];
    this.tone(f, at, 1.3, v, 'triangle', this.out, pan); this.tone(f, at, 1.6, v * 0.8, 'sine', this.wet, pan); this.tone(f * 2.004, at, 0.7, v * 0.25, 'sine', this.wet, pan); this.tone(f * 3.01, at, 0.18, v * 0.12, 'sine', this.out, pan);
  }
  ember() { [659, 880, 1175].forEach((f, i) => this.later(f, i * 0.06, 0.5, 0.07)); }
  offer(n: number) { [392, 523, 659].forEach((f, i) => this.later(f * (1 + n * 0.03), i * 0.05, 0.8, 0.09)); }
  stone() { this.later(196, 0, 1.6, 0.16); this.later(588, 0.04, 1.2, 0.07); }
  wrong() { this.later(155, 0, 0.35, 0.09); }
  kindle() { [196, 293.7, 392, 493.9, 587.3, 784].forEach((f, i) => this.later(f, i * 0.09, 3, 0.11)); }
  dawn() { [146.8, 220, 293.7, 370, 440, 587.3, 740, 880].forEach((f, i) => this.later(f, i * 0.28, 6, 0.1)); }
  step(speed: number) { if (this.ctx) this.tone(80 + Math.random() * 40, this.ctx.currentTime, 0.05, 0.02 + speed * 0.003, 'triangle', this.out, 0, 50, 0.004); }
  private later(f: number, d: number, len: number, v: number) { if (this.ctx) { const at = this.ctx.currentTime + d; this.tone(f, at, len, v, 'triangle', this.wet); this.tone(f, at, len * 0.7, v * 0.6, 'sine', this.out); } }
  setDawn(k: number) { if (this.ctx) this.night.gain.setTargetAtTime(1 - k, this.ctx.currentTime, 0.5); }
}
