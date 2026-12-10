import { Mech, type Frame, type Pose, P, NEUTRAL, lerpPose } from './mech';

export type Intent = {
  move: number; punch: boolean; kick: boolean; guard: boolean; dodge: boolean; special: boolean;
  tackle: boolean; rise: boolean; tornado: boolean; shot: boolean;
};
export const noIntent = (): Intent => ({ move: 0, punch: false, kick: false, guard: false, dodge: false, special: false, tackle: false, rise: false, tornado: false, shot: false });
export type MoveId = 'jab' | 'cross' | 'upper' | 'kick' | 'special' | 'tackle' | 'rise' | 'tornado' | 'shot';
export type State = 'idle' | 'walk' | 'attack' | 'guard' | 'blockstun' | 'hitstun' | 'dodge' | 'down' | 'getup' | 'ko' | 'win';
export type Limb = 'fistL' | 'fistR' | 'footR' | 'core';

export const STAGE_X = 7.6;
const PUSH_W = 0.95;
const TAU = Math.PI * 2;

const STANCE = P({ y: -0.02, lean: 0.1, lsh: 0.75, lel: 1.7, rsh: 0.5, rel: 1.9, lhip: 0.3, lkn: -0.25, rhip: -0.25, rkn: -0.15 });
const S = (p: Partial<Pose>) => ({ ...STANCE, ...p });

/** ease per key segment: io = smoothstep, o = fast-out strike, l = linear (spins) */
type Key = [number, Pose, ('io' | 'o' | 'l')?];

export type MoveDef = {
  name: string;
  win: [number, number][]; // hit windows
  startup: number; // first active time (or projectile release)
  active: number; // first active → last active
  total: number;
  dmg: number; reach: number; stun: number; push: number; knock: boolean;
  dash: [number, number, number][]; // [t0, t1, forward speed]
  meter: number; power: number; limb: Limb;
  invuln?: [number, number];
  fire?: number; // projectile release time
  special?: boolean; // cancellable-into from a connecting normal
  keys: Key[];
};

const norm = (s: number, a: number, l: number): [number, number, number][] => [[0, s, l], [s, s + a, l * 0.4]];
function def(d: Omit<MoveDef, 'startup' | 'active'>): MoveDef {
  const start = d.win.length ? d.win[0][0] : d.fire ?? 0;
  const end = d.win.length ? d.win[d.win.length - 1][1] : start + 0.05;
  return { ...d, startup: start, active: end - start };
}

