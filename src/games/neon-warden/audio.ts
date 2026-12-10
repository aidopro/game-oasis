/** Procedural Web Audio for NEON WARDEN: synthesized SFX + a darksynth loop whose layers follow combo intensity. */
export class Synth {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfx!: GainNode;
  private music!: GainNode;
  private noise!: AudioBuffer;
  private timer = 0;
  private next = 0;
  private step = 0;
  private lastShot = 0;
  muted = localStorage.getItem('oz-mute') === '1';
  /** 0..1, raises music layers (hats, lead) */
  intensity = 0;

  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.75;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    this.master.connect(comp).connect(ctx.destination);
    this.sfx = ctx.createGain();
    this.sfx.connect(this.master);
    this.music = ctx.createGain();
    this.music.gain.value = 0.3;
    this.music.connect(this.master);
    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.next = ctx.currentTime + 0.1;
    this.timer = window.setInterval(() => this.schedule(), 40);
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    localStorage.setItem('oz-mute', this.muted ? '1' : '0');
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.75, this.ctx.currentTime, 0.05);
    return this.muted;
  }
  suspend(): void {
    void this.ctx?.suspend();
  }
  resume(): void {
    void this.ctx?.resume();
  }

  private tone(f: number, dur: number, type: OscillatorType, vol: number, when = 0, out?: AudioNode, slide?: number): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + when;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(out ?? this.sfx);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private burst(dur: number, type: BiquadFilterType, f0: number, f1: number, vol: number, when = 0, out?: AudioNode): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + when;
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(out ?? this.sfx);
    s.start(t, Math.random() * 0.5);
    s.stop(t + dur + 0.05);
  }

  shoot(spread: boolean): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (now - this.lastShot < 0.045) return;
    this.lastShot = now;
    const p = 1 + (Math.random() - 0.5) * 0.08;
    this.tone(1300 * p, 0.07, 'square', 0.035, 0, undefined, 380 * p);
    if (spread) this.tone(900 * p, 0.06, 'sawtooth', 0.02, 0, undefined, 300);
  }
  hit(): void {
    if (!this.ctx) return;
    this.tone(2200 + Math.random() * 600, 0.035, 'triangle', 0.05);
  }
  enemyShot(): void {
    if (!this.ctx) return;
    this.tone(320, 0.16, 'sine', 0.06, 0, undefined, 520);
  }
  explode(size: number): void {
    if (!this.ctx) return;
    this.burst(0.25 + size * 0.35, 'lowpass', 2400, 90, 0.22 + size * 0.25);
    this.tone(110, 0.25 + size * 0.3, 'sine', 0.25 + size * 0.2, 0, undefined, 32);
    if (size > 0.8) this.burst(1.2, 'bandpass', 600, 60, 0.3, 0.05);
  }
  dash(): void {
    if (!this.ctx) return;
    this.burst(0.22, 'bandpass', 500, 3200, 0.28);
    this.tone(240, 0.18, 'sine', 0.08, 0, undefined, 640);
  }
  pickup(): void {
    if (!this.ctx) return;
    [660, 880, 1320, 1760].forEach((f, i) => this.tone(f, 0.14, 'triangle', 0.09, i * 0.05));
  }
  shieldHit(): void {
    if (!this.ctx) return;
    this.tone(1500, 0.25, 'sine', 0.1, 0, undefined, 700);
  }
  hurt(): void {
    if (!this.ctx) return;
    this.tone(180, 0.32, 'sawtooth', 0.16, 0, undefined, 60);
    this.burst(0.2, 'lowpass', 1200, 100, 0.2);
  }
  wave(boss: boolean): void {
    if (!this.ctx) return;
    if (boss) {
      for (let i = 0; i < 4; i++) {
        this.tone(220, 0.28, 'sawtooth', 0.09, i * 0.36, undefined, 440);
        this.tone(110, 0.3, 'square', 0.06, i * 0.36 + 0.14, undefined, 80);
      }
    } else [392, 523, 659].forEach((f, i) => this.tone(f, 0.3, 'triangle', 0.08, i * 0.07));
  }
  clear(): void {
    if (!this.ctx) return;
    [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.32, 'square', 0.05, i * 0.08));
  }
  over(): void {
    if (!this.ctx) return;
    [392, 330, 262, 196].forEach((f, i) => this.tone(f, 0.5, 'sawtooth', 0.07, i * 0.18));
  }

  // 126 bpm D-minor darksynth: kick, offbeat bass, arp; hats + lead fade in with intensity
  private schedule(): void {
    const ctx = this.ctx!;
    if (ctx.state !== 'running') {
      this.next = ctx.currentTime + 0.1;
      return;
    }
    const six = 60 / 126 / 4;
    const roots = [73.42, 58.27, 65.41, 55]; // D Bb C A
    const arps = [
      [293.7, 349.2, 440, 587.3],
      [233.1, 293.7, 349.2, 466.2],
      [261.6, 329.6, 392, 523.3],
      [220, 277.2, 329.6, 440],
    ];
    while (this.next < ctx.currentTime + 0.15) {
      const w = this.next - ctx.currentTime;
      const s = this.step % 64;
      const bar = Math.floor(s / 16);
      const l = s % 16;
      if (l % 4 === 0) this.tone(130, 0.2, 'sine', 0.42, w, this.music, 40);
      if (l % 4 === 2) this.tone(roots[bar], six * 1.6, 'sawtooth', 0.12, w, this.music);
      if (l === 4 || l === 12) this.burst(0.14, 'highpass', 1800, 1400, 0.11, w, this.music);
      if (this.intensity > 0.25 && l % 2 === 1) this.burst(0.04, 'highpass', 7000, 6000, 0.05 + this.intensity * 0.04, w, this.music);
      this.tone(arps[bar][l % 4] * (l >= 8 ? 2 : 1), six * 0.8, 'square', 0.022, w, this.music);
      if (this.intensity > 0.6 && l % 8 === 0) this.tone(arps[bar][(l / 8 + bar) % 4] * 2, six * 6, 'sawtooth', 0.03, w, this.music);
      this.next += six;
      this.step++;
    }
  }

  dispose(): void {
    clearInterval(this.timer);
    void this.ctx?.close();
  }
}
