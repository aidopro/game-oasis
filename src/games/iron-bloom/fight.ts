import * as THREE from 'three';
import { Stage } from './stage';
import { Fighter, noIntent, STAGE_X, MOVES, type State } from './fighter';
import { PLAYER_FRAME, OPPONENTS } from './mech';
import { Ai } from './ai';
import { Fx, rr, reseed } from './fx';
import { PlayerInput } from './input';
import type { Hud } from './hud';
import type { Synth } from './audio';

type Phase = 'attract' | 'intro' | 'fight' | 'roundEnd' | 'matchEnd' | 'over';
export type Result = { score: number; defeated: number; reached: string; stage: number };

const ROUND_TIME = 60;
const ROMAN = ['II', 'III', 'IV', 'V', 'VI'];

/** Survival-ladder match flow, hit resolution, scoring, camera and VFX/audio choreography. */
export class Fight {
  readonly stage: Stage;
  private fx = new Fx();
  private input = new PlayerInput();
  private player!: Fighter;
  private opp!: Fighter;
  private ai!: Ai;
  private level = 0;
  private defeated = 0;
  private round = 1;
  private timer = ROUND_TIME;
  private phase: Phase = 'attract';
  private phaseT = 0;
  private flag = 0;
  private score = 0;
  private hitstop = 0;
  private timeScale = 1;
  private shake = 0;
  private flash = 0;
  private desat = 0;
  private combo = 0;
  private dmgTaken = 0;
  private roundWinner: Fighter | null = null;
  private pIntent = noIntent();
  private idle = noIntent();
  private prev: [State, State] = ['idle', 'idle'];
  private focus: Fighter | null = null;
  private cam = new THREE.Vector3(0, 2.2, 9);
  private camLook = new THREE.Vector3(0, 1.1, 0);
  private v = new THREE.Vector3();
  private time = 0;
  private overSent = false;
  onGameOver: (r: Result) => void = () => {};

  constructor(canvas: HTMLCanvasElement, private sfx: Synth, private hud: Hud) {
    this.stage = new Stage(canvas);
    this.stage.scene.add(this.fx.group);
    this.fx.setScale(420);
    // attract mode: show the first matchup idling on stage
    this.player = new Fighter(PLAYER_FRAME);
    this.stage.scene.add(this.player.mech.root);
    this.spawnOpponent();
    this.player.reset(-2.2, 1);
    this.opp.reset(2.2, -1);
  }

  private spawnOpponent() {
    if (this.opp) {
      this.stage.scene.remove(this.opp.mech.root);
      this.opp.mech.dispose();
    }
    const base = OPPONENTS[this.level % OPPONENTS.length];
    const lap = Math.floor(this.level / OPPONENTS.length);
    const frame = lap ? { ...base, name: `${base.name} Mk.${ROMAN[lap - 1] ?? lap + 1}` } : base;
    this.opp = new Fighter(frame, 1 + lap * 0.25 + (this.level % OPPONENTS.length) * 0.03);
    this.ai = new Ai(this.level);
    this.stage.scene.add(this.opp.mech.root);
    this.hud.names(this.player.frame.name, '플레이어', frame.name, frame.tag);
  }

  reset() {
    reseed(Date.now() & 0xffff);
    this.stage.scene.remove(this.player.mech.root);
    this.player.mech.dispose();
    this.player = new Fighter(PLAYER_FRAME);
    this.stage.scene.add(this.player.mech.root);
    this.level = 0;
    this.defeated = 0;
    this.score = 0;
    this.overSent = false;
    this.fx.clear();
    this.spawnOpponent();
    this.startMatch();
    this.hud.show(true);
  }

  private startMatch() {
    this.round = 1;
    this.player.roundWins = this.opp.roundWins = 0;
    this.hud.banner(`<small>STAGE ${this.level + 1}</small>${this.opp.frame.name}<em>${this.opp.frame.tag}</em>`, 1600);
    this.startRound(0.9);
  }

