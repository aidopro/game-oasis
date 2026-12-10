import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

/** A fighter "frame": proportions, palette and stats. */
export type Frame = {
  name: string;
  tag: string;
  W: number; // torso bulk
  A: number; // arm length
  L: number; // leg length
  pad: number; // shoulder pad size
  head: 'visor' | 'dome' | 'horn' | 'crest';
  base: number;
  trim: number;
  glow: number;
  hp: number;
  speed: number;
  power: number;
};

export const PLAYER_FRAME: Frame = { name: 'IRON BLOOM', tag: '플레이어', W: 1, A: 1, L: 1, pad: 1.1, head: 'crest', base: 0x9aa6b8, trim: 0xd9a02a, glow: 0x3dffd0, hp: 120, speed: 1, power: 1 };

export const OPPONENTS: Frame[] = [
  { name: 'THORN-01', tag: '센티넬', W: 1, A: 1, L: 1, pad: 1, head: 'visor', base: 0x8a3428, trim: 0x2a2a30, glow: 0xff5a2a, hp: 100, speed: 0.95, power: 0.9 },
  { name: 'PETAL VX', tag: '라이트 스트라이커', W: 0.85, A: 1, L: 1.06, pad: 0.7, head: 'dome', base: 0xd47aa8, trim: 0xeeeef2, glow: 0xff4fd0, hp: 90, speed: 1.25, power: 0.9 },
  { name: 'BULB HAMMER', tag: '헤비 브루트', W: 1.35, A: 1.08, L: 0.9, pad: 1.6, head: 'horn', base: 0x9a8424, trim: 0x2c2c2c, glow: 0xffd23f, hp: 150, speed: 0.78, power: 1.35 },
  { name: 'IVY RAZOR', tag: '스트라이더', W: 0.95, A: 1.05, L: 1.2, pad: 0.9, head: 'crest', base: 0x2f7442, trim: 0x111a14, glow: 0x5dff8a, hp: 115, speed: 1.12, power: 1.05 },
  { name: 'CHROME LOTUS', tag: '가디언', W: 1.1, A: 1, L: 1, pad: 1.3, head: 'dome', base: 0xdfe4ec, trim: 0x2f6fff, glow: 0x4fd8ff, hp: 130, speed: 0.98, power: 1.1 },
  { name: 'NIGHTSHADE', tag: '레이스', W: 1, A: 1.12, L: 1.1, pad: 1.2, head: 'horn', base: 0x2e2050, trim: 0x0c0c12, glow: 0xb070ff, hp: 140, speed: 1.15, power: 1.25 },
];

/** Joint angles in radians. Fighter faces local +X. Shoulder/hip +: swing forward. Elbow +: bend up. Knee -: bend back. */
export type Pose = {
  y: number; lean: number; twist: number; head: number;
  lsh: number; lel: number; rsh: number; rel: number;
  lhip: number; lkn: number; rhip: number; rkn: number;
  fall: number;
};
export const NEUTRAL: Pose = { y: 0, lean: 0, twist: 0, head: 0, lsh: 0, lel: 0, rsh: 0, rel: 0, lhip: 0, lkn: 0, rhip: 0, rkn: 0, fall: 0 };
export const P = (p: Partial<Pose>): Pose => ({ ...NEUTRAL, ...p });
const KEYS = Object.keys(NEUTRAL) as (keyof Pose)[];
export function lerpPose(out: Pose, a: Pose, b: Pose, t: number): Pose {
  for (const k of KEYS) out[k] = a[k] + (b[k] - a[k]) * t;
  return out;
}

const metal = (color: number, roughness = 0.34, metalness = 0.86) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
const hdr = (hex: number, k: number) => new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(k) });
const rbox = (x: number, y: number, z: number, r = 0.05) => new RoundedBoxGeometry(x, y, z, 3, Math.min(r, x / 2.2, y / 2.2, z / 2.2));