export const MOVES: Record<MoveId, MoveDef> = {
  jab: def({
    name: '잽', win: [[0.07, 0.14]], total: 0.27, dmg: 5, reach: 1.3, stun: 0.34, push: 1.6, knock: false, dash: norm(0.07, 0.07, 1.6), meter: 7, power: 0.45, limb: 'fistL',
    keys: [[0, STANCE], [0.035, S({ lsh: 0.5, lel: 2.1, twist: 0.2, sq: -0.05 })], [0.08, S({ lsh: 1.62, lel: 0.05, lean: 0.3, twist: -0.45, lhip: 0.45, sq: 0.06 }), 'o'], [0.15, S({ lsh: 1.58, lel: 0.12, lean: 0.27, twist: -0.4, lhip: 0.45 })], [0.27, STANCE]],
  }),
  cross: def({
    name: '스트레이트', win: [[0.09, 0.16]], total: 0.32, dmg: 6, reach: 1.4, stun: 0.36, push: 2.2, knock: false, dash: norm(0.09, 0.07, 2.2), meter: 8, power: 0.45, limb: 'fistR',
    keys: [[0, STANCE], [0.05, S({ rsh: 0.25, rel: 2.3, twist: 0.4, lean: 0, sq: -0.06 })], [0.1, S({ rsh: 1.62, rel: 0.05, lean: 0.38, twist: 0.7, lsh: 0.6, lel: 2.1, lhip: 0.55, rhip: -0.45, sq: 0.07 }), 'o'], [0.19, S({ rsh: 1.58, rel: 0.1, lean: 0.34, twist: 0.62, lhip: 0.55, rhip: -0.45 })], [0.32, STANCE]],
  }),
  upper: def({
    name: '어퍼컷', win: [[0.12, 0.2]], total: 0.46, dmg: 9, reach: 1.25, stun: 0.6, push: 3.5, knock: true, dash: norm(0.12, 0.08, 1.4), meter: 10, power: 0.9, limb: 'fistL',
    keys: [[0, STANCE], [0.08, S({ y: -0.12, lean: 0.35, lsh: 0.15, lel: 2.4, sq: -0.14 })], [0.14, S({ y: 0.1, lean: -0.15, lsh: 2.8, lel: 0.35, twist: -0.3, lkn: -0.05, rkn: -0.05, sq: 0.14 }), 'o'], [0.24, S({ y: 0.1, lean: -0.15, lsh: 2.8, lel: 0.35, twist: -0.3, sq: 0.08 })], [0.46, STANCE]],
  }),
  kick: def({
    name: '킥', win: [[0.14, 0.23]], total: 0.48, dmg: 9, reach: 1.95, stun: 0.42, push: 4, knock: false, dash: norm(0.14, 0.09, 0.9), meter: 9, power: 0.75, limb: 'footR',
    keys: [[0, STANCE], [0.09, S({ rhip: 1.0, rkn: -1.8, lean: -0.1, lkn: -0.35, sq: -0.06 })], [0.15, S({ rhip: 1.6, rkn: -0.05, lean: -0.42, lsh: 0.4, rsh: 0.1, lhip: -0.05, sq: 0.05 }), 'o'], [0.26, S({ rhip: 1.55, rkn: -0.1, lean: -0.4, lsh: 0.4, rsh: 0.1, lhip: -0.05 })], [0.48, STANCE]],
  }),
  tackle: def({
    name: '로켓 태클', special: true, win: [[0.16, 0.4]], total: 0.78, dmg: 10, reach: 1.15, stun: 0.5, push: 5.5, knock: false, dash: [[0.14, 0.42, 11]], meter: 10, power: 0.95, limb: 'core',
    keys: [
      [0, STANCE],
      [0.13, S({ y: -0.1, lean: -0.15, lsh: -0.5, lel: 0.7, rsh: -0.6, rel: 0.7, lkn: -0.7, rkn: -0.55, sq: -0.17 })],
      [0.2, P({ y: 0.04, lean: 0.85, head: 0.3, lsh: 1.1, lel: 0.5, rsh: -0.9, rel: 0.4, lhip: 0.7, lkn: -0.4, rhip: -0.8, rkn: -0.9, sq: 0.14 }), 'o'],
      [0.42, P({ y: 0.04, lean: 0.8, head: 0.3, lsh: 1.15, lel: 0.5, rsh: -0.95, rel: 0.4, lhip: 0.7, lkn: -0.4, rhip: -0.8, rkn: -0.9, sq: 0.1 })],
      [0.52, S({ y: -0.08, lean: -0.2, sq: -0.14 })],
      [0.78, STANCE],
    ],
  }),
  rise: def({
    name: '블룸 어퍼', special: true, win: [[0.06, 0.22]], invuln: [0, 0.2], total: 0.88, dmg: 12, reach: 1.3, stun: 0.6, push: 3, knock: true, dash: [[0.04, 0.22, 2.6]], meter: 12, power: 1.1, limb: 'fistL',
    keys: [
      [0, STANCE],
      [0.045, S({ y: -0.16, lean: 0.35, lsh: 0.1, lel: 2.3, sq: -0.2 })],
      [0.13, P({ y: 0.7, lean: -0.12, twist: -0.4, lsh: 3.0, lel: 0.1, rsh: 0.4, rel: 1.4, lhip: 0.7, lkn: -1.3, rhip: -0.2, rkn: -0.7, sq: 0.22 }), 'o'],
      [0.32, P({ y: 0.85, lean: -0.15, twist: -0.35, lsh: 2.95, lel: 0.15, rsh: 0.5, rel: 1.4, lhip: 0.8, lkn: -1.4, rhip: 0.1, rkn: -1.0, sq: 0.08 })],
      [0.56, S({ y: 0.12, lsh: 1.8, lel: 0.6, sq: 0.06 })],
      [0.64, S({ y: -0.13, sq: -0.2, lkn: -0.7, rkn: -0.6 }), 'o'],
      [0.88, STANCE],
    ],
  }),
  tornado: def({
    name: '회오리 킥', special: true, win: [[0.18, 0.24], [0.3, 0.36], [0.42, 0.5]], total: 0.86, dmg: 5, reach: 1.6, stun: 0.42, push: 3.2, knock: true, dash: [[0.12, 0.54, 2.8]], meter: 4, power: 0.62, limb: 'footR',
    keys: [
      [0, STANCE],
      [0.12, S({ y: -0.08, twist: 0.6, lsh: -0.3, rsh: -0.3, sq: -0.12, spin: -0.5 })],
      [0.18, P({ y: 0.28, lean: -0.12, lsh: 1.5, lel: 0.2, rsh: 1.5, rel: 0.2, rhip: 1.55, rkn: -0.1, lhip: -0.2, lkn: -0.7, sq: 0.08, spin: 0.5 }), 'l'],
      [0.54, P({ y: 0.28, lean: -0.12, lsh: 1.5, lel: 0.2, rsh: 1.5, rel: 0.2, rhip: 1.55, rkn: -0.1, lhip: -0.2, lkn: -0.7, sq: 0.08, spin: 3 * TAU }), 'l'],
      [0.64, S({ y: -0.1, sq: -0.16, spin: 3 * TAU }), 'o'],
      [0.86, S({ spin: 3 * TAU })],
    ],
  }),
  shot: def({
    name: '에너지 볼', special: true, win: [], fire: 0.34, total: 0.7, dmg: 8, reach: 0, stun: 0.45, push: 2.5, knock: false, dash: [], meter: 8, power: 0.7, limb: 'fistL',
    keys: [
      [0, STANCE],
      [0.28, S({ y: -0.07, lean: -0.15, twist: 0.55, lsh: 0.0, lel: 2.0, rsh: 0.05, rel: 2.0, sq: -0.1 })],
      [0.36, P({ lean: 0.32, twist: -0.2, lsh: 1.6, lel: 0.05, rsh: 1.55, rel: 0.1, lhip: 0.5, lkn: -0.4, rhip: -0.5, rkn: -0.1, sq: 0.1 }), 'o'],
      [0.5, P({ lean: 0.28, twist: -0.15, lsh: 1.55, lel: 0.1, rsh: 1.5, rel: 0.15, lhip: 0.5, lkn: -0.4, rhip: -0.5, rkn: -0.1 })],
      [0.7, STANCE],
    ],
  }),
  special: def({
    name: '블룸 버스트', win: [[0.42, 0.54]], total: 0.9, dmg: 22, reach: 2.7, stun: 0.9, push: 7, knock: true, dash: [[0, 0.42, 5.5], [0.42, 0.54, 2.2]], meter: 0, power: 1.5, limb: 'core',
    keys: [
      [0, STANCE],
      [0.32, S({ y: -0.2, lean: 0.25, lsh: -0.75, lel: 1.5, rsh: -0.85, rel: 1.5, twist: 0.35, lhip: 0.6, lkn: -1.0, rhip: -0.6, rkn: -0.5, sq: -0.2 })],
      [0.44, S({ y: 0.02, lean: 0.5, lsh: 1.58, lel: 0, rsh: 1.5, rel: 0.05, twist: 0, lhip: 0.8, lkn: -0.5, rhip: -0.7, rkn: -0.2, sq: 0.16 }), 'o'],
      [0.6, S({ y: -0.02, lean: 0.45, lsh: 1.55, lel: 0.05, rsh: 1.48, rel: 0.08, lhip: 0.8, lkn: -0.5, rhip: -0.7, sq: 0.04 })],
      [0.9, STANCE],
    ],
  }),
};

