import type { Ears, SoundName } from '../game/game';

/** All sounds are made on the spot from noise and tones, so there is nothing to download. */
export class Sound implements Ears {
  volume = 0.7;
  private ctx?: AudioContext;
  private out!: GainNode;
  private wet!: GainNode;
  private hiss!: AudioBuffer;
  private held?: { name: string; stop: () => void };
  private last: Partial<Record<SoundName, number>> = {};

  /** Browsers only allow sound after the first touch. */
  wake(): void {
    if (this.ctx) { if (this.ctx.state !== 'running') void this.ctx.resume(); return; }
    const c = this.ctx = new AudioContext(), rate = c.sampleRate, tail = c.createBuffer(2, rate * 4, rate);
    this.hiss = c.createBuffer(1, rate * 3, rate);
    const h = this.hiss.getChannelData(0);
    for (let i = 0; i < h.length; i++) h[i] = Math.random() * 2 - 1;
    for (const n of [0, 1]) { const d = tail.getChannelData(n); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3.2; }
    const squash = c.createDynamicsCompressor(), room = c.createConvolver();
    squash.threshold.value = -16; squash.ratio.value = 6;
    room.buffer = tail;
    this.out = c.createGain(); this.out.gain.value = this.volume;
    this.wet = c.createGain(); this.wet.gain.value = 0.5;
    this.wet.connect(room).connect(squash); squash.connect(this.out).connect(c.destination);
    const dry = c.createGain(); dry.connect(squash); this.dry = dry;
    this.hum();
  }
  private dry!: GainNode;

