import { type Fighter, type Intent, MOVES, noIntent } from './fighter';
import { rand } from './fx';

/**
 * Opponent brain. Difficulty scales per ladder level: reaction delay, block/dodge odds,
 * whiff-punish odds, aggression and combo follow-through.
 */
export class Ai {
  private it = noIntent();
  private react = 0;
  private seen = false;
  private guardHold = 0;
  private walkT = 0;
  private walkDir = 0;
  private atkT = 0.8;
  private wantRange: number;
  readonly p: { react: number; block: number; dodge: number; punish: number; aggr: number; combo: number };

  constructor(level: number) {
    const l = Math.min(1, level / 7);
    this.p = {
      react: 0.32 - l * 0.2,
      block: 0.25 + l * 0.5,
      dodge: 0.05 + l * 0.15,
      punish: 0.3 + l * 0.6,
      aggr: 0.45 + l * 0.5,
      combo: 0.35 + l * 0.6,
    };
    this.wantRange = 1.5;
  }

  think(dt: number, me: Fighter, opp: Fighter): Intent {
    const it = this.it;
    it.punch = it.kick = it.dodge = it.special = false;
    it.move = 0;
    const dist = Math.abs(opp.x - me.x);
    const toward = opp.x > me.x ? 1 : -1;
    const p = this.p;

    // follow-through: press again while a connecting chain is in recovery
    if (me.state === 'attack') {
      if (me.moveHit && me.chain < 2 && rand() < p.combo * dt * 12) {
        if (me.chain === 1 && rand() < 0.4) it.kick = true;
        else it.punch = true;
      }
      return it;
    }

    // react to an incoming attack (with human-like delay)
    const od = opp.def;
    const threat = opp.state === 'attack' && od && !opp.moveHit && opp.t < od.startup + od.active && dist < od.reach + 0.9;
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
    if (this.guardHold > 0) {
      this.guardHold -= dt;
      it.guard = true;
      return it;
    }
    it.guard = false;

    // whiff punish
    if (opp.whiffed && dist < 2.1 && rand() < p.punish * dt * 10) {
      if (dist > 1.45) it.kick = true;
      else it.punch = true;
      return it;
    }
    // punish a downed/getting-up opponent by spacing in
    if (me.meter >= 100 && dist < 2.5 && !opp.invuln && rand() < dt * 2) {
      it.special = true;
      return it;
    }

    // spacing
    this.walkT -= dt;
    if (this.walkT <= 0) {
      this.walkT = 0.25 + rand() * 0.5;
      this.wantRange = rand() < 0.5 ? 1.3 : 1.85;
      this.walkDir = rand() < 0.2 ? -toward : 0;
    }
    if (dist > this.wantRange + 0.25) it.move = toward;
    else if (dist < this.wantRange - 0.45) it.move = -toward;
    if (this.walkDir) it.move = this.walkDir;

    // attack decisions
    this.atkT -= dt;
    if (this.atkT <= 0 && !opp.invuln) {
      this.atkT = (0.9 - p.aggr * 0.55) * (0.6 + rand() * 0.8);
      if (dist < MOVES.jab.reach + 0.25) it.punch = true;
      else if (dist < MOVES.kick.reach + 0.2) it.kick = true;
    }
    return it;
  }
}
