import { Mech, type Frame, type Pose, P, NEUTRAL, lerpPose } from './mech';

export type Intent = { move: number; punch: boolean; kick: boolean; guard: boolean; dodge: boolean; special: boolean };
export const noIntent = (): Intent => ({ move: 0, punch: false, kick: false, guard: false, dodge: false, special: false });
export type MoveId = 'jab' | 'cross' | 'upper' | 'kick' | 'special';
export type State = 'idle' | 'walk' | 'attack' | 'guard' | 'blockstun' | 'hitstun' | 'dodge' | 'down' | 'getup' | 'ko' | 'win';

export const STAGE_X = 7.6;
const PUSH_W = 0.95;

const STANCE = P({ y: -0.08, lean: 0.12, lsh: 0.95, lel: 1.95, rsh: 0.7, rel: 2.15, lhip: 0.32, lkn: -0.45, rhip: -0.3, rkn: -0.35 });
const S = (p: Partial<Pose>) => ({ ...STANCE, ...p });

type MoveDef = {
  startup: number; active: number; total: number; dmg: number; reach: number; stun: number; push: number;
  knock: boolean; lunge: number; meter: number; keys: [number, Pose][];
};
export const MOVES: Record<MoveId, MoveDef> = {
  jab: {
    startup: 0.07, active: 0.07, total: 0.27, dmg: 5, reach: 1.3, stun: 0.34, push: 1.6, knock: false, lunge: 1.6, meter: 7,
    keys: [[0, STANCE], [0.07, S({ lsh: 1.62, lel: 0.06, lean: 0.3, twist: -0.4, lhip: 0.45 })], [0.15, S({ lsh: 1.6, lel: 0.1, lean: 0.28, twist: -0.38, lhip: 0.45 })], [0.27, STANCE]],
  },
  cross: {
    startup: 0.08, active: 0.07, total: 0.3, dmg: 6, reach: 1.4, stun: 0.36, push: 2.2, knock: false, lunge: 2.2, meter: 8,
    keys: [[0, STANCE], [0.08, S({ rsh: 1.62, rel: 0.05, lean: 0.36, twist: 0.6, lsh: 0.8, lel: 2.2, lhip: 0.55, rhip: -0.45 })], [0.16, S({ rsh: 1.6, rel: 0.08, lean: 0.34, twist: 0.58, lhip: 0.55, rhip: -0.45 })], [0.3, STANCE]],
  },
  upper: {
    startup: 0.12, active: 0.08, total: 0.46, dmg: 9, reach: 1.25, stun: 0.6, push: 3.5, knock: true, lunge: 1.4, meter: 10,
    keys: [[0, STANCE], [0.07, S({ y: -0.24, lean: 0.35, lsh: 0.2, lel: 2.4 })], [0.13, S({ y: 0.1, lean: -0.12, lsh: 2.75, lel: 0.45, twist: -0.3, lhip: 0.1, lkn: -0.1, rkn: -0.1 })], [0.22, S({ y: 0.12, lean: -0.15, lsh: 2.8, lel: 0.4, twist: -0.3, lhip: 0.1, lkn: -0.1 })], [0.46, STANCE]],
  },
  kick: {
    startup: 0.15, active: 0.09, total: 0.48, dmg: 9, reach: 1.95, stun: 0.42, push: 4, knock: false, lunge: 0.8, meter: 9,
    keys: [[0, STANCE], [0.09, S({ rhip: 1.15, rkn: -1.8, lean: -0.15, lhip: 0.05, lkn: -0.25 })], [0.15, S({ rhip: 1.6, rkn: -0.05, lean: -0.42, lhip: -0.05, lkn: -0.2, lsh: 0.5, rsh: 0.2 })], [0.25, S({ rhip: 1.55, rkn: -0.1, lean: -0.4, lhip: -0.05, lkn: -0.2, lsh: 0.5, rsh: 0.2 })], [0.48, STANCE]],
  },
  special: {
    startup: 0.42, active: 0.12, total: 0.9, dmg: 22, reach: 2.7, stun: 0.9, push: 7, knock: true, lunge: 5.5, meter: 0,
    keys: [[0, STANCE], [0.32, S({ y: -0.3, lean: 0.25, lsh: -0.75, lel: 1.5, rsh: -0.85, rel: 1.5, twist: 0.35, lhip: 0.6, lkn: -1.0, rhip: -0.6, rkn: -0.5 })], [0.44, S({ y: -0.05, lean: 0.48, lsh: 1.58, lel: 0, rsh: 1.5, rel: 0.05, twist: 0, lhip: 0.8, lkn: -0.5, rhip: -0.7, rkn: -0.2 })], [0.6, S({ y: -0.05, lean: 0.45, lsh: 1.55, lel: 0.05, rsh: 1.48, rel: 0.08, lhip: 0.8, lkn: -0.5, rhip: -0.7 })], [0.9, STANCE]],
  },
};