  setVolume(v: number): void { this.volume = v; if (this.ctx) this.out.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05); }
  /** Quiet while the page is in the background. */
  sleep(): void { void this.ctx?.suspend(); }

  private hum(): void {
    const c = this.ctx!, g = c.createGain();
    g.gain.value = 0; g.gain.linearRampToValueAtTime(0.055, c.currentTime + 6);
    for (const [f, k] of [[41.2, 1], [61.8, 0.6], [82.6, 0.4], [123.9, 0.18], [185.2, 0.07]]) {
      const o = c.createOscillator(), a = c.createGain(), slow = c.createOscillator(), depth = c.createGain();
      o.frequency.value = f; o.type = 'triangle'; a.gain.value = k * 0.6;
      slow.frequency.value = 0.03 + Math.random() * 0.05; depth.gain.value = k * 0.4;
      slow.connect(depth).connect(a.gain); o.connect(a).connect(g); o.start(); slow.start();
    }
    g.connect(this.dry); g.connect(this.wet);
  }

  private noise(at: number, length: number, from: number, to: number, loud: number, type: BiquadFilterType = 'lowpass', attack = 0.004): void {
    const c = this.ctx!, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.hiss; s.loop = true; f.type = type; f.Q.value = type === 'bandpass' ? 1.6 : 0.6;
    f.frequency.setValueAtTime(from, at); f.frequency.exponentialRampToValueAtTime(Math.max(20, to), at + length);
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(loud, at + attack); g.gain.exponentialRampToValueAtTime(0.0001, at + length);
    s.connect(f).connect(g); g.connect(this.dry); g.connect(this.wet);
    s.start(at, Math.random() * 2); s.stop(at + length + 0.05);
    s.onended = () => g.disconnect();
  }

  private tone(at: number, length: number, from: number, to: number, loud: number, type: OscillatorType = 'sine', attack = 0.005): void {
    const c = this.ctx!, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(from, at); o.frequency.exponentialRampToValueAtTime(Math.max(10, to), at + length);
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(loud, at + attack); g.gain.exponentialRampToValueAtTime(0.0001, at + length);
    o.connect(g); g.connect(this.dry); g.connect(this.wet);
    o.start(at); o.stop(at + length + 0.05);
    o.onended = () => g.disconnect();
  }

  play(name: SoundName, k = 1): void {
    if (!this.ctx || this.ctx.state !== 'running' || this.volume <= 0) return;
    const t = this.ctx.currentTime;
    if (t - (this.last[name] ?? -1) < 0.06) return;
    this.last[name] = t;
    if (name === 'boom') {
      const low = 1 - k * 0.45, long = 0.5 + k * 3.4;
      this.noise(t, long, 700 + 2600 * k, 46, 0.35 + k * 0.6); this.noise(t, 0.09, 5200, 900, 0.3 * k + 0.08, 'highpass');
      this.tone(t, long * 0.7, 118 * low, 22, 0.5 + k * 0.4);
      if (k > 0.45) this.noise(t + 0.25, long * 1.4, 220, 34, 0.35 * k, 'lowpass', 0.5);
    }
    if (name === 'crack') { for (let i = 0; i < 9; i++) this.noise(t + Math.random() * 0.7, 0.12 + Math.random() * 0.25, 1500 + Math.random() * 2600, 240, 0.4 * k, 'bandpass'); this.noise(t, 2.2, 260, 40, 0.6 * k, 'lowpass', 0.12); }
    if (name === 'launch') { this.noise(t, 1.5, 380, 2100, 0.2 * k, 'bandpass', 0.5); }
    if (name === 'splash') { this.noise(t, 1.7, 5200, 420, 0.3 * k, 'bandpass', 0.03); this.noise(t + 0.1, 2.4, 1400, 160, 0.3 * k, 'lowpass', 0.25); }
    if (name === 'chime') { [329.6, 493.9, 659.3].forEach((f, i) => this.tone(t + i * 0.07, 1.9, f, f * 0.998, 0.07 * k, 'sine', 0.02)); this.tone(t, 0.9, 82, 82, 0.2 * k); }
    if (name === 'nova') { this.tone(t, 2.5, 34, 210, 0.35, 'sawtooth', 2.2); this.noise(t, 2.5, 90, 5200, 0.4, 'bandpass', 2.3); }
    if (name === 'swallow') { this.tone(t, 2.6, 240, 17, 0.55, 'sine', 0.3); this.noise(t, 2.1, 2600, 50, 0.3, 'bandpass', 0.6); }
    if (name === 'zap') { this.tone(t, 0.28, 1700, 220, 0.09 * k, 'sawtooth'); this.noise(t + 0.1, 0.6, 1500, 130, 0.3 * k); }
    if (name === 'whoosh') this.noise(t, 1.1, 240, 1500, 0.3 * k, 'bandpass', 0.55);
  }

  hold(name: 'laser' | 'freeze' | 'paint' | null): void {
    if (this.held?.name === name) return;
    this.held?.stop(); this.held = undefined;
    const c = this.ctx;
    if (!name || !c || c.state !== 'running') return;
    const g = c.createGain(), s = c.createBufferSource(), f = c.createBiquadFilter(), all: AudioScheduledSourceNode[] = [s];
    s.buffer = this.hiss; s.loop = true; f.type = 'bandpass'; f.Q.value = 1.2;
    f.frequency.value = name === 'laser' ? 1250 : name === 'freeze' ? 4600 : 520;
    s.connect(f).connect(g);
    if (name === 'laser') for (const [k, type, loud] of [[74, 'sawtooth', 0.45], [111.5, 'sawtooth', 0.3], [890, 'sine', 0.1]] as [number, OscillatorType, number][]) { const o = c.createOscillator(), a = c.createGain(); o.type = type; o.frequency.value = k; a.gain.value = loud; o.connect(a).connect(g); all.push(o); }
    g.gain.value = 0.0001; g.gain.setTargetAtTime(name === 'laser' ? 0.17 : name === 'freeze' ? 0.13 : 0.09, c.currentTime, 0.07);
    g.connect(this.dry); g.connect(this.wet);
    for (const o of all) o.start();
    this.held = { name, stop: () => { g.gain.setTargetAtTime(0, c.currentTime, 0.09); for (const o of all) o.stop(c.currentTime + 0.6); setTimeout(() => g.disconnect(), 900); } };
  }
}
