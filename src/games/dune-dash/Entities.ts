import * as THREE from 'three';
import { LANE, canvasTex, hash, glowTex } from './World';

/** Pooled obstacles & pickups placed on the 3 lanes. `s` = track metre; world z = dist - s. */
export type Kind = 'wall' | 'beam' | 'pillar' | 'gap' | 'crystal' | 'magnet' | 'shield';
export type Ent = {
  kind: Kind;
  lane: number;
  s: number;
  y: number;
  active: boolean;
  mesh: THREE.Object3D;
  /** pickup pulled by magnet: world-space offset overrides */
  pull: number;
  px: number;
  py: number;
};
/** collision boxes relative to lane centre / ground: [halfX, y0, y1, halfZ] */
export const HIT: Record<'wall' | 'beam' | 'pillar' | 'gap', [number, number, number, number]> = {
  wall: [1.0, 0, 1.05, 0.45],
  beam: [1.15, 1.05, 3.4, 0.35],
  pillar: [0.72, 0, 4, 0.7],
  gap: [1.05, -9, 0.02, 1.5],
};
export const GAP_LEN = 3;

const POOL: Record<Kind, number> = { wall: 10, beam: 8, pillar: 10, gap: 6, crystal: 70, magnet: 2, shield: 2 };

export class Track {
  ents: Ent[] = [];
  private nextS = 0;
  private lastPower = 0;
  constructor(scene: THREE.Scene, private rnd: () => number) {
    const k = buildKit();
    for (const kind of Object.keys(POOL) as Kind[])
      for (let i = 0; i < POOL[kind]; i++) {
        const mesh = k[kind]();
        mesh.visible = false;
        scene.add(mesh);
        this.ents.push({ kind, lane: 0, s: 0, y: 0, active: false, mesh, pull: 0, px: 0, py: 0 });
      }
  }
  reset() {
    for (const e of this.ents) {
      e.active = false;
      e.mesh.visible = false;
    }
    this.nextS = 45;
    this.lastPower = 0;
  }
  private take(kind: Kind, lane: number, s: number, y = 0) {
    const e = this.ents.find((e) => e.kind === kind && !e.active);
    if (!e) return null;
    Object.assign(e, { lane, s, y, active: true, pull: 0 });
    e.mesh.visible = true;
    e.mesh.scale.setScalar(1);
    return e;
  }

  private row(s: number, d: number) {
    const r = this.rnd;
    const free = Math.floor(r() * 3) - 1;
    const types: Kind[] = ['wall', 'pillar'];
    if (d > 0.08) types.push('beam');
    if (d > 0.18) types.push('gap');
    const arcOver: number[] = [];
    if (d > 0.3 && r() < 0.18 + d * 0.15) {
      // full row: everyone must act (jump or slide), no free lane
      const kind: Kind = r() < 0.5 ? 'wall' : 'beam';
      for (let l = -1; l <= 1; l++) this.take(kind, l, s);
      if (kind === 'wall') arcOver.push(free);
    } else {
      const blockN = d < 0.12 ? 1 : r() < 0.3 + d * 0.45 ? 2 : 1;
      const lanes = [-1, 0, 1].filter((l) => l !== free).sort(() => r() - 0.5).slice(0, blockN);
      for (const l of lanes) {
        const kind = types[Math.floor(r() * types.length)];
        this.take(kind, l, kind === 'gap' ? s - GAP_LEN / 2 : s);
        if (kind === 'wall' && r() < 0.5) arcOver.push(l);
      }
    }
    // rewards
    const sinceP = s - this.lastPower;
    if (sinceP > 260 && r() < 0.5) {
      this.lastPower = s;
      this.take(r() < 0.5 ? 'magnet' : 'shield', free, s - 8, 1);
    } else if (arcOver.length && r() < 0.7) {
      const l = arcOver[0];
      for (let i = -3; i <= 3; i++) this.take('crystal', l, s + i * 1.4, 1.2 + (1 - (i / 3.6) ** 2) * 1.6);
    } else if (r() < 0.75) {
      const n = 4 + Math.floor(r() * 4);
      for (let i = 0; i < n; i++) this.take('crystal', free, s - 6 - i * 2.2, 1);
    }
  }

