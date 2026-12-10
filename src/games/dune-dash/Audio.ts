/** Procedural WebAudio for DUNE DASH: footfalls, wind, pickups, actions, and a darbuka + oud-ish desert groove. */
const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);
// D phrygian dominant
const SCALE = [0, 1, 4, 5, 7, 8, 10];

export class DashAudio {
  ctx: AudioContext | null = null;
  muted = localStorage.getItem('oz-mute') === '1';
  private out!: GainNode;
  private sfx!: GainNode;
  private music!: GainNode;
  private windG!: GainNode;
  private windF!: BiquadFilterNode;
  private noise!: AudioBuffer;
  timer = 0;
  private next = 0;
  private step = 0;
  musicOn = false;
  private pickN = 0;
  private pickT = 0;

  unlock() {
    if (this.ctx) {
      if (this.ctx.state !== 'running') void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const c = (this.ctx = new AC());
    this.out = c.createGain();
    this.out.gain.value = this.muted ? 0 : 0.85;
    const comp = c.createDynamicsCompressor();
    this.out.connect(comp).connect(c.destination);
    this.sfx = c.createGain();
    this.sfx.connect(this.out);
    this.music = c.createGain();
    this.music.gain.value = 0;
    this.music.connect(this.out);
    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // wind bed
    const w = c.createBufferSource();
    w.buffer = this.noise;
    w.loop = true;
    this.windF = c.createBiquadFilter();
    this.windF.type = 'bandpass';
    this.windF.Q.value = 0.6;
    this.windF.frequency.value = 500;
    this.windG = c.createGain();
    this.windG.gain.value = 0;
    w.connect(this.windF).connect(this.windG).connect(this.sfx);
    w.start();
    this.next = c.currentTime + 0.1;
    this.timer = window.setInterval(() => this.schedule(), 50);
  }
  toggleMute() {
    this.muted = !this.muted;
    localStorage.setItem('oz-mute', this.muted ? '1' : '0');
    if (this.ctx) this.out.gain.setTargetAtTime(this.muted ? 0 : 0.85, this.ctx.currentTime, 0.03);
    return this.muted;
  }
  setMusic(on: boolean) {
    this.musicOn = on;
    if (this.ctx) this.music.gain.setTargetAtTime(on ? 0.3 : 0, this.ctx.currentTime, 0.3);
  }
  private get ok() {
    return !!this.ctx && this.ctx.state === 'running';
  }
  setWind(speed01: number) {
    if (!this.ok) return;
    const t = this.ctx!.currentTime;
    this.windG.gain.setTargetAtTime(0.04 + speed01 * 0.1, t, 0.2);
    this.windF.frequency.setTargetAtTime(400 + speed01 * 900, t, 0.2);
  }
  private nz(t: number, dur: number, vol: number, f0: number, f1: number, type: BiquadFilterType = 'bandpass', q = 1, dest?: AudioNode) {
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
    s.connect(f).connect(g).connect(dest ?? this.sfx);
    s.start(t, Math.random());
    s.stop(t + dur + 0.02);
  }
  private osc(type: OscillatorType, f0: number, f1: number, t: number, dur: number, vol: number, dest?: AudioNode) {
    const c = this.ctx!;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(dest ?? this.sfx);
    o.start(t);
    o.stop(t + dur + 0.02);
  }
  step_() {
    if (!this.ok) return;
    const t = this.ctx!.currentTime;
    this.nz(t, 0.07, 0.07, 1800, 600, 'bandpass', 1.4);
    this.osc('sine', 120, 60, t, 0.06, 0.08);
  }
  jump() {
    if (!this.ok) return;
    const t = this.ctx!.currentTime;
    this.nz(t, 0.22, 0.12, 600, 2400, 'bandpass', 1.5);
    this.osc('triangle', 300, 600, t, 0.12, 0.05);
  }
  land() {
    if (!this.ok) return;
    const t = this.ctx!.currentTime;
    this.nz(t, 0.16, 0.16, 1200, 300, 'lowpass', 0.7);
    this.osc('sine', 110, 50, t, 0.1, 0.14);
  }
  slide() {
    if (!this.ok) return;
    this.nz(this.ctx!.currentTime, 0.5, 0.14, 3000, 700, 'bandpass', 0.8);
  }
  lane() {
    if (!this.ok) return;
    this.nz(this.ctx!.currentTime, 0.1, 0.06, 1500, 3500, 'bandpass', 2);
  }
  crystal() {
    if (!this.ok) return;
    const c = this.ctx!;
    const t = c.currentTime;
    if (t - this.pickT > 0.6) this.pickN = 0;
    this.pickT = t;
    const n = 74 + SCALE[this.pickN % 7] + Math.floor(this.pickN / 7) * 12;
    this.pickN = Math.min(this.pickN + 1, 20);
    this.osc('sine', midi(n), midi(n), t, 0.35, 0.1);
    this.osc('triangle', midi(n + 12), midi(n + 12), t + 0.02, 0.2, 0.04);
  }
  power() {
    if (!this.ok) return;
    const t = this.ctx!.currentTime;
    [62, 66, 69, 74].forEach((m, i) => this.osc('square', midi(m), midi(m), t + i * 0.06, 0.18, 0.05));
    this.nz(t, 0.5, 0.08, 2000, 8000, 'highpass', 0.7);
  }
  shieldBreak() {
    if (!this.ok) return;
    const t = this.ctx!.currentTime;
    this.nz(t, 0.6, 0.3, 6000, 400, 'lowpass', 0.6);
    for (let i = 0; i < 5; i++) this.osc('sine', midi(86 - i * 2), midi(80 - i * 2), t + i * 0.03, 0.3, 0.05);
  }
  stumble() {
    if (!this.ok) return;
    const t = this.ctx!.currentTime;
    this.osc('sine', 160, 50, t, 0.25, 0.3);
    this.nz(t, 0.3, 0.25, 900, 200, 'lowpass', 0.8);
  }
  crash() {
    if (!this.ok) return;
    const t = this.ctx!.currentTime;
    this.osc('sine', 120, 30, t, 0.7, 0.5);
    this.nz(t, 0.9, 0.4, 2500, 120, 'lowpass', 0.6);
    this.setMusic(false);
  }
  fall() {
    if (!this.ok) return;
    const t = this.ctx!.currentTime;
    this.osc('triangle', 600, 80, t, 1.1, 0.12);
    this.setMusic(false);
  }

  // ---- groove: 104 bpm, 16th grid. darbuka (doum/tek), drone, phrygian-dominant plucks
  private schedule() {
    const c = this.ctx;
    if (!c || c.state !== 'running' || !this.musicOn) {
      if (c) this.next = c.currentTime + 0.1;
      return;
    }
    const s16 = 60 / 104 / 4;
    const doum = [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0];
    const tek = [0, 0, 1, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 1, 0];
    const mel = [0, -1, 1, -1, 2, -1, 4, 3, 2, -1, 1, -1, 0, -1, -1, -1, 4, -1, 5, 4, 3, -1, 2, -1, 1, 2, 1, -1, 0, -1, -1, -1];
    while (this.next < c.currentTime + 0.2) {
      const t = this.next;
      const i = this.step % 16;
      if (doum[i]) {
        this.osc('sine', 150, 55, t, 0.28, 0.4, this.music);
        this.nz(t, 0.05, 0.1, 400, 200, 'lowpass', 1, this.music);
      }
      if (tek[i]) this.nz(t, 0.05, 0.16, 3500, 2500, 'bandpass', 3, this.music);
      if (i % 2 === 1) this.nz(t, 0.025, 0.05, 7000, 6000, 'highpass', 1, this.music);
      if (this.step % 64 === 0) this.drone(t, s16 * 64);
      const m = mel[this.step % 32];
      if (m >= 0 && (this.step >> 5) % 2 === 1) this.pluck(midi(62 + SCALE[m % 7] + 12), t);
      this.next += s16;
      this.step++;
    }
  }
  private drone(t: number, dur: number) {
    const c = this.ctx!;
    for (const [f, v] of [[midi(38), 0.08], [midi(45), 0.05]] as const) {
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 420;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(v, t + 1);
      g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.5);
      o.connect(lp).connect(g).connect(this.music);
      o.start(t);
      o.stop(t + dur + 0.6);
    }
  }
  private pluck(f: number, t: number) {
    const c = this.ctx!;
    const o = c.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(f * 1.01, t);
    o.frequency.exponentialRampToValueAtTime(f, t + 0.04);
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(3200, t);
    lp.frequency.exponentialRampToValueAtTime(500, t + 0.3);
    const g = c.createGain();
    g.gain.setValueAtTime(0.07, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
    o.connect(lp).connect(g).connect(this.music);
    o.start(t);
    o.stop(t + 0.5);
  }
}