/** Hierarchical procedural mech: beveled PBR plates over capsule limbs, emissive joints/visor/core. */
export class Mech {
  readonly root = new THREE.Group();
  readonly hips = new THREE.Group();
  readonly torso = new THREE.Group();
  readonly chest = new THREE.Group();
  readonly head = new THREE.Group();
  private sh: THREE.Group[] = [];
  private el: THREE.Group[] = [];
  private hp: THREE.Group[] = [];
  private kn: THREE.Group[] = [];
  readonly fistL = new THREE.Object3D();
  readonly fistR = new THREE.Object3D();
  readonly footR = new THREE.Object3D();
  readonly core = new THREE.Object3D();
  readonly hipH: number;
  private base: THREE.MeshStandardMaterial;
  private trim: THREE.MeshStandardMaterial;
  private glowMats: THREE.MeshBasicMaterial[] = [];
  private glowCol: THREE.Color;

  constructor(readonly f: Frame) {
    const { W, A, L } = f;
    this.base = metal(f.base, 0.32, 0.82);
    this.trim = metal(f.trim, 0.38, 0.9);
    const dark = metal(0x1c1d22, 0.5, 0.75);
    this.glowCol = new THREE.Color(f.glow);
    const glow = () => {
      const m = hdr(f.glow, 3);
      this.glowMats.push(m);
      return m;
    };
    const M = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D, x = 0, y = 0, z = 0) => {
      const mesh = new THREE.Mesh(g, m);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      parent.add(mesh);
      return mesh;
    };
    const th = 0.48 * L;
    const sn = 0.48 * L;
    this.hipH = 0.1 + th + sn;
    const ua = 0.42 * A;
    const fa = 0.4 * A;

