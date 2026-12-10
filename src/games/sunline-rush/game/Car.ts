import * as THREE from 'three';
import { buildCar, type CarParts } from './CarModel';
import { ROAD_HALF, CURB_W, WALL_DIST, type Track, type TrackQuery } from './Track';

export type CarControls = { throttle: number; brake: number; steer: number; drift: boolean; boost: boolean };

export const CAR_TUNING = {
  maxSpeed: 58, // m/s ≈ 209 km/h
  boostSpeed: 78,
  accel: 26,
  boostAccel: 44,
  brakeDecel: 42,
  reverseMax: 12,
  grip: 13,
  driftGrip: 2.3,
  turnRate: 2.05,
  driftTurnBonus: 1.45,
  grassDrag: 0.3,
  nitroPerDriftSec: 0.22,
  nitroBurnPerSec: 0.32,
};

export type CarEvents = {
  wallHit: number; // impact strength 0..1 this step (max)
  driftTier: number;
  boosting: boolean;
  offroad: boolean;
  curb: boolean;
  understeer: boolean;
  /** drift tier cashed in this step (0 = none) */
  driftRelease: number;
  /** +1 upshift, -1 downshift this step */
  shift: number;
};

/** top speed (m/s) of each gear and relative pulling force */
export const GEAR_TOPS = [15, 25, 35, 45, 56, 82];
const GEAR_PULL = [1.55, 1.3, 1.1, 0.95, 0.82, 0.72];

export class Car {
  readonly parts: CarParts;
  readonly position = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  yaw = 0;
  yawRate = 0;
  steerVisual = 0;
  wheelAngle = 0;
  nitro = 0.35;
  drifting = false;
  driftDir = 0;
  driftTime = 0;
  boostTimer = 0; // pad boost seconds remaining
  readonly q: TrackQuery = { index: 0, lateral: 0, s: 0, y: 0 };
  crossings = 0;
  finished = false;
  finishTime = 0;
  lapStart = 0;
  bestLap = Infinity;
  lastLap = 0;
  lapEvent = false;
  maxCross = 0;
  readonly events: CarEvents = { wallHit: 0, driftTier: 0, boosting: false, offroad: false, curb: false, understeer: false, driftRelease: 0, shift: 0 };
  gear = 1;
  rpm = 0.2;
  shiftTimer = 0;
  weight = 0;
  driftAngle = 0;
  spinning = 0;
  private lowAngleTime = 0;
  private counterTime = 0;
  private bump = 0;
  private prevIndex = 0;
  private roll = 0;
  private pitch = 0;
  readonly controls: CarControls = { throttle: 0, brake: 0, steer: 0, drift: false, boost: false };

  constructor(
    readonly name: string,
    color: string,
    readonly accent: string,
    number: number,
    readonly isPlayer: boolean,
  ) {
    this.parts = buildCar(color, accent, number);
  }

  get speed(): number {
    return Math.hypot(this.velocity.x, this.velocity.z);
  }

  get forwardSpeed(): number {
    return this.velocity.x * Math.sin(this.yaw) + this.velocity.z * Math.cos(this.yaw);
  }

  /** total race progress in metres */
  progress(track: Track): number {
    return this.crossings * track.length + this.q.s;
  }

  driftTier(): number {
    if (!this.drifting) return 0;
    return this.driftTime > 2.6 ? 3 : this.driftTime > 1.3 ? 2 : this.driftTime > 0.45 ? 1 : 0;
  }

  place(track: Track, index: number, lateral: number): void {
    track.pointAt(index, lateral, this.position);
    const t = track.tan[track.wrap(index)];
    this.yaw = Math.atan2(t.x, t.z);
    this.velocity.set(0, 0, 0);
    this.yawRate = 0;
    this.nitro = 0.35;
    this.drifting = false;
    this.driftTime = 0;
    this.boostTimer = 0;
    this.gear = 1;
    this.rpm = 0.2;
    this.shiftTimer = 0;
    this.weight = 0;
    this.spinning = 0;
    this.crossings = 0;
    this.maxCross = 0;
    this.lapEvent = false;
    this.finished = false;
    this.bestLap = Infinity;
    this.lastLap = 0;
    this.lapStart = 0;
    track.query(this.position, track.nearestIndex(this.position), this.q, 4);
    this.prevIndex = this.q.index;
    this.position.y = this.q.y;
    this.syncVisual(0, 0);
  }