const GUARD = S({ y: -0.14, lean: 0.06, head: 0.2, lsh: 1.35, lel: 2.45, rsh: 1.15, rel: 2.5, lkn: -0.6, rkn: -0.5 });
const HIT = S({ y: -0.04, lean: -0.5, head: -0.45, lsh: 0.25, lel: 0.8, rsh: -0.3, rel: 0.6, lhip: 0.2, rhip: -0.1 });
const DODGE = S({ y: -0.2, lean: -0.42, head: -0.1, lsh: 1.2, lel: 2.3, rsh: 1.0, rel: 2.4, lhip: 0.5, lkn: -0.9, rhip: -0.7, rkn: -0.4 });
const DOWN = P({ fall: 1, lsh: 2.6, lel: 0.3, rsh: 2.9, rel: 0.4, lhip: 0.3, lkn: -0.6, rhip: 0.1, rkn: -0.3, head: 0.2 });
const WIN = P({ y: 0, lean: -0.08, lsh: 2.9, lel: 0.3, rsh: 0.2, rel: 0.4, lhip: 0.15, rhip: -0.15, head: -0.15 });

function sampleKeys(keys: [number, Pose][], t: number, out: Pose): Pose {
  if (t <= keys[0][0]) return Object.assign(out, keys[0][1]);
  for (let i = 1; i < keys.length; i++) {
    if (t <= keys[i][0]) {
      const [t0, a] = keys[i - 1];
      const [t1, b] = keys[i];
      let k = (t - t0) / (t1 - t0);
      k = k * k * (3 - 2 * k);
      return lerpPose(out, a, b, k);
    }
  }
  return Object.assign(out, keys[keys.length - 1][1]);
}

/** One fighter: state machine, move frames, hit/hurt reactions and procedural animation. */
export class Fighter {
  readonly mech: Mech;
  x = 0;
  vx = 0;
  facing = 1;
  hp: number;
  maxHp: number;
  meter = 0;
  state: State = 'idle';
  t = 0;
  stun = 0;
  move: MoveId | null = null;
  moveHit = false;
  chain = 0;
  private buffer: 'p' | 'k' | null = null;
  private pose: Pose = { ...NEUTRAL };
  private target: Pose = { ...NEUTRAL };
  private walkPh = 0;
  private yaw = 0;
  flash = 0;
  roundWins = 0;
  /** set true for one frame when a move enters its active window (VFX/audio hook) */
  justActive = false;
  justStarted: MoveId | null = null;

  constructor(readonly frame: Frame, hpScale = 1) {
    this.mech = new Mech(frame);
    this.maxHp = this.hp = Math.round(frame.hp * hpScale);
  }

  reset(x: number, facing: number) {
    this.x = x;
    this.vx = 0;
    this.facing = facing;
    this.yaw = this.yawFor(facing);
    this.state = 'idle';
    this.t = 0;
    this.move = null;
    this.buffer = null;
    this.flash = 0;
    Object.assign(this.pose, STANCE);
  }

  get invuln() {
    return (this.state === 'dodge' && this.t > 0.03 && this.t < 0.26) || this.state === 'down' || this.state === 'getup' || this.state === 'ko';
  }
  get busy() {
    return this.state !== 'idle' && this.state !== 'walk' && this.state !== 'guard';
  }
  get def() {
    return this.move ? MOVES[this.move] : null;
  }
  /** attacking and past the active window without connecting */
  get whiffed() {
    const d = this.def;
    return this.state === 'attack' && !!d && !this.moveHit && this.t > d.startup + d.active;
  }
  get blocking() {
    return this.state === 'guard' || this.state === 'blockstun';
  }

