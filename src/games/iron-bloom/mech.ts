import * as THREE from 'three';
import type { MoveDef, MoveId } from './fighter';

/** per-character move tweaks */
export type Kit = {
  moves?: Partial<Record<MoveId, Partial<MoveDef>>>;
  reach?: number; // multiplier on normals (jab/cross/upper/kick)
  shotSpeed?: number;
  meterGain?: number;
};

/** A fighter "frame": chibi proportions, pastel palette, head shape, eye style, accessories and stats. */
export type Frame = {
  name: string;
  tag: string;
  W: number; // body roundness / width
  A: number; // arm length
  L: number; // leg length
  H?: number; // head size
  head?: 'round' | 'wide' | 'egg' | 'bean';
  eyes?: 'oval' | 'cat' | 'star' | 'dot' | 'visor' | 'moon';
  extra?: 'tail' | 'pom' | 'halo' | 'scarf';
  ears: 'sprout' | 'cat' | 'bunny' | 'horn' | 'bear' | 'fin';
  base: number; // body shell
  trim: number; // belly panel, hands, feet
  glow: number; // eyes / core / accents
  cheek: string;
  hp: number;
  speed: number;
  power: number;
  armor?: number; // damage-taken multiplier
  kit?: Kit;
};

/**
 * Joint angles in radians. Fighter faces local +X. Shoulder/hip +: swing forward. Elbow +: bend up. Knee -: bend back.
 * sq: squash(-)/stretch(+) of the whole body; spin: yaw of the body; roll: side waddle.
 */
export type Pose = {
  y: number; lean: number; twist: number; head: number;
  lsh: number; lel: number; rsh: number; rel: number;
  lhip: number; lkn: number; rhip: number; rkn: number;
  fall: number; sq: number; spin: number; roll: number;
};
export const NEUTRAL: Pose = { y: 0, lean: 0, twist: 0, head: 0, lsh: 0, lel: 0, rsh: 0, rel: 0, lhip: 0, lkn: 0, rhip: 0, rkn: 0, fall: 0, sq: 0, spin: 0, roll: 0 };
export const P = (p: Partial<Pose>): Pose => ({ ...NEUTRAL, ...p });
const KEYS = Object.keys(NEUTRAL) as (keyof Pose)[];
export function lerpPose(out: Pose, a: Pose, b: Pose, t: number): Pose {
  for (const k of KEYS) out[k] = a[k] + (b[k] - a[k]) * t;
  return out;
}

export type Face = 'idle' | 'fierce' | 'hit' | 'ko' | 'win' | 'guard';

const toy = (color: number, rough = 0.36) =>
  new THREE.MeshPhysicalMaterial({ color, roughness: rough, metalness: 0.04, clearcoat: 0.45, clearcoatRoughness: 0.3, sheen: 0.3, sheenColor: new THREE.Color(0xffffff) });
const hdr = (hex: number, k: number) => new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(k) });
const ball = (r: number) => new THREE.SphereGeometry(r, 32, 22);
const caps = (r: number, len: number) => new THREE.CapsuleGeometry(r, Math.max(0.001, len), 8, 16);

/** Damped spring for secondary motion (ears, antenna, head wobble). Framerate independent via substeps. */
class Spring {
  x = 0;
  v = 0;
  constructor(private k = 140, private d = 9) {}
  step(dt: number, target: number) {
    const n = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      this.v += ((target - this.x) * this.k - this.v * this.d) * h;
      this.x += this.v * h;
    }
    return this.x;
  }
  kick(v: number) {
    this.v += v;
  }
}

