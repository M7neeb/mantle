import type { Bed, Ears, Held, SoundName, Where } from '../game/game';

/** The sound files and how loud they sit in the mix. Until one has arrived, or if it never does, a made-up one takes its place. */
const FILES: Record<SoundName | Held | Bed, number> = {
  blast_near: 1, blast_far: 0.95, shockwave: 0.85, glass: 0.6, debris: 0.6, rumble: 0.8, sonic: 0.7, impact: 1, fire: 0.6, wind: 0.5, alarm: 0.28, hover: 0.6, beam: 0.55, space: 0.35, boom: 1, hit: 0.7, nuke: 0.95, crack: 0.9, quake: 0.9, launch: 0.5, splash: 0.8, chime: 0.55, nova: 1, swallow: 1, zap: 0.5, whoosh: 0.7, shield: 0.6, saucer: 0.7, storm: 0.75, siren: 0.45, fall: 0.6, collapse: 0.8, news: 0.4, twister: 0.9, city: 0.4, laser: 0.6, freeze: 0.6, paint: 0.5 };
/** The made-up sound to use instead. */
const LIKE: Partial<Record<SoundName, SoundName>> = { hit: 'boom', nuke: 'boom', quake: 'crack', shield: 'zap', saucer: 'swallow', storm: 'whoosh', siren: 'nova', fall: 'whoosh', collapse: 'crack', news: 'chime', twister: 'whoosh', blast_near: 'nuke', blast_far: 'boom', shockwave: 'whoosh', glass: 'crack', debris: 'collapse', rumble: 'quake', sonic: 'crack', impact: 'boom' };
export class Sound implements Ears {
  volume = 0.7;
  music = 0.6;
  ambient = 0.8;
  private files = new Map<string, AudioBuffer>();
  private band?: { gain: GainNode; song: HTMLAudioElement };
  private going = 0;
  private beds = new Map<Bed, { gain: GainNode; source?: AudioBufferSourceNode; level: number }>();
  private bedBus!: GainNode;
  private ctx?: AudioContext;
  private out!: GainNode;
  private wet!: GainNode;
  private hiss!: AudioBuffer;
  private held?: { name: string; stop: () => void };
  private last: Partial<Record<SoundName, number>> = {};

  /** Browsers only allow sound after the first touch. */
  wake(): void {
    if (this.ctx) { if (this.ctx.state !== 'running') void this.ctx.resume(); if (this.band?.song.paused && this.music > 0) void this.band.song.play().catch(() => {}); return; }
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
    this.bedBus = c.createGain(); this.bedBus.gain.value = this.ambient; this.bedBus.connect(squash);
    this.hum();
    void this.fetch();
    this.playMusic();
  }
  private dry!: GainNode;