  private yawFor(f: number) {
    return f > 0 ? -0.38 : Math.PI + 0.38;
  }

  private start(m: MoveId) {
    this.state = 'attack';
    this.move = m;
    this.t = 0;
    this.moveHit = false;
    this.buffer = null;
    this.justStarted = m;
    if (m === 'special') this.meter = 0;
  }

  update(dt: number, it: Intent, opp: Fighter) {
    this.t += dt;
    this.flash = Math.max(0, this.flash - dt * 6);
    this.justActive = false;
    this.justStarted = null;
    const free = this.state === 'idle' || this.state === 'walk' || this.state === 'guard';
    if (free) this.facing = opp.x >= this.x ? 1 : -1;
    const spd = this.frame.speed;
    switch (this.state) {
      case 'idle':
      case 'walk':
      case 'guard':
        if (it.special && this.meter >= 100) this.start('special');
        else if (it.punch) {
          this.chain = 0;
          this.start('jab');
        } else if (it.kick) {
          this.chain = 0;
          this.start('kick');
        } else if (it.dodge) {
          this.state = 'dodge';
          this.t = 0;
        } else if (it.guard) {
          this.state = 'guard';
          this.vx = 0;
        } else {
          const fwd = it.move * this.facing > 0;
          this.vx = it.move * (fwd ? 3.7 : 3.1) * spd;
          this.state = Math.abs(it.move) > 0.15 ? 'walk' : 'idle';
        }
        break;
      case 'attack': {
        const d = this.def!;
        if (it.punch) this.buffer = 'p';
        if (it.kick) this.buffer = 'k';
        const prev = this.t - dt;
        if (prev < d.startup && this.t >= d.startup) this.justActive = true;
        this.vx = this.t < d.startup + d.active ? this.facing * d.lunge * (this.t < d.startup ? 1 : 0.4) : 0;
        // chain cancel: only after the hit connects, during recovery
        if (this.moveHit && this.t >= d.startup + d.active * 0.5 && this.buffer && this.chain < 2 && this.move !== 'special') {
          const b = this.buffer;
          this.chain++;
          if (b === 'k') this.start('kick');
          else this.start(this.chain === 1 ? 'cross' : 'upper');
        } else if (this.t >= d.total) {
          this.state = 'idle';
          this.move = null;
          this.t = 0;
        }
        break;
      }
      case 'dodge':
        this.vx = -this.facing * 10 * Math.max(0, 1 - this.t / 0.32);
        if (this.t > 0.38) this.state = 'idle';
        break;
      case 'blockstun':
      case 'hitstun':
        this.vx *= Math.exp(-dt * 6);
        if (this.t >= this.stun) {
          this.state = 'idle';
          this.t = 0;
        }
        break;
      case 'down':
        this.vx *= Math.exp(-dt * 5);
        if (this.t > 1.0) {
          this.state = 'getup';
          this.t = 0;
        }
        break;
      case 'getup':
        this.vx = 0;
        if (this.t > 0.45) {
          this.state = 'idle';
          this.t = 0;
        }
        break;
      case 'ko':
      case 'win':
        this.vx *= Math.exp(-dt * 4);
        break;
    }
    this.x += this.vx * dt;
  }

  /** returns the active hit point if this frame can deal damage */
  hitCheck(): MoveDef | null {
    const d = this.def;
    if (this.state !== 'attack' || !d || this.moveHit) return null;
    if (this.t < d.startup || this.t > d.startup + d.active) return null;
    return d;
  }

  takeHit(dmg: number, d: MoveDef, dir: number) {
    this.hp = Math.max(0, this.hp - dmg);
    this.flash = 1;
    this.vx = dir * d.push;
    this.move = null;
    this.t = 0;
    if (this.hp <= 0) {
      this.state = 'ko';
      this.vx = dir * (d.push + 3);
    } else if (d.knock) {
      this.state = 'down';
      this.vx = dir * d.push;
    } else {
      this.state = 'hitstun';
      this.stun = d.stun;
    }
  }