  /** returns entities that just passed the player (for near-miss etc.) — not needed now */
  update(dist: number, t: number, difficulty: number) {
    while (this.nextS < dist + 150) {
      const gap = THREE.MathUtils.lerp(30, 14, difficulty) + this.rnd() * 6;
      this.row(this.nextS, difficulty);
      this.nextS += gap;
    }
    for (const e of this.ents) {
      if (!e.active) continue;
      const z = dist - e.s;
      if (z > 12) {
        e.active = false;
        e.mesh.visible = false;
        continue;
      }
      const m = e.mesh;
      if (e.pull > 0) {
        m.position.set(e.px, e.py, Math.min(z, 0.2));
      } else m.position.set(e.lane * LANE, e.y, z);
      if (e.kind === 'crystal' || e.kind === 'magnet' || e.kind === 'shield') {
        m.rotation.y = t * 2.4 + e.s;
        if (e.pull <= 0) m.position.y = e.y + Math.sin(t * 3 + e.s) * 0.12;
      }
    }
  }
}

// ------------------------------------------------------------------ models
function buildKit(): Record<Kind, () => THREE.Object3D> {
  const stoneTex = canvasTex(256, (g, s) => {
    g.fillStyle = '#d2a878';
    g.fillRect(0, 0, s, s);
    for (let r = 0; r < 4; r++)
      for (let c = 0; c < 3; c++) {
        g.fillStyle = `hsl(${28 + hash(r * 4 + c) * 8},40%,${55 + hash(r + c * 9) * 12}%)`;
        g.fillRect(c * (s / 3) + ((r % 2) * s) / 6 + 3, r * (s / 4) + 3, s / 3 - 6, s / 4 - 6);
      }
    for (let i = 0; i < 2500; i++) {
      g.fillStyle = `rgba(${hash(i) > 0.5 ? '255,240,210' : '80,50,30'},${0.1 + hash(i * 3) * 0.15})`;
      g.fillRect(hash(i * 7) * s, hash(i * 13) * s, 2, 2);
    }
  });
  const stone = new THREE.MeshStandardMaterial({ map: stoneTex, roughness: 0.85 });
  const darkStone = new THREE.MeshStandardMaterial({ map: stoneTex, color: 0xb08a6a, roughness: 0.9 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xe0ad4c, metalness: 1, roughness: 0.28 });
  const teal = new THREE.MeshStandardMaterial({ color: 0x1aa5a8, emissive: 0x0b6f78, emissiveIntensity: 0.6, roughness: 0.3, metalness: 0.2 });
  const bannerTex = canvasTex(256, (g, s) => {
    g.fillStyle = '#b3242f';
    g.fillRect(0, 0, s, s);
    g.fillStyle = '#f0c35a';
    g.fillRect(0, 10, s, 8);
    g.fillRect(0, s - 34, s, 8);
    g.save();
    g.translate(s / 2, s / 2 - 10);
    for (let i = 0; i < 8; i++) {
      g.rotate(Math.PI / 4);
      g.fillRect(-4, 14, 8, 44);
    }
    g.beginPath();
    g.arc(0, 0, 18, 0, Math.PI * 2);
    g.fill();
    g.restore();
    for (let x = 0; x < s; x += 16) {
      g.beginPath();
      g.moveTo(x, s - 22);
      g.lineTo(x + 8, s);
      g.lineTo(x + 16, s - 22);
      g.fill();
    }
  });
  const banner = new THREE.MeshStandardMaterial({ map: bannerTex, roughness: 0.9, side: THREE.DoubleSide });
  const box = (w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    b.position.set(x, y, z);
    b.castShadow = b.receiveShadow = true;
    b.renderOrder = 2;
    return b;
  };
  const glow = (hex: number, sc: number, o = 0.8) => {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: hex, transparent: true, opacity: o, blending: THREE.AdditiveBlending, depthWrite: false }));
    sp.scale.setScalar(sc);
    return sp;
  };
  const crystalGeo = new THREE.OctahedronGeometry(0.32);
  crystalGeo.scale(0.8, 1.35, 0.8);
  const crystalMat = new THREE.MeshPhysicalMaterial({
    color: 0x7af7ff,
    emissive: 0x29d8ff,
    emissiveIntensity: 0.7,
    roughness: 0.05,
    clearcoat: 1,
    iridescence: 0.6,
    flatShading: true,
  });
  const innerMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.2, 2.2, 2.6) });
  const innerGeo = new THREE.OctahedronGeometry(0.13);

  return {
    wall() {
      const g = new THREE.Group();
      g.add(box(2.1, 0.95, 0.85, stone, 0, 0.475));
      g.add(box(2.24, 0.14, 0.95, darkStone, 0, 1.0));
      for (let i = -2; i <= 2; i++) g.add(box(0.22, 0.22, 0.05, teal, i * 0.4, 0.55, 0.44));
      g.add(box(0.5, 0.3, 0.5, darkStone, 1.25, 0.15, 0.3));
      return g;
    },
    beam() {
      const g = new THREE.Group();
      for (const sx of [-1, 1]) {
        const p = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 3.9, 10), gold);
        p.position.set(sx * 1.2, 1.95, 0);
        p.castShadow = true;
        p.renderOrder = 2;
        g.add(p);
      }
      g.add(box(2.7, 0.55, 0.6, stone, 0, 3.55));
      g.add(box(2.85, 0.12, 0.7, gold, 0, 3.86));
      const cloth = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 2.3, 6, 6), banner);
      cloth.position.set(0, 2.2, 0.05);
      cloth.castShadow = true;
      cloth.renderOrder = 2;
      g.add(cloth);
      return g;
    },
    pillar() {
      const g = new THREE.Group();
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.74, 3.4, 14), stone);
      c.position.y = 1.7;
      c.castShadow = c.receiveShadow = true;
      c.renderOrder = 2;
      g.add(c);
      const top = new THREE.Mesh(new THREE.ConeGeometry(0.66, 0.9, 14, 1, true), stone);
      top.position.y = 3.6;
      top.rotation.z = 0.5;
      top.scale.y = 0.5;
      top.renderOrder = 2;
      g.add(top);
      g.add(box(1.7, 0.4, 1.7, darkStone, 0, 0.2));
      g.add(box(0.5, 0.35, 0.45, darkStone, 0.9, 0.18, 0.7));
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.7, 0.06, 6, 20), gold);
      band.rotation.x = Math.PI / 2;
      band.position.y = 2.6;
      g.add(band);
      return g;
    },
    gap() {
      const g = new THREE.Group();
      // painted-depth pit: far wall catches light, falls off into darkness toward the near lip
      const pit = new THREE.Mesh(
        new THREE.PlaneGeometry(2.2, GAP_LEN),
        new THREE.ShaderMaterial({
          polygonOffset: true,
          polygonOffsetFactor: -2,
          polygonOffsetUnits: -2,
          vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
          fragmentShader: `varying vec2 vUv; void main(){
            float far = smoothstep(0.62, 1.0, vUv.y);
            float side = smoothstep(0.0, 0.12, vUv.x) * smoothstep(1.0, 0.88, vUv.x);
            vec3 wall = mix(vec3(0.05,0.025,0.01), vec3(0.55,0.33,0.17), far*far);
            vec3 c = mix(vec3(0.16,0.09,0.04), wall, side);
            gl_FragColor = vec4(c, 1.0); }`,
        }),
      );
      pit.rotation.x = -Math.PI / 2;
      pit.position.y = 0.012;
      g.add(pit);
      for (const sz of [-1, 1])
        for (let i = 0; i < 4; i++) {
          const b = box(0.5 + hash(i + sz) * 0.3, 0.16, 0.3, darkStone, -0.8 + i * 0.55, 0.04, sz * (GAP_LEN / 2 + 0.1));
          b.rotation.y = (hash(i * 3 + sz) - 0.5) * 0.5;
          g.add(b);
        }
      return g;
    },
    crystal() {
      const g = new THREE.Group();
      const m = new THREE.Mesh(crystalGeo, crystalMat);
      m.castShadow = true;
      g.add(m);
      g.add(new THREE.Mesh(innerGeo, innerMat));
      g.add(glow(0x5fe8ff, 1.3, 0.3));
      return g;
    },
    magnet() {
      const g = new THREE.Group();
      const red = new THREE.MeshStandardMaterial({ color: 0xe0303a, emissive: 0x801018, emissiveIntensity: 0.8, roughness: 0.3, metalness: 0.3 });
      const arc = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.12, 10, 20, Math.PI), red);
      arc.rotation.z = Math.PI;
      g.add(arc);
      for (const sx of [-1, 1]) {
        const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.22, 12), new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.2 }));
        tip.position.set(sx * 0.34, 0.11, 0);
        g.add(tip);
      }
      g.add(glow(0xff5060, 2.2, 0.7));
      return g;
    },
    shield() {
      const g = new THREE.Group();
      const hex = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.12, 6), gold);
      hex.rotation.x = Math.PI / 2;
      g.add(hex);
      const core = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.16, 6), new THREE.MeshStandardMaterial({ color: 0x2c7dff, emissive: 0x3a8cff, emissiveIntensity: 2.2 }));
      core.rotation.x = Math.PI / 2;
      g.add(core);
      g.add(glow(0x4aa0ff, 2.2, 0.7));
      return g;
    },
  };
}
