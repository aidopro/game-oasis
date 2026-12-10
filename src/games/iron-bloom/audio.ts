/** Procedural Web Audio for IRON BLOOM: metallic impacts, servo whooshes, bells, and an industrial groove. */
export class Synth {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfx!: GainNode;
  private music!: GainNode;
  private noise!: AudioBuffer;
  private timer = 0;
  private next = 0;
  private step = 0;
  muted = localStorage.getItem('oz-mute') === '1';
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
    this.master.gain.value = this.muted ? 0 : 0.8;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -12;
    this.master.connect(comp).connect(ctx.destination);
    this.sfx = ctx.createGain();
    this.sfx.connect(this.master);
    this.music = ctx.createGain();
    this.music.gain.value = 0.26;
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
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.8, this.ctx.currentTime, 0.05);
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
    g.gain.exponentialRampToValueAtTime(vol, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(out ?? this.sfx);
    o.start(t);
    o.stop(t + dur + 0.05);
  }
  private burst(dur: number, type: BiquadFilterType, f0: number, f1: number, vol: number, when = 0, out?: AudioNode, q = 1): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + when;
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(out ?? this.sfx);
    s.start(t, Math.random() * 0.5);
    s.stop(t + dur + 0.05);
  }
  /** inharmonic metal ring: a struck plate */
  private clang(f: number, dur: number, vol: number, when = 0, out?: AudioNode) {
    for (const r of [1, 2.76, 5.4]) this.tone(f * r, dur / r ** 0.5, 'sine', vol / r, when, out);
  }

  whoosh(heavy: boolean): void {
    if (!this.ctx) return;
    this.burst(heavy ? 0.22 : 0.12, 'bandpass', heavy ? 500 : 900, heavy ? 1800 : 3000, heavy ? 0.22 : 0.14, 0, undefined, 2);
    this.tone(heavy ? 160 : 260, 0.1, 'sawtooth', 0.03, 0, undefined, heavy ? 90 : 140);
  }
  hit(power: number): void {
    if (!this.ctx) return;
    this.burst(0.12 + power * 0.15, 'lowpass', 3200, 200, 0.3 + power * 0.25);
    this.tone(120 + power * 20, 0.18 + power * 0.1, 'sine', 0.35 + power * 0.2, 0, undefined, 45);
    this.clang(420 - power * 120, 0.3 + power * 0.3, 0.07 + power * 0.05);
    // toy-robot "eep!" so hits read cute rather than brutal
    this.tone(1400 + Math.random() * 300, 0.09, 'sine', 0.06, 0.02, undefined, 700);
  }
  /** rocket tackle: ignition pop + rumbling thrust */
  tackle(): void {
    if (!this.ctx) return;
    this.burst(0.08, 'highpass', 4000, 2000, 0.18);
    this.burst(0.4, 'lowpass', 900, 200, 0.32, 0.05);
    this.tone(90, 0.35, 'sawtooth', 0.08, 0.05, undefined, 160);
  }
  /** rising uppercut: fast upward sweep + chime */
  rise(): void {
    if (!this.ctx) return;
    this.tone(220, 0.25, 'square', 0.06, 0, undefined, 1500);
    this.burst(0.25, 'bandpass', 600, 5000, 0.2, 0, undefined, 3);
    this.clang(1320, 0.4, 0.04, 0.12);
  }
  /** tornado kick: three whirling whooshes */
  spin(): void {
    if (!this.ctx) return;
    for (let i = 0; i < 3; i++) this.burst(0.13, 'bandpass', 700, 2600, 0.16, 0.18 + i * 0.12, undefined, 2.5);
    this.tone(330, 0.5, 'triangle', 0.04, 0.12, undefined, 660);
  }
  /** energy ball: charge hum then a bubbly "pew" */
  shotCharge(): void {
    if (!this.ctx) return;
    this.tone(260, 0.32, 'sine', 0.09, 0, undefined, 780);
    this.tone(263, 0.32, 'triangle', 0.05, 0, undefined, 790);
  }
  shotFire(): void {
    if (!this.ctx) return;
    this.tone(1200, 0.22, 'square', 0.06, 0, undefined, 240);
    this.burst(0.2, 'bandpass', 2000, 600, 0.16, 0, undefined, 4);
  }
  pop(): void {
    if (!this.ctx) return;
    this.tone(600, 0.14, 'sine', 0.12, 0, undefined, 1400);
    this.burst(0.15, 'highpass', 3000, 1500, 0.12);
  }
  block(): void {
    if (!this.ctx) return;
    this.clang(780, 0.35, 0.09);
    this.burst(0.06, 'highpass', 3000, 2000, 0.18);
  }
  dodge(): void {
    if (!this.ctx) return;
    this.burst(0.18, 'bandpass', 2500, 700, 0.14, 0, undefined, 3);
  }
  charge(): void {
    if (!this.ctx) return;
    this.tone(110, 0.45, 'sawtooth', 0.08, 0, undefined, 880);
    this.burst(0.45, 'bandpass', 300, 4000, 0.16, 0, undefined, 4);
  }
  release(): void {
    if (!this.ctx) return;
    this.burst(0.9, 'lowpass', 5000, 80, 0.45);
    this.tone(70, 0.8, 'sine', 0.5, 0, undefined, 30);
    this.tone(880, 0.5, 'square', 0.05, 0, undefined, 220);
    this.clang(300, 1.2, 0.12);
  }
  bell(): void {
    if (!this.ctx) return;
    this.clang(660, 1.6, 0.16);
    this.clang(660, 1.6, 0.12, 0.22);
  }
  fight(): void {
    if (!this.ctx) return;
    [330, 440, 660].forEach((f, i) => this.tone(f, 0.25, 'square', 0.06, i * 0.06));
    this.burst(0.5, 'bandpass', 800, 3000, 0.18);
  }
  ko(): void {
    if (!this.ctx) return;
    this.burst(1.4, 'lowpass', 2000, 60, 0.4);
    [523, 392, 330, 262].forEach((f, i) => this.tone(f, 0.4, 'sawtooth', 0.06, 0.2 + i * 0.15));
  }
  win(): void {
    if (!this.ctx) return;
    [392, 523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.4, 'triangle', 0.1, i * 0.1));
  }
  lose(): void {
    if (!this.ctx) return;
    [330, 311, 294, 262, 196].forEach((f, i) => this.tone(f, 0.55, 'sawtooth', 0.07, i * 0.22));
  }

  // 98 bpm E-minor industrial groove: anvil hits on the backbeat, sub bass, a minor-key music-box motif
  private schedule(): void {
    const ctx = this.ctx!;
    if (ctx.state !== 'running') {
      this.next = ctx.currentTime + 0.1;
      return;
    }
    const six = 60 / 98 / 4;
    const bass = [41.2, 41.2, 49, 36.7];
    const motif = [659, 0, 494, 523, 0, 494, 440, 0, 392, 0, 440, 494, 0, 0, 330, 0];
    while (this.next < ctx.currentTime + 0.15) {
      const w = this.next - ctx.currentTime;
      const s = this.step % 64;
      const bar = Math.floor(s / 16);
      const l = s % 16;
      if (l === 0 || l === 10) this.tone(110, 0.25, 'sine', 0.45, w, this.music, 38);
      if (l === 4 || l === 12) {
        this.burst(0.16, 'bandpass', 2400, 1600, 0.16, w, this.music, 2);
        this.clang(1200, 0.18, 0.025, w, this.music);
      }
      if (l % 2 === 1) this.burst(0.03, 'highpass', 8000, 7000, 0.03 + this.intensity * 0.03, w, this.music);
      if (l % 4 === 0) this.tone(bass[bar], six * 3.5, 'sawtooth', 0.1, w, this.music);
      const m = motif[l];
      if (m && bar % 2 === 0) this.tone(m, six * 2.2, 'triangle', 0.03, w, this.music);
      if (this.intensity > 0.5 && l % 8 === 4) this.tone(bass[bar] * 4, six * 4, 'square', 0.025, w, this.music);
      this.next += six;
      this.step++;
    }
  }

  dispose(): void {
    clearInterval(this.timer);
    void this.ctx?.close();
  }
}