  private startRound(delay = 0) {
    this.player.reset(-2.4, 1);
    this.opp.reset(2.4, -1);
    this.timer = ROUND_TIME;
    this.phase = 'intro';
    this.phaseT = -delay;
    this.flag = 0;
    this.dmgTaken = 0;
    this.combo = 0;
    this.timeScale = 1;
    this.desat = 0;
    this.focus = null;
    this.input.reset();
  }

  // ---------------- frame ----------------
  frame(dt: number, playing: boolean) {
    let sdt = 0;
    if (this.phase === 'attract') sdt = dt;
    else if (playing) {
      if (this.hitstop > 0) this.hitstop -= dt;
      else sdt = dt * this.timeScale;
      this.flow(dt, sdt);
    }
    this.time += sdt;
    if (sdt > 0) {
      this.player.animate(sdt, this.time);
      this.opp.animate(sdt, this.time);
    } else {
      this.player.mech.setFlash(this.player.flash);
      this.opp.mech.setFlash(this.opp.flash);
    }
    this.fx.update(sdt);
    this.camera(dt, playing || this.phase === 'attract');
    this.shake = Math.max(0, this.shake - dt * 2.5);
    this.flash = Math.max(0, this.flash - dt * 3);
    this.stage.setFx(Math.min(1, this.shake), this.flash * 0.6, this.desat);
    this.stage.render(this.phase === 'attract' ? dt : sdt);
    if (this.phase !== 'attract') this.hudUpdate(dt);
  }

