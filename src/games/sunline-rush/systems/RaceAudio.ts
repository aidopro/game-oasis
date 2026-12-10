/** All-procedural Web Audio: engine, tyres, wind, impacts, UI cues and a synthwave loop. */
export class RaceAudio {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfx!: GainNode;
  private music!: GainNode;
  private engA!: OscillatorNode;
  private engB!: OscillatorNode;
  private engFilter!: BiquadFilterNode;
  private engGain!: GainNode;
  private screechGain!: GainNode;
  private windGain!: GainNode;
  private windFilter!: BiquadFilterNode;
  private noise!: AudioBuffer;
  private seqTimer = 0;
  private nextNote = 0;
  private step = 0;
  musicOn = true;
  private musicPlaying = false;

  async unlock(): Promise<void> {
    if (this.ctx) {
      if (this.ctx.state !== 'running') await this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.8;
    const comp = ctx.createDynamicsCompressor();
    this.master.connect(comp).connect(ctx.destination);
    this.sfx = ctx.createGain();
    this.sfx.connect(this.master);
    this.music = ctx.createGain();
    this.music.gain.value = 0.32;
    this.music.connect(this.master);

    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    // engine
    this.engA = ctx.createOscillator();
    this.engA.type = 'sawtooth';
    this.engB = ctx.createOscillator();
    this.engB.type = 'square';
    this.engFilter = ctx.createBiquadFilter();
    this.engFilter.type = 'lowpass';
    this.engFilter.Q.value = 4;
    this.engGain = ctx.createGain();
    this.engGain.gain.value = 0;
    const bGain = ctx.createGain();
    bGain.gain.value = 0.5;
    this.engA.connect(this.engFilter);
    this.engB.connect(bGain).connect(this.engFilter);
    this.engFilter.connect(this.engGain).connect(this.sfx);
    this.engA.start();
    this.engB.start();

    // tyres
    const scr = this.loopNoise();
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1100;
    bp.Q.value = 5;
    this.screechGain = ctx.createGain();
    this.screechGain.gain.value = 0;
    scr.connect(bp).connect(this.screechGain).connect(this.sfx);

    // wind
    const wind = this.loopNoise();
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'lowpass';
    this.windFilter.frequency.value = 400;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    wind.connect(this.windFilter).connect(this.windGain).connect(this.sfx);
  }

  private loopNoise(): AudioBufferSourceNode {
    const src = this.ctx!.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    src.start();
    return src;
  }

  setMuted(muted: boolean): void {
    if (!this.ctx) return;
    this.master.gain.setTargetAtTime(muted ? 0 : 0.8, this.ctx.currentTime, 0.05);
  }

  /** speed m/s, throttle 0..1, slip 0..1, boosting */
  engine(speed: number, throttle: number, slip: number, boosting: boolean, active: boolean, rpmIn = 0.3, gear = 1, cut = false): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const g = gear - 1;
    const rpm = Math.min(1, rpmIn);
    if (cut) throttle = 0;
    const base = 46 + rpm * 120 + g * 6 + (boosting ? 18 : 0);
    this.engA.frequency.setTargetAtTime(base, t, 0.03);
    this.engB.frequency.setTargetAtTime(base * 0.5, t, 0.03);
    this.engFilter.frequency.setTargetAtTime(350 + throttle * 1500 + rpm * 600 + (boosting ? 900 : 0), t, 0.05);
    this.engGain.gain.setTargetAtTime(active ? 0.06 + throttle * 0.07 : 0.03, t, 0.08);
    this.screechGain.gain.setTargetAtTime(active ? slip * 0.22 : 0, t, 0.05);
    this.windFilter.frequency.setTargetAtTime(200 + speed * 30, t, 0.1);
    this.windGain.gain.setTargetAtTime(active ? Math.min(0.12, speed / 500) : 0, t, 0.2);
  }