const GUARD = S({ y: -0.06, lean: 0.04, head: 0.22, lsh: 1.95, lel: 2.5, rsh: 1.75, rel: 2.55, lkn: -0.45, rkn: -0.35, sq: -0.05 });
const HIT = S({ y: -0.02, lean: -0.55, head: -0.5, lsh: 0.1, lel: 0.6, rsh: -0.4, rel: 0.5, lhip: 0.25, rhip: -0.1, sq: -0.1 });
const DODGE = S({ y: 0, lean: -0.38, head: -0.1, lsh: 1.4, lel: 2.4, rsh: 1.2, rel: 2.4, lhip: 0.9, lkn: -1.3, rhip: 0.5, rkn: -1.2, sq: 0.06 });
const DOWN = P({ fall: 1, lsh: 2.7, lel: 0.3, rsh: 2.9, rel: 0.4, lhip: 0.5, lkn: -0.5, rhip: 0.2, rkn: -0.3, head: 0.25, sq: -0.04 });
const WIN = P({ lsh: 2.7, lel: 0.3, rsh: 2.7, rel: 0.3, lhip: 0.15, rhip: -0.15, head: -0.15 });
const GETUP: Key[] = [
  [0, DOWN],
  [0.2, P({ fall: 0.45, y: -0.2, lsh: 0.3, lel: 0.6, rsh: 0.4, rel: 0.6, lhip: 1.3, lkn: -1.6, rhip: 1.2, rkn: -1.5, sq: -0.05 })],
  [0.34, S({ y: -0.16, sq: -0.2, lkn: -0.8, rkn: -0.7 })],
  [0.44, S({ y: 0.12, sq: 0.12 }), 'o'],
  [0.5, STANCE],
];

