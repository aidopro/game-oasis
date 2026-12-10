import * as THREE from 'three';
import type { Car } from './Car';
import { ROAD_HALF, type Track } from './Track';

/** Racing-line follower: aims at a look-ahead point and brakes for curvature ahead. */
export class AiDriver {
  private readonly target = new THREE.Vector3();
  private laneDrift = 0;
  skill = 1;

  constructor(
    readonly car: Car,
    private readonly baseSkill: number,
    private readonly lane: number,
    private readonly rng: () => number,
  ) {}

  update(dt: number, track: Track, leaderGap: number): void {
    const car = this.car;
    const c = car.controls;
    const speed = Math.max(0, car.forwardSpeed);
    // rubber band: gap > 0 means this AI is ahead of the player (metres)
    const band = THREE.MathUtils.clamp(-leaderGap / 400, -0.1, 0.12);
    this.skill = this.baseSkill + band;

    const idx = car.q.index;
    const step = track.length / track.samples;
    const look = Math.round((10 + speed * 0.55) / step);

    // racing line: drift toward inside of upcoming curve
    const ahead = track.wrap(idx + Math.round(35 / step));
    const k = track.curv[ahead];
    this.laneDrift += (THREE.MathUtils.clamp(k * 260, -1, 1) * (ROAD_HALF - 2.2) - this.laneDrift) * Math.min(1, dt * 1.5);
    const lateral = THREE.MathUtils.clamp(this.lane * 0.5 + this.laneDrift, -ROAD_HALF + 1.6, ROAD_HALF - 1.6);
    track.pointAt(idx + look, lateral, this.target);

    const dx = this.target.x - car.position.x;
    const dz = this.target.z - car.position.z;
    const desired = Math.atan2(dx, dz);
    let diff = desired - car.yaw;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    // turning right = negative yaw delta = positive steer
    c.steer = THREE.MathUtils.clamp(-diff * 2.6, -1, 1);

    // target speed from max curvature in the braking window
    let maxK = 0;
    const window = Math.round((25 + speed * 1.4) / step);
    for (let i = 4; i < window; i += 3) maxK = Math.max(maxK, Math.abs(track.curv[track.wrap(idx + i)]));
    const latLimit = 27 * this.skill;
    const vCorner = Math.sqrt(latLimit / Math.max(maxK, 1e-4));
    const vTarget = Math.min(56 * this.skill, vCorner);
    c.throttle = speed < vTarget ? 1 : 0;
    c.brake = speed > vTarget + 3 ? Math.min(1, (speed - vTarget) / 10) : 0;
    c.drift = false;
    // occasional nitro on straights when trailing
    c.boost = maxK < 0.004 && car.nitro > 0.25 && (leaderGap < -40 || this.rng() < 0.002);
    // AI earns a trickle of nitro so it can respond
    car.nitro = Math.min(1, car.nitro + dt * 0.02);
  }
}
