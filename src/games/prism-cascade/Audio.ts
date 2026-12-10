/** Procedural WebAudio for PRISM CASCADE: FM crystal chimes rising with the chain, blasts, and a soft oasis-night loop. */
const PENTA = [0, 2, 4, 7, 9]; // major pentatonic
const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

export class Sfx {
  ctx: AudioContext | null = null;
  muted = localStorage.getItem('oz-mute') === '1';
  private out!: GainNode;
  private dry!: GainNode;
  private wet!: GainNode;
  private music!: GainNode;
  private noise!: AudioBuffer;
  private timer = 0;
  private next = 0;
  private step = 0;

  unlock() {
    if (this.ctx) {
      if (this.ctx.state !== 'running') void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.out = ctx.createGain();
    this.out.gain.value = this.muted ? 0 : 0.85;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    this.out.connect(comp).connect(ctx.destination);
    this.dry = ctx.createGain();
    this.dry.connect(this.out);
    // generated impulse response = shimmering temple reverb
    const len = ctx.sampleRate * 2.6;
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6);
    }
    const conv = ctx.createConvolver();
    conv.buffer = ir;
    this.wet = ctx.createGain();
    this.wet.gain.value = 0.35;
    this.wet.connect(conv).connect(this.out);
    this.music = ctx.createGain();
    this.music.gain.value = 0.22;
    this.music.connect(this.dry);
    this.music.connect(this.wet);
    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const nd = this.noise.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    this.next = ctx.currentTime + 0.1;
    this.timer = window.setInterval(() => this.schedule(), 60);
  }

  toggleMute() {
    this.muted = !this.muted;
    localStorage.setItem('oz-mute', this.muted ? '1' : '0');
    if (this.ctx) this.out.gain.setTargetAtTime(this.muted ? 0 : 0.85, this.ctx.currentTime, 0.03);
    return this.muted;
  }
  musicOn = false;
  setMusic(on: boolean) {
    this.musicOn = on;
    if (this.ctx) this.music.gain.setTargetAtTime(on ? 0.22 : 0, this.ctx.currentTime, 0.4);
  }

  private bell(f: number, t: number, vol: number, dur = 1.4, ratio = 3.5, wet = 0.6) {
    const c = this.ctx!;
    const car = c.createOscillator();
    const mod = c.createOscillator();
    const mg = c.createGain();
    const g = c.createGain();
    car.frequency.value = f;
    mod.frequency.value = f * ratio;
    mg.gain.setValueAtTime(f * 2.2, t);
    mg.gain.exponentialRampToValueAtTime(f * 0.05, t + dur * 0.6);
    mod.connect(mg).connect(car.frequency);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    car.connect(g);
    g.connect(this.dry);
    const w = c.createGain();
    w.gain.value = wet;
    g.connect(w).connect(this.wet);
    car.start(t);
    mod.start(t);
    car.stop(t + dur + 0.05);
    mod.stop(t + dur + 0.05);
  }
  private noiseHit(t: number, dur: number, vol: number, f0: number, f1: number, type: BiquadFilterType = 'bandpass', q = 1.2) {
    const c = this.ctx!;
    const s = c.createBufferSource();
    s.buffer = this.noise;
    const f = c.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.dry);
    s.start(t);
    s.stop(t + dur + 0.02);
  }
  private tone(type: OscillatorType, f0: number, f1: number, t: number, dur: number, vol: number) {
    const c = this.ctx!;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.dry);
    o.start(t);
    o.stop(t + dur + 0.02);
  }
  private get ok() {
    return !!this.ctx && this.ctx.state === 'running';
  }

  select() {
    if (!this.ok) return;
    this.bell(midi(91), this.ctx!.currentTime, 0.05, 0.25, 2, 0.2);
  }
  swap() {
    if (!this.ok) return;
    const t = this.ctx!.currentTime;
    this.noiseHit(t, 0.16, 0.12, 900, 3800, 'bandpass', 2);
  }
  invalid() {
    if (!this.ok) return;
    const t = this.ctx!.currentTime;
    this.tone('triangle', 220, 150, t, 0.16, 0.12);
    this.tone('triangle', 210, 140, t + 0.09, 0.16, 0.1);
  }
  /** One cascade step. Pitch climbs a pentatonic ladder with the chain. */
  match(chain: number, size: number) {
    if (!this.ok) return;
    const t = this.ctx!.currentTime;
    const step = Math.min(14, (chain - 1) * 2);
    const n = (k: number) => 72 + Math.floor(k / 5) * 12 + PENTA[k % 5];
    const notes = size >= 5 ? 3 : size >= 4 ? 2 : 1;
    for (let i = 0; i < notes; i++) this.bell(midi(n(step + i * 2)), t + i * 0.045, 0.16 / (1 + i * 0.3), 1.3);
    this.noiseHit(t, 0.12, 0.06, 6000, 9000, 'highpass', 0.7);
  }
  blast() {
    if (!this.ok) return;
    const t = this.ctx!.currentTime;
    this.noiseHit(t, 0.5, 0.35, 3000, 200, 'lowpass', 0.8);
    this.tone('sine', 110, 40, t, 0.45, 0.4);
    this.bell(midi(84), t + 0.02, 0.1, 0.9, 1.5);
  }
  bomb() {
    if (!this.ok) return;
    const t = this.ctx!.currentTime;
    this.tone('sine', 90, 30, t, 0.8, 0.55);
    this.noiseHit(t, 0.9, 0.3, 8000, 300, 'lowpass', 0.6);
    for (let i = 0; i < 8; i++) this.bell(midi(76 + PENTA[i % 5] + Math.floor(i / 5) * 12), t + 0.04 + i * 0.05, 0.08, 1.2, 2.5, 0.9);
  }
  forge() {
    if (!this.ok) return;
    const t = this.ctx!.currentTime;
    this.tone('sine', 300, 1200, t, 0.25, 0.06);
    this.bell(midi(96), t + 0.22, 0.07, 1.2, 4.2);
  }
  shuffle() {
    if (!this.ok) return;
    const t = this.ctx!.currentTime;
    for (let i = 0; i < 6; i++) this.bell(midi(88 - i * 3), t + i * 0.06, 0.05, 0.5, 2);
  }
  tick(urgent: boolean) {
    if (!this.ok) return;
    this.tone('square', urgent ? 1500 : 1100, urgent ? 1400 : 1000, this.ctx!.currentTime, 0.05, 0.04);
  }
  timeBonus() {
    if (!this.ok) return;
    const t = this.ctx!.currentTime;
    this.bell(midi(88), t, 0.07, 0.6, 2);
    this.bell(midi(95), t + 0.07, 0.07, 0.8, 2);
  }
  end() {
    if (!this.ok) return;
    const t = this.ctx!.currentTime;
    [60, 64, 67, 71, 74].forEach((m, i) => this.bell(midi(m + 12), t + i * 0.09, 0.09, 2.4, 2));
  }

  // ---- music: slow pad (Am9 – Fmaj7 – Cmaj9 – G6) + pentatonic plucks, ~80 bpm
  private schedule() {
    const c = this.ctx;
    if (!c || !this.musicOn || c.state !== 'running') {
      if (c) this.next = c.currentTime + 0.1;
      return;
    }
    const spb = 60 / 80 / 2; // eighth notes
    const chords = [[57, 60, 64, 67, 71], [53, 57, 60, 64, 67], [48, 55, 59, 62, 64], [55, 59, 62, 64, 69]];
    while (this.next < c.currentTime + 0.25) {
      const t = this.next;
      const bar = Math.floor(this.step / 8) % 4;
      const ch = chords[bar];
      if (this.step % 8 === 0) for (const m of ch.slice(0, 4)) this.pad(midi(m), t, spb * 8);
      if (this.step % 8 === 0) this.bass(midi(ch[0] - 12), t, spb * 7);
      const pat = [0, 2, 4, 3, 1, 4, 2, 3];
      if (this.step % 2 === 0 || Math.random() < 0.3) {
        const m = ch[pat[this.step % 8]] + 12;
        this.pluck(midi(m), t, 0.05);
      }
      this.next += spb;
      this.step++;
    }
  }
  private pad(f: number, t: number, dur: number) {
    const c = this.ctx!;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.05, t + 1.2);
    g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.8);
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 900;
    for (const d of [-7, 7]) {
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.detune.value = d;
      o.connect(lp);
      o.start(t);
      o.stop(t + dur + 0.9);
    }
    lp.connect(g).connect(this.music);
  }
  private bass(f: number, t: number, dur: number) {
    const c = this.ctx!;
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.value = f;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.16, t + 0.08);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.music);
    o.start(t);
    o.stop(t + dur + 0.05);
  }
  private pluck(f: number, t: number, vol: number) {
    const c = this.ctx!;
    const o = c.createOscillator();
    o.type = 'triangle';
    o.frequency.value = f;
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
    o.connect(g).connect(this.music);
    o.start(t);
    o.stop(t + 0.75);
  }
  dispose() {
    clearInterval(this.timer);
    void this.ctx?.close();
  }
}