    this.root.add(this.hips);
    this.hips.position.y = this.hipH;
    M(rbox(0.42, 0.24, 0.5 * W, 0.07), this.trim, this.hips);
    this.hips.add(this.torso);
    this.torso.position.y = 0.1;
    M(new THREE.CylinderGeometry(0.17 * W, 0.21 * W, 0.3, 12), dark, this.torso, 0, 0.15);
    const abRing = M(new THREE.TorusGeometry(0.2 * W, 0.025, 6, 24), glow(), this.torso, 0, 0.16);
    abRing.rotation.x = Math.PI / 2;
    this.torso.add(this.chest);
    this.chest.position.y = 0.3;
    M(rbox(0.5, 0.56, 0.78 * W, 0.09), this.base, this.chest, 0, 0.28);
    M(rbox(0.12, 0.4, 0.55 * W, 0.04), this.trim, this.chest, 0.24, 0.3);
    const core = M(new THREE.CylinderGeometry(0.1, 0.1, 0.06, 16), glow(), this.chest, 0.31, 0.32);
    core.rotation.z = Math.PI / 2;
    core.add(this.core);
    // back thruster pack
    for (const z of [-0.18 * W, 0.18 * W]) {
      M(new THREE.CylinderGeometry(0.09, 0.12, 0.42, 10), dark, this.chest, -0.32, 0.32, z);
      M(new THREE.CylinderGeometry(0.07, 0.07, 0.03, 10), glow(), this.chest, -0.32, 0.1, z);
    }
    // head
    this.chest.add(this.head);
    this.head.position.y = 0.6;
    M(new THREE.CylinderGeometry(0.07, 0.09, 0.12, 8), dark, this.head, 0, 0.02);
    if (f.head === 'dome') {
      M(new THREE.SphereGeometry(0.19, 20, 14), this.base, this.head, 0, 0.18);
      M(rbox(0.1, 0.07, 0.26, 0.03), glow(), this.head, 0.15, 0.19);
    } else {
      M(rbox(0.3, 0.27, 0.27, 0.06), this.base, this.head, 0, 0.18);
      M(rbox(0.06, 0.06, 0.24, 0.02), glow(), this.head, 0.15, 0.2);
      if (f.head === 'horn')
        for (const z of [-0.12, 0.12]) {
          const h = M(new THREE.ConeGeometry(0.045, 0.28, 8), this.trim, this.head, -0.02, 0.36, z);
          h.rotation.z = -0.5;
        }
      if (f.head === 'crest') M(rbox(0.34, 0.12, 0.04, 0.02), this.trim, this.head, -0.04, 0.36);
      if (f.head === 'visor') M(rbox(0.1, 0.1, 0.32, 0.03), this.trim, this.head, 0.08, 0.32);
    }
    // arms (+z = near side / lead arm)
    for (const s of [1, -1]) {
      const sh = new THREE.Group();
      sh.position.set(0, 0.46, s * (0.39 * W + 0.1));
      this.chest.add(sh);
      M(rbox(0.36 * f.pad, 0.22 * f.pad, 0.3 * f.pad, 0.06), this.base, sh, 0, 0.06, s * 0.03);
      M(new THREE.SphereGeometry(0.11, 14, 10), dark, sh);
      M(new THREE.CapsuleGeometry(0.085 * Math.sqrt(W), ua - 0.12, 4, 10), dark, sh, 0, -ua / 2);
      M(rbox(0.17, ua * 0.6, 0.17, 0.04), this.base, sh, 0, -ua * 0.45);
      const el = new THREE.Group();
      el.position.y = -ua;
      sh.add(el);
      M(new THREE.SphereGeometry(0.095, 12, 8), dark, el);
      const r = M(new THREE.TorusGeometry(0.1, 0.018, 6, 20), glow(), el);
      r.rotation.y = Math.PI / 2;
      M(rbox(0.21 * Math.sqrt(W), fa, 0.2 * Math.sqrt(W), 0.05), this.trim, el, 0, -fa / 2);
      const fist = M(rbox(0.2, 0.19, 0.21, 0.05), this.base, el, 0.01, -fa - 0.07);
      fist.add(s > 0 ? this.fistL : this.fistR);
      this.sh.push(sh);
      this.el.push(el);
    }
    // legs
    for (const s of [1, -1]) {
      const hp = new THREE.Group();
      hp.position.set(0, -0.05, s * 0.19 * W);
      this.hips.add(hp);
      M(new THREE.CapsuleGeometry(0.11 * Math.sqrt(W), th - 0.14, 4, 10), dark, hp, 0, -th / 2);
      M(rbox(0.24, th * 0.62, 0.2, 0.05), this.base, hp, 0.02, -th * 0.42);
      const kn = new THREE.Group();
      kn.position.y = -th;
      hp.add(kn);
      M(new THREE.SphereGeometry(0.1, 12, 8), dark, kn);
      M(rbox(0.12, 0.14, 0.14, 0.04), this.trim, kn, 0.09, 0.02);
      M(rbox(0.22, sn, 0.22, 0.05), this.base, kn, -0.01, -sn / 2);
      M(rbox(0.04, sn * 0.5, 0.12, 0.015), glow(), kn, 0.115, -sn * 0.45);
      const foot = M(rbox(0.38, 0.11, 0.24, 0.04), this.trim, kn, 0.07, -sn - 0.02);
      if (s < 0) foot.add(this.footR);
      this.hp.push(hp);
      this.kn.push(kn);
    }
    this.root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).receiveShadow = true;
    });
  }

  apply(p: Pose) {
    this.hips.position.y = this.hipH + p.y - p.fall * (this.hipH - 0.3);
    this.hips.rotation.z = p.fall * 1.45;
    this.torso.rotation.z = -p.lean;
    this.chest.rotation.y = p.twist;
    this.head.rotation.z = -p.head;
    this.sh[0].rotation.z = p.lsh;
    this.el[0].rotation.z = p.lel;
    this.sh[1].rotation.z = p.rsh;
    this.el[1].rotation.z = p.rel;
    this.hp[0].rotation.z = p.lhip;
    this.kn[0].rotation.z = p.lkn;
    this.hp[1].rotation.z = p.rhip;
    this.kn[1].rotation.z = p.rkn;
  }

  /** white-hot hit flash on armor plates */
  setFlash(v: number) {
    this.base.emissive.setScalar(v * 0.8);
    this.trim.emissive.setScalar(v * 0.6);
  }
  /** emissive accent intensity (meter / special charge) */
  setGlow(k: number) {
    for (const m of this.glowMats) m.color.copy(this.glowCol).multiplyScalar(k);
  }

  dispose() {
    const mats = new Set<THREE.Material>();
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.geometry.dispose();
      mats.add(m.material as THREE.Material);
    });
    for (const m of mats) m.dispose();
  }
}
