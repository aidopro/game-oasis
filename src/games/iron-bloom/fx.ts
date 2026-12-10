// Shared-style VFX kit (adapted copy of NEON WARDEN fx.ts; vertical impact rings added).
import * as THREE from 'three';

// seeded RNG (mulberry32) so effects/gameplay stay reproducible per run
let seed = 20261210;
export const reseed = (s: number) => (seed = s);
export function rand(): number {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export const rr = (a: number, b: number) => a + (b - a) * rand();

let glowTex: THREE.Texture | null = null;
/** Soft radial falloff sprite shared by glow cards, muzzle flashes and floor light pools. */
export function glowTexture(): THREE.Texture {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  gr.addColorStop(0.6, 'rgba(255,255,255,0.12)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  glowTex = new THREE.CanvasTexture(c);
  glowTex.colorSpace = THREE.SRGBColorSpace;
  return glowTex;
}

/** Pooled point particles. Additive = sparks/embers, normal = smoke. Zero allocation per frame. */
class Pool {
  readonly points: THREE.Points;
  private life: Float32Array;
  private max: Float32Array;
  private vel: Float32Array;
  private base: Float32Array;
  private rgb: Float32Array;
  private pos: Float32Array;
  private col: Float32Array;
  private size: Float32Array;
  private alpha: Float32Array;
  private cur = 0;
  constructor(readonly n: number, additive: boolean, private grav: number, private drag: number, private grow: number, scale: number) {
    this.life = new Float32Array(n);
    this.max = new Float32Array(n).fill(1);
    this.vel = new Float32Array(n * 3);
    this.base = new Float32Array(n);
    this.rgb = new Float32Array(n * 3);
    this.pos = new Float32Array(n * 3).fill(-999);
    this.col = new Float32Array(n * 3);
    this.size = new Float32Array(n);
    this.alpha = new Float32Array(n);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    const m = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexColors: true,
      uniforms: { uScale: { value: scale } },
      vertexShader: `attribute float aSize; attribute float aAlpha; uniform float uScale; varying vec3 vC; varying float vA;
        void main(){ vC = color; vA = aAlpha; vec4 mv = modelViewMatrix * vec4(position,1.0);
        gl_PointSize = aSize * uScale / max(0.5, -mv.z); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying vec3 vC; varying float vA;
        void main(){ vec2 d = gl_PointCoord - 0.5; float r = dot(d,d) * 4.0; float a = clamp(1.0 - r, 0.0, 1.0);
        a *= a; if (a * vA < 0.003) discard; gl_FragColor = vec4(vC * (0.6 + a), a * vA); }`,
    });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }
  setScale(s: number) {
    (this.points.material as THREE.ShaderMaterial).uniforms.uScale.value = s;
  }
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, r: number, g: number, b: number) {
    const i = this.cur;
    this.cur = (this.cur + 1) % this.n;
    this.life[i] = life;
    this.max[i] = life;
    this.pos[i * 3] = x;
    this.pos[i * 3 + 1] = y;
    this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx;
    this.vel[i * 3 + 1] = vy;
    this.vel[i * 3 + 2] = vz;
    this.base[i] = size;
    this.rgb[i * 3] = r;
    this.rgb[i * 3 + 1] = g;
    this.rgb[i * 3 + 2] = b;
  }
  update(dt: number) {
    const k = Math.exp(-this.drag * dt);
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) {
        this.alpha[i] = 0;
        continue;
      }
      this.life[i] -= dt;
      const j = i * 3;
      this.vel[j + 1] -= this.grav * dt;
      this.vel[j] *= k;
      this.vel[j + 1] *= k;
      this.vel[j + 2] *= k;
      this.pos[j] += this.vel[j] * dt;
      this.pos[j + 1] += this.vel[j + 1] * dt;
      this.pos[j + 2] += this.vel[j + 2] * dt;
      if (this.pos[j + 1] < 0.04 && this.grav > 0) {
        this.pos[j + 1] = 0.04;
        this.vel[j + 1] *= -0.35;
      }
      const t = 1 - this.life[i] / this.max[i];
      // hot-to-cool color ramp: white-hot early, settles to the base tint
      const heat = Math.max(0, 1 - t * 3);
      this.col[j] = this.rgb[j] + heat * 0.8;
      this.col[j + 1] = this.rgb[j + 1] + heat * 0.8;
      this.col[j + 2] = this.rgb[j + 2] + heat * 0.8;
      this.size[i] = this.base[i] * (1 + t * this.grow);
      this.alpha[i] = this.grow > 0 ? Math.sin(Math.PI * Math.min(1, t * 1.2)) * 0.8 : 1 - t * t;
    }
    const a = this.points.geometry.attributes;
    a.position.needsUpdate = a.color.needsUpdate = a.aSize.needsUpdate = a.aAlpha.needsUpdate = true;
  }
  clear() {
    this.life.fill(0);
  }
}