function sampleKeys(keys: Key[], t: number, out: Pose): Pose {
  if (t <= keys[0][0]) return Object.assign(out, keys[0][1]);
  for (let i = 1; i < keys.length; i++) {
    if (t <= keys[i][0]) {
      const [t0, a] = keys[i - 1];
      const [t1, b, e = 'io'] = keys[i];
      let k = (t - t0) / (t1 - t0);
      k = e === 'l' ? k : e === 'o' ? 1 - (1 - k) * (1 - k) * (1 - k) : k * k * (3 - 2 * k);
      return lerpPose(out, a, b, k);
    }
  }
  return Object.assign(out, keys[keys.length - 1][1]);
}

/** One fighter: state machine, move frames, hit/hurt reactions and procedural eased animation. */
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
  /** the move hit clean (not blocked): only then may it chain / cancel */
  confirmed = false;
  hitMask = 0;
  curWin = -1;
  chain = 0;
  /** set by the match when this fighter's projectile is in flight */
  projAlive = false;
  private buffer: 'p' | 'k' | MoveId | null = null;
  private pose: Pose = { ...NEUTRAL };
  private target: Pose = { ...NEUTRAL };
  private walkPh = 0;
  private yaw = 0;
  flash = 0;
  roundWins = 0;
  /** set true for one frame when a move enters an active window / fires (VFX/audio hook) */
  justActive = false;
  justStarted: MoveId | null = null;
  /** set for one frame when a projectile should spawn */
  justFired = false;

  /** this fighter's move table: MOVES with the frame's kit tweaks applied */
  readonly moves: Record<MoveId, MoveDef>;

  constructor(readonly frame: Frame, hpScale = 1) {
    this.mech = new Mech(frame);
    const kit = frame.kit ?? {};
    const moves = {} as Record<MoveId, MoveDef>;
    for (const id of Object.keys(MOVES) as MoveId[]) {
      const m = { ...MOVES[id], ...kit.moves?.[id] };
      if (kit.reach && !m.special && id !== 'special') m.reach *= kit.reach;
      moves[id] = kit.moves?.[id]?.win ? def(m) : m; // re-derive startup/active from new windows
    }
    this.moves = moves;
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
    this.projAlive = false;
    Object.assign(this.pose, STANCE);
  }

  get invuln() {
    const d = this.def;
    if (this.state === 'attack' && d?.invuln && this.t >= d.invuln[0] && this.t < d.invuln[1]) return true;
    return (this.state === 'dodge' && this.t > 0.03 && this.t < 0.26) || this.state === 'down' || this.state === 'getup' || this.state === 'ko';
  }
  get busy() {
    return this.state !== 'idle' && this.state !== 'walk' && this.state !== 'guard';
  }
  get def() {
    return this.move ? this.moves[this.move] : null;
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
    return f > 0 ? -0.5 : Math.PI + 0.5;
  }

  private canStart(m: MoveId) {
    if (m === 'special') return this.meter >= 100;
    if (m === 'shot') return !this.projAlive;
    return true;
  }

  private start(m: MoveId) {
    this.state = 'attack';
    this.move = m;
    this.t = 0;
    this.moveHit = false;
    this.confirmed = false;
    this.hitMask = 0;
    this.buffer = null;
    this.justStarted = m;
    if (m === 'special') this.meter = 0;
  }

  /** the special requested this frame, in priority order */
  private wanted(it: Intent): MoveId | null {
    if (it.special && this.meter >= 100) return 'special';
    if (it.rise) return 'rise';
    if (it.tackle) return 'tackle';
    if (it.tornado) return 'tornado';
    if (it.shot && !this.projAlive) return 'shot';
    return null;
  }

  update(dt: number, it: Intent, opp: Fighter) {
    this.t += dt;
    this.flash = Math.max(0, this.flash - dt * 6);
    this.justActive = false;
    this.justStarted = null;
    this.justFired = false;
    const free = this.state === 'idle' || this.state === 'walk' || this.state === 'guard';
    if (free) this.facing = opp.x >= this.x ? 1 : -1;
    const spd = this.frame.speed;
    switch (this.state) {
      case 'idle':
      case 'walk':
      case 'guard': {
        const sp = this.wanted(it);
        if (sp) this.start(sp);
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
      }
      case 'attack': {
        const d = this.def!;
        const sp = this.wanted(it);
        if (sp) this.buffer = sp;
        else if (it.punch) this.buffer = 'p';
        else if (it.kick) this.buffer = 'k';
        const prev = this.t - dt;
        for (const [a] of d.win) if (prev < a && this.t >= a) this.justActive = true;
        if (d.fire !== undefined && prev < d.fire && this.t >= d.fire) {
          this.justActive = true;
          this.justFired = true;
        }
        let v = 0;
        for (const [a, b, s] of d.dash) if (this.t >= a && this.t < b) v = s;
        this.vx = this.facing * v * (d.special ? 1 : spd);
        const normal = !d.special && this.move !== 'special';
        const b = this.buffer;
        // cancels: only after a hit connects, from the active window onward
        if (normal && this.confirmed && this.t >= d.startup + d.active * 0.5 && b) {
          if (b !== 'p' && b !== 'k') {
            if (this.canStart(b)) this.start(b);
          } else if (this.chain < 2) {
            this.chain++;
            if (b === 'k') this.start('kick');
            else this.start(this.chain === 1 ? 'cross' : 'upper');
          }
        }
        if (this.state === 'attack' && this.move && this.t >= this.moves[this.move].total && this.justStarted === null) {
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
        if (this.t > 0.5) {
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

  /** returns the move if this frame can deal damage (sets curWin to the live window) */
  hitCheck(): MoveDef | null {
    const d = this.def;
    if (this.state !== 'attack' || !d) return null;
    for (let i = 0; i < d.win.length; i++) {
      const [a, b] = d.win[i];
      if (this.t >= a && this.t <= b && !(this.hitMask & (1 << i))) {
        this.curWin = i;
        return d;
      }
    }
    return null;
  }

  /** knock: force a knockdown (last hit of a multi-hit, launchers) */
  takeHit(dmg: number, d: MoveDef, dir: number, knock = d.knock, push = d.push) {
    this.hp = Math.max(0, this.hp - dmg);
    this.flash = 1;
    this.vx = dir * push;
    this.move = null;
    this.t = 0;
    // instant squash so the reaction reads before the eased pose catches up
    this.pose.sq = -0.22 - d.power * 0.1;
    this.pose.lean -= 0.3;
    this.mech.jolt(1 + d.power);
    if (this.hp <= 0) {
      this.state = 'ko';
      this.vx = dir * (push + 3);
    } else if (knock) {
      this.state = 'down';
    } else {
      this.state = 'hitstun';
      this.stun = d.stun;
    }
  }

  takeBlock(dmg: number, d: MoveDef, dir: number) {
    this.hp = Math.max(1, this.hp - dmg);
    this.state = 'blockstun';
    this.stun = 0.16 + (d.knock ? 0.14 : 0) + (d.power > 0.7 ? 0.06 : 0);
    this.t = 0;
    this.vx = dir * d.push * 0.8;
    this.flash = 0.35;
    this.pose.sq = -0.12;
    this.mech.jolt(0.5);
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
    const m = this.mech;
    switch (this.state) {
      case 'idle': {
        // breathing: slow bob + squash, arms bounce slightly behind
        const br = Math.sin(time * 3.4 + this.x);
        Object.assign(tg, STANCE);
        tg.y += br * 0.025;
        tg.sq = br * 0.035;
        tg.lsh += Math.sin(time * 3.4 + this.x - 0.6) * 0.06;
        tg.rsh -= Math.sin(time * 3.4 + this.x - 0.6) * 0.06;
        tg.head = Math.sin(time * 1.3 + this.x) * 0.06;
        break;
      }
      case 'walk': {
        // chibi waddle: bounce twice per cycle, squash at foot contact, side roll, counter-swinging arms
        const dir = Math.sign(this.vx * this.facing || 1);
        this.walkPh += dt * 11 * dir;
        const s = Math.sin(this.walkPh);
        const c = Math.cos(this.walkPh);
        Object.assign(tg, STANCE);
        tg.lhip = 0.3 + s * 0.55;
        tg.rhip = -0.25 - s * 0.55;
        tg.lkn = -0.25 - Math.max(0, c) * 0.8;
        tg.rkn = -0.15 - Math.max(0, -c) * 0.8;
        tg.y += Math.abs(c) * 0.07 - 0.02;
        tg.sq = -Math.cos(this.walkPh * 2) * 0.05;
        tg.roll = s * 0.09;
        tg.lsh += -s * 0.3;
        tg.rsh += s * 0.3;
        tg.lean += dir * 0.06;
        break;
      }
      case 'attack':
        sampleKeys(this.def!.keys, this.t, tg);
        break;
      case 'guard':
      case 'blockstun':
        Object.assign(tg, GUARD);
        if (this.state === 'blockstun') {
          tg.lean -= 0.18;
          tg.sq -= 0.08;
        }
        break;
      case 'hitstun':
        Object.assign(tg, HIT);
        tg.lean += Math.min(1, this.t / Math.max(0.1, this.stun)) * 0.4; // recover forward
        break;
      case 'dodge': {
        Object.assign(tg, DODGE);
        const k = Math.min(1, this.t / 0.38);
        tg.y = Math.sin(k * Math.PI) * 0.38;
        tg.sq = k < 0.15 ? 0.12 : k > 0.85 ? -0.15 : 0;
        break;
      }
      case 'down':
      case 'ko':
        Object.assign(tg, DOWN);
        // little bounce on landing
        tg.y = Math.abs(Math.sin(this.t * 11)) * 0.2 * Math.max(0, 1 - this.t / 0.5);
        if (this.state === 'ko' && this.t > 1) tg.head = 0.25 + Math.sin(time * 2) * 0.1;
        break;
      case 'getup':
        sampleKeys(GETUP, this.t, tg);
        break;
      case 'win': {
        // victory dance: hop, wave both arms, sway, twirl every other second
        const ph = time * 6;
        Object.assign(tg, WIN);
        tg.y = Math.abs(Math.sin(ph)) * 0.22;
        tg.sq = Math.abs(Math.sin(ph)) < 0.25 ? -0.12 : 0.06;
        tg.lsh = 2.6 + Math.sin(ph) * 0.4;
        tg.rsh = 2.6 - Math.sin(ph) * 0.4;
        tg.lel = 0.4 + Math.sin(ph * 2) * 0.3;
        tg.rel = 0.4 - Math.sin(ph * 2) * 0.3;
        tg.roll = Math.sin(time * 3) * 0.12;
        tg.head = Math.sin(time * 3) * 0.15;
        const tw = (time % 3) / 3;
        tg.spin = tw > 0.75 ? ((tw - 0.75) / 0.25) * TAU : 0;
        break;
      }
    }
    // framerate-independent blend toward the target pose: no popping between states
    const rate = this.state === 'attack' ? 26 : this.state === 'hitstun' ? 22 : this.state === 'getup' ? 20 : 12;
    if (this.state === 'attack' || this.state === 'win') {
      lerpPose(this.pose, this.pose, tg, 1 - Math.exp(-dt * rate));
      this.pose.spin = tg.spin; // spins are authored continuous; blending would unwind them
    } else {
      this.pose.spin = Math.atan2(Math.sin(this.pose.spin), Math.cos(this.pose.spin));
      lerpPose(this.pose, this.pose, tg, 1 - Math.exp(-dt * rate));
    }
    m.apply(this.pose);
    const ty = this.yawFor(this.facing);
    let dy = ty - this.yaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    this.yaw += dy * Math.min(1, dt * 12);
    m.root.rotation.y = this.yaw;
    m.root.position.x = this.x;
    m.setFlash(this.flash);
    const charge = this.state === 'attack' && (this.move === 'special' || this.move === 'shot') ? 1 + Math.min(1, this.t / 0.4) * 3 : 1;
    m.setGlow((this.meter >= 100 ? 3 + Math.sin(time * 10) * 1 : 2.2) * charge);
    m.setFace(
      this.state === 'attack' ? 'fierce'
      : this.state === 'guard' || this.state === 'blockstun' ? 'guard'
      : this.state === 'hitstun' || this.state === 'down' || this.state === 'getup' ? 'hit'
      : this.state === 'ko' ? 'ko'
      : this.state === 'win' ? 'win'
      : 'idle',
    );
    m.setDizzy(this.state === 'ko' || (this.state === 'down' && this.t > 0.4));
    m.tick(dt, this.vx);
  }
}
