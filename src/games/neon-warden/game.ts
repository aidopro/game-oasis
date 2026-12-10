import * as THREE from 'three';
import { View, ARENA_R, PYLONS, glowMat } from './view';
import { makeDrone, makeEnemy, type EType, type EnemyModel, type DroneModel } from './models';
import { Fx, rand, rr, reseed, glowTexture } from './fx';
import type { Synth } from './audio';
import { Input } from './input';
import type { Hud } from './hud';

const SPEED = 10.5;
const DASH_SPEED = 34;
const DASH_T = 0.16;
const DASH_CD = 0.75;
const PR = 0.65;
const MAX_HP = 100;

type Enemy = {
  type: EType; m: EnemyModel; x: number; z: number; vx: number; vz: number; hp: number; max: number; r: number;
  speed: number; t: number; cd: number; flash: number; yaw: number; value: number; charge: number; dead: boolean; side: number;
};
type Shot = { x: number; z: number; vx: number; vz: number; life: number; r: number };
type PickKind = 'rapid' | 'spread' | 'shield' | 'heal';
type Pickup = { kind: PickKind; g: THREE.Group; x: number; z: number; life: number };
type Portal = { type: EType; x: number; z: number; t: number; mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial };

const STATS: Record<EType, { hp: number; speed: number; r: number; value: number; contact: number }> = {
  chaser: { hp: 2, speed: 7.4, r: 0.65, value: 100, contact: 16 },
  mini: { hp: 1, speed: 8.8, r: 0.45, value: 50, contact: 10 },
  shooter: { hp: 3, speed: 4.6, r: 0.9, value: 150, contact: 10 },
  splitter: { hp: 6, speed: 4.0, r: 0.95, value: 200, contact: 16 },
  tank: { hp: 18, speed: 2.5, r: 1.45, value: 450, contact: 24 },
  boss: { hp: 170, speed: 2.4, r: 3.0, value: 6000, contact: 30 },
};
const COLOR: Record<EType, number> = { chaser: 0xff3a3a, mini: 0xff6a3a, shooter: 0xb070ff, splitter: 0x3dff8a, tank: 0xff9a2a, boss: 0xff2fd0 };
const PICK_COLOR: Record<PickKind, number> = { rapid: 0xffd23f, spread: 0xff4fc0, shield: 0x37e6ff, heal: 0x5dff8a };
const PICK_NAME: Record<PickKind, string> = { rapid: '연사 강화', spread: '확산탄', shield: '실드', heal: '수리' };

export type Result = { score: number; wave: number; maxCombo: number };

export class Game {
  readonly view: View;
  private fx = new Fx();
  private input: Input;
  private drone: DroneModel;
  private rig = new THREE.Group();
  // player
  private px = 0;
  private pz = 0;
  private vel = new THREE.Vector2();
  private mv = new THREE.Vector2();
  private aim = new THREE.Vector2(0, -1);
  private hp = MAX_HP;
  private lives = 3;
  private shield = 0;
  private iframes = 0;
  private dashT = 0;
  private dashCd = 0;
  private dashDir = new THREE.Vector2();
  private fireCd = 0;
  private rapidT = 0;
  private spreadT = 0;
  private muzzleT = 0;
  private dead = false;
  private overT = 0;
  private overSent = false;
  // world
  private enemies: Enemy[] = [];
  private shots: Shot[] = [];
  private eshots: Shot[] = [];
  private picks: Pickup[] = [];
  private portals: Portal[] = [];
  private shotMesh: THREE.InstancedMesh;
  private eCore: THREE.InstancedMesh;
  private eHalo: THREE.InstancedMesh;
  private dummy = new THREE.Object3D();
  // flow
  private wave = 0;
  private queue: EType[] = [];
  private spawnT = 0;
  private interT = 0;
  private bossN = 0;
  private boss: Enemy | null = null;
  private score = 0;
  private combo = 0;
  private comboT = 0;
  private maxCombo = 0;
  private mult = 1;
  // feel
  private hitstop = 0;
  private timeScale = 1;
  private shake = 0;
  private hurt = 0;
  private flash = 0;
  private time = 0;
  private camT = new THREE.Vector3();
  private started = false;
  private hitSfxT = 0;
  onGameOver: (r: Result) => void = () => {};