  step(dt: number, track: Track, raceTime: number, tuning = CAR_TUNING): void {
    const c = this.controls;
    const ev = this.events;
    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    // body frame: forward f=(sin,cos); right r=(-cos, sin)
    let vF = this.velocity.x * sinY + this.velocity.z * cosY;
    let vR = -this.velocity.x * cosY + this.velocity.z * sinY;
    const speed = Math.abs(vF);

    // ---- surface: road / kerb / runoff ----
    const lat = Math.abs(this.q.lateral);
    const onCurb = lat > ROAD_HALF - 0.4 && lat <= ROAD_HALF + CURB_W;
    const offroad = lat > ROAD_HALF + CURB_W;
    ev.offroad = offroad;
    ev.curb = onCurb && speed > 8;
    const surfaceGrip = offroad ? 0.8 : onCurb ? 0.92 : 1;

    // ---- drift entry: Space+steer, or a brake-tap "feint" + hard steer at speed ----
    const wantsDrift = c.drift;
    if (wantsDrift && !this.drifting && speed > 14 && Math.abs(c.steer) > 0.3 && !this.spinning) {
      this.drifting = true;
      this.driftDir = Math.sign(c.steer);
      this.driftTime = 0;
      this.lowAngleTime = 0;
    }
    // drift angle = heading vs travel
    this.driftAngle = speed > 4 ? Math.atan2(-vR, Math.max(1, vF)) : 0;
    if (this.drifting) {
      this.driftTime += dt;
      this.lowAngleTime = Math.abs(this.driftAngle) < 0.1 ? this.lowAngleTime + dt : 0;
      const slip = Math.min(1, Math.abs(this.driftAngle) / 0.5);
      this.nitro = Math.min(1, this.nitro + tuning.nitroPerDriftSec * dt * (0.4 + slip) * (offroad ? 0.3 : 1));
      this.counterTime = c.steer * this.driftDir < -0.5 ? this.counterTime + dt : 0;
      const released = !c.drift || this.counterTime > 0.15;
      const overRotated = Math.abs(this.driftAngle) > 1.05;
      if (overRotated) {
        // too much angle: the rear lets go, scrub speed and lose the drift
        this.spinning = 0.35;
        this.drifting = false;
        vF *= 0.75;
      } else if (released || speed < 10 || this.lowAngleTime > 0.35) {
        const tier = this.driftTier();
        this.drifting = false;
        if (tier > 0 && speed > 10 && !offroad) {
          // clean exit rewards a short launch boost
          this.boostTimer = Math.max(this.boostTimer, [0, 0.45, 0.8, 1.25][tier]);
          ev.driftRelease = tier;
        }
      }
    }
    if (this.spinning > 0) this.spinning -= dt;
    ev.driftTier = this.driftTier();

    // ---- nitro / pads ----
    const boosting = this.boostTimer > 0 || (c.boost && this.nitro > 0.01 && vF > 2);
    if (c.boost && this.boostTimer <= 0 && boosting) this.nitro = Math.max(0, this.nitro - tuning.nitroBurnPerSec * dt);
    if (this.boostTimer > 0) this.boostTimer -= dt;
    ev.boosting = boosting;
    const top = (boosting ? tuning.boostSpeed : tuning.maxSpeed) * (offroad ? 0.72 : 1);

    // ---- gearbox: 6 speeds, auto shift with a short torque cut ----
    const gears = GEAR_TOPS;
    if (this.shiftTimer > 0) this.shiftTimer -= dt;
    const lo = this.gear > 1 ? gears[this.gear - 2] * 0.92 : 0;
    const hi = gears[this.gear - 1];
    this.rpm = THREE.MathUtils.clamp(0.22 + 0.78 * (Math.max(0, vF) - lo) / (hi - lo), 0.18, 1.05);
    if (this.rpm >= 1 && this.gear < 6 && c.throttle > 0 && this.shiftTimer <= 0) {
      this.gear++;
      this.shiftTimer = 0.16;
      ev.shift = 1;
    } else if (this.gear > 1 && vF < gears[this.gear - 2] * 0.8 && this.shiftTimer <= 0) {
      this.gear--;
      this.shiftTimer = 0.1;
      ev.shift = -1;
    }

    // ---- longitudinal ----
    const vBefore = vF;
    if (c.throttle > 0 && this.shiftTimer <= 0) {
      const torque = 0.72 + 0.45 * Math.sin(Math.PI * Math.min(1, this.rpm) * 0.92);
      const gearPull = GEAR_PULL[this.gear - 1];
      const accel = (boosting ? tuning.boostAccel : tuning.accel) * torque * gearPull;
      if (vF < top) vF += c.throttle * accel * dt;
    }
    if (boosting && this.boostTimer > 0 && vF < top) vF += 16 * dt;
    if (c.brake > 0) {
      if (vF > 0.5) vF -= tuning.brakeDecel * c.brake * dt * surfaceGrip;
      else vF = Math.max(-tuning.reverseMax, vF - 14 * c.brake * dt);
    }
    // aero drag (v^2) + rolling resistance + surface drag
    vF -= (0.00042 * vF * Math.abs(vF) + 0.25 * Math.sign(vF)) * dt;
    if (offroad) vF -= vF * tuning.grassDrag * dt;
    if (onCurb && speed > 8) vF -= vF * 0.06 * dt;
    if (c.throttle === 0 && c.brake === 0) vF -= Math.sign(vF) * Math.min(Math.abs(vF), 2.2 * dt); // engine braking
    if (vF > top) vF = top + (vF - top) * Math.exp(-2.5 * dt);

    // ---- weight transfer: braking loads the nose (sharper turn-in, looser rear) ----
    const longAcc = (vF - vBefore) / Math.max(dt, 1e-4);
    this.weight += (THREE.MathUtils.clamp(-longAcc / 30, -1, 1) - this.weight) * Math.min(1, dt * 5);

    // ---- lateral grip ----
    let grip = (this.drifting ? tuning.driftGrip : tuning.grip) * surfaceGrip;
    grip *= 1 - 0.15 * Math.max(0, this.weight); // light rear under braking
    if (!this.drifting && c.throttle > 0 && Math.abs(this.yawRate) > 0.7 && speed > 18 && this.gear <= 3) grip *= 0.9; // power oversteer
    if (this.spinning > 0) grip *= 0.35;
    const lost = vR * (1 - Math.exp(-grip * dt));
    vR -= lost;
    if (vF > 0) vF += Math.abs(lost) * (this.drifting ? 0.82 : 0.55);

    // ---- steering: speed-sensitive lock, load-sensitive turn-in, tyre lateral limit ----
    // low-speed floor so a stopped car can still pivot away from a wall / out of the sand
    const speedFactor = Math.max(Math.min(1, speed / 8), c.throttle > 0 || c.brake > 0 ? 0.5 : 0) * (1 - Math.min(0.5, speed / 130));
    const turn = tuning.turnRate * speedFactor * (1 + 0.35 * Math.max(0, this.weight));
    let targetRate = -c.steer * turn * Math.sign(vF || 1);
    if (this.drifting) {
      // drift holds rotation; steering into the drift tightens, counter-steer opens the angle back up
      const into = c.steer * this.driftDir; // +1 into, -1 counter
      // full counter-steer must actually rotate the car the other way
      const base = -this.driftDir * (0.55 + 0.75 * into);
      targetRate = base * tuning.driftTurnBonus * Math.min(1, speed / 20);
    } else if (speed > 4) {
      // tyre limit: lateral acceleration capped -> understeer when asking too much
      const latMax = 42 * surfaceGrip * (1 + 0.15 * Math.max(0, this.weight));
      const cap = latMax / Math.max(6, speed);
      targetRate = THREE.MathUtils.clamp(targetRate, -cap, cap);
      ev.understeer = Math.abs(c.steer * turn) > cap * 1.15 && speed > 25;
    }
    if (this.spinning > 0) targetRate = this.yawRate * 0.6 + targetRate * 0.4;
    this.yawRate += (targetRate - this.yawRate) * Math.min(1, dt * (this.drifting ? 7 : 10));

    // compose world velocity in the current heading, then rotate the body (inertia creates slip)
    this.velocity.x = vF * sinY - vR * cosY;
    this.velocity.z = vF * cosY + vR * sinY;
    this.yaw += this.yawRate * dt;

    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;

    // track query + walls
    track.query(this.position, this.prevIndex, this.q);
    const limit = WALL_DIST - 1.15;
    if (Math.abs(this.q.lateral) > limit) {
      const side = Math.sign(this.q.lateral);
      const r = track.right[this.q.index];
      const push = Math.abs(this.q.lateral) - limit;
      this.position.x -= r.x * side * push;
      this.position.z -= r.z * side * push;
      const vn = (this.velocity.x * r.x + this.velocity.z * r.z) * side;
      if (vn > 0) {
        this.velocity.x -= r.x * side * vn * 1.35;
        this.velocity.z -= r.z * side * vn * 1.35;
        // scrub scales with impact: a hard hit costs speed, grinding along the wall barely does
        this.velocity.multiplyScalar(1 - 0.1 * Math.min(1, vn / 6));
        ev.wallHit = Math.max(ev.wallHit, Math.min(1, vn / 25));
        // only kill rotation that turns further INTO the wall, and only on a real impact;
        // steering away must keep working while the car is still grinding along the barrier
        const intoWall = -side * this.yawRate > 0; // +side = right wall, turning right = yawRate < 0
        if (intoWall && vn > 4) this.yawRate *= 0.4;
        if (vn > 6) this.drifting = false;
      }
      track.query(this.position, this.q.index, this.q);
      // stuck against the wall at low speed: ease the nose back toward the racing direction
      if (this.speed < 8 && Math.abs(c.steer) < 0.2) {
        const tn = track.tan[this.q.index];
        let want = Math.atan2(tn.x, tn.z);
        if (vF < 0) want += Math.PI;
        let d = want - this.yaw;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        this.yaw += d * Math.min(1, dt * 2.5);
        // and nudge it off the barrier so it never stays pinned
        this.position.x -= r.x * side * 1.5 * dt;
        this.position.z -= r.z * side * 1.5 * dt;
      }
    }
    this.position.y += (this.q.y - this.position.y) * Math.min(1, dt * 20);

    // lap crossing
    const n = track.samples;
    if (this.prevIndex > n * 0.8 && this.q.index < n * 0.2) {
      this.crossings += 1;
      if (this.crossings > this.maxCross) {
        this.maxCross = this.crossings;
        this.lastLap = raceTime - this.lapStart;
        this.bestLap = Math.min(this.bestLap, this.lastLap);
        this.lapStart = raceTime;
        this.lapEvent = true;
      }
    } else if (this.prevIndex < n * 0.2 && this.q.index > n * 0.8) {
      this.crossings -= 1;
    }
    this.prevIndex = this.q.index;

    // visual dynamics accumulators
    this.pitch += (this.weight * 0.045 - this.pitch) * Math.min(1, dt * 6);
    if (ev.curb) this.bump = Math.min(1, this.bump + dt * 8);
    else this.bump = Math.max(0, this.bump - dt * 6);
    const latAcc = this.yawRate * vF;
    this.roll += (THREE.MathUtils.clamp(latAcc * 0.0022, -0.08, 0.08) - this.roll) * Math.min(1, dt * 6);
    this.steerVisual += (c.steer - this.steerVisual) * Math.min(1, dt * 12);
    this.wheelAngle += (vF / 0.39) * dt;
  }