/** Chibi toy-robot: big round head with a screen face (canvas-drawn eyes), small round body, stubby capsule limbs. */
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
  private ears: THREE.Object3D[] = [];
  private stars = new THREE.Group();
  readonly fistL = new THREE.Object3D();
  readonly fistR = new THREE.Object3D();
  readonly footR = new THREE.Object3D();
  readonly core = new THREE.Object3D();
  readonly hipH: number;
  private base: THREE.MeshPhysicalMaterial;
  private trim: THREE.MeshPhysicalMaterial;
  private glowMats: THREE.MeshBasicMaterial[] = [];
  private glowCol: THREE.Color;
  private faceCanvas = document.createElement('canvas');
  private faceTex: THREE.CanvasTexture;
  private faceMat: THREE.MeshStandardMaterial;
  private face: Face = 'idle';
  private drawn = '';
  private blinkT = 2;
  private blink = 0;
  private earSpring = new Spring(160, 7);
  private headSpring = new Spring(220, 14);
  private lastY = 0;
  private lastX = 0;
  private time = 0;

  constructor(readonly f: Frame) {
    const { W, A, L } = f;
    this.base = toy(f.base);
    this.trim = toy(f.trim, 0.42);
    const joint = toy(new THREE.Color(f.trim).lerp(new THREE.Color(0x30303a), 0.55).getHex(), 0.5);
    this.glowCol = new THREE.Color(f.glow);
    const glow = (k = 2.2) => {
      const m = hdr(f.glow, k);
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

    const th = 0.18 * L;
    const sn = 0.17 * L;
    this.hipH = th + sn + 0.1;
    const ua = 0.13 * A;
    const fa = 0.1 * A;
    const bodyR = 0.3 * W;
    const headR = 0.4 * (f.H ?? 1);

    this.root.add(this.hips);
    this.hips.position.y = this.hipH;
    // pelvis / shorts
    M(ball(0.21 * W), joint, this.hips, 0, 0.04).scale.set(1, 0.7, 1.05);
    this.hips.add(this.torso);
    this.torso.position.y = 0.02;
    // round body + belly panel with glowing core
    M(ball(bodyR), this.base, this.torso, 0, 0.24).scale.set(0.96, 1.02, 1);
    const belly = M(ball(bodyR * 0.72), this.trim, this.torso, bodyR * 0.36, 0.2);
    belly.scale.set(0.55, 0.92, 0.95);
    const core = M(new THREE.SphereGeometry(0.075, 20, 14), glow(2.6), this.torso, bodyR * 0.73, 0.26);
    core.scale.set(0.5, 1, 1);
    core.add(this.core);
    // little backpack battery
    M(caps(0.09, 0.14), this.trim, this.torso, -bodyR * 0.86, 0.28).rotation.x = Math.PI / 2;

    this.torso.add(this.chest);
    this.chest.position.y = 0.3;
    // head
    this.chest.add(this.head);
    this.head.position.y = 0.24;
    const skull = new THREE.Group();
    skull.position.y = headR * 0.86;
    const hs = { round: [1.04, 0.94, 1.08], wide: [0.98, 0.84, 1.26], egg: [0.98, 1.1, 0.98], bean: [1.14, 0.9, 1.0] }[f.head ?? 'round'];
    skull.scale.set(hs[0], hs[1], hs[2]);
    this.head.add(skull);
    M(ball(headR), this.base, skull);
    // screen face: a sphere patch mapped with a live canvas
    this.faceCanvas.width = 256;
    this.faceCanvas.height = 160;
    this.faceTex = new THREE.CanvasTexture(this.faceCanvas);
    this.faceTex.colorSpace = THREE.SRGBColorSpace;
    this.faceTex.anisotropy = 4;
    this.faceMat = new THREE.MeshStandardMaterial({
      map: this.faceTex,
      emissiveMap: this.faceTex,
      emissive: 0xffffff,
      emissiveIntensity: 1.25,
      roughness: 0.15,
      metalness: 0.1,
      transparent: true,
      alphaTest: 0.4,
    });
    const fw = 1.95;
    const fh = 1.2;
    const faceGeo = new THREE.SphereGeometry(headR * 1.012, 40, 24, Math.PI - fw / 2, fw, Math.PI / 2 - fh * 0.42, fh);
    M(faceGeo, this.faceMat, skull).castShadow = false;
    // visor rim
    const rim = M(new THREE.TorusGeometry(headR * 0.995, 0.022, 8, 48, Math.PI * 0.62), this.trim, skull);
    rim.rotation.set(0, 0, Math.PI * 0.69);
    rim.scale.set(1, 1, 0.92);
    // headphones (cheek pods) with glow ring
    for (const s of [1, -1]) {
      const pod = M(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 24), this.trim, skull, -0.02, -0.02, s * headR * 0.97);
      pod.rotation.x = Math.PI / 2;
      const ring = M(new THREE.TorusGeometry(0.075, 0.014, 8, 24), glow(2.4), skull, -0.02, -0.02, s * (headR * 0.97 + 0.042));
      ring.rotation.y = 0;
    }
    this.buildEars(f, skull, headR, glow, M);
    this.buildExtra(f, skull, headR, bodyR, glow, M);

    // dizzy stars
    const starGeo = new THREE.OctahedronGeometry(0.06, 0);
    for (let i = 0; i < 3; i++) M(starGeo, hdr(0xffe36a, 3), this.stars).castShadow = false;
    this.stars.position.y = headR * 1.9;
    this.stars.visible = false;
    this.head.add(this.stars);

    // stubby arms (+z = near side / lead arm)
    for (const s of [1, -1]) {
      const sh = new THREE.Group();
      sh.position.set(0, 0.06, s * (bodyR + 0.02));
      this.chest.add(sh);
      M(ball(0.085), this.base, sh);
      M(caps(0.072, ua), this.base, sh, 0, -ua / 2 - 0.02);
      const el = new THREE.Group();
      el.position.y = -ua - 0.05;
      sh.add(el);
      M(caps(0.078, fa), this.trim, el, 0, -fa / 2);
      const hand = M(ball(0.115), this.trim, el, 0.01, -fa - 0.085);
      hand.scale.set(1, 0.95, 0.92);
      M(ball(0.045), this.trim, hand, 0.02, 0.05, -s * 0.09); // thumb nub
      hand.add(s > 0 ? this.fistL : this.fistR);
      this.sh.push(sh);
      this.el.push(el);
    }
    // stubby legs with round boots
    for (const s of [1, -1]) {
      const hp = new THREE.Group();
      hp.position.set(0, 0.0, s * 0.15 * W);
      this.hips.add(hp);
      M(caps(0.085, th - 0.04), joint, hp, 0, -th / 2);
      const kn = new THREE.Group();
      kn.position.y = -th;
      hp.add(kn);
      M(caps(0.08, sn - 0.06), this.base, kn, 0, -sn / 2 + 0.01);
      const boot = M(ball(0.12), this.trim, kn, 0.05, -sn - 0.0);
      boot.scale.set(1.45, 0.78, 1.05);
      const sole = M(new THREE.CylinderGeometry(0.15, 0.16, 0.035, 24), joint, kn, 0.06, -sn - 0.075);
      sole.scale.set(1.15, 1, 0.82);
      M(new THREE.SphereGeometry(0.03, 12, 8), glow(2), kn, 0.2, -sn + 0.005);
      if (s < 0) boot.add(this.footR);
      this.hp.push(hp);
      this.kn.push(kn);
    }
    this.root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).receiveShadow = true;
    });
    this.blinkT = 1 + Math.random() * 3;
    this.drawFace();
  }

  private buildEars(
    f: Frame,
    skull: THREE.Object3D,
    R: number,
    glow: (k?: number) => THREE.MeshBasicMaterial,
    M: (g: THREE.BufferGeometry, m: THREE.Material, p: THREE.Object3D, x?: number, y?: number, z?: number) => THREE.Mesh,
  ) {
    const pivot = (x: number, y: number, z: number, rz = 0, rx = 0) => {
      const g = new THREE.Group();
      g.position.set(x, y, z);
      g.rotation.set(rx, 0, rz);
      skull.add(g);
      this.ears.push(g);
      return g;
    };
    if (f.ears === 'sprout') {
      // a little sprout antenna with two leaves and a glowing bud (the "bloom")
      const g = pivot(-0.04, R * 0.92, 0, -0.15);
      M(caps(0.018, 0.2), this.trim, g, 0, 0.1);
      const leafGeo = ball(0.07);
      for (const s of [1, -1]) {
        const leaf = M(leafGeo, this.trim, g, s * 0.07, 0.16, 0);
        leaf.scale.set(1.5, 0.45, 0.8);
        leaf.rotation.z = s * 0.5;
      }
      M(ball(0.055), glow(3), g, 0, 0.24);
    } else if (f.ears === 'cat' || f.ears === 'horn') {
      for (const s of [1, -1]) {
        const g = pivot(-0.04, R * 0.72, s * R * 0.55, 0, s * -0.42);
        const c = M(new THREE.ConeGeometry(f.ears === 'cat' ? 0.13 : 0.075, f.ears === 'cat' ? 0.22 : 0.3, 24), f.ears === 'cat' ? this.base : this.trim, g, 0, 0.1);
        c.rotation.z = f.ears === 'horn' ? 0.35 : 0;
        if (f.ears === 'cat') M(new THREE.ConeGeometry(0.075, 0.13, 20), this.trim, g, 0.035, 0.08).scale.set(0.5, 1, 1);
        else M(ball(0.035), glow(3), g, -0.05, 0.26);
      }
    } else if (f.ears === 'bunny') {
      for (const s of [1, -1]) {
        const g = pivot(-0.05, R * 0.82, s * R * 0.32, 0.12, s * -0.18);
        M(caps(0.075, 0.32), this.base, g, 0, 0.2).scale.set(0.75, 1, 1);
        M(caps(0.04, 0.24), this.trim, g, 0.04, 0.2).scale.set(0.5, 1, 1);
      }
    } else if (f.ears === 'bear') {
      for (const s of [1, -1]) {
        const g = pivot(-0.04, R * 0.72, s * R * 0.62, 0, s * -0.6);
        M(ball(0.11), this.base, g, 0, 0.05).scale.set(0.8, 1, 0.6);
        M(ball(0.06), this.trim, g, 0.04, 0.05).scale.set(0.6, 1, 0.6);
      }
    } else {
      // fin: a rounded crest from forehead to back
      const g = pivot(-0.02, R * 0.88, 0, 0);
      for (let i = 0; i < 3; i++) M(ball(0.09 - i * 0.015), this.trim, g, 0.08 - i * 0.12, 0.04 - i * 0.02).scale.set(1.2, 0.9, 0.35);
      M(ball(0.03), glow(3), g, 0.1, 0.1);
    }
  }

  /** per-character silhouette extra: tail, pom-pom, floating halo or a scarf */
  private buildExtra(
    f: Frame,
    skull: THREE.Object3D,
    R: number,
    bodyR: number,
    glow: (k?: number) => THREE.MeshBasicMaterial,
    M: (g: THREE.BufferGeometry, m: THREE.Material, p: THREE.Object3D, x?: number, y?: number, z?: number) => THREE.Mesh,
  ) {
    if (f.extra === 'tail') {
      // curly segmented tail that wags on the ear spring
      const g = new THREE.Group();
      g.position.set(-0.17 * f.W, 0.06, 0);
      this.hips.add(g);
      this.ears.push(g);
      // segments sweep back then curl up
      let x = 0;
      let y = 0;
      for (let i = 0; i < 8; i++) {
        const a = 0.15 + i * 0.24;
        x -= Math.cos(a) * 0.08;
        y += Math.sin(a) * 0.08;
        M(ball(0.062 - i * 0.004), i === 7 ? this.trim : this.base, g, x, y, 0);
      }
      M(ball(0.03), glow(2.6), g, x + 0.02, y + 0.06);
    } else if (f.extra === 'pom') {
      M(ball(0.1), this.trim, this.hips, -0.22 * f.W, 0.08).scale.set(1, 0.95, 1);
    } else if (f.extra === 'halo') {
      const g = new THREE.Group();
      g.position.set(-0.04, R * 1.45, 0);
      skull.add(g);
      this.ears.push(g);
      const ring = M(new THREE.TorusGeometry(0.2, 0.026, 10, 40), glow(2.8), g);
      ring.rotation.x = Math.PI / 2;
      ring.castShadow = false;
    } else if (f.extra === 'scarf') {
      const ring = M(new THREE.TorusGeometry(bodyR * 0.62, 0.06, 12, 32), this.trim, this.chest, 0, 0.0);
      ring.rotation.x = Math.PI / 2;
      ring.scale.set(1, 1, 0.8);
      const g = new THREE.Group();
      g.position.set(-bodyR * 0.55, -0.02, 0.1);
      g.rotation.z = 0.9;
      this.chest.add(g);
      this.ears.push(g);
      M(caps(0.05, 0.22), this.trim, g, 0, -0.14).scale.set(1, 1, 0.45);
      M(ball(0.03), glow(2.6), g, 0, -0.29);
    }
  }

  setFace(f: Face) {
    this.face = f;
  }

  // ---------- face drawing (only redrawn when expression / blink state changes) ----------
  private drawFace() {
    const blinking = this.blink > 0 && (this.face === 'idle' || this.face === 'fierce' || this.face === 'guard');
    const key = this.face + (blinking ? 'b' : '');
    if (key === this.drawn) return;
    this.drawn = key;
    const g = this.faceCanvas.getContext('2d')!;
    const W = 256;
    const H = 160;
    g.clearRect(0, 0, W, H);
    // screen
    g.fillStyle = '#121626';
    g.beginPath();
    g.roundRect(6, 4, W - 12, H - 8, 58);
    g.fill();
    const grad = g.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, 'rgba(255,255,255,0.10)');
    grad.addColorStop(0.5, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fill();
    const col = '#' + this.glowCol.getHexString();
    const ex = [88, 168];
    const ey = 70;
    g.strokeStyle = col;
    g.fillStyle = col;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.lineWidth = 11;
    const cheeks = () => {
      g.fillStyle = this.f.cheek;
      g.globalAlpha = 0.75;
      for (const x of [48, 208]) {
        g.beginPath();
        g.ellipse(x, 108, 18, 10, 0, 0, Math.PI * 2);
        g.fill();
      }
      g.globalAlpha = 1;
      g.fillStyle = col;
    };
    const mouth = (kind: 'smile' | 'o' | 'flat' | 'grin' | 'wobble') => {
      g.lineWidth = 6;
      g.beginPath();
      if (kind === 'smile') {
        g.moveTo(116, 112);
        g.quadraticCurveTo(122, 119, 128, 112);
        g.quadraticCurveTo(134, 119, 140, 112);
        g.stroke();
      } else if (kind === 'o') {
        g.ellipse(128, 118, 9, 11, 0, 0, Math.PI * 2);
        g.stroke();
      } else if (kind === 'flat') {
        g.moveTo(118, 116);
        g.lineTo(138, 112);
        g.stroke();
      } else if (kind === 'grin') {
        g.moveTo(108, 106);
        g.quadraticCurveTo(128, 136, 148, 106);
        g.closePath();
        g.fill();
      } else {
        g.moveTo(110, 118);
        for (let i = 0; i <= 6; i++) g.lineTo(110 + i * 6, i % 2 ? 112 : 120);
        g.stroke();
      }
    };
    const eyeOval = (x: number, rx: number, ry: number, lid = 0) => {
      g.save();
      g.beginPath();
      g.ellipse(x, ey, rx, ry, 0, 0, Math.PI * 2);
      g.fill();
      // shine
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.ellipse(x - rx * 0.35, ey - ry * 0.4, rx * 0.32, ry * 0.26, -0.4, 0, Math.PI * 2);
      g.fill();
      g.beginPath();
      g.arc(x + rx * 0.35, ey + ry * 0.35, rx * 0.14, 0, Math.PI * 2);
      g.fill();
      if (lid) {
        // angled lid for a determined look
        g.fillStyle = '#121626';
        g.beginPath();
        const inner = x < 128 ? 1 : -1;
        g.moveTo(x - rx - 4, ey - ry - 6);
        g.lineTo(x + rx + 4, ey - ry - 6);
        g.lineTo(x + rx + 4, ey - ry + (inner > 0 ? lid * 1.6 : lid * 0.2));
        g.lineTo(x - rx - 4, ey - ry + (inner > 0 ? lid * 0.2 : lid * 1.6));
        g.fill();
      }
      g.restore();
      g.fillStyle = col;
    };
    switch (this.face) {
      case 'idle':
      case 'guard':
      case 'fierce':
        if (blinking) {
          for (const x of ex) {
            g.beginPath();
            g.moveTo(x - 20, ey + 4);
            g.quadraticCurveTo(x, ey + 14, x + 20, ey + 4);
            g.stroke();
          }
        } else {
          const lid = this.face === 'fierce' ? 11 : this.face === 'guard' ? 7 : 0;
          this.drawEyes(g, ex, ey, lid, col, eyeOval);
        }
        cheeks();
        mouth(this.face === 'fierce' ? 'o' : this.face === 'guard' ? 'flat' : 'smile');
        break;
      case 'hit':
        // > <
        g.lineWidth = 12;
        for (const [x, s] of [[ex[0], 1], [ex[1], -1]] as const) {
          g.beginPath();
          g.moveTo(x - 18 * s, ey - 20);
          g.lineTo(x + 16 * s, ey);
          g.lineTo(x - 18 * s, ey + 20);
          g.stroke();
        }
        cheeks();
        mouth('wobble');
        break;
      case 'ko':
        g.lineWidth = 7;
        for (const x of ex) {
          g.beginPath();
          for (let a = 0; a < Math.PI * 5; a += 0.2) {
            const r = 3 + a * 2;
            const px = x + Math.cos(a) * r;
            const py = ey + Math.sin(a) * r;
            if (a === 0) g.moveTo(px, py);
            else g.lineTo(px, py);
          }
          g.stroke();
        }
        mouth('o');
        break;
      case 'win':
        g.lineWidth = 12;
        for (const x of ex) {
          g.beginPath();
          g.moveTo(x - 22, ey + 10);
          g.quadraticCurveTo(x, ey - 26, x + 22, ey + 10);
          g.stroke();
        }
        cheeks();
        mouth('grin');
        break;
    }
    this.faceTex.needsUpdate = true;
  }

  /** character eye style (open eyes only; hit / KO / win faces are shared) */
  private drawEyes(g: CanvasRenderingContext2D, ex: number[], ey: number, lid: number, col: string, oval: (x: number, rx: number, ry: number, lid?: number) => void) {
    const shine = (x: number, y: number, r: number) => {
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = col;
    };
    const lidCut = (x: number, top: number) => {
      if (!lid) return;
      g.fillStyle = '#121626';
      const inner = x < 128 ? 1 : -1;
      g.beginPath();
      g.moveTo(x - 32, top - 8);
      g.lineTo(x + 32, top - 8);
      g.lineTo(x + 32, top + (inner > 0 ? lid * 1.6 : lid * 0.2));
      g.lineTo(x - 32, top + (inner > 0 ? lid * 0.2 : lid * 1.6));
      g.fill();
      g.fillStyle = col;
    };
    switch (this.f.eyes ?? 'oval') {
      case 'oval':
        for (const x of ex) oval(x, 22, 30, lid);
        return;
      case 'cat':
        for (const x of ex) {
          const s = x < 128 ? -1 : 1;
          g.beginPath();
          g.moveTo(x - 28, ey + 6 * s);
          g.quadraticCurveTo(x, ey - 36, x + 28, ey - 6 * s);
          g.quadraticCurveTo(x, ey + 34, x - 28, ey + 6 * s);
          g.fill();
          g.fillStyle = '#121626';
          g.beginPath();
          g.ellipse(x + 2, ey, 5, 17, 0, 0, Math.PI * 2);
          g.fill();
          g.fillStyle = col;
          shine(x - 11, ey - 9, 5);
          lidCut(x, ey - 22);
        }
        return;
      case 'star':
        for (const x of ex) {
          g.beginPath();
          for (let i = 0; i < 10; i++) {
            const a = -Math.PI / 2 + (i * Math.PI) / 5;
            const r = i % 2 ? 13 : 31;
            g.lineTo(x + Math.cos(a) * r, ey + 2 + Math.sin(a) * r);
          }
          g.closePath();
          g.fill();
          shine(x - 6, ey - 4, 5);
          lidCut(x, ey - 26);
        }
        return;
      case 'dot':
        for (const x of ex) {
          g.beginPath();
          g.arc(x, ey + 4, 16, 0, Math.PI * 2);
          g.fill();
          shine(x - 5, ey - 3, 6);
          lidCut(x, ey - 12);
        }
        return;
      case 'visor': {
        g.beginPath();
        g.roundRect(ex[0] - 34, ey - 15, ex[1] - ex[0] + 68, 30, 15);
        g.fill();
        g.fillStyle = '#ffffff';
        g.globalAlpha = 0.8;
        g.fillRect(ex[0] - 18, ey - 8, ex[1] - ex[0] + 20, 5);
        g.globalAlpha = 1;
        g.fillStyle = '#121626';
        for (const x of ex) g.fillRect(x - 3, ey - 15, 6, 30);
        g.fillStyle = col;
        if (lid) for (const x of ex) lidCut(x, ey - 15);
        return;
      }
      case 'moon':
        // content half-moon eyes, lower lashes up
        for (const x of ex) {
          g.beginPath();
          g.ellipse(x, ey - 4, 24, 26, 0, 0, Math.PI);
          g.closePath();
          g.fill();
          g.lineWidth = 5;
          g.strokeStyle = col;
          g.beginPath();
          g.moveTo(x - 26, ey - 8);
          g.lineTo(x - 34, ey - 16);
          g.moveTo(x + 26, ey - 8);
          g.lineTo(x + 34, ey - 16);
          g.stroke();
          shine(x - 8, ey + 6, 5);
          lidCut(x, ey - 4);
        }
        return;
    }
  }

  /** per-frame secondary motion: blink timer, ear/antenna springs, head wobble, dizzy stars */
  tick(dt: number, vx: number) {
    this.time += dt;
    this.blinkT -= dt;
    if (this.blinkT <= 0) {
      this.blink = 0.13;
      this.blinkT = 1.8 + Math.random() * 3.2;
    }
    this.blink = Math.max(0, this.blink - dt);
    this.drawFace();
    const y = this.hips.position.y;
    const vy = dt > 0 ? (y - this.lastY) / dt : 0;
    const vxl = dt > 0 ? (this.root.position.x - this.lastX) / dt : 0;
    this.lastY = y;
    this.lastX = this.root.position.x;
    const e = this.earSpring.step(dt, Math.max(-0.6, Math.min(0.6, -vy * 0.18 - vx * 0.03)));
    for (const ear of this.ears) ear.rotation.z = (ear.userData.rz0 ??= ear.rotation.z) + e;
    const hw = this.headSpring.step(dt, Math.max(-0.25, Math.min(0.25, -vxl * 0.02)));
    this.head.rotation.x = hw * 0.6;
    if (this.stars.visible) {
      this.stars.rotation.y += dt * 4;
      this.stars.children.forEach((s, i) => {
        const a = (i / 3) * Math.PI * 2;
        s.position.set(Math.cos(a) * 0.32, Math.sin(this.time * 6 + i) * 0.04, Math.sin(a) * 0.32);
        s.rotation.y += dt * 6;
      });
    }
  }

  /** bump ears/head on impacts so the reaction has follow-through */
  jolt(k: number) {
    this.earSpring.kick(k * 6);
    this.headSpring.kick(k * 3);
  }

  setDizzy(on: boolean) {
    this.stars.visible = on;
  }

  apply(p: Pose) {
    this.hips.position.y = this.hipH + p.y - p.fall * (this.hipH - 0.28);
    this.hips.rotation.set(p.roll, p.spin, p.fall * 1.42);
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
    const s = Math.max(0.6, 1 + p.sq);
    const w = 1 / Math.sqrt(s);
    this.root.scale.set(w, s, w);
  }

  /** soft white hit flash on the shell */
  setFlash(v: number) {
    // pastel shells are already bright: a gentle warm flash reads without blowing out the bloom
    this.base.emissive.setRGB(v * 0.22, v * 0.18, v * 0.16);
    this.trim.emissive.setRGB(v * 0.2, v * 0.16, v * 0.14);
  }
  /** emissive accent intensity (meter / special charge) */
  setGlow(k: number) {
    for (const m of this.glowMats) m.color.copy(this.glowCol).multiplyScalar(k);
    this.faceMat.emissiveIntensity = 1.1 + (k - 2.2) * 0.12;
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
    this.faceTex.dispose();
  }
}
