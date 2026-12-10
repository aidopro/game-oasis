import * as THREE from 'three';
import { InputController } from '../core/InputController';
import { Loop } from '../core/Loop';
import { createRenderer, resizeRenderer } from '../core/Renderer';
import { CameraRig } from '../systems/CameraRig';
import { Effects } from '../systems/Effects';
import { RaceAudio } from '../systems/RaceAudio';
import { RaceHud, fmt } from '../systems/RaceHud';
import { RenderPipeline } from '../systems/RenderPipeline';
import { createSeededRandom } from '../utils/random';
import { AiDriver } from './AiDriver';
import { Car } from './Car';
import { Track, TRACKS, trackById } from './Track';
import { GP_POINTS, MODE_LABEL, launch, readSession, saveRun, submit, nickname, myRuns, type Session } from '../systems/Career';
import { Menu } from '../systems/Menu';
import { World } from './World';

export const LAPS = 3;

const FIXED_DT = 1 / 120;
type RaceState = 'title' | 'countdown' | 'race' | 'finished';

const ROSTER: Array<[string, string, string, number, number]> = [
  // name, body, accent, number, skill
  ['VEGA', '#1f4fff', '#25e0ff', 7, 1.0],
  ['NOVA', '#7a22d6', '#ff3fa4', 21, 0.97],
  ['ORCA', '#f3c21b', '#ffb02e', 44, 0.94],
];

export class Game {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(60, 1, 0.3, 6000);
  private readonly pipeline: RenderPipeline;
  private readonly input = new InputController();
  private readonly audio = new RaceAudio();
  private readonly session: Session = readSession();
  private readonly track = new Track(trackById(this.session.track));
  private menu!: Menu;
  private rng = createSeededRandom(7);
  private readonly world: World;
  private readonly effects: Effects;
  private readonly hud: RaceHud;
  private readonly rig: CameraRig;
  private readonly sun = new THREE.DirectionalLight('#ffc58a', 2.3);
  private readonly player: Car;
  private readonly cars: Car[] = [];
  private readonly ais: AiDriver[] = [];
  private autopilot: AiDriver;
  private readonly loop = new Loop((d, e) => this.update(d, e), () => this.render());

  private state: RaceState = 'title';
  private paused = false;
  private pausedForScreenshot = false;
  private reducedMotion = false;
  private stateTime = 0;
  private raceTime = 0;
  private accumulator = 0;
  private hitstop = 0;
  private flash = 0;
  private frame = 0;
  private place = 4;
  private lastPlace = 4;
  private wrongTimer = 0;
  private wasBoosting = false;
  private lastTier = 0;
  private countdownShown = -1;
  private resultsShown = false;
  private skidToggle = false;
  private worldTime = 0;
  private maxDpr = 2;
  private readonly tmp = new THREE.Vector3();

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = createRenderer(canvas);
    this.renderer.toneMappingExposure = this.track.def.theme.exposure;
    // accumulate draw stats across all composer passes of a frame
    this.renderer.info.autoReset = false;
    // mobile quality tier: lower DPR, no shadow-map pass (cars keep their contact-shadow blobs)
    const mobile = matchMedia('(pointer: coarse)').matches;
    this.maxDpr = mobile ? 1.5 : 2;
    if (mobile) this.renderer.shadowMap.enabled = false;

    this.world = new World(this.track, this.rng);
    this.effects = new Effects(this.rng);
    this.hud = new RaceHud(this.track);
    this.rig = new CameraRig(this.camera);
    this.pipeline = new RenderPipeline(this.renderer, this.scene, this.camera);

    // scene, environment, lights
    this.scene.fog = new THREE.FogExp2(this.track.def.theme.fog, this.track.def.theme.fogDensity);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(this.world.skyScene, 0.02).texture;
    this.scene.environmentIntensity = 0.75;
    pmrem.dispose();
    this.scene.add(new THREE.HemisphereLight('#ffb7c8', '#24183a', 0.55));
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = -46; sc.right = 46; sc.top = 46; sc.bottom = -46; sc.near = 1; sc.far = 220;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.04;
    this.scene.add(this.sun, this.sun.target);
    const rim = new THREE.DirectionalLight('#6fb8ff', 0.6);
    rim.position.set(-0.6, 0.5, 0.7);
    this.scene.add(rim);
    this.scene.add(this.world.root, this.effects.root);