  setVolume(v: number): void { this.volume = v; if (this.ctx) this.out.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05); }
  /** Quiet while the page is in the background. */
  sleep(): void { this.band?.song.pause(); void this.ctx?.suspend(); }

  setMusic(v: number): void {
    this.music = v;
    if (!this.ctx || !this.band) return;
    const { gain, song } = this.band, on = !song.paused && !song.error;
    if (v > 0 && song.paused) void song.play().catch(() => {}); else if (v <= 0) song.pause();
    gain.gain.setTargetAtTime(v * 0.9, this.ctx.currentTime, 0.4);
    // The drone only fills in while there is no music.
    this.drone?.gain.cancelScheduledValues(this.ctx.currentTime);
    this.drone?.gain.setTargetAtTime(on ? 0 : 0.055 * v, this.ctx.currentTime, 2);
  }

  setAmbient(v: number): void { this.ambient = v; if (this.ctx) this.bedBus.gain.setTargetAtTime(Math.max(0.0001, v), this.ctx.currentTime, 0.2); }

  /** Holds the music and the loops back for a moment, so a big blast has room. */
  duck(k: number): void {
    const c = this.ctx; if (!c || c.state !== 'running') return;
    const t = c.currentTime;
    for (const [g, low, back] of [[this.band?.gain, 1 - 0.85 * k, this.music * 0.9], [this.bedBus, 1 - 0.6 * k, this.ambient]] as [GainNode | undefined, number, number][]) {
      if (!g) continue;
      g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(Math.max(0.0001, back * low), t, 0.05); g.gain.setTargetAtTime(back, t + 2.5, 2.4);
    }
  }

  /** Starts, changes or fades a loop. Silent ones are stopped so they cost nothing. */
  bed(name: Bed, level: number): void {
    const c = this.ctx; if (!c || c.state !== 'running') return;
    let b = this.beds.get(name);
    level = Math.max(0, Math.min(1, level));
    if (!b) { if (level < 0.01) return; const gain = c.createGain(); gain.gain.value = 0.0001; gain.connect(this.bedBus); b = { gain, level: 0 }; this.beds.set(name, b); }
    if (Math.abs(b.level - level) < 0.02 && (b.source || level < 0.01)) return;
    b.level = level;
    const file = this.files.get(name);
    if (level >= 0.01 && !b.source && file) {
      const s = c.createBufferSource(); s.buffer = file; s.loop = true; s.loopStart = 0.5; s.loopEnd = file.duration - 0.5;
      s.connect(b.gain); s.start(0, 0.5 + Math.random() * (file.duration - 1.5)); b.source = s;
    }
    b.gain.gain.setTargetAtTime(Math.max(0.0001, level * FILES[name]), c.currentTime, 0.6);
    if (level < 0.01 && b.source) { const s = b.source; b.source = undefined; s.stop(c.currentTime + 3); }
  }

  private async load(name: string): Promise<AudioBuffer> {
    const r = await fetch(new URL(`sounds/${name}.mp3`, document.baseURI));
    if (!r.ok) throw new Error(`${name}: ${r.status}`);
    return this.ctx!.decodeAudioData(await r.arrayBuffer());
  }

  private async fetch(): Promise<void> {
    await Promise.all(Object.keys(FILES).map(async (n) => { try { this.files.set(n, await this.load(n)); } catch { /* the made-up one stays */ } }));
  }

  /** The music is streamed. Unpacked it would take more memory than the rest of the game. */
  private playMusic(): void {
    const c = this.ctx!, song = new Audio(new URL('sounds/music.mp3', document.baseURI).href), gain = c.createGain();
    song.loop = true; song.preload = 'auto';
    gain.gain.value = 0;
    c.createMediaElementSource(song).connect(gain).connect(this.out);
    this.band = { gain, song };
    song.addEventListener('playing', () => this.setMusic(this.music), { once: true });
    if (this.music > 0) void song.play().catch(() => {});
  }

  private drone?: GainNode;
  private hum(): void {
    const c = this.ctx!, g = c.createGain();
    g.gain.value = 0; g.gain.linearRampToValueAtTime(0.055 * this.music, c.currentTime + 6);
    this.drone = g;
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

  play(name: SoundName, k = 1, where: Where = {}): void {
    if (!this.ctx || this.ctx.state !== 'running' || this.volume <= 0) return;
    const t = this.ctx.currentTime;
    if (t - (this.last[name] ?? -1) < 0.06) return;
    this.last[name] = t;
    const file = this.files.get(name);
    if (file) {
      // Many at once would only be noise.
      if (this.going > 14 && k < 0.5) return;
      const s = this.ctx.createBufferSource(), g = this.ctx.createGain();
      s.buffer = file; s.playbackRate.value = (name === 'boom' || name === 'hit' ? 1.18 - k * 0.3 : 1) * (0.94 + Math.random() * 0.12);
      g.gain.value = FILES[name] * (0.25 + 0.75 * k);
      // Far off, the high part of a sound is lost and more of it comes back as echo.
      const far = where.far ?? 0, pan = this.ctx.createStereoPanner(), dull = this.ctx.createBiquadFilter(), echo = this.ctx.createGain();
      pan.pan.value = Math.max(-1, Math.min(1, (where.pan ?? 0) * 0.8)); dull.type = 'lowpass'; dull.frequency.value = Math.max(260, 20000 * Math.exp(-far / 4.5)); dull.Q.value = 0.4;
      g.gain.value *= 1 / (1 + far / 6) ** 0.7; echo.gain.value = Math.min(0.9, 0.12 + far / 25);
      s.connect(g).connect(dull).connect(pan).connect(this.dry); pan.connect(echo).connect(this.wet); s.start(); this.going++;
      s.onended = () => { this.going--; g.disconnect(); pan.disconnect(); echo.disconnect(); };
      return;
    }
    name = LIKE[name] ?? name;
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

  hold(name: Held | null): void {
    if (this.held?.name === name) return;
    this.held?.stop(); this.held = undefined;
    const c = this.ctx;
    if (!name || !c || c.state !== 'running') return;
    const file = this.files.get(name);
    if (file) {
      const g = c.createGain(), s = c.createBufferSource();
      // The file overlaps itself by a second, see tools/sounds.sh.
      s.buffer = file; s.loop = true; s.loopStart = 0.5; s.loopEnd = file.duration - 0.5;
      g.gain.value = 0.0001; g.gain.setTargetAtTime(FILES[name], c.currentTime, 0.06);
      s.connect(g).connect(this.dry); s.start(0, 0.5 + Math.random() * 2);
      this.held = { name, stop: () => { g.gain.setTargetAtTime(0, c.currentTime, 0.1); s.stop(c.currentTime + 0.7); setTimeout(() => g.disconnect(), 900); } };
      return;
    }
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
