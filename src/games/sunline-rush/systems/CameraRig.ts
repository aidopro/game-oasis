import * as THREE from 'three';
import type { Car } from '../game/Car';

export class CameraRig {
  private readonly desired = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private readonly smoothLook = new THREE.Vector3();
  private camYaw = 0;
  private trauma = 0;
  private fovPunch = 0;
  private time = 0;
  /** 0 = chase, 1 = orbit showcase (title / results) */
  orbit = 0;

  constructor(private readonly camera: THREE.PerspectiveCamera) {}

  addTrauma(v: number): void {
    this.trauma = Math.min(1, this.trauma + v);
  }

  punchFov(deg: number): void {
    this.fovPunch = Math.min(14, this.fovPunch + deg);
  }

  snap(car: Car): void {
    this.camYaw = car.yaw;
    this.compute(car, 0);
    this.camera.position.copy(this.desired);
    this.smoothLook.copy(this.look);
    this.camera.lookAt(this.smoothLook);
  }

  private compute(car: Car, speed: number): void {
    const dist = 6.6 + speed * 0.035;
    const height = 2.55 + speed * 0.008;
    const sx = Math.sin(this.camYaw);
    const sz = Math.cos(this.camYaw);
    this.desired.set(car.position.x - sx * dist, car.position.y + height, car.position.z - sz * dist);
    this.look.set(car.position.x + sx * 5, car.position.y + 1.1, car.position.z + sz * 5);
  }

  update(dt: number, car: Car, boosting: boolean, reducedMotion: boolean): void {
    this.time += dt;
    const speed = car.speed;
    if (this.orbit > 0) {
      const a = this.time * 0.18 + car.yaw + 0.9;
      const ox = Math.sin(a);
      const oz = Math.cos(a);
      this.desired.set(car.position.x + ox * 9.5, car.position.y + 2.2, car.position.z + oz * 9.5);
      // shift the aim left of the car so it sits in the right third (menu lives on the left)
      const shift = this.camera.aspect > 1.2 ? 3.4 : 0;
      this.look.set(car.position.x + oz * shift, car.position.y + 0.9, car.position.z - ox * shift);
      this.camera.position.lerp(this.desired, 1 - Math.exp(-dt * 3));
      this.smoothLook.lerp(this.look, 1 - Math.exp(-dt * 4));
      this.camera.lookAt(this.smoothLook);
      this.setFov(52);
      return;
    }
    // follow a blend of heading and travel direction so drifts show the car's angle
    const travel = speed > 3 ? Math.atan2(car.velocity.x, car.velocity.z) : car.yaw;
    let target = car.yaw + angleDiff(car.yaw, travel) * 0.55;
    target = this.camYaw + angleDiff(this.camYaw, target);
    this.camYaw += (target - this.camYaw) * (1 - Math.exp(-dt * 5));
    this.compute(car, speed);
    this.camera.position.lerp(this.desired, 1 - Math.exp(-dt * 9));
    // keep camera above the road surface
    this.camera.position.y = Math.max(this.camera.position.y, car.position.y + 1.3);
    this.smoothLook.lerp(this.look, 1 - Math.exp(-dt * 14));
    this.camera.lookAt(this.smoothLook);

    if (!reducedMotion && this.trauma > 0) {
      const s = this.trauma * this.trauma;
      this.camera.rotateZ(Math.sin(this.time * 61) * 0.035 * s);
      this.camera.rotateX(Math.sin(this.time * 47 + 1.3) * 0.03 * s);
      this.camera.rotateY(Math.sin(this.time * 53 + 2.1) * 0.03 * s);
    }
    // high-speed micro vibration
    if (!reducedMotion && speed > 40) this.camera.rotateZ(Math.sin(this.time * 90) * 0.0012 * (speed - 40) / 20);
    this.trauma = Math.max(0, this.trauma - dt * 1.6);
    this.fovPunch *= Math.exp(-dt / 0.35);
    this.setFov(60 + Math.min(16, speed * 0.2) + (boosting ? 6 : 0) + this.fovPunch);
  }

  private setFov(f: number): void {
    // portrait screens: widen vertical FOV so the road ahead stays readable
    if (this.camera.aspect < 1) f *= 1.22;
    if (Math.abs(this.camera.fov - f) < 0.01) return;
    this.camera.fov += (f - this.camera.fov) * 0.15;
    this.camera.updateProjectionMatrix();
  }
}

function angleDiff(a: number, b: number): number {
  return Math.atan2(Math.sin(b - a), Math.cos(b - a));
}