    // cars
    this.player = new Car('YOU', '#e8341c', '#7dff6a', 1, true);
    this.cars.push(this.player);
    // ranking battle is a solo time attack: no rivals on track
    if (this.session.mode !== 'ta') ROSTER.forEach(([name, body, accent, num, skill], i) => {
      const car = new Car(name, body, accent, num, false);
      this.cars.push(car);
      this.ais.push(new AiDriver(car, skill, i % 2 ? -1 : 1, this.rng));
    });
    for (const car of this.cars) this.scene.add(car.parts.root);
    this.autopilot = new AiDriver(this.player, 1.0, 0, this.rng);

    this.input.onAction = (a) => this.onAction(a);
    document.querySelector('#start-button')?.addEventListener('click', () => this.onAction('start'));
    document.querySelector('#retry-button')?.addEventListener('click', () => this.onAction('restart'));
    document.querySelector('#resume-button')?.addEventListener('click', () => this.onAction('pause'));
    document.querySelector('#restart-button')?.addEventListener('click', () => this.onAction('restart'));
    document.querySelector('#menu-button')?.addEventListener('click', () => this.onAction('menu'));
    document.querySelector('#results-menu-button')?.addEventListener('click', () => this.onAction('menu'));
    document.querySelector('#pause-button')?.addEventListener('click', () => this.onAction('pause'));
    const musicBtn = document.querySelector<HTMLElement>('#music-button');
    musicBtn?.addEventListener('click', () => {
      void this.audio.unlock().then(() => {
        const on = this.audio.toggleMusic();
        musicBtn.classList.toggle('off', !on);
      });
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.state === 'race' && !this.paused) this.onAction('pause');
    });

    this.menu = new Menu(this.session.mode, this.track.def.id);
    document.querySelector('#pos-of')!.textContent = `/${this.cars.length}`;
    this.resetRace();
    if (this.session.go) {
      // arrived here from the menu or a grand prix "next round": go straight to the grid
      history.replaceState(null, '', location.pathname + location.search + location.hash.replace('go=1', 'go=0'));
      this.startCountdown();
    } else this.enterTitle();
    this.resize();
    this.installTestHooks();
    this.publish();
  }

  start(): void {
    this.loop.start();
  }

  dispose(): void {
    this.loop.stop();
    this.input.dispose();
    this.audio.dispose();
    this.pipeline.dispose();
    this.renderer.dispose();
    window.__THREE_GAME_DIAGNOSTICS__ = undefined;
    window.__THREE_GAME_TEST_HOOKS__ = undefined;
  }

  // ---------- flow ----------
  private onAction(a: 'restart' | 'pause' | 'music' | 'start' | 'menu'): void {
    void this.audio.unlock();
    if (a === 'menu') {
      // back to the title from pause or results: reset the grid, stop music
      if (this.state === 'title' || (this.state !== 'finished' && !this.paused)) return;
      this.paused = false;
      this.hud.setPaused(false);
      this.audio.setMuted(false);
      this.audio.stopMusic();
      this.resetRace();
      this.enterTitle();
      return;
    }
    if (a === 'music') {
      const on = this.audio.toggleMusic();
      document.querySelector('#music-button')?.classList.toggle('off', !on);
      return;
    }
    if (a === 'pause') {
      if (this.state !== 'race' && this.state !== 'countdown') return;
      this.paused = !this.paused;
      this.hud.setPaused(this.paused);
      this.audio.setMuted(this.paused);
      return;
    }
    if (a === 'start' && this.state !== 'title' && this.state !== 'finished') return;
    if (a === 'restart' && this.state === 'title') return;
    // R mid-race only restarts from the pause menu or results, so a stray key never wipes a run
    if (a === 'restart' && (this.state === 'race' || this.state === 'countdown') && !this.paused) return;
    if (a === 'start' && this.state === 'title') {
      const m = this.menu;
      if (m.mode !== this.session.mode || m.track !== this.track.def.id || m.mode === 'gp') {
        launch({ mode: m.mode, track: m.track, round: 0, points: {} });
        return;
      }
    }
    if (a === 'restart' && this.state === 'finished' && this.session.mode === 'gp') {
      // results button in a grand prix = next round (or a new season after the final)
      const next = this.session.round + 1;
      if (next < TRACKS.length) launch({ mode: 'gp', track: TRACKS[next].id, round: next, points: this.gpPoints });
      else launch({ mode: 'gp', track: TRACKS[0].id, round: 0, points: {} });
      return;
    }
    this.paused = false;
    this.hud.setPaused(false);
    this.audio.setMuted(false);
    this.resetRace();
    this.startCountdown();
  }

  private gpPoints: Record<string, number> = {};
  private extra = '';

  private record(): string {
    const best = myRuns(this.track.def.id)[0];
    return best ? `${this.track.def.flag} ${this.track.def.name} 최고 기록 ${fmt(best.total)} · 베스트 랩 ${fmt(best.lap)}` : '';
  }

  private enterTitle(): void {
    this.state = 'title';
    this.menu.render();
    this.rig.orbit = 1;
    this.hud.showTitle(this.record());
  }

  private resetRace(): void {
    const grid: Array<[number, number]> = [[52, 3.2], [40, -3.2], [28, 3.2], [16, -3.2]];
    // player starts last (or alone on pole in ranking battle)
    const order = [...this.cars.keys()].slice(1).concat(0);
    order.forEach((ci, slot) => this.cars[ci].place(this.track, grid[slot][0], grid[slot][1]));
    for (const c of this.cars) {
      c.controls.throttle = c.controls.brake = c.controls.steer = 0;
      c.controls.drift = c.controls.boost = false;
    }
    this.raceTime = 0;
    this.accumulator = 0;
    this.place = this.lastPlace = this.cars.length;
    this.resultsShown = false;
    this.wasBoosting = false;
    this.lastTier = 0;
    this.effects.clear();
    this.rig.snap(this.player);
  }

  private startCountdown(): void {
    this.state = 'countdown';
    this.stateTime = 0;
    this.countdownShown = -1;
    this.rig.orbit = 0;
    this.rig.snap(this.player);
    this.hud.showRace();
    this.audio.startMusic();
  }

  private finishRace(): void {
    this.state = 'finished';
    this.stateTime = 0;
    this.audio.lap(true);
    this.hud.toast(`FINISH · ${this.hud.placeLabel(this.place)}`);
    const total = this.player.finishTime;
    const id = this.track.def.id;
    const rank = saveRun(id, { total, lap: this.player.bestLap, at: Date.now(), mode: this.session.mode });
    this.extra = rank === 1 ? `🏆 ${this.track.def.name} 개인 최고 기록!` : rank ? `내 기록 ${rank}위` : '';
    void submit(id, nickname(), total, this.player.bestLap).then((ok) => {
      if (ok) this.hud.setExtra(`${this.extra}  ·  온라인 랭킹에 등록됐어요`);
    });
  }

  private showResults(): void {
    this.resultsShown = true;
    this.rig.orbit = 1;
    const rows = this.standings().map((c) => {
      let t = c.finished ? c.finishTime : 0;
      if (!c.finished) {
        const remain = LAPS * this.track.length - c.progress(this.track);
        t = this.raceTime + remain / Math.max(30, c.speed);
      }
      return { name: c.name, color: c.accent, time: t, me: c.isPlayer };
    });
    let record = `${MODE_LABEL[this.session.mode]} · ${this.track.def.flag} ${this.track.def.name}`;
    let button = '다시 달리기';
    if (this.session.mode === 'gp') {
      // award points for this round and show the season table
      const pts = { ...this.session.points };
      rows.forEach((r, i) => (pts[r.name] = (pts[r.name] ?? 0) + (GP_POINTS[i] ?? 0)));
      this.gpPoints = pts;
      const table = Object.entries(pts).sort((a, b) => b[1] - a[1]);
      const last = this.session.round === TRACKS.length - 1;
      record = `ROUND ${this.session.round + 1}/${TRACKS.length} ${this.track.def.flag} ${this.track.def.name}  ·  ` +
        table.map(([n, v], i) => `${i + 1}. ${n} ${v}pt`).join('   ');
      if (last) record = (table[0][0] === this.player.name ? '🏆 월드 챔피언! ' : `시즌 종료 · 챔피언 ${table[0][0]}  `) + record;
      button = last ? '새 시즌' : `다음 그랑프리 ${TRACKS[this.session.round + 1].flag}`;
    }
    this.hud.showResults(this.place, this.player.finishTime, this.player.bestLap, rows, record, button);
    this.hud.setExtra(this.extra);
  }

  private standings(): Car[] {
    return [...this.cars].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.progress(this.track) - a.progress(this.track);
    });
  }

  // ---------- loop ----------
  private update(delta: number, elapsed: number): void {
    this.frame++;
    this.resize();
    if (this.pausedForScreenshot) {
      this.publish();
      return;
    }
    const dt = this.paused ? 0 : delta;
    this.stateTime += dt;
    this.worldTime += this.reducedMotion ? 0 : dt;
    this.world.cheer = this.state === 'countdown' || this.state === 'finished' ? 1 : 0.35;
    this.world.update(this.worldTime);

    if (this.state === 'countdown') this.updateCountdown();

    if (this.hitstop > 0) {
      this.hitstop -= dt;
    } else if (dt > 0 && (this.state === 'race' || this.state === 'finished')) {
      this.accumulator += Math.min(dt, 0.1);
      while (this.accumulator >= FIXED_DT) {
        this.simulate(FIXED_DT);
        this.accumulator -= FIXED_DT;
      }
    }

    for (const c of this.cars) c.syncVisual(dt, this.reducedMotion ? 0 : elapsed);
    this.effects.update(dt);
    this.updateFeedback(dt);
    this.rig.update(dt, this.player, this.player.events.boosting, this.reducedMotion);

    // shadow camera follows the player
    this.sun.position.copy(this.player.position).add(this.tmp.set(40, 70, -34));
    this.sun.target.position.copy(this.player.position);

    const p = this.player;
    const active = this.state === 'race' || this.state === 'countdown';
    const slip = Math.min(1, Math.abs(p.velocity.x * Math.cos(p.yaw) - p.velocity.z * Math.sin(p.yaw)) / 9);
    const squeal = p.drifting ? Math.max(0.5, slip) : Math.max(slip * 0.6, p.events.understeer ? 0.35 : 0);
    this.audio.engine(p.speed, p.controls.throttle, squeal, p.events.boosting, active && !this.paused, p.rpm, p.gear, p.shiftTimer > 0);
    this.audio.curb(active && !this.paused && p.events.curb);

    if (this.state !== 'title') {
      const wrong = this.state === 'race' && this.wrongTimer > 1;
      this.hud.update(p, this.cars, this.place, LAPS, this.raceTime, wrong);
    }
    if (this.state === 'finished' && !this.resultsShown && this.stateTime > 2.6) this.showResults();

    this.flash = Math.max(0, this.flash - dt * 4);
    this.pipeline.setFx(Math.min(1, Math.max(0, (p.speed - 30) / 45)) + (p.events.boosting ? 0.4 : 0), this.flash);
    this.publish();
  }

  private updateCountdown(): void {
    const n = Math.floor(this.stateTime);
    if (n !== this.countdownShown && n <= 3) {
      this.countdownShown = n;
      const label = n < 3 ? String(3 - n) : 'GO!';
      this.hud.countdown(label);
      this.audio.countdown(n === 3);
    }
    if (this.stateTime >= 3) {
      this.state = 'race';
      this.stateTime = 0;
      this.raceTime = 0;
      for (const c of this.cars) c.lapStart = 0;
    }
  }

  private simulate(dt: number): void {
    this.raceTime += dt;
    const p = this.player;
    if (this.state === 'race' && !p.finished) this.input.read(dt, p.controls);
    else this.autopilot.update(dt, this.track, 0);
    const pp = p.progress(this.track);
    for (const ai of this.ais) ai.update(dt, this.track, ai.car.progress(this.track) - pp);

    for (const c of this.cars) {
      c.events.wallHit = 0;
      c.step(dt, this.track, this.raceTime);
      // boost pads
      for (const pad of this.world.pads) {
        const di = Math.abs(this.track.wrap(c.q.index - pad.index + 800) - 800);
        if (di < 4 && Math.abs(c.q.lateral - pad.lateral) < 2.6 && c.boostTimer < 0.9) {
          c.boostTimer = 1.3;
          if (c === p) {
            this.audio.boost();
            this.rig.punchFov(6);
          }
        }
      }
      if (c.lapEvent) {
        c.lapEvent = false;
        if (c.crossings >= LAPS && !c.finished) {
          c.finished = true;
          c.finishTime = this.raceTime;
          if (c === p) this.finishRace();
        } else if (c === p && !p.finished) {
          this.hud.toast(c.crossings === LAPS - 1 ? 'FINAL LAP' : `LAP ${c.crossings + 1}`);
          this.audio.lap(false);
        }
      }
    }
    for (let i = 0; i < this.cars.length; i++) {
      for (let j = i + 1; j < this.cars.length; j++) {
        const hit = Car.collide(this.cars[i], this.cars[j]);
        if (hit > 0.15 && (this.cars[i] === p || this.cars[j] === p)) {
          this.rig.addTrauma(hit * 0.5);
          this.audio.impact(hit * 0.6);
          const o = this.cars[i] === p ? this.cars[j] : this.cars[i];
          this.effects.impact((p.position.x + o.position.x) / 2, p.position.y, (p.position.z + o.position.z) / 2, hit);
        }
      }
    }

    // wrong way
    const t = this.track.tan[p.q.index];
    const along = p.velocity.x * t.x + p.velocity.z * t.z;
    this.wrongTimer = along < -4 ? this.wrongTimer + dt : 0;

    // placing
    const order = this.standings();
    this.place = order.indexOf(p) + 1;
    if (this.state === 'race' && this.place < this.lastPlace && this.raceTime > 2) {
      this.hud.toast('OVERTAKE!');
      this.audio.overtake();
    }
    this.lastPlace = this.place;
  }

  private updateFeedback(dt: number): void {
    const p = this.player;
    // tyre smoke, skid marks, drift sparks for every car
    this.skidToggle = !this.skidToggle;
    for (const c of this.cars) {
      const sy = Math.sin(c.yaw);
      const cy = Math.cos(c.yaw);
      const vR = -c.velocity.x * cy + c.velocity.z * sy;
      const sliding = c.drifting || Math.abs(vR) > 4 || (c.controls.brake > 0 && c.forwardSpeed > 18);
      if (!sliding || dt === 0) continue;
      const intensity = c.drifting ? 0.9 : 0.5;
      const tier = c.events.driftTier;
      for (const w of c.parts.rearWheelOffsets) {
        // local car (x,z) -> world. local +z = forward, local +x = (cos, -sin)
        const wx = c.position.x + w.x * cy + w.z * sy;
        const wz = c.position.z - w.x * sy + w.z * cy;
        this.effects.tyre(wx, c.position.y, wz, c.yaw, c.velocity.x, c.velocity.z, intensity, this.skidToggle);
        if (tier > 0) this.effects.driftSparks(wx, c.position.y, wz, c.velocity.x, c.velocity.z, tier);
      }
    }
    for (const c of this.cars) {
      if (c.events.boosting && dt > 0) {
        const sy = Math.sin(c.yaw);
        const cy = Math.cos(c.yaw);
        this.effects.boostBurst(c.position.x - sy * 2.9, c.position.y, c.position.z - cy * 2.9, c.velocity.x, c.velocity.z);
      }
    }

    // player-only juice
    const ev = p.events;
    if (ev.wallHit > 0.08) {
      this.rig.addTrauma(0.25 + ev.wallHit * 0.6);
      this.audio.impact(ev.wallHit);
      const r = this.track.right[p.q.index];
      const side = Math.sign(p.q.lateral);
      this.effects.impact(p.position.x + r.x * side * 1.1, p.position.y, p.position.z + r.z * side * 1.1, ev.wallHit);
      if (ev.wallHit > 0.45) {
        this.hitstop = 0.07;
        this.flash = 0.25;
      }
      ev.wallHit = 0;
    }
    if (ev.boosting && !this.wasBoosting) {
      this.audio.boost();
      this.rig.punchFov(7);
    }
    this.wasBoosting = ev.boosting;
    if (ev.driftTier > this.lastTier && ev.driftTier > 0) this.audio.driftTier(ev.driftTier);
    if (ev.shift !== 0) {
      this.audio.shift(ev.shift > 0);
      if (ev.shift > 0) this.rig.punchFov(1.5);
      this.hud.shiftFlash();
    }
    if (ev.driftRelease > 0) {
      this.audio.boost();
      this.rig.punchFov(3 + ev.driftRelease * 2);
      this.hud.driftBoost(ev.driftRelease);
    }
    if (ev.curb && dt > 0) this.rig.addTrauma(0.012);
    for (const c of this.cars) {
      c.events.shift = 0;
      c.events.driftRelease = 0;
    }
    this.lastTier = ev.driftTier;
  }

  private readonly noPost = new URLSearchParams(location.search).has('nopost');

  private render(): void {
    this.renderer.info.reset();
    if (this.noPost) this.renderer.render(this.scene, this.camera);
    else this.pipeline.render();
  }

  private resize(): void {
    if (resizeRenderer(this.renderer, this.camera, this.maxDpr)) {
      const dpr = Math.min(window.devicePixelRatio || 1, this.maxDpr);
      this.pipeline.setSize(this.canvas.clientWidth, this.canvas.clientHeight, dpr);
    }
  }

  // ---------- test hooks / diagnostics ----------
  private stage(name: string): void {
    this.paused = false;
    this.hud.setPaused(false);
    this.resetRace();
    if (name === 'title') {
      this.enterTitle();
      for (let i = 0; i < 90; i++) this.rig.update(1 / 60, this.player, false, true);
      return;
    }
    this.hud.showRace();
    this.state = 'race';
    this.rig.orbit = 0;
    // run a deterministic opening with autopilot on the player so every car is mid-race
    const seconds = name === 'drift' ? 9.2 : name === 'finished' ? 20 : 14;
    for (let t = 0; t < seconds; t += FIXED_DT) {
      this.autopilot.update(FIXED_DT, this.track, 0);
      const pp = this.player.progress(this.track);
      for (const ai of this.ais) ai.update(FIXED_DT, this.track, ai.car.progress(this.track) - pp);
      for (const c of this.cars) c.step(FIXED_DT, this.track, this.raceTime);
      for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) Car.collide(this.cars[i], this.cars[j]);
      this.raceTime += FIXED_DT;
    }
    this.place = this.standings().indexOf(this.player) + 1;
    const p = this.player;
    if (name === 'drift') {
      p.drifting = true;
      p.driftDir = 1;
      p.driftTime = 1.6;
      p.events.driftTier = 2;
      p.yaw -= 0.42;
      p.controls.drift = true;
      p.controls.steer = 0.8;
      for (let i = 0; i < 40; i++) {
        this.updateFeedback(1 / 60);
        this.effects.update(1 / 60);
      }
    }
    if (name === 'boost') {
      p.boostTimer = 1;
      p.events.boosting = true;
      p.nitro = 0.6;
      for (let i = 0; i < 20; i++) {
        this.updateFeedback(1 / 60);
        this.effects.update(1 / 60);
      }
    }
    for (let i = 0; i < 120; i++) this.rig.update(1 / 60, p, p.events.boosting, true);
    if (name === 'finished') {
      const ahead = this.standings();
      p.finished = true;
      p.finishTime = 158.42;
      p.bestLap = 51.87;
      ahead.forEach((c, i) => {
        if (i < this.place - 1) {
          c.finished = true;
          c.finishTime = p.finishTime - (this.place - 1 - i) * 1.37;
        }
      });
      this.state = 'finished';
      this.showResults();
    }
    for (const c of this.cars) c.syncVisual(0, 0);
    this.hud.update(p, this.cars, this.place, LAPS, this.raceTime, false);
  }

  private installTestHooks(): void {
    window.__THREE_GAME_TEST_HOOKS__ = {
      seed: (value: number) => {
        this.rng = createSeededRandom(value);
      },
      setState: (name: string) => {
        if (!['title', 'active-play', 'drift', 'boost', 'finished'].includes(name)) throw new Error(`Unknown test state: ${name}`);
        this.stage(name);
        this.render();
        this.publish();
        return { state: name };
      },
      setPausedForScreenshot: (paused: boolean) => {
        this.pausedForScreenshot = paused;
      },
      setReducedMotion: (enabled: boolean) => {
        this.reducedMotion = enabled;
      },
      hideDebugUi: () => undefined,
    };
  }

  private publish(): void {
    const info = this.renderer.info;
    const p = this.player;
    window.__THREE_GAME_DIAGNOSTICS__ = {
      frame: this.frame,
      elapsed: this.raceTime,
      score: Math.max(0, p.crossings),
      targetScore: LAPS,
      complete: p.finished,
      state: this.state,
      place: this.place,
      nitro: p.nitro,
      drifting: p.drifting,
      player: {
        position: { x: p.position.x, y: p.position.y, z: p.position.z },
        speed: p.speed,
      },
      renderer: {
        calls: info.render.calls,
        triangles: info.render.triangles,
        geometries: info.memory.geometries,
        textures: info.memory.textures,
      },
      canvas: {
        clientWidth: this.canvas.clientWidth,
        clientHeight: this.canvas.clientHeight,
        width: this.canvas.width,
        height: this.canvas.height,
        dpr: Math.min(window.devicePixelRatio || 1, this.maxDpr),
      },
    };
  }
}