  private burst(dur: number, type: BiquadFilterType, f0: number, f1: number, vol: number): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.sfx);
    src.start(t, Math.random());
    src.stop(t + dur + 0.05);
  }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, when = 0, out: AudioNode = this.sfx, slideTo?: number): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + when;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  impact(strength: number): void {
    if (!this.ctx) return;
    this.burst(0.35, 'lowpass', 1800, 120, 0.25 + strength * 0.5);
    this.tone(90, 0.3, 'sine', 0.3 + strength * 0.4, 0, this.sfx, 40);
  }

  boost(): void {
    if (!this.ctx) return;
    this.burst(0.9, 'bandpass', 400, 3500, 0.35);
    this.tone(180, 0.5, 'sawtooth', 0.06, 0, this.sfx, 520);
  }

  shift(up: boolean): void {
    if (!this.ctx) return;
    // quick exhaust pop on upshift, blip on downshift
    this.burst(0.09, 'bandpass', up ? 900 : 1400, up ? 300 : 700, up ? 0.22 : 0.12);
    this.tone(up ? 70 : 120, 0.08, 'square', 0.08, 0, this.sfx, up ? 50 : 160);
  }

  private rumbleGain: GainNode | null = null;
  curb(on: boolean): void {
    if (!this.ctx) return;
    if (!this.rumbleGain) {
      const o = this.ctx.createOscillator();
      o.type = 'square';
      o.frequency.value = 28;
      const f = this.ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 180;
      this.rumbleGain = this.ctx.createGain();
      this.rumbleGain.gain.value = 0;
      o.connect(f).connect(this.rumbleGain).connect(this.sfx);
      o.start();
    }
    this.rumbleGain.gain.setTargetAtTime(on ? 0.22 : 0, this.ctx.currentTime, 0.03);
  }

  driftTier(tier: number): void {
    if (!this.ctx) return;
    this.tone(500 + tier * 180, 0.14, 'triangle', 0.12);
    this.tone(750 + tier * 260, 0.18, 'triangle', 0.09, 0.06);
  }

  countdown(go: boolean): void {
    if (!this.ctx) return;
    this.tone(go ? 880 : 440, go ? 0.6 : 0.22, 'square', 0.12);
  }

  lap(final: boolean): void {
    if (!this.ctx) return;
    const notes = final ? [523, 659, 784, 1047, 1319] : [659, 988];
    notes.forEach((n, i) => this.tone(n, 0.35, 'triangle', 0.13, i * 0.09));
  }

  overtake(): void {
    if (!this.ctx) return;
    this.tone(660, 0.1, 'sine', 0.08);
    this.tone(990, 0.16, 'sine', 0.08, 0.07);
  }

  // ---------- music: 112 bpm A-minor synthwave loop ----------
  startMusic(): void {
    if (!this.ctx || this.musicPlaying) return;
    this.musicPlaying = true;
    this.nextNote = this.ctx.currentTime + 0.1;
    this.step = 0;
    this.seqTimer = window.setInterval(() => this.schedule(), 40);
  }

  stopMusic(): void {
    this.musicPlaying = false;
    window.clearInterval(this.seqTimer);
  }

  toggleMusic(): boolean {
    this.musicOn = !this.musicOn;
    if (this.ctx) this.music.gain.setTargetAtTime(this.musicOn ? 0.32 : 0, this.ctx.currentTime, 0.1);
    return this.musicOn;
  }

  private schedule(): void {
    const ctx = this.ctx!;
    const sixteenth = 60 / 112 / 4;
    // Am - F - C - G
    const roots = [55, 43.65, 65.41, 49];
    const chords = [[220, 261.6, 329.6], [174.6, 220, 261.6], [261.6, 329.6, 392], [196, 246.9, 293.7]];
    const arp = [0, 1, 2, 1, 2, 0, 1, 2];
    while (this.nextNote < ctx.currentTime + 0.15) {
      const s = this.step % 128;
      const bar = Math.floor(s / 32) % 4;
      const when = this.nextNote - ctx.currentTime;
      const local = s % 16;
      if (local % 4 === 0) this.kick(when);
      if (local === 4 || local === 12) this.snare(when);
      if (local % 2 === 0) this.tone(roots[bar] * (local % 4 === 2 ? 2 : 1), sixteenth * 1.8, 'sawtooth', 0.11, when, this.music);
      if (s >= 0) {
        const n = chords[bar][arp[local % 8]] * 2;
        this.tone(n, sixteenth * 0.9, 'square', 0.035, when, this.music);
      }
      if (local === 0 && (s % 32) === 0) for (const f of chords[bar]) this.tone(f, sixteenth * 30, 'triangle', 0.03, when, this.music);
      this.nextNote += sixteenth;
      this.step++;
    }
  }

  private kick(when: number): void {
    this.tone(120, 0.22, 'sine', 0.35, when, this.music, 42);
  }

  private snare(when: number): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + when;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = 1400;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.16, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    src.connect(f).connect(g).connect(this.music);
    src.start(t, Math.random());
    src.stop(t + 0.2);
  }

  dispose(): void {
    this.stopMusic();
    void this.ctx?.close();
    this.ctx = null;
  }
}
