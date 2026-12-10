import { type Fighter, type Intent, MOVES, noIntent } from './fighter';
import { rand } from './fx';

/**
 * Opponent brain. Difficulty scales per ladder level: reaction delay, block/dodge odds,
 * whiff-punish odds, aggression, combo follow-through and special-move usage.
 * Anti-mash: it tracks how often the player throws attacks; against a masher it holds guard,
 * then punishes the recovery on block (fast jab or the invulnerable rising uppercut).
 */
export class Ai {
  private it = noIntent();
  private react = 0;
  private seen = false;
  private guardHold = 0;
  private walkT = 0;
  private walkDir = 0;
  private atkT = 0.8;
  private spT = 1.5;
  private wantRange: number;
  private mash = 0;
  private wasBlocking = false;
  private projSeen = false;
  private projReact = 0;
  private prevState = '';
  readonly p: { react: number; block: number; dodge: number; punish: number; aggr: number; combo: number; read: number; spec: number };

  constructor(level: number) {
    const l = Math.min(1, level / 7);
    this.p = {
      react: 0.3 - l * 0.18,
      block: 0.3 + l * 0.45,
      dodge: 0.05 + l * 0.15,
      punish: 0.55 + l * 0.4,
      aggr: 0.45 + l * 0.5,
      combo: 0.35 + l * 0.6,
      read: 0.75 + l * 0.25, // how reliably it reads (and guards against) button mashing
      spec: 0.5 + l * 0.6, // special-move appetite
    };
    this.wantRange = 1.5;
  }