  private flow(dt: number, sdt: number) {
    this.phaseT += dt;
    const p = this.player;
    const o = this.opp;
    if (this.phase === 'intro') {
      if (this.phaseT >= 0 && this.flag === 0) {
        this.flag = 1;
        this.hud.banner(`<small>ROUND</small>${this.round}`, 1000);
        this.sfx.bell();
      }
      if (this.phaseT > 1.1) {
        this.phase = 'fight';
        this.hud.banner('FIGHT!', 700);
        this.sfx.fight();
        this.input.reset();
      }
    }
    if (sdt <= 0) return;
    if (this.phase === 'fight') {
      this.timer -= sdt;
      this.input.read(this.pIntent);
      const oi = this.ai.think(sdt, o, p);
      p.update(sdt, this.pIntent, o);
      o.update(sdt, oi, p);
      this.resolve(p, o, true);
      this.resolve(o, p, false);
    } else {
      p.update(sdt, this.idle, o);
      o.update(sdt, this.idle, p);
    }
    Fighter.separate(p, o);
    this.events(p, 0);
    this.events(o, 1);
    this.desat = Math.max(this.focus ? 0.35 : 0, this.desat - dt * 0.8);
    if (this.phase === 'fight') {
      if (p.hp <= 0 || o.hp <= 0) this.endRound(p.hp > 0 ? p : o, true);
      else if (this.timer <= 0) this.endRound(p.hp / p.maxHp >= o.hp / o.maxHp ? p : o, false);
    } else if (this.phase === 'roundEnd') {
      if (this.phaseT > 0.9) this.timeScale = Math.min(1, this.timeScale + dt);
      if (this.phaseT > 1.2 && this.roundWinner && this.roundWinner.state !== 'win' && !this.roundWinner.busy) this.roundWinner.state = 'win';
      if (this.phaseT > 2.8) this.afterRound();
    } else if (this.phase === 'matchEnd') {
      if (this.phaseT > 2.8) {
        this.level++;
        p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.5);
        p.meter = Math.min(100, p.meter);
        this.spawnOpponent();
        this.startMatch();
      }
    } else if (this.phase === 'over' && this.phaseT > 2.6 && !this.overSent) {
      this.overSent = true;
      this.hud.show(false);
      this.onGameOver({ score: this.score, defeated: this.defeated, reached: o.frame.name, stage: this.level + 1 });
    }
    if (this.phase !== 'roundEnd') this.timeScale += (1 - this.timeScale) * Math.min(1, dt * 5);
    this.sfx.intensity = Math.min(1, 1 - Math.min(p.hp / p.maxHp, o.hp / o.maxHp) + (this.round === 3 ? 0.4 : 0));
  }

  /** attack-vs-hurtbox check for one attacker this frame */
  private resolve(a: Fighter, b: Fighter, isPlayer: boolean) {
    const d = a.hitCheck();
    if (!d) return;
    const dx = (b.x - a.x) * a.facing;
    if (dx < -0.1 || dx > d.reach + 0.45) return;
    if (b.invuln) return; // dodged: the move whiffs and can be punished
    a.moveHit = true;
    const special = a.move === 'special';
    const power = special ? 1.5 : d.knock ? 0.9 : a.move === 'kick' ? 0.75 : 0.45;
    let dmg = d.dmg * a.frame.power * (isPlayer ? 1 : 1 + this.level * 0.05);
    const contact = this.contactPoint(a, b);
    const guarded = b.blocking && b.facing === -a.facing;
    if (guarded) {
      dmg *= special ? 0.3 : 0.12;
      b.takeBlock(dmg, d, a.facing);
      a.vx = -a.facing * 1.8;
      a.meter = Math.min(100, a.meter + 3);
      b.meter = Math.min(100, b.meter + 4);
      this.fx.spark(contact.x, contact.y, contact.z, 18, 6, 0x9fd8ff, -a.facing * 0.4, 0);
      this.fx.ring(contact.x, contact.z, 0.1, 0.7, 0.18, 0xbfe8ff, 2.5, contact.y, true);
      this.hitstop = 0.05;
      this.shake = Math.min(1, this.shake + 0.12);
      this.sfx.block();
      if (!isPlayer) this.dmgTaken += dmg;
      return;
    }
    const wasStunned = b.state === 'hitstun';
    b.takeHit(dmg, d, a.facing);
    a.meter = Math.min(100, a.meter + d.meter);
    b.meter = Math.min(100, b.meter + 5);
    if (isPlayer) {
      this.score += Math.round(dmg * 10);
      this.combo = wasStunned ? this.combo + 1 : 1;
      this.hud.combo(this.combo);
    } else this.dmgTaken += dmg;
    const col = a.frame.glow;
    // impact: hot core flash + directional sparks + vertical shock ring + pooled light
    this.fx.spark(contact.x, contact.y, contact.z, Math.floor(16 + power * 26), 5 + power * 6, col, a.facing * 0.5, 0);
    this.fx.spark(contact.x, contact.y, contact.z, 8, 3, 0xffffff, a.facing * 0.3, 0);
    this.fx.ring(contact.x, contact.z, 0.1, 0.6 + power * 0.8, 0.16 + power * 0.06, col, 2.2, contact.y, true);
    this.fx.light(contact.x, contact.y, contact.z + 0.5, col, 12 + power * 25);
    if (power > 0.7)
      for (let i = 0; i < 8 * power; i++) this.fx.shards.emit(contact.x, contact.y, contact.z, a.facing * rr(2, 7), rr(1, 6), rr(-2, 2), rr(0.4, 0.8), 2, 1.4, 0.8);
    this.hitstop = special ? 0.2 : d.knock ? 0.11 : a.move === 'kick' ? 0.085 : 0.06;
    this.shake = Math.min(1.2, this.shake + 0.15 + power * 0.35);
    this.sfx.hit(Math.min(1, power));
    if (special) {
      this.flash = 0.25;
      this.desat = 0.4;
      this.fx.ring(contact.x, 0.2, 0.3, 3.2, 0.5, col, 1.6);
    }
  }

  private contactPoint(a: Fighter, b: Fighter): THREE.Vector3 {
    const m = a.mech;
    const o = a.move === 'kick' ? m.footR : a.move === 'cross' ? m.fistR : a.move === 'special' ? m.core : m.fistL;
    o.getWorldPosition(this.v);
    // height from the striking limb, x on the defender's surface
    this.v.x = b.x - a.facing * 0.35;
    this.v.z = 0.2;
    return this.v;
  }

  /** state-transition hooks: whooshes, special anticipation/release, knockdown dust */
  private events(f: Fighter, i: 0 | 1) {
    const prev = this.prev[i];
    if (f.justStarted) {
      if (f.justStarted === 'special') {
        this.sfx.charge();
        this.focus = f;
        this.desat = 0.35;
        this.timeScale = 0.55;
        f.mech.core.getWorldPosition(this.v);
        this.fx.ring(f.x, 0, 0.2, 2.6, 0.45, f.frame.glow, 3);
      } else this.sfx.whoosh(f.justStarted === 'kick' || f.justStarted === 'upper');
    }
    if (f.state === 'attack' && f.move === 'special' && f.t < MOVES.special.startup) {
      // anticipation: embers sucked into the chest core
      f.mech.core.getWorldPosition(this.v);
      const c = new THREE.Color(f.frame.glow);
      for (let k = 0; k < 3; k++) {
        const a = rr(0, Math.PI * 2);
        const r = rr(1.4, 2.2);
        const px = this.v.x + Math.cos(a) * r;
        const py = this.v.y + Math.sin(a) * r;
        this.fx.embers.emit(px, py, this.v.z, (this.v.x - px) * 3.5, (this.v.y - py) * 3.5, 0, 0.3, 0.12, c.r * 2, c.g * 2, c.b * 2);
      }
    }
    if (f.justActive && f.move === 'special') {
      // release: a linear rail of shock rings + spark stream along the facing
      this.sfx.release();
      this.focus = null;
      this.shake = Math.min(1.2, this.shake + 0.6);
      f.mech.core.getWorldPosition(this.v);
      for (let k = 0; k < 4; k++) this.fx.ring(this.v.x + f.facing * (0.6 + k * 0.65), 0.2, 0.2, 0.5 + k * 0.35, 0.25 + k * 0.05, f.frame.glow, 1.6 - k * 0.25, this.v.y, true);
      const c = new THREE.Color(f.frame.glow);
      for (let k = 0; k < 26; k++) this.fx.sparks.emit(this.v.x, this.v.y + rr(-0.2, 0.2), this.v.z, f.facing * rr(8, 18), rr(-1.5, 1.5), rr(-1, 1), rr(0.2, 0.45), rr(0.12, 0.24), c.r * 2, c.g * 2, c.b * 2);
    }
    if (f.state !== prev) {
      if (f.state === 'dodge') {
        this.sfx.dodge();
        for (let k = 0; k < 6; k++) this.fx.smoke.emit(f.x + rr(-0.3, 0.3), 0.15, rr(-0.3, 0.3), -f.facing * rr(0.5, 2), rr(0.2, 0.6), 0, rr(0.5, 0.8), rr(0.3, 0.5), 0.35, 0.3, 0.3);
      }
      if (f.state === 'down' || f.state === 'ko') {
        this.shake = Math.min(1.2, this.shake + 0.3);
        for (let k = 0; k < 14; k++) this.fx.smoke.emit(f.x + rr(-0.8, 0.8), 0.2, rr(-0.4, 0.4), rr(-2, 2), rr(0.3, 1.2), rr(-0.5, 0.5), rr(0.7, 1.3), rr(0.4, 0.8), 0.35, 0.3, 0.3);
      }
    }
    this.prev[i] = f.state;
  }

  private endRound(winner: Fighter, ko: boolean) {
    this.phase = 'roundEnd';
    this.phaseT = 0;
    this.roundWinner = winner;
    this.timeScale = ko ? 0.3 : 1;
    this.desat = 0.5;
    this.flash = ko ? 0.6 : 0.2;
    this.focus = null;
    winner.roundWins++;
    const pw = winner === this.player;
    let sub = '';
    if (pw) {
      const perfect = this.dmgTaken <= 0;
      const bonus = 500 + Math.ceil(Math.max(0, this.timer)) * 10 + (perfect ? 1000 : 0);
      this.score += bonus;
      sub = `${perfect ? 'PERFECT · ' : ''}+${bonus.toLocaleString('ko-KR')}`;
    }
    this.hud.banner(`${ko ? 'K.O.' : 'TIME'}<em>${sub || (pw ? '' : 'ROUND LOST')}</em>`, 2200);
    if (ko) this.sfx.ko();
    else this.sfx.bell();
  }

  private afterRound() {
    const p = this.player;
    const o = this.opp;
    if (p.roundWins >= 2) {
      this.defeated++;
      const bonus = 1500 * (this.level + 1);
      this.score += bonus;
      this.phase = 'matchEnd';
      this.phaseT = 0;
      p.state = 'win';
      this.hud.banner(`${o.frame.name}<em>격파! +${bonus.toLocaleString('ko-KR')}</em>`, 2400);
      this.sfx.win();
    } else if (o.roundWins >= 2) {
      this.phase = 'over';
      this.phaseT = 0;
      o.state = 'win';
      this.hud.banner(`DEFEAT<em>${this.defeated}명 격파</em>`, 2400);
      this.sfx.lose();
    } else {
      // partial recovery between rounds (survival: HP is a resource across the ladder)
      p.hp = this.roundWinner === p ? Math.min(p.maxHp, p.hp + p.maxHp * 0.35) : Math.max(p.hp, p.maxHp * 0.6);
      o.hp = o.maxHp;
      p.meter *= 0.6;
      o.meter *= 0.6;
      this.round++;
      this.startRound();
    }
  }

  private camera(dt: number, live: boolean) {
    const cam = this.stage.camera;
    const p = this.player;
    const o = this.opp;
    const portrait = this.stage.aspect < 1;
    let tx: number;
    let ty: number;
    let tz: number;
    if (this.phase === 'attract') {
      const t = performance.now() * 0.0002;
      tx = Math.sin(t) * 2.5;
      ty = 2.4;
      tz = 8.5 + Math.cos(t * 0.7);
    } else {
      const dist = Math.abs(p.x - o.x);
      tx = (p.x + o.x) / 2;
      tz = portrait ? 8.4 + dist * 0.85 : 5.6 + dist * 0.42;
      ty = portrait ? 2.3 : 1.85;
      if (this.focus) {
        tx = this.focus.x + this.focus.facing * 0.7;
        tz *= 0.75;
      }
      const lim = STAGE_X - (portrait ? 0.8 : 2.2);
      tx = Math.max(-lim, Math.min(lim, tx));
    }
    const k = live ? 1 - Math.exp(-dt * 5) : 0;
    this.cam.x += (tx - this.cam.x) * k;
    this.cam.y += (ty - this.cam.y) * k;
    this.cam.z += (tz - this.cam.z) * k;
    this.camLook.x += (tx - this.camLook.x) * k;
    const s = this.shake * this.shake * 0.25;
    cam.position.set(this.cam.x + rr(-s, s), this.cam.y + rr(-s, s), this.cam.z);
    cam.lookAt(this.camLook.x, portrait ? 1.3 : 1.15, 0);
  }

  private hudUpdate(dt: number) {
    const p = this.player;
    const o = this.opp;
    this.hud.hp(0, p.hp / p.maxHp, dt);
    this.hud.hp(1, o.hp / o.maxHp, dt);
    this.hud.meter(0, p.meter / 100);
    this.hud.meter(1, o.meter / 100);
    this.hud.rounds(p.roundWins, o.roundWins);
    this.hud.timer(this.timer);
    this.hud.info(`STAGE ${this.level + 1} · <b>${this.score.toLocaleString('ko-KR')}</b>`);
  }
}