  syncVisual(_dt: number, elapsed: number): void {
    const root = this.parts.root;
    root.position.copy(this.position);
    root.rotation.set(0, this.yaw, 0);
    this.parts.chassis.rotation.set(this.pitch, 0, -this.roll);
    // idle shake + kerb chatter on the suspension
    this.parts.chassis.position.y =
      Math.sin(elapsed * 31 + this.position.x) * 0.006 * Math.min(1, this.speed / 30) + Math.sin(elapsed * 70) * 0.025 * this.bump;
    for (const w of this.parts.wheelSpin) w.rotation.x = this.wheelAngle;
    for (const p of this.parts.frontPivots) p.rotation.y = -this.steerVisual * 0.45;
    const braking = this.controls.brake > 0 && this.forwardSpeed > 1;
    this.parts.brakeMat.emissiveIntensity = braking ? 5 : 1.8;
    const boost = this.events.boosting;
    for (const f of this.parts.flames) {
      f.visible = boost;
      if (boost) {
        const k = 0.8 + Math.sin(elapsed * 60 + f.id) * 0.25;
        f.scale.set(1, k * 1.4, 1);
      }
    }
  }

  /** Simple circle-vs-circle separation between cars. */
  static collide(a: Car, b: Car): number {
    const dx = b.position.x - a.position.x;
    const dz = b.position.z - a.position.z;
    const d2 = dx * dx + dz * dz;
    const R = 2.3;
    if (d2 > R * R * 4 || d2 < 1e-6) return 0;
    // treat each car as two circles (front/back) for a longer footprint
    let hit = 0;
    const offs = [1.1, -1.1];
    for (const oa of offs) {
      for (const ob of offs) {
        const ax = a.position.x + Math.sin(a.yaw) * oa;
        const az = a.position.z + Math.cos(a.yaw) * oa;
        const bx = b.position.x + Math.sin(b.yaw) * ob;
        const bz = b.position.z + Math.cos(b.yaw) * ob;
        const ex = bx - ax;
        const ez = bz - az;
        const dd = Math.hypot(ex, ez);
        const r = 2.0;
        if (dd < r && dd > 1e-4) {
          const nx = ex / dd;
          const nz = ez / dd;
          const pen = (r - dd) * 0.5;
          a.position.x -= nx * pen;
          a.position.z -= nz * pen;
          b.position.x += nx * pen;
          b.position.z += nz * pen;
          const rel = (b.velocity.x - a.velocity.x) * nx + (b.velocity.z - a.velocity.z) * nz;
          if (rel < 0) {
            const j = -rel * 0.6;
            a.velocity.x -= nx * j;
            a.velocity.z -= nz * j;
            b.velocity.x += nx * j;
            b.velocity.z += nz * j;
            hit = Math.max(hit, Math.min(1, -rel / 15));
            // off-centre contact twists both cars (bump-and-run feel)
            a.yawRate -= Math.sign(oa) * j * 0.05;
            b.yawRate += Math.sign(ob) * j * 0.05;
          }
        }
      }
    }
    return hit;
  }
}
