import * as THREE from 'three';

type Particle = { life: number; max: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; size: number; r: number; g: number; b: number };

/** Pooled point-sprite particles (smoke / sparks) with soft round sprites. */
class ParticlePool {
  readonly points: THREE.Points;
  private readonly ps: Particle[] = [];
  private cursor = 0;
  private readonly pos: Float32Array;
  private readonly col: Float32Array;
  private readonly size: Float32Array;
  private readonly alpha: Float32Array;

  constructor(readonly count: number, additive: boolean, private readonly gravity: number, private readonly grow: number) {
    this.pos = new Float32Array(count * 3);
    this.col = new Float32Array(count * 3);
    this.size = new Float32Array(count);
    this.alpha = new Float32Array(count);
    for (let i = 0; i < count; i++) this.ps.push({ life: 0, max: 1, x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0, size: 1, r: 1, g: 1, b: 1 });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexColors: true,
      uniforms: { uScale: { value: 600 } },
      vertexShader: `
        attribute float aSize; attribute float aAlpha; uniform float uScale;
        varying vec3 vCol; varying float vA;
        void main(){ vCol = color; vA = aAlpha;
          vec4 mv = modelViewMatrix * vec4(position,1.0);
          gl_PointSize = aSize * uScale / max(0.1, -mv.z);
          gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `
        varying vec3 vCol; varying float vA;
        void main(){ vec2 d = gl_PointCoord - 0.5; float r = dot(d,d)*4.0;
          float a = clamp(1.0 - r, 0.0, 1.0); a = a*a;
          gl_FragColor = vec4(vCol, a * vA); }`,
    });
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false;
  }

  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, r: number, g: number, b: number): void {
    const p = this.ps[this.cursor];
    this.cursor = (this.cursor + 1) % this.count;
    p.life = life; p.max = life; p.x = x; p.y = y; p.z = z; p.vx = vx; p.vy = vy; p.vz = vz; p.size = size; p.r = r; p.g = g; p.b = b;
  }

  update(dt: number, fade: (t: number) => number): void {
    for (let i = 0; i < this.count; i++) {
      const p = this.ps[i];
      if (p.life <= 0) {
        this.alpha[i] = 0;
        this.pos[i * 3 + 1] = -999;
        continue;
      }
      p.life -= dt;
      p.vy -= this.gravity * dt;
      p.vx *= 1 - dt * 1.5;
      p.vz *= 1 - dt * 1.5;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.y < 0.05 && this.gravity > 0) { p.y = 0.05; p.vy *= -0.3; }
      const t = 1 - p.life / p.max;
      this.pos.set([p.x, p.y, p.z], i * 3);
      this.col.set([p.r, p.g, p.b], i * 3);
      this.size[i] = p.size * (1 + t * this.grow);
      this.alpha[i] = fade(t);
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.color.needsUpdate = true;
    g.attributes.aSize.needsUpdate = true;
    g.attributes.aAlpha.needsUpdate = true;
  }

  clear(): void {
    for (const p of this.ps) p.life = 0;
  }
}

/** Skid marks as a ring buffer of instanced dark quads laid on the road. */
class SkidMarks {
  readonly mesh: THREE.InstancedMesh;
  private cursor = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly s = new THREE.Vector3(1, 1, 1);
  private readonly p = new THREE.Vector3();

  constructor(private readonly count: number) {
    const geo = new THREE.PlaneGeometry(0.32, 0.9);
    geo.rotateX(-Math.PI / 2);
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: '#050507', transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }), count);
    this.mesh.frustumCulled = false;
    this.clear();
  }

  add(x: number, y: number, z: number, yaw: number): void {
    this.p.set(x, y + 0.035, z);
    this.q.setFromEuler(this.e.set(0, yaw, 0));
    this.mesh.setMatrixAt(this.cursor, this.m.compose(this.p, this.q, this.s));
    this.cursor = (this.cursor + 1) % this.count;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  clear(): void {
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < this.count; i++) this.mesh.setMatrixAt(i, zero);
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

export const TIER_COLORS = [
  [1, 1, 1],
  [0.3, 0.85, 1.0],
  [1.0, 0.35, 0.8],
  [1.0, 0.75, 0.2],
];

export class Effects {
  readonly root = new THREE.Group();
  private readonly smoke = new ParticlePool(420, false, -0.6, 3.2);
  private readonly sparks = new ParticlePool(360, true, 9, -0.6);
  private readonly skids = new SkidMarks(1400);
  private readonly tmp = new THREE.Vector3();

  constructor(private readonly rng: () => number) {
    this.root.add(this.skids.mesh, this.smoke.points, this.sparks.points);
  }

  /** Tyre smoke + skid quad at a world wheel position. */
  tyre(x: number, y: number, z: number, yaw: number, vx: number, vz: number, intensity: number, skid: boolean): void {
    const r = this.rng;
    if (r() < intensity) {
      const c = 0.55 + r() * 0.2;
      this.smoke.emit(x, y + 0.3, z, vx * 0.25 + (r() - 0.5) * 2, 0.6 + r() * 0.8, vz * 0.25 + (r() - 0.5) * 2, 1.1 + r() * 0.9, 1.4 + r() * 0.8, c, c * 0.92, c * 1.05);
    }
    if (skid) this.skids.add(x, y, z, yaw);
  }

  driftSparks(x: number, y: number, z: number, vx: number, vz: number, tier: number): void {
    const [cr, cg, cb] = TIER_COLORS[tier];
    const r = this.rng;
    for (let i = 0; i < tier + 1; i++) {
      this.sparks.emit(x, y + 0.15, z, vx * 0.4 + (r() - 0.5) * 6, 1.5 + r() * 3, vz * 0.4 + (r() - 0.5) * 6, 0.25 + r() * 0.25, 0.22, cr * 3, cg * 3, cb * 3);
    }
  }

  impact(x: number, y: number, z: number, strength: number): void {
    const r = this.rng;
    const n = Math.round(12 + strength * 40);
    for (let i = 0; i < n; i++) {
      this.tmp.set(r() - 0.5, r() * 0.8, r() - 0.5).normalize().multiplyScalar(6 + r() * 14 * strength);
      this.sparks.emit(x, y + 0.6, z, this.tmp.x, this.tmp.y, this.tmp.z, 0.3 + r() * 0.45, 0.3, 4, 2.4, 0.8);
    }
    for (let i = 0; i < 6; i++) this.smoke.emit(x, y + 0.5, z, (r() - 0.5) * 3, 1 + r(), (r() - 0.5) * 3, 1.4, 2.2, 0.4, 0.38, 0.42);
  }

  boostBurst(x: number, y: number, z: number, vx: number, vz: number): void {
    const r = this.rng;
    this.sparks.emit(x, y + 0.4, z, -vx * 0.15 + (r() - 0.5) * 2, r() * 1.2, -vz * 0.15 + (r() - 0.5) * 2, 0.22, 0.5, 3, 1.6, 0.6);
  }

  update(dt: number): void {
    this.smoke.update(dt, (t) => (t < 0.12 ? t / 0.12 : 1 - t) * 0.42);
    this.sparks.update(dt, (t) => 1 - t);
  }

  clear(): void {
    this.smoke.clear();
    this.sparks.clear();
    this.skids.clear();
  }
}