  takeBlock(dmg: number, d: MoveDef, dir: number) {
    this.hp = Math.max(1, this.hp - dmg);
    this.state = 'blockstun';
    this.stun = 0.16 + (d.knock ? 0.14 : 0) + (d === MOVES.kick ? 0.06 : 0);
    this.t = 0;
    this.vx = dir * d.push * 0.8;
    this.flash = 0.35;
  }

  /** keep inside the stage and out of the opponent (pushbox); never leaves bounds, never overlaps */
  static separate(a: Fighter, b: Fighter) {
    a.x = Math.max(-STAGE_X, Math.min(STAGE_X, a.x));
    b.x = Math.max(-STAGE_X, Math.min(STAGE_X, b.x));
    const d = b.x - a.x;
    const ov = PUSH_W - Math.abs(d);
    if (ov > 0) {
      const s = d >= 0 ? 1 : -1;
      let ax = a.x - (s * ov) / 2;
      let bx = b.x + (s * ov) / 2;
      // if one is pinned on a wall the other takes the whole push
      if (Math.abs(ax) > STAGE_X) {
        ax = Math.sign(ax) * STAGE_X;
        bx = ax + s * PUSH_W;
      }
      if (Math.abs(bx) > STAGE_X) {
        bx = Math.sign(bx) * STAGE_X;
        ax = bx - s * PUSH_W;
      }
      a.x = ax;
      b.x = bx;
    }
  }

  animate(dt: number, time: number) {
    const tg = this.target;
    const bob = Math.sin(time * 4.2 + this.x) * 0.025;
    switch (this.state) {
      case 'idle':
        Object.assign(tg, STANCE);
        tg.y += bob;
        tg.lsh += bob * 1.5;
        tg.rsh -= bob * 1.5;
        break;
      case 'walk': {
        this.walkPh += dt * 9 * Math.sign(this.vx * this.facing || 1);
        const s = Math.sin(this.walkPh);
        Object.assign(tg, STANCE);
        tg.lhip = 0.32 + s * 0.4;
        tg.rhip = -0.3 - s * 0.4;
        tg.lkn = -0.45 - Math.max(0, Math.cos(this.walkPh)) * 0.55;
        tg.rkn = -0.35 - Math.max(0, -Math.cos(this.walkPh)) * 0.55;
        tg.y += Math.abs(s) * 0.04;
        break;
      }
      case 'attack':
        sampleKeys(this.def!.keys, this.t, tg);
        break;
      case 'guard':
      case 'blockstun':
        Object.assign(tg, GUARD);
        if (this.state === 'blockstun') tg.lean -= 0.12;
        break;
      case 'hitstun':
        Object.assign(tg, HIT);
        break;
      case 'dodge':
        Object.assign(tg, DODGE);
        break;
      case 'down':
      case 'ko':
        Object.assign(tg, DOWN);
        break;
      case 'getup':
        lerpPose(tg, DOWN, STANCE, Math.min(1, this.t / 0.45));
        break;
      case 'win':
        Object.assign(tg, WIN);
        tg.y += Math.abs(Math.sin(time * 3)) * 0.05;
        break;
    }
    // attacks snap (fast blend) so active frames read; everything else eases
    const rate = this.state === 'attack' ? 40 : this.state === 'hitstun' ? 30 : 14;
    lerpPose(this.pose, this.pose, tg, 1 - Math.exp(-dt * rate));
    this.mech.apply(this.pose);
    const ty = this.yawFor(this.facing);
    let dy = ty - this.yaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    this.yaw += dy * Math.min(1, dt * 12);
    this.mech.root.rotation.y = this.yaw;
    this.mech.root.position.x = this.x;
    this.mech.setFlash(this.flash);
    const charge = this.state === 'attack' && this.move === 'special' ? 1 + Math.min(1, this.t / 0.42) * 4 : 1;
    this.mech.setGlow((this.meter >= 100 ? 3 + Math.sin(time * 10) * 1 : 2.2) * charge);
  }
}
