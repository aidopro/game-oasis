import * as THREE from 'three';
import { starTex, glowTex } from './Scene';

/**
 * Board-space VFX (everything lives inside the board group so "down" is down the board):
 * crystal shards (instanced tetrahedra, HDR instance colours), star glints (points), line-blast beams,
 * prism-bomb shock ring, and two pooled flash lights. Zero allocation per frame.
 */
const SHARDS = 520;
const GLINTS = 360;

export class Fx {
  private shards: THREE.InstancedMesh;
  private sP = new Float32Array(SHARDS * 3);
  private sV = new Float32Array(SHARDS * 3);
  private sR = new Float32Array(SHARDS * 3);
  private sLife = new Float32Array(SHARDS);
  private sNext = 0;

  private gGeo = new THREE.BufferGeometry();
  private gP = new Float32Array(GLINTS * 3);
  private gV = new Float32Array(GLINTS * 3);
  private gC = new Float32Array(GLINTS * 3);
  private gS = new Float32Array(GLINTS);
  private gLife = new Float32Array(GLINTS);
  private gMax = new Float32Array(GLINTS);
  private gNext = 0;

  private beams: { m: THREE.Mesh; t: number; dir: number }[] = [];
  private rings: { m: THREE.Mesh; t: number }[] = [];
  private lights: { l: THREE.PointLight; t: number; k: number }[] = [];
  private m4 = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();
  private c = new THREE.Color();
  private c2 = new THREE.Color();