/** Instanced glowing debris shards with floor bounce. */
class Shards {
  readonly mesh: THREE.InstancedMesh;
  private p: Float32Array;
  private v: Float32Array;
  private rot: Float32Array;
  private life: Float32Array;
  private sz: Float32Array;
  private cur = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private s = new THREE.Vector3();
  private t = new THREE.Vector3();
  private c = new THREE.Color();
  constructor(readonly n: number) {
    const geo = new THREE.TetrahedronGeometry(0.2);
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: 0xffffff }), n);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.p = new Float32Array(n * 3);
    this.v = new Float32Array(n * 3);
    this.rot = new Float32Array(n * 3);
    this.life = new Float32Array(n);
    this.sz = new Float32Array(n);
    this.m.makeScale(0, 0, 0);
    for (let i = 0; i < n; i++) {
      this.mesh.setMatrixAt(i, this.m);
      this.mesh.setColorAt(i, this.c.setRGB(1, 1, 1));
    }
  }
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, r: number, g: number, b: number) {
    const i = this.cur;
    this.cur = (this.cur + 1) % this.n;
    this.p.set([x, y, z], i * 3);
    this.v.set([vx, vy, vz], i * 3);
    this.rot.set([rand() * 6, rand() * 6, rand() * 6], i * 3);
    this.life[i] = rr(0.7, 1.3);
    this.sz[i] = size;
    this.mesh.setColorAt(i, this.c.setRGB(r, g, b));
    this.mesh.instanceColor!.needsUpdate = true;
  }
  update(dt: number) {
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      const j = i * 3;
      this.v[j + 1] -= 22 * dt;
      this.p[j] += this.v[j] * dt;
      this.p[j + 1] += this.v[j + 1] * dt;
      this.p[j + 2] += this.v[j + 2] * dt;
      if (this.p[j + 1] < 0.08) {
        this.p[j + 1] = 0.08;
        this.v[j + 1] *= -0.4;
        this.v[j] *= 0.6;
        this.v[j + 2] *= 0.6;
      }
      this.rot[j] += dt * 9;
      this.rot[j + 1] += dt * 7;
      const s = this.life[i] > 0 ? this.sz[i] * Math.min(1, this.life[i] * 2.5) : 0;
      this.q.setFromEuler(this.e.set(this.rot[j], this.rot[j + 1], this.rot[j + 2]));
      this.m.compose(this.t.set(this.p[j], this.p[j + 1], this.p[j + 2]), this.q, this.s.set(s, s * 1.8, s));
      this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  clear() {
    this.m.makeScale(0, 0, 0);
    for (let i = 0; i < this.n; i++) {
      this.life[i] = 0;
      this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

type Ring = { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; t: number; dur: number; r0: number; r1: number };

/** Layered combat VFX: sparks + smoke + shards + floor shock rings + pooled flash lights. */
export class Fx {
  readonly group = new THREE.Group();
  readonly sparks = new Pool(1400, true, 9, 2.2, 0, 520);
  readonly embers = new Pool(500, true, -1.2, 0.8, 0, 520);
  readonly smoke = new Pool(260, false, -0.6, 1.4, 2.5, 520);
  readonly shards = new Shards(220);
  private rings: Ring[] = [];
  private lights: { l: THREE.PointLight; t: number; peak: number }[] = [];
  private c = new THREE.Color();

  constructor() {
    this.group.add(this.smoke.points, this.sparks.points, this.embers.points, this.shards.mesh);
    const geo = new THREE.RingGeometry(0.82, 1, 64);
    geo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 14; i++) {
      const mat = new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      mesh.renderOrder = 4;
      this.group.add(mesh);
      this.rings.push({ mesh, mat, t: 1, dur: 1, r0: 0, r1: 1 });
    }
    for (let i = 0; i < 3; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 16, 2);
      this.group.add(l);
      this.lights.push({ l, t: 1, peak: 0 });
    }
  }

  setScale(px: number) {
    this.sparks.setScale(px);
    this.embers.setScale(px);
    this.smoke.setScale(px);
  }

  ring(x: number, z: number, r0: number, r1: number, dur: number, color: number, k = 2.5, y = 0.06, vertical = false) {
    const r = this.rings.find((q) => q.t >= q.dur) ?? this.rings[0];
    r.t = 0;
    r.dur = dur;
    r.r0 = r0;
    r.r1 = r1;
    r.mat.color.set(color).multiplyScalar(k);
    r.mesh.position.set(x, y, z);
    r.mesh.rotation.x = vertical ? Math.PI / 2 : 0;
    r.mesh.visible = true;
  }

  light(x: number, y: number, z: number, color: number, peak: number) {
    const s = this.lights.reduce((a, b) => (a.t > b.t ? a : b));
    s.t = 0;
    s.peak = peak;
    s.l.color.set(color);
    s.l.position.set(x, y, z);
  }

  spark(x: number, y: number, z: number, n: number, speed: number, color: number, dirX = 0, dirZ = 0) {
    this.c.set(color);
    for (let i = 0; i < n; i++) {
      const a = rand() * Math.PI * 2;
      const s = speed * rr(0.3, 1);
      this.sparks.emit(x, y, z, Math.cos(a) * s + dirX * speed, rr(0.5, 1.6) * s * 0.6, Math.sin(a) * s + dirZ * speed, rr(0.18, 0.45), rr(0.1, 0.22), this.c.r, this.c.g, this.c.b);
    }
  }

  /** Big layered kill burst. size ~0.5 (minion) .. 3 (boss). */
  explode(x: number, y: number, z: number, color: number, size: number) {
    this.c.set(color);
    const { r, g, b } = this.c;
    const n = Math.floor(30 + size * 50);
    for (let i = 0; i < n; i++) {
      const a = rand() * Math.PI * 2;
      const up = rr(-0.2, 1);
      const s = rr(4, 13) * (0.6 + size * 0.4);
      this.sparks.emit(x, y, z, Math.cos(a) * s, up * s * 0.7, Math.sin(a) * s, rr(0.3, 0.8), rr(0.12, 0.3) * (0.8 + size * 0.2), r * 1.6, g * 1.6, b * 1.6);
    }
    for (let i = 0; i < 10 + size * 10; i++)
      this.embers.emit(x + rr(-0.5, 0.5), y, z + rr(-0.5, 0.5), rr(-2, 2), rr(1, 4), rr(-2, 2), rr(0.8, 1.8), rr(0.06, 0.12), 1.4, 0.6, 0.2);
    for (let i = 0; i < 6 + size * 6; i++)
      this.smoke.emit(x + rr(-0.6, 0.6) * size, y + rr(0, 0.6), z + rr(-0.6, 0.6) * size, rr(-1.5, 1.5), rr(0.6, 2), rr(-1.5, 1.5), rr(0.8, 1.6), rr(0.6, 1.1) * (0.7 + size * 0.4), 0.07, 0.06, 0.1);
    for (let i = 0; i < 6 + size * 8; i++) {
      const a = rand() * Math.PI * 2;
      const s = rr(4, 11);
      this.shards.emit(x, y, z, Math.cos(a) * s, rr(4, 10), Math.sin(a) * s, rr(0.5, 1.2) * (0.8 + size * 0.3), r * 2.2, g * 2.2, b * 2.2);
    }
    this.ring(x, z, 0.3, 2.5 + size * 2.5, 0.42 + size * 0.1, color, 3);
    this.ring(x, z, 0.2, 1.2 + size * 1.2, 0.25, 0xffffff, 2);
    this.light(x, y + 1, z, color, 25 + size * 30);
  }

  update(dt: number) {
    this.sparks.update(dt);
    this.embers.update(dt);
    this.smoke.update(dt);
    this.shards.update(dt);
    for (const r of this.rings) {
      if (r.t >= r.dur) continue;
      r.t += dt;
      const k = Math.min(1, r.t / r.dur);
      const e = 1 - Math.pow(1 - k, 3);
      const s = r.r0 + (r.r1 - r.r0) * e;
      r.mesh.scale.set(s, 1, s);
      r.mat.opacity = (1 - k) * (1 - k);
      if (k >= 1) r.mesh.visible = false;
    }
    for (const s of this.lights) {
      s.t += dt;
      s.l.intensity = s.t < 0.35 ? s.peak * Math.pow(1 - s.t / 0.35, 2) : 0;
    }
  }

  clear() {
    this.sparks.clear();
    this.embers.clear();
    this.smoke.clear();
    this.shards.clear();
    for (const r of this.rings) {
      r.t = r.dur;
      r.mesh.visible = false;
    }
    for (const s of this.lights) s.t = 1;
  }
}