  /** proj: distance to the nearest incoming enemy projectile (Infinity if none) */
  think(dt: number, me: Fighter, opp: Fighter, proj = Infinity): Intent {
    const it = this.it;
    it.punch = it.kick = it.dodge = it.special = it.tackle = it.rise = it.tornado = it.shot = false;
    it.move = 0;
    const dist = Math.abs(opp.x - me.x);
    const toward = opp.x > me.x ? 1 : -1;
    const p = this.p;
    this.mash = this.mash * Math.exp(-dt * 0.9) + (opp.justStarted ? 1 : 0);
    const masher = this.mash > 1.6;

    // follow-through: press again while a connecting chain is in recovery, sometimes cancel into a special
    if (me.state === 'attack') {
      this.prevState = me.state;
      if (me.confirmed && rand() < p.combo * dt * 12) {
        const r = rand();
        if (r < p.spec * 0.35) it.tornado = true;
        else if (r < p.spec * 0.5) it.rise = true;
        else if (me.chain === 1 && rand() < 0.4) it.kick = true;
        else it.punch = true;
      }
      return it;
    }

    // wake-up: the frame we stand up, decide once — reversal uppercut or guard — instead of eating the next mash
    const wake = (this.prevState === 'getup' || (this.prevState === 'hitstun' && masher)) && me.state === 'idle';
    this.prevState = me.state;
    if (wake && dist < 2.2) {
      const r = rand();
      if (r < p.read * (opp.state === 'attack' || masher ? 0.45 : 0.15)) {
        it.rise = true;
        return it;
      }
      if (r < p.read + 0.1) this.guardHold = 0.45 + rand() * 0.25;
    }

    // block punish: the instant blockstun ends, hit the attacker's recovery
    const blocking = me.state === 'blockstun';
    if (this.wasBlocking && !blocking && dist < 2.1 && rand() < (masher ? Math.max(p.punish, p.read) : p.punish)) {
      this.wasBlocking = false;
      if (dist > 1.5) {
        if (!masher) it.tackle = true; // a masher would stuff the tackle's startup
      } else if ((opp.state === 'attack' || masher) && rand() < (masher ? 0.8 : 0.6)) it.rise = true; // invulnerable reversal beats the next mash
      else it.punch = true;
      this.guardHold = 0;
      return it;
    }
    this.wasBlocking = blocking;

    // react to an incoming attack (with human-like delay)
    const od = opp.def;
    const threat = opp.state === 'attack' && od && !opp.moveHit && od.win.length > 0 && opp.t < od.startup + od.active && dist < od.reach + 0.9;
    if (threat && !this.seen) {
      this.seen = true;
      this.react = p.react * (0.7 + rand() * 0.6);
    }
    if (!threat) this.seen = false;
    if (this.seen) {
      this.react -= dt;
      if (this.react <= 0 && this.react > -dt) {
        const r = rand();
        if (r < p.dodge) it.dodge = true;
        else if (r < p.dodge + p.block) this.guardHold = (od?.total ?? 0.4) - opp.t + 0.05;
      }
    }
    // incoming energy ball: guard, dodge through, or answer with our own
    if (proj < 4.5 && !this.projSeen) {
      this.projSeen = true;
      this.projReact = p.react;
    }
    if (proj === Infinity) this.projSeen = false;
    if (this.projSeen && proj < 4.5) {
      this.projReact -= dt;
      if (this.projReact <= 0 && this.projReact > -dt) {
        const r = rand();
        if (r < 0.25 * p.spec && !me.projAlive) it.shot = true;
        else if (r < 0.25 * p.spec + p.dodge * 2) it.dodge = true;
        else if (r < 0.9) this.guardHold = 0.5;
        if (it.shot || it.dodge) return it;
      }
    }
    // reading a masher: keep the guard up while they are in range
    if (masher && dist < 2.4 && this.guardHold <= 0 && rand() < p.read * dt * 20) this.guardHold = 0.5 + rand() * 0.4;
    if (this.guardHold > 0) {
      this.guardHold -= dt;
      it.guard = true;
      return it;
    }
    it.guard = false;

    // whiff punish
    if (opp.whiffed && dist < 3 && rand() < p.punish * dt * 10) {
      if (dist > 2) it.tackle = !masher;
      else if (dist > 1.45) it.kick = true;
      else if (rand() < 0.3 * p.spec) it.tornado = true;
      else it.punch = true;
      return it;
    }
    // super when it is safe to land
    if (me.meter >= 100 && dist < 2.5 && !opp.invuln && (!masher || opp.state === 'down') && rand() < dt * 2) {
      it.special = true;
      return it;
    }
    // wake-up reversal against someone pressing on our getup
    if (me.state === 'idle' && opp.state === 'attack' && dist < 1.4 && rand() < p.punish * p.spec * dt * 6) {
      it.rise = true;
      return it;
    }

    // spacing
    this.walkT -= dt;
    if (this.walkT <= 0) {
      this.walkT = 0.25 + rand() * 0.5;
      this.wantRange = rand() < 0.5 ? 1.3 : rand() < 0.7 ? 1.85 : 3.5;
      this.walkDir = rand() < 0.2 ? -toward : 0;
    }
    if (dist > this.wantRange + 0.25) it.move = toward;
    else if (dist < this.wantRange - 0.45) it.move = -toward;
    if (this.walkDir) it.move = this.walkDir;

    // special moves from neutral, picked by range
    this.spT -= dt;
    if (this.spT <= 0 && !opp.invuln && !(masher && dist < 3)) {
      this.spT = (1.6 - p.spec * 0.6) * (0.6 + rand() * 0.8);
      if (rand() < p.spec * 0.7) {
        if (dist > 3.6) {
          if (!me.projAlive && rand() < 0.65) it.shot = true;
          else it.tackle = true;
        } else if (dist > 2.1) {
          if (rand() < 0.6) it.tackle = true;
          else if (!me.projAlive) it.shot = true;
        } else if (dist < 1.7 && !masher) {
          it.tornado = rand() < 0.7;
        }
        if (it.shot || it.tackle || it.tornado) return it;
      }
    }

    // basic attack decisions
    this.atkT -= dt;
    if (this.atkT <= 0 && !opp.invuln) {
      this.atkT = (0.9 - p.aggr * 0.55) * (0.6 + rand() * 0.8);
      // a masher out-speeds slow buttons up close: answer with the invulnerable uppercut or keep guarding
      if (masher && dist < 1.9) {
        if (rand() < p.read * 0.5) it.rise = true;
        else this.guardHold = 0.3 + rand() * 0.3;
        return it;
      }
      if (dist < MOVES.jab.reach + 0.25) it.punch = true;
      else if (dist < MOVES.kick.reach + 0.2) it.kick = true;
    }
    return it;
  }
}