  constructor(canvas: HTMLCanvasElement, private sfx: Synth, private hud: Hud) {
    this.view = new View(canvas);
    this.input = new Input(canvas);
    const s = this.view.scene;
    s.add(this.fx.group);
    this.drone = makeDrone();
    this.rig.add(this.drone.group);
    s.add(this.rig, this.drone.thrust);
    this.shotMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.13, 0.13, 1.1), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.7, 2.8, 3.4) }), 300);
    this.eCore = new THREE.InstancedMesh(new THREE.SphereGeometry(0.2, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 1.7, 0.9) }), 500);
    this.eHalo = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.42, 16, 10),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 0.25, 0.5), transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }),
      500,
    );
    for (const m of [this.shotMesh, this.eCore, this.eHalo]) {
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      m.count = 0;
      s.add(m);
    }
    this.hud.show(false);
  }

  // ---------------- lifecycle ----------------
  reset() {
    reseed(Date.now() & 0xffff);
    for (const e of this.enemies) this.dropEnemy(e);
    for (const p of this.picks) this.view.scene.remove(p.g);
    for (const p of this.portals) this.view.scene.remove(p.mesh);
    this.enemies = [];
    this.picks = [];
    this.portals = [];
    this.shots.length = 0;
    this.eshots.length = 0;
    this.fx.clear();
    this.input.reset();
    this.px = 0;
    this.pz = 4;
    this.vel.set(0, 0);
    this.aim.set(0, -1);
    this.hp = MAX_HP;
    this.lives = 3;
    this.shield = 0;
    this.iframes = 1.5;
    this.dashT = this.dashCd = this.fireCd = this.rapidT = this.spreadT = 0;
    this.dead = false;
    this.overSent = false;
    this.overT = 0;
    this.score = this.combo = this.comboT = this.maxCombo = 0;
    this.mult = 1;
    this.bossN = 0;
    this.boss = null;
    this.hitstop = 0;
    this.timeScale = 1;
    this.drone.group.visible = true;
    this.started = true;
    this.hud.show(true);
    this.hud.boss(null);
    this.startWave(1);
  }

  private startWave(n: number) {
    this.wave = n;
    this.queue = [];
    const bossWave = n % 5 === 0;
    if (bossWave) {
      this.bossN++;
      this.queue.push('boss');
      for (let i = 0; i < 2 + this.bossN; i++) this.queue.push('chaser');
      this.hud.banner(`<small>WAVE ${n}</small>⚠ WARDEN-CLASS 접근`, 2400);
    } else {
      let budget = 6 + n * 2.3;
      const cost: Record<string, number> = { chaser: 1, shooter: 1.6, splitter: 2, tank: 4 };
      while (budget > 0) {
        const w: [EType, number][] = [['chaser', 5], ['shooter', n >= 2 ? 3 : 0], ['splitter', n >= 3 ? 2.4 : 0], ['tank', n >= 4 ? 1 + n * 0.12 : 0]];
        let pick = rand() * w.reduce((a, b) => a + b[1], 0);
        let t: EType = 'chaser';
        for (const [k, v] of w) if ((pick -= v) <= 0) {
          t = k;
          break;
        }
        this.queue.push(t);
        budget -= cost[t];
      }
      this.hud.banner(`<small>WAVE</small>${n}`, 1500);
    }
    this.spawnT = 0.9;
    this.hud.wave(n);
    this.sfx.wave(bossWave);
  }

  // ---------------- main frame ----------------
  frame(dt: number, playing: boolean) {
    let sdt = 0;
    if (playing && this.started) {
      sdt = dt * this.timeScale;
      if (this.hitstop > 0) {
        this.hitstop -= dt;
        sdt = 0;
      }
      if (sdt > 0) this.sim(sdt);
      if (!this.dead) this.timeScale += (1 - this.timeScale) * Math.min(1, dt * 4);
      if (this.dead && !this.overSent) {
        this.overT -= dt;
        if (this.overT <= 0) {
          this.overSent = true;
          this.hud.show(false);
          this.onGameOver({ score: this.score, wave: this.wave, maxCombo: this.maxCombo });
        }
      }
    }
    const vdt = this.started ? sdt : dt;
    this.time += vdt;
    this.fx.update(vdt);
    this.visuals(vdt);
    this.camera(dt, playing);
    this.shake = Math.max(0, this.shake - dt * 2.2);
    this.hurt = Math.max(0, this.hurt - dt * 2.5);
    this.flash = Math.max(0, this.flash - dt * 3);
    this.view.setFx(Math.min(1, this.shake * 1.2), this.hurt * 0.6, this.flash * 0.5);
    this.view.setPlayer(this.px, this.pz);
    this.view.render(vdt);
    this.hudUpdate();
  }

  // ---------------- simulation ----------------
  private sim(dt: number) {
    this.updatePlayer(dt);
    this.updateWaves(dt);
    this.updateEnemies(dt);
    this.updateShots(dt);
    this.updatePicks(dt);
    if (this.comboT > 0) {
      this.comboT -= dt;
      if (this.comboT <= 0) this.combo = 0;
    }
    this.mult = Math.min(10, 1 + Math.floor(this.combo / 5));
    this.sfx.intensity = Math.min(1, (this.mult - 1) / 5 + (this.boss ? 0.7 : 0));
  }

  private updatePlayer(dt: number) {
    if (this.dead) return;
    this.input.move(this.mv);
    const firing = this.input.aim(this.aim, this.px, this.pz, this.view.camera);
    this.iframes = Math.max(0, this.iframes - dt);
    this.dashCd = Math.max(0, this.dashCd - dt);
    this.rapidT = Math.max(0, this.rapidT - dt);
    this.spreadT = Math.max(0, this.spreadT - dt);
    if (this.input.takeDash() && this.dashCd <= 0) {
      if (this.mv.lengthSq() > 0.01) this.dashDir.copy(this.mv).normalize();
      else this.dashDir.copy(this.aim);
      this.dashT = DASH_T;
      this.dashCd = DASH_CD;
      this.iframes = Math.max(this.iframes, 0.32);
      this.sfx.dash();
      this.fx.ring(this.px, this.pz, 0.4, 2.2, 0.3, 0x37e6ff, 2.5);
    }
    if (this.dashT > 0) {
      this.dashT -= dt;
      this.vel.set(this.dashDir.x * DASH_SPEED, this.dashDir.y * DASH_SPEED);
      for (let i = 0; i < 3; i++) this.fx.sparks.emit(this.px + rr(-0.3, 0.3), 1, this.pz + rr(-0.3, 0.3), -this.dashDir.x * 4, rr(0, 1), -this.dashDir.y * 4, 0.3, 0.35, 0.2, 0.9, 1.4);
    } else {
      // direct, snappy response: reach target velocity in ~0.1s, stop just as fast
      const k = 1 - Math.exp(-dt * 22);
      this.vel.x += (this.mv.x * SPEED - this.vel.x) * k;
      this.vel.y += (this.mv.y * SPEED - this.vel.y) * k;
    }
    this.px += this.vel.x * dt;
    this.pz += this.vel.y * dt;
    this.collideStatic(PR, (x, z) => {
      this.px = x;
      this.pz = z;
    }, this.px, this.pz);

    this.fireCd -= dt;
    if (firing && this.fireCd <= 0) {
      const rate = this.rapidT > 0 ? 16 : 8.5;
      this.fireCd = 1 / rate;
      const base = Math.atan2(this.aim.y, this.aim.x);
      const spread = this.spreadT > 0;
      const angles = spread ? [-0.22, -0.11, 0, 0.11, 0.22] : [0];
      for (const a of angles) {
        if (this.shots.length >= 300) break;
        const ang = base + a + rr(-0.02, 0.02);
        const c = Math.cos(ang);
        const s = Math.sin(ang);
        this.shots.push({ x: this.px + this.aim.x * 1.2, z: this.pz + this.aim.y * 1.2, vx: c * 36, vz: s * 36, life: 0.75, r: 0.25 });
      }
      this.muzzleT = 0.05;
      this.sfx.shoot(spread);
    }
  }

  /** Clamp a circle to the arena and push it out of cover pylons (slides along both, never sticks). */
  private collideStatic(r: number, set: (x: number, z: number) => void, x: number, z: number) {
    for (const p of PYLONS) {
      const dx = x - p.x;
      const dz = z - p.z;
      const d = Math.hypot(dx, dz);
      const min = p.r + r;
      if (d < min) {
        const k = d > 1e-4 ? min / d : 0;
        x = d > 1e-4 ? p.x + dx * k : p.x + min;
        z = d > 1e-4 ? p.z + dz * k : z;
      }
    }
    const lim = ARENA_R - r;
    const d = Math.hypot(x, z);
    if (d > lim) {
      x *= lim / d;
      z *= lim / d;
    }
    set(x, z);
  }

  private updateWaves(dt: number) {
    if (this.dead) return;
    this.spawnT -= dt;
    const cap = 12 + this.wave;
    if (this.queue.length && this.spawnT <= 0 && this.enemies.length + this.portals.length < cap) {
      const n = Math.min(this.queue.length, 2 + Math.floor(this.wave / 3));
      for (let i = 0; i < n; i++) this.openPortal(this.queue.shift()!);
      this.spawnT = Math.max(0.9, rr(1.8, 2.6) - this.wave * 0.06);
    }
    for (let i = this.portals.length - 1; i >= 0; i--) {
      const p = this.portals[i];
      p.t += dt;
      const big = p.type === 'boss' ? 2.6 : 1;
      const k = Math.min(1, p.t / (0.9 * big));
      p.mesh.scale.setScalar((0.4 + k * 1.4) * big * (p.type === 'tank' ? 1.5 : 1));
      p.mesh.rotation.z += dt * 4;
      p.mat.opacity = 0.3 + k * 0.7;
      if (k >= 1) {
        this.view.scene.remove(p.mesh);
        p.mat.dispose();
        this.portals.splice(i, 1);
        this.spawn(p.type, p.x, p.z);
        this.fx.ring(p.x, p.z, 0.5, 3 * big, 0.35, COLOR[p.type], 3);
        this.fx.spark(p.x, 0.6, p.z, 16, 6, COLOR[p.type]);
      }
    }
    if (!this.queue.length && !this.portals.length && !this.enemies.length) {
      this.interT += dt;
      if (this.interT > 0.6 && this.interT - dt <= 0.6) {
        const bonus = 250 * this.wave;
        this.score += bonus;
        this.hud.banner(`<small>WAVE ${this.wave} CLEAR</small>+${bonus.toLocaleString('ko-KR')}`, 1500);
        this.sfx.clear();
      }
      if (this.interT > 2.4) {
        this.interT = 0;
        this.startWave(this.wave + 1);
      }
    } else this.interT = 0;
  }

  private openPortal(type: EType) {
    let x = 0;
    let z = 0;
    for (let tries = 0; tries < 20; tries++) {
      const a = rand() * Math.PI * 2;
      const d = type === 'boss' ? 6 : rr(5, ARENA_R - 2.5);
      x = Math.cos(a) * d;
      z = Math.sin(a) * d;
      const okPlayer = Math.hypot(x - this.px, z - this.pz) > (type === 'boss' ? 9 : 7);
      const okPylon = PYLONS.every((p) => Math.hypot(x - p.x, z - p.z) > p.r + 2);
      if (okPlayer && okPylon) break;
    }
    const mat = new THREE.MeshBasicMaterial({ map: portalTex(), color: new THREE.Color(COLOR[type]).multiplyScalar(2.2), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 });
    const mesh = new THREE.Mesh(portalGeo(), mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, 0.06, z);
    this.view.scene.add(mesh);
    this.portals.push({ type, x, z, t: 0, mesh, mat });
  }

  private spawn(type: EType, x: number, z: number): Enemy {
    const st = STATS[type];
    const n = this.wave;
    const hpMul = type === 'boss' ? 1 + (this.bossN - 1) * 0.6 : 1 + (n - 1) * 0.07;
    const m = makeEnemy(type);
    m.group.position.set(x, 0, z);
    this.view.scene.add(m.group);
    const e: Enemy = {
      type, m, x, z, vx: 0, vz: 0, hp: st.hp * hpMul, max: st.hp * hpMul, r: st.r,
      speed: st.speed * (1 + Math.min(0.35, (n - 1) * 0.02)), t: rand() * 10, cd: rr(1.2, 2.4), flash: 0,
      yaw: 0, value: st.value, charge: 0, dead: false, side: rand() < 0.5 ? -1 : 1,
    };
    this.enemies.push(e);
    if (type === 'boss') {
      this.boss = e;
      e.cd = 2;
    }
    return e;
  }

  private fireAt(x: number, z: number, ang: number, speed: number) {
    if (this.eshots.length >= 500) return;
    this.eshots.push({ x, z, vx: Math.cos(ang) * speed, vz: Math.sin(ang) * speed, life: 6, r: 0.3 });
  }

  private updateEnemies(dt: number) {
    const px = this.px;
    const pz = this.pz;
    for (const e of this.enemies) {
      e.t += dt;
      e.flash = Math.max(0, e.flash - dt * 8);
      const dx = px - e.x;
      const dz = pz - e.z;
      const d = Math.hypot(dx, dz) || 1;
      const ux = dx / d;
      const uz = dz / d;
      let tx = 0;
      let tz = 0;
      let k = 3;
      const sp = this.dead ? e.speed * 0.3 : e.speed;
      switch (e.type) {
        case 'chaser':
        case 'mini': {
          const wob = Math.sin(e.t * 3 + e.side) * 0.35;
          tx = (ux - uz * wob) * sp;
          tz = (uz + ux * wob) * sp;
          k = 3.5;
          break;
        }
        case 'shooter': {
          const want = d > 11 ? 1 : d < 7.5 ? -1 : 0;
          tx = (ux * want - uz * e.side * 0.8) * sp;
          tz = (uz * want + ux * e.side * 0.8) * sp;
          if (rand() < dt * 0.3) e.side *= -1;
          e.cd -= dt;
          e.charge = e.cd < 0.55 ? 1 - e.cd / 0.55 : 0;
          if (e.cd <= 0 && !this.dead) {
            e.cd = rr(1.9, 2.7) - Math.min(0.6, this.wave * 0.03);
            this.fireAt(e.x + ux * 1.1, e.z + uz * 1.1, Math.atan2(uz, ux), 7.5 + this.wave * 0.12);
            this.sfx.enemyShot();
            this.fx.spark(e.x + ux, 1.3, e.z + uz, 6, 3, COLOR.shooter);
          }
          break;
        }
        case 'splitter':
          tx = (ux + Math.sin(e.t * 1.7) * 0.6) * sp;
          tz = (uz + Math.cos(e.t * 1.3) * 0.6) * sp;
          break;
        case 'tank': {
          tx = ux * sp;
          tz = uz * sp;
          k = 1.5;
          e.cd -= dt;
          e.charge = e.cd < 0.7 ? 1 - e.cd / 0.7 : 0;
          if (e.cd <= 0 && !this.dead) {
            e.cd = rr(2.6, 3.3);
            const a = Math.atan2(uz, ux);
            for (const o of [-0.28, 0, 0.28]) this.fireAt(e.x + ux * 1.6, e.z + uz * 1.6, a + o, 6.5);
            this.sfx.enemyShot();
            this.fx.spark(e.x + ux * 1.6, 1.2, e.z + uz * 1.6, 10, 4, COLOR.tank);
          }
          break;
        }
        case 'boss':
          this.bossBrain(e, dt, ux, uz);
          tx = (Math.cos(e.t * 0.25) * 6 - e.x) * 0.6;
          tz = (Math.sin(e.t * 0.25) * 6 - e.z) * 0.6;
          k = 1;
          break;
      }
      const f = 1 - Math.exp(-dt * k);
      e.vx += (tx - e.vx) * f;
      e.vz += (tz - e.vz) * f;
      e.x += e.vx * dt;
      e.z += e.vz * dt;
    }
    // separation (n is small; O(n^2) is fine for <= ~40 enemies)
    const es = this.enemies;
    for (let i = 0; i < es.length; i++)
      for (let j = i + 1; j < es.length; j++) {
        const a = es[i];
        const b = es[j];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const min = a.r + b.r;
        const d2 = dx * dx + dz * dz;
        if (d2 < min * min && d2 > 1e-6) {
          const d = Math.sqrt(d2);
          const push = (min - d) / d;
          const wa = a.type === 'boss' ? 0 : b.type === 'boss' ? 1 : 0.5;
          a.x -= dx * push * wa;
          a.z -= dz * push * wa;
          b.x += dx * push * (1 - wa);
          b.z += dz * push * (1 - wa);
        }
      }
    for (const e of es) {
      this.collideStatic(e.r, (x, z) => {
        e.x = x;
        e.z = z;
      }, e.x, e.z);
      if (this.dead) continue;
      // body contact
      const dx = this.px - e.x;
      const dz = this.pz - e.z;
      const d = Math.hypot(dx, dz);
      if (d < e.r + PR) {
        if (e.type === 'chaser' || e.type === 'mini') {
          if (this.iframes <= 0) {
            this.damage(STATS[e.type].contact);
            this.kill(e, false);
          }
        } else {
          const push = (e.r + PR - d) / (d || 1);
          this.px += dx * push;
          this.pz += dz * push;
          this.damage(STATS[e.type].contact);
        }
      }
    }
    this.enemies = es.filter((e) => !e.dead);
  }

  private bossBrain(e: Enemy, dt: number, ux: number, uz: number) {
    if (this.dead) return;
    const enraged = e.hp < e.max * 0.5;
    e.cd -= dt;
    const phase = Math.floor(e.t / 6) % (enraged ? 3 : 2);
    e.charge = 0;
    if (phase === 0) {
      // radial rings with a rotating gap: readable, dodge through the gap
      e.charge = e.cd < 0.6 ? 1 - e.cd / 0.6 : 0;
      if (e.cd <= 0) {
        e.cd = enraged ? 1.6 : 2.2;
        const n = enraged ? 22 : 18;
        const off = e.t * 0.7;
        for (let i = 0; i < n; i++) if (i % 9 !== 0) this.fireAt(e.x, e.z, off + (i / n) * Math.PI * 2, 6);
        this.fx.ring(e.x, e.z, 1, 5, 0.4, COLOR.boss, 2.5);
        this.sfx.enemyShot();
      }
    } else if (phase === 1) {
      // twin spiral stream
      if (e.cd <= 0) {
        e.cd = enraged ? 0.07 : 0.1;
        const a = e.t * 2.6;
        this.fireAt(e.x + Math.cos(a) * 2.5, e.z + Math.sin(a) * 2.5, a, 6.5);
        this.fireAt(e.x - Math.cos(a) * 2.5, e.z - Math.sin(a) * 2.5, a + Math.PI, 6.5);
      }
    } else {
      // aimed fan + reinforcements
      e.charge = e.cd < 0.5 ? 1 - e.cd / 0.5 : 0;
      if (e.cd <= 0) {
        e.cd = 1.4;
        const a = Math.atan2(uz, ux);
        for (let i = -3; i <= 3; i++) this.fireAt(e.x + ux * 3, e.z + uz * 3, a + i * 0.13, 8);
        this.sfx.enemyShot();
        if (rand() < 0.35 && this.enemies.length < 10) {
          this.openPortal('chaser');
          this.openPortal('chaser');
        }
      }
    }
  }

  private updateShots(dt: number) {
    // player shots
    const ss = this.shots;
    for (let i = ss.length - 1; i >= 0; i--) {
      const s = ss[i];
      s.x += s.vx * dt;
      s.z += s.vz * dt;
      s.life -= dt;
      let dead = s.life <= 0;
      if (!dead && (Math.hypot(s.x, s.z) > ARENA_R || PYLONS.some((p) => Math.hypot(s.x - p.x, s.z - p.z) < p.r))) {
        dead = true;
        this.fx.spark(s.x, 1, s.z, 5, 4, 0x37e6ff, -s.vx / 36, -s.vz / 36);
      }
      if (!dead)
        for (const e of this.enemies) {
          if (e.dead) continue;
          const dx = s.x - e.x;
          const dz = s.z - e.z;
          if (dx * dx + dz * dz < (e.r + s.r) * (e.r + s.r)) {
            dead = true;
            e.hp -= 1;
            e.flash = 1;
            if (e.type !== 'boss' && e.type !== 'tank') {
              e.vx += s.vx * 0.06;
              e.vz += s.vz * 0.06;
            }
            this.fx.spark(s.x, 1, s.z, 6, 6, COLOR[e.type], -s.vx / 50, -s.vz / 50);
            if (this.hitSfxT <= 0) {
              this.sfx.hit();
              this.hitSfxT = 0.05;
            }
            if (e.hp <= 0) this.kill(e, true);
            break;
          }
        }
      if (dead) {
        ss[i] = ss[ss.length - 1];
        ss.pop();
      }
    }
    this.hitSfxT -= dt;
    // enemy shots
    const es = this.eshots;
    for (let i = es.length - 1; i >= 0; i--) {
      const s = es[i];
      s.x += s.vx * dt;
      s.z += s.vz * dt;
      s.life -= dt;
      let dead = s.life <= 0;
      if (!dead && (Math.hypot(s.x, s.z) > ARENA_R + 0.2 || PYLONS.some((p) => Math.hypot(s.x - p.x, s.z - p.z) < p.r))) {
        dead = true;
        this.fx.spark(s.x, 1, s.z, 4, 3, 0xff7a40);
      }
      if (!dead && !this.dead) {
        const dx = s.x - this.px;
        const dz = s.z - this.pz;
        if (dx * dx + dz * dz < (PR + s.r) * (PR + s.r) && this.iframes <= 0 && this.dashT <= 0) {
          dead = true;
          this.damage(12);
        }
      }
      if (dead) {
        es[i] = es[es.length - 1];
        es.pop();
      }
    }
  }

  private updatePicks(dt: number) {
    for (let i = this.picks.length - 1; i >= 0; i--) {
      const p = this.picks[i];
      p.life -= dt;
      const d = Math.hypot(p.x - this.px, p.z - this.pz);
      if (d < 4 && !this.dead) {
        // gentle magnet so pickups never feel fiddly
        p.x += ((this.px - p.x) / d) * dt * 8;
        p.z += ((this.pz - p.z) / d) * dt * 8;
      }
      if (d < PR + 0.7 && !this.dead) {
        this.applyPick(p.kind);
        this.fx.ring(p.x, p.z, 0.3, 2.6, 0.35, PICK_COLOR[p.kind], 3);
        this.fx.spark(p.x, 1, p.z, 18, 5, PICK_COLOR[p.kind]);
        p.life = 0;
      }
      if (p.life <= 0) {
        this.view.scene.remove(p.g);
        this.picks.splice(i, 1);
      }
    }
  }

  private applyPick(k: PickKind) {
    if (k === 'rapid') this.rapidT = 9;
    else if (k === 'spread') this.spreadT = 9;
    else if (k === 'shield') this.shield = 3;
    else this.hp = Math.min(MAX_HP, this.hp + 35);
    this.sfx.pickup();
    this.hud.banner(`<small>POWER-UP</small>${PICK_NAME[k]}`, 900);
  }

  private dropPick(x: number, z: number, kind?: PickKind) {
    const kinds: PickKind[] = ['rapid', 'spread', 'shield', 'heal'];
    const k = kind ?? (this.hp < 50 && rand() < 0.45 ? 'heal' : kinds[Math.floor(rand() * 4)]);
    const g = new THREE.Group();
    const col = PICK_COLOR[k];
    const gem = new THREE.Mesh(k === 'shield' ? new THREE.IcosahedronGeometry(0.42) : k === 'spread' ? new THREE.TetrahedronGeometry(0.5) : k === 'heal' ? new THREE.BoxGeometry(0.55, 0.55, 0.55) : new THREE.OctahedronGeometry(0.45), glowMat(col, 3));
    gem.position.y = 1;
    g.add(gem);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.04, 6, 32), glowMat(col, 2.5));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.15;
    g.add(ring);
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(3, 3), new THREE.MeshBasicMaterial({ map: glowTexture(), color: new THREE.Color(col).multiplyScalar(0.7), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    pool.rotation.x = -Math.PI / 2;
    pool.position.y = 0.05;
    g.add(pool);
    const pos = { x, z };
    this.collideStatic(0.8, (a, b) => {
      pos.x = a;
      pos.z = b;
    }, x, z);
    g.position.set(pos.x, 0, pos.z);
    this.view.scene.add(g);
    this.picks.push({ kind: k, g, x: pos.x, z: pos.z, life: 11 });
  }

  private kill(e: Enemy, byPlayer: boolean) {
    if (e.dead) return;
    e.dead = true;
    const size = e.type === 'boss' ? 3 : e.type === 'tank' ? 1.6 : e.type === 'splitter' ? 1.1 : e.type === 'mini' ? 0.45 : 0.8;
    const y = e.m.group.children[0].position.y;
    this.fx.explode(e.x, y, e.z, COLOR[e.type], size);
    this.view.addRipple(e.x, e.z, Math.min(1.6, 0.5 + size * 0.4));
    this.shake = Math.min(1.2, this.shake + 0.12 * size);
    this.sfx.explode(Math.min(1, size / 2));
    this.dropEnemy(e);
    if (byPlayer) {
      this.combo++;
      this.comboT = 2.6;
      this.maxCombo = Math.max(this.maxCombo, this.combo);
      this.mult = Math.min(10, 1 + Math.floor(this.combo / 5));
      this.score += e.value * this.mult;
      this.hitstop = Math.max(this.hitstop, e.type === 'boss' ? 0.3 : 0.035);
      const chance = e.type === 'tank' ? 0.4 : e.type === 'shooter' ? 0.1 : e.type === 'mini' ? 0.03 : 0.07;
      if (e.type === 'boss') {
        this.dropPick(e.x + 2, e.z, 'heal');
        this.dropPick(e.x - 2, e.z);
      } else if (rand() < chance) this.dropPick(e.x, e.z);
    }
    if (e.type === 'splitter')
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + rand();
        const m = this.spawn('mini', e.x + Math.cos(a) * 0.9, e.z + Math.sin(a) * 0.9);
        m.vx = Math.cos(a) * 8;
        m.vz = Math.sin(a) * 8;
      }
    if (e.type === 'boss') {
      this.boss = null;
      this.flash = 1;
      this.timeScale = 0.25;
      this.score += 2500 * this.bossN;
      for (let i = 0; i < 4; i++) this.fx.explode(e.x + rr(-2.5, 2.5), rr(1, 3), e.z + rr(-2.5, 2.5), i % 2 ? 0xffffff : COLOR.boss, 1.4);
      this.view.addRipple(e.x, e.z, 2.5);
      this.hud.banner(`<small>WARDEN-CLASS 격파</small>+${(2500 * this.bossN).toLocaleString('ko-KR')}`, 2200);
      // clear the screen of hostile fire as a reward beat
      for (const s of this.eshots) this.fx.spark(s.x, 1, s.z, 2, 2, 0xff7a40);
      this.eshots.length = 0;
    }
  }

  private dropEnemy(e: Enemy) {
    this.view.scene.remove(e.m.group);
    for (const m of e.m.flash) m.dispose();
    e.m.core.dispose();
  }

  private damage(dmg: number) {
    if (this.dead || this.iframes > 0 || this.dashT > 0) return;
    if (this.shield > 0) {
      this.shield--;
      this.iframes = 0.45;
      this.sfx.shieldHit();
      this.fx.ring(this.px, this.pz, 0.5, 3, 0.3, 0x37e6ff, 3);
      this.fx.spark(this.px, 1, this.pz, 20, 6, 0x37e6ff);
      return;
    }
    this.hp -= dmg;
    this.iframes = 0.85;
    this.hurt = 1;
    this.shake = Math.min(1.2, this.shake + 0.5);
    this.hitstop = Math.max(this.hitstop, 0.06);
    this.combo = 0;
    this.comboT = 0;
    this.sfx.hurt();
    this.fx.spark(this.px, 1, this.pz, 24, 7, 0xff4060);
    if (this.hp <= 0) this.loseLife();
  }

  private loseLife() {
    this.lives--;
    this.fx.explode(this.px, 1, this.pz, 0x37e6ff, 2);
    this.view.addRipple(this.px, this.pz, 2);
    this.shake = 1.2;
    this.flash = 0.7;
    this.sfx.explode(1);
    if (this.lives > 0) {
      this.hp = MAX_HP;
      this.iframes = 2.6;
      for (const s of this.eshots) this.fx.spark(s.x, 1, s.z, 2, 2, 0xff7a40);
      this.eshots.length = 0;
      for (const e of this.enemies) {
        const dx = e.x - this.px;
        const dz = e.z - this.pz;
        const d = Math.hypot(dx, dz) || 1;
        if (d < 8 && e.type !== 'boss') {
          e.vx += (dx / d) * 18;
          e.vz += (dz / d) * 18;
        }
      }
      this.hud.banner(`<small>기체 손상</small>남은 기체 ${this.lives}`, 1600);
    } else {
      this.dead = true;
      this.overT = 1.8;
      this.timeScale = 0.3;
      this.drone.group.visible = false;
      this.sfx.over();
    }
  }

  // ---------------- presentation ----------------
  private visuals(dt: number) {
    const t = this.time;
    const d = this.drone;
    // player drone
    const hover = 1 + Math.sin(t * 3.2) * 0.08;
    this.rig.position.set(this.px, hover, this.pz);
    this.rig.rotation.set(this.vel.y * 0.022, 0, -this.vel.x * 0.022);
    const yaw = Math.atan2(this.aim.x, this.aim.y);
    let dy = yaw - d.group.rotation.y;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    d.group.rotation.y += dy * Math.min(1, dt * 25);
    for (const r of d.rotors) r.rotation.y += dt * 40;
    this.muzzleT -= dt;
    d.muzzle.scale.setScalar(this.muzzleT > 0 ? rr(0.9, 1.4) : 0.001);
    d.thrust.position.set(this.px, 0.05, this.pz);
    const tm = d.thrust.material as THREE.MeshBasicMaterial;
    tm.opacity = this.dead ? 0 : 0.55 + Math.sin(t * 30) * 0.08;
    const blink = this.iframes > 0 && this.dashT <= 0 && Math.floor(t * 20) % 2 === 0;
    d.group.visible = !this.dead && !blink;
    d.shield.visible = this.shield > 0;
    if (d.shield.visible) {
      const u = (d.shield.material as THREE.ShaderMaterial).uniforms;
      u.uT.value = t;
      u.uA.value = 0.6 + this.shield * 0.2;
    }
    // enemies
    for (const e of this.enemies) {
      const g = e.m.group;
      g.position.set(e.x, Math.sin(e.t * 2) * 0.1, e.z);
      const face = e.type === 'chaser' || e.type === 'mini' ? Math.atan2(e.vx, e.vz) : Math.atan2(this.px - e.x, this.pz - e.z);
      let dd = face - e.yaw;
      dd = Math.atan2(Math.sin(dd), Math.cos(dd));
      e.yaw += dd * Math.min(1, dt * 8);
      if (e.type !== 'splitter') g.rotation.y = e.yaw;
      for (const s of e.m.spin) s.rotation.y += dt * (e.type === 'boss' ? 0.8 : 2.5);
      if (e.type === 'splitter') e.m.spin[0].rotation.x += dt * 1.3;
      for (const m of e.m.flash) {
        const base = m.userData.e as THREE.Color;
        m.emissive.setRGB(base.r + e.flash * 2.5, base.g + e.flash * 2.5, base.b + e.flash * 2.5);
      }
      const c = 1 + e.charge * 2.5 + e.flash;
      e.m.core.color.copy(e.m.coreBase).multiplyScalar(c);
    }
    // pickups
    for (const p of this.picks) {
      p.g.position.set(p.x, 0, p.z);
      p.g.children[0].rotation.y += dt * 2.5;
      p.g.children[0].position.y = 1 + Math.sin(t * 4 + p.x) * 0.15;
      p.g.visible = p.life > 2.5 || Math.floor(t * 10) % 2 === 0;
    }
    // instanced bullets
    const dm = this.dummy;
    let n = 0;
    for (const s of this.shots) {
      dm.position.set(s.x, 1, s.z);
      dm.rotation.set(0, Math.atan2(s.vx, s.vz), 0);
      dm.scale.set(1, 1, 1);
      dm.updateMatrix();
      this.shotMesh.setMatrixAt(n++, dm.matrix);
    }
    this.shotMesh.count = n;
    this.shotMesh.instanceMatrix.needsUpdate = true;
    n = 0;
    const pulse = 1 + Math.sin(t * 14) * 0.12;
    for (const s of this.eshots) {
      dm.position.set(s.x, 1, s.z);
      dm.rotation.set(0, 0, 0);
      dm.scale.setScalar(pulse);
      dm.updateMatrix();
      this.eCore.setMatrixAt(n, dm.matrix);
      this.eHalo.setMatrixAt(n, dm.matrix);
      n++;
    }
    this.eCore.count = this.eHalo.count = n;
    this.eCore.instanceMatrix.needsUpdate = this.eHalo.instanceMatrix.needsUpdate = true;
  }

  private camera(dt: number, playing: boolean) {
    const cam = this.view.camera;
    const portrait = this.view.aspect < 1;
    if (!this.started) {
      // attract mode: slow orbit over the arena
      const a = performance.now() * 0.00008;
      cam.position.set(Math.cos(a) * 30, 20, Math.sin(a) * 30);
      cam.lookAt(0, 0, 0);
      return;
    }
    const lead = portrait ? 1.2 : 2.6;
    const tx = this.px + this.aim.x * lead + this.vel.x * 0.08;
    const tz = this.pz + this.aim.y * lead + this.vel.y * 0.08;
    const k = playing ? 1 - Math.exp(-dt * 6) : 0;
    this.camT.x += (tx - this.camT.x) * k;
    this.camT.z += (tz - this.camT.z) * k;
    const h = portrait ? 33 : 24;
    const back = portrait ? 12 : 14;
    const s = this.shake * this.shake * 0.9;
    cam.position.set(this.camT.x + rr(-s, s), h + rr(-s, s), this.camT.z + back + rr(-s, s));
    cam.lookAt(this.camT.x, 0, this.camT.z);
  }

  private hudUpdate() {
    if (!this.started) return;
    this.hud.score(this.score);
    this.hud.combo(this.mult, this.combo, Math.max(0, this.comboT / 2.6));
    this.hud.hp(Math.max(0, this.hp / MAX_HP), this.lives, this.shield);
    this.hud.dash(1 - this.dashCd / DASH_CD);
    this.hud.boss(this.boss ? Math.max(0, this.boss.hp / this.boss.max) : null);
    let b = '';
    if (this.rapidT > 0) b += `<span style="--c:#ffd23f">RAPID ${this.rapidT.toFixed(0)}</span>`;
    if (this.spreadT > 0) b += `<span style="--c:#ff4fc0">SPREAD ${this.spreadT.toFixed(0)}</span>`;
    this.hud.buffs(b);
  }
}