  constructor(parent: THREE.Object3D) {
    this.shards = new THREE.InstancedMesh(new THREE.TetrahedronGeometry(0.11), new THREE.MeshBasicMaterial({ color: 0xffffff }), SHARDS);
    this.shards.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.shards.frustumCulled = false;
    for (let i = 0; i < SHARDS; i++) {
      this.shards.setMatrixAt(i, this.m4.makeScale(0, 0, 0));
      this.shards.setColorAt(i, this.c.setRGB(1, 1, 1));
    }
    parent.add(this.shards);

    this.gGeo.setAttribute('position', new THREE.BufferAttribute(this.gP, 3).setUsage(THREE.DynamicDrawUsage));
    this.gGeo.setAttribute('color', new THREE.BufferAttribute(this.gC, 3).setUsage(THREE.DynamicDrawUsage));
    this.gGeo.setAttribute('size', new THREE.BufferAttribute(this.gS, 1).setUsage(THREE.DynamicDrawUsage));
    const glints = new THREE.Points(
      this.gGeo,
      new THREE.ShaderMaterial({
        uniforms: { uMap: { value: starTex }, uScale: { value: 300 } },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: `attribute float size; attribute vec3 color; uniform float uScale; varying vec3 vC;
          void main(){ vC = color; vec4 mv = modelViewMatrix*vec4(position,1.); gl_PointSize = size * uScale / -mv.z; gl_Position = projectionMatrix*mv; }`,
        fragmentShader: `uniform sampler2D uMap; varying vec3 vC; void main(){ vec4 t = texture2D(uMap, gl_PointCoord); gl_FragColor = vec4(vC * t.a * 0.55, t.a); }`,
      }),
    );
    glints.frustumCulled = false;
    parent.add(glints);
    this.glintMat = glints.material as THREE.ShaderMaterial;

    const beamMat = new THREE.ShaderMaterial({
      uniforms: { uCol: { value: new THREE.Color() }, uA: { value: 1 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `uniform vec3 uCol; uniform float uA; varying vec2 vUv;
        void main(){ float y = abs(vUv.y-0.5)*2.0; float core = exp(-y*y*40.0); float body = exp(-y*y*5.0);
          float ends = smoothstep(0.0,0.06,vUv.x)*smoothstep(1.0,0.94,vUv.x);
          vec3 c = uCol*body*0.9 + vec3(1.0)*core*0.9; gl_FragColor = vec4(c*uA*ends, 1.0); }`,
    });
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(9.6, 1.1), beamMat.clone());
      m.visible = false;
      m.position.z = 0.9;
      parent.add(m);
      this.beams.push({ m, t: 1, dir: 0 });
    }
    const ringMat = new THREE.ShaderMaterial({
      uniforms: { uA: { value: 1 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `uniform float uA; varying vec2 vUv;
        void main(){ vec2 p = vUv-0.5; float r = length(p)*2.0; float a = atan(p.y,p.x);
          float band = exp(-pow(max(0.0001,abs(r-0.86))*14.0, 2.0));
          vec3 rainbow = 0.55 + 0.45*cos(6.2831*(a/6.2831 + vec3(0.0,0.33,0.67)));
          gl_FragColor = vec4((rainbow*0.9 + 0.2)*band*uA, 1.0); }`,
    });
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), ringMat.clone());
      m.visible = false;
      m.position.z = 1;
      parent.add(m);
      this.rings.push({ m, t: 1 });
    }
    for (let i = 0; i < 2; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 9, 1.5);
      l.position.z = 2;
      parent.add(l);
      this.lights.push({ l, t: 1, k: 0 });
    }
    // soft board-wide wash sprite for big hits
    this.wash = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.wash.scale.setScalar(16);
    this.wash.position.z = 1.2;
    parent.add(this.wash);
  }
  private glintMat: THREE.ShaderMaterial;
  private wash: THREE.Sprite;

  setPixelScale(px: number) {
    this.glintMat.uniforms.uScale.value = px;
  }

  shatter(x: number, y: number, hex: number, n = 12, power = 1) {
    this.c.setHex(hex);
    for (let k = 0; k < n; k++) {
      const i = this.sNext;
      this.sNext = (this.sNext + 1) % SHARDS;
      const a = Math.random() * Math.PI * 2;
      const sp = (2 + Math.random() * 4.5) * power;
      this.sP.set([x + (Math.random() - 0.5) * 0.4, y + (Math.random() - 0.5) * 0.4, 0.5], i * 3);
      this.sV.set([Math.cos(a) * sp, Math.sin(a) * sp + 3, 2 + Math.random() * 5], i * 3);
      this.sR.set([Math.random() * 6, Math.random() * 6, Math.random() * 6], i * 3);
      this.sLife[i] = 0.55 + Math.random() * 0.45;
      const hot = 0.85 + Math.random() * 0.35;
      this.shards.setColorAt(i, this.c2.setRGB(this.c.r * hot + 0.15, this.c.g * hot + 0.15, this.c.b * hot + 0.15));
    }
    this.glints(x, y, hex, Math.ceil(n * 0.4), 3.5 * power, 0.45);
    if (this.shards.instanceColor) this.shards.instanceColor.needsUpdate = true;
  }

  glints(x: number, y: number, hex: number, n: number, speed = 3, size = 0.6, inward = false) {
    this.c.setHex(hex);
    for (let k = 0; k < n; k++) {
      const i = this.gNext;
      this.gNext = (this.gNext + 1) % GLINTS;
      const a = Math.random() * Math.PI * 2;
      const sp = speed * (0.4 + Math.random() * 0.8);
      if (inward) {
        const r = 1.3 + Math.random() * 0.6;
        this.gP.set([x + Math.cos(a) * r, y + Math.sin(a) * r, 0.8], i * 3);
        this.gV.set([-Math.cos(a) * r * 3.2, -Math.sin(a) * r * 3.2, 0], i * 3);
        this.gMax[i] = this.gLife[i] = 0.3;
      } else {
        this.gP.set([x, y, 0.7], i * 3);
        this.gV.set([Math.cos(a) * sp, Math.sin(a) * sp, Math.random() * 2], i * 3);
        this.gMax[i] = this.gLife[i] = 0.35 + Math.random() * 0.5;
      }
      const w = 0.35;
      this.gC.set([this.c.r * 2.4 + w, this.c.g * 2.4 + w, this.c.b * 2.4 + w], i * 3);
      this.gS[i] = size * (0.6 + Math.random() * 0.8);
    }
  }

  beam(x: number, y: number, horizontal: boolean, hex: number) {
    const b = this.beams.find((b) => b.t >= 1) ?? this.beams[0];
    b.t = 0;
    b.dir = horizontal ? 0 : 1;
    b.m.visible = true;
    b.m.rotation.z = horizontal ? 0 : Math.PI / 2;
    b.m.position.x = horizontal ? 0 : x;
    b.m.position.y = horizontal ? y : 0;
    ((b.m.material as THREE.ShaderMaterial).uniforms.uCol.value as THREE.Color).setHex(hex);
    for (let k = 0; k < 8; k++) {
      const p = -3.5 + k;
      this.glints(horizontal ? p : x, horizontal ? y : p, hex, 1, 2, 0.4);
    }
    this.flash(x, y, hex, 6);
  }

  ring(x: number, y: number) {
    const r = this.rings.find((r) => r.t >= 1) ?? this.rings[0];
    r.t = 0;
    r.m.visible = true;
    r.m.position.x = x;
    r.m.position.y = y;
    this.flash(x, y, 0xffffff, 10);
    this.wash.material.opacity = 0.12;
  }

  flash(x: number, y: number, hex: number, k = 25) {
    const L = this.lights[0].t > this.lights[1].t ? this.lights[0] : this.lights[1];
    L.t = 0;
    L.k = k;
    L.l.color.setHex(hex);
    L.l.position.x = x;
    L.l.position.y = y;
  }

  update(dt: number) {
    for (let i = 0; i < SHARDS; i++) {
      if (this.sLife[i] <= 0) continue;
      this.sLife[i] -= dt;
      const o = i * 3;
      this.sV[o + 1] -= 16 * dt;
      this.sV[o] *= 1 - dt * 1.5;
      this.sV[o + 2] -= 6 * dt;
      this.sP[o] += this.sV[o] * dt;
      this.sP[o + 1] += this.sV[o + 1] * dt;
      this.sP[o + 2] = Math.max(0.05, this.sP[o + 2] + this.sV[o + 2] * dt);
      const life = Math.max(0, this.sLife[i]);
      const sc = Math.min(1, life * 3);
      this.e.set(this.sR[o] * life * 4, this.sR[o + 1] * life * 4, this.sR[o + 2] * life * 4);
      this.q.setFromEuler(this.e);
      this.m4.compose(this.v.set(this.sP[o], this.sP[o + 1], this.sP[o + 2]), this.q, this.s.set(sc, sc * 1.6, sc));
      this.shards.setMatrixAt(i, this.m4);
    }
    this.shards.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < GLINTS; i++) {
      if (this.gLife[i] <= 0) {
        this.gS[i] = 0;
        continue;
      }
      this.gLife[i] -= dt;
      const o = i * 3;
      this.gP[o] += this.gV[o] * dt;
      this.gP[o + 1] += this.gV[o + 1] * dt;
      this.gP[o + 2] += this.gV[o + 2] * dt;
      this.gV[o] *= 1 - dt * 3;
      this.gV[o + 1] *= 1 - dt * 3;
      const f = Math.max(0, this.gLife[i] / this.gMax[i]);
      this.gS[i] *= f > 0.15 ? 1 : 0.8;
      if (this.gLife[i] <= 0) this.gS[i] = 0;
    }
    (this.gGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.gGeo.attributes.size as THREE.BufferAttribute).needsUpdate = true;
    (this.gGeo.attributes.color as THREE.BufferAttribute).needsUpdate = true;

    for (const b of this.beams) {
      if (b.t >= 1) continue;
      b.t = Math.min(1, b.t + dt / 0.42);
      const u = (b.m.material as THREE.ShaderMaterial).uniforms;
      // telegraph thin → punch wide → thin out
      const w = b.t < 0.15 ? 0.3 + b.t * 6 : 1.2 * (1 - (b.t - 0.15) / 0.85) + 0.05;
      b.m.scale.y = w;
      u.uA.value = b.t < 0.15 ? 1.2 : 1 - (b.t - 0.15) / 0.85;
      if (b.t >= 1) b.m.visible = false;
    }
    for (const r of this.rings) {
      if (r.t >= 1) continue;
      r.t = Math.min(1, r.t + dt / 0.6);
      const e = 1 - Math.pow(1 - r.t, 3);
      r.m.scale.setScalar(0.5 + e * 9);
      (r.m.material as THREE.ShaderMaterial).uniforms.uA.value = 1 - r.t;
      if (r.t >= 1) r.m.visible = false;
    }
    for (const L of this.lights) {
      if (L.t >= 1) {
        L.l.intensity = 0;
        continue;
      }
      L.t = Math.min(1, L.t + dt / 0.35);
      L.l.intensity = L.k * 0.35 * (1 - L.t) * (1 - L.t);
    }
    this.wash.material.opacity = Math.max(0, this.wash.material.opacity - dt * 1.2);
  }

  clear() {
    this.sLife.fill(0);
    this.gLife.fill(0);
    for (const b of this.beams) {
      b.t = 1;
      b.m.visible = false;
    }
    for (const r of this.rings) {
      r.t = 1;
      r.m.visible = false;
    }
    for (const L of this.lights) L.t = 1;
    for (let i = 0; i < SHARDS; i++) this.shards.setMatrixAt(i, this.m4.makeScale(0, 0, 0));
    this.shards.instanceMatrix.needsUpdate = true;
  }
}