let _pg: THREE.BufferGeometry | null = null;
const portalGeo = () => (_pg ??= new THREE.PlaneGeometry(2.4, 2.4));
let _pt: THREE.Texture | null = null;
/** spawn telegraph: concentric runic ring */
function portalTex(): THREE.Texture {
  if (_pt) return _pt;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.translate(128, 128);
  g.strokeStyle = '#fff';
  g.lineWidth = 6;
  g.beginPath();
  g.arc(0, 0, 118, 0, Math.PI * 2);
  g.stroke();
  g.lineWidth = 3;
  g.setLineDash([18, 12]);
  g.beginPath();
  g.arc(0, 0, 96, 0, Math.PI * 2);
  g.stroke();
  g.setLineDash([]);
  for (let i = 0; i < 6; i++) {
    g.rotate(Math.PI / 3);
    g.beginPath();
    g.moveTo(0, -60);
    g.lineTo(12, -82);
    g.lineTo(-12, -82);
    g.closePath();
    g.fillStyle = '#fff';
    g.fill();
  }
  const gr = g.createRadialGradient(0, 0, 0, 0, 0, 70);
  gr.addColorStop(0, 'rgba(255,255,255,0.5)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.beginPath();
  g.arc(0, 0, 70, 0, Math.PI * 2);
  g.fill();
  _pt = new THREE.CanvasTexture(c);
  _pt.colorSpace = THREE.SRGBColorSpace;
  return _pt;
}
