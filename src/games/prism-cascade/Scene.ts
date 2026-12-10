import * as THREE from 'three';
import { W, H, BOMB_COLOR, type Gem } from './Board';

/** Moonlit oasis temple + ornate board + faceted crystal gem kit. Everything procedural. */

export const GEM_HEX = [0xff2d55, 0xff9521, 0xffe14a, 0x2dff8f, 0x2f86ff, 0xb85cff];
export const GEM_CSS = ['#ff2d55', '#ff9521', '#ffe14a', '#2dff8f', '#2f86ff', '#b85cff'];
export const GEM_Z = 0.44;
export const cellPos = (x: number, y: number, out = new THREE.Vector3()) => out.set(x - (W - 1) / 2, y - (H - 1) / 2, GEM_Z);

function canvasTex(size: number, draw: (g: CanvasRenderingContext2D, s: number) => void, srgb = true) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d')!, size);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
function hash(n: number) {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
}

export const glowTex = canvasTex(128, (g, s) => {
  const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, s, s);
});
export const starTex = canvasTex(128, (g, s) => {
  const c = s / 2;
  const gr = g.createRadialGradient(c, c, 0, c, c, c * 0.5);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, s, s);
  g.globalCompositeOperation = 'lighter';
  for (const [w, h] of [[s, 3], [3, s]]) {
    const lg = g.createLinearGradient(c - w / 2, c - h / 2, c + w / 2, c + h / 2);
    lg.addColorStop(0, 'rgba(255,255,255,0)');
    lg.addColorStop(0.5, 'rgba(255,255,255,0.95)');
    lg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = lg;
    g.fillRect(c - w / 2, c - h / 2, w, h);
  }
});

// ---------------------------------------------------------------- gem kit
function extruded(shape: THREE.Shape, depth = 0.26, bevel = 0.11) {
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel * 1.2, bevelSegments: 1, curveSegments: 1 });
  g.center();
  return g;
}
function poly(n: number, r: number, rot = 0, inner = 0) {
  const s = new THREE.Shape();
  const k = inner ? n * 2 : n;
  for (let i = 0; i < k; i++) {
    const a = rot + (i / k) * Math.PI * 2;
    const rr = inner && i % 2 ? inner : r;
    const p = [Math.cos(a) * rr, Math.sin(a) * rr] as const;
    if (i === 0) s.moveTo(p[0], p[1]);
    else s.lineTo(p[0], p[1]);
  }
  s.closePath();
  return s;
}
function brilliant() {
  const pts = [
    [0, -0.4], [0.18, -0.24], [0.33, -0.08], [0.43, 0.02], [0.4, 0.1], [0.27, 0.19], [0, 0.21],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const g = new THREE.LatheGeometry(pts, 8);
  g.rotateX(Math.PI / 2);
  return g;
}

export function makeGemKit(env: THREE.Texture) {
  const geos: THREE.BufferGeometry[] = [
    (() => {
      const g = new THREE.OctahedronGeometry(0.45);
      g.scale(0.92, 1.12, 0.8);
      return g;
    })(),
    extruded(poly(4, 0.36, Math.PI / 4), 0.24, 0.12),
    (() => {
      const g = extruded(poly(3, 0.4, Math.PI / 2), 0.26, 0.1);
      g.translate(0, -0.04, 0);
      return g;
    })(),
    extruded(poly(6, 0.36, 0), 0.24, 0.1),
    brilliant(),
    extruded(poly(5, 0.43, Math.PI / 2, 0.2), 0.2, 0.08),
    new THREE.IcosahedronGeometry(0.4, 1),
  ];
  const mats = GEM_HEX.map(
    (hex) =>
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(hex).multiplyScalar(0.5),
        emissive: hex,
        emissiveIntensity: 0.15,
        metalness: 0.05,
        roughness: 0.08,
        clearcoat: 1,
        clearcoatRoughness: 0.04,
        iridescence: 0.08,
        iridescenceIOR: 1.7,
        ior: 2.1,
        specularIntensity: 0.55,
        envMap: env,
        envMapIntensity: 0.8,
        flatShading: true,
      }),
  );
  mats.push(
    new THREE.MeshPhysicalMaterial({
      color: 0x20242e,
      emissive: 0xffffff,
      emissiveIntensity: 0.05,
      metalness: 1,
      roughness: 0.12,
      iridescence: 1,
      iridescenceIOR: 2.2,
      iridescenceThicknessRange: [200, 900],
      envMap: env,
      envMapIntensity: 3.2,
      flatShading: true,
    }),
  );
  const bandGeo = new THREE.BoxGeometry(0.98, 0.075, 0.075);
  const bandMats = GEM_HEX.map((hex) => new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(0.6).addScalar(1.6) }));
  const glowMat = (hex: number, o: number) =>
    new THREE.SpriteMaterial({ map: glowTex, color: hex, transparent: true, opacity: o, blending: THREE.AdditiveBlending, depthWrite: false });
  return { geos, mats, bandGeo, bandMats, glowMat };
}
export type GemKit = ReturnType<typeof makeGemKit>;

export class GemView {
  readonly root = new THREE.Group();
  readonly body: THREE.Mesh;
  private glow: THREE.Sprite;
  private core: THREE.Sprite | null = null;
  // animation state (board-local units)
  px = 0;
  py = 0;
  vy = 0;
  tw = 0; // tween progress 0..1 (swap / shuffle)
  tFrom = new THREE.Vector2();
  tTo = new THREE.Vector2();
  tDur = 0;
  falling = false;
  squash = 0;
  dying = -1;
  spawnT = 0;
  phase = Math.random() * 6.28;
  hint = 0;
  selected = false;

  constructor(public gem: Gem, kit: GemKit) {
    const c = gem.color;
    this.body = new THREE.Mesh(kit.geos[c], kit.mats[c]);
    this.body.castShadow = true;
    this.root.add(this.body);
    this.glow = new THREE.Sprite(kit.glowMat(c === BOMB_COLOR ? 0xffffff : GEM_HEX[c], 0));
    this.glow.scale.setScalar(1.5);
    this.glow.position.z = -0.25;
    this.root.add(this.glow);
    if (gem.kind === 1 || gem.kind === 3) this.addBand(kit, 0);
    if (gem.kind === 2 || gem.kind === 3) this.addBand(kit, Math.PI / 2);
    if (gem.kind === 4) {
      this.core = new THREE.Sprite(kit.glowMat(0xffffff, 0.9));
      this.core.scale.setScalar(0.7);
      this.core.position.z = 0.45;
      this.root.add(this.core);
    }
  }
  private addBand(kit: GemKit, rot: number) {
    const m = new THREE.Mesh(kit.bandGeo, kit.bandMats[this.gem.color]);
    m.rotation.z = rot;
    m.position.z = 0.16;
    this.root.add(m);
  }
  place(x: number, y: number) {
    this.px = x;
    this.py = y;
  }
  tween(toX: number, toY: number, dur: number) {
    this.tFrom.set(this.px, this.py);
    this.tTo.set(toX, toY);
    this.tw = 0;
    this.tDur = dur;
  }
  get busy() {
    return this.falling || this.tDur > 0 || this.dying >= 0;
  }
  update(dt: number, time: number) {
    if (this.tDur > 0) {
      this.tw = Math.min(1, this.tw + dt / this.tDur);
      const t = this.tw;
      const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      this.px = THREE.MathUtils.lerp(this.tFrom.x, this.tTo.x, e);
      this.py = THREE.MathUtils.lerp(this.tFrom.y, this.tTo.y, e);
      this.root.position.z = GEM_Z + Math.sin(t * Math.PI) * 0.35;
      if (t >= 1) this.tDur = 0;
    } else this.root.position.z = GEM_Z;
    if (this.falling) {
      this.vy -= 38 * dt;
      this.py += this.vy * dt;
      if (this.py <= this.gem.y) {
        this.py = this.gem.y;
        this.squash = Math.min(1, -this.vy / 14);
        this.vy = 0;
        this.falling = false;
      }
    }
    this.squash = Math.max(0, this.squash - dt * 5);
    this.root.position.x = this.px - (W - 1) / 2;
    this.root.position.y = this.py - (H - 1) / 2;
    const sq = Math.sin(this.squash * Math.PI) * 0.22 * this.squash;
    let s = 1;
    if (this.spawnT < 1) {
      this.spawnT = Math.min(1, this.spawnT + dt * 4);
      const t = this.spawnT;
      s = 1 + Math.sin(t * Math.PI) * 0.25 - (1 - t) * 0.4;
    }
    if (this.dying >= 0) {
      this.dying += dt;
      const t = this.dying / 0.16;
      s = 1 + t * 0.35;
      (this.glow.material as THREE.SpriteMaterial).opacity = 0.75 * (1 - t * 0.5);
      this.glow.scale.setScalar(1.5 + t * 1.5);
    } else {
      const h = this.hint > 0 ? 0.5 : 0; // steady hint, no blinking
      const target = this.selected ? 0.85 : h * 0.9;
      const gm = this.glow.material as THREE.SpriteMaterial;
      gm.opacity += (target - gm.opacity) * Math.min(1, dt * 12);
      if (this.selected) s *= 1.12;
      if (h) s *= 1 + h * 0.1;
    }
    this.root.scale.set(s * (1 + sq), s * (1 - sq), s);
    // gems hold still at rest: idle wobble made faceted gems glint constantly (user: eye strain)
    if (this.selected) this.body.rotation.set(Math.sin(time * 0.9 + this.phase) * 0.3, Math.sin(time * 0.7 + this.phase * 1.3) * 0.5, 0);
    else this.body.rotation.set(0.12, 0.2, 0);
    if (this.gem.kind === 4) {
      this.body.rotation.z = time * 0.4;
      this.core!.scale.setScalar(0.65);
      this.core!.material.color.setHSL(0.13, 0.6, 0.6);
    }
  }
  dispose() {
    this.glow.material.dispose();
    this.core?.material.dispose();
  }
}

// ---------------------------------------------------------------- environment
function buildEnvMap(renderer: THREE.WebGLRenderer) {
  const s = new THREE.Scene();
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(50, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `varying vec3 vP; void main(){ float h = normalize(vP).y;
        vec3 c = mix(vec3(0.10,0.07,0.05), vec3(0.04,0.08,0.20), smoothstep(-0.3,0.2,h));
        c = mix(c, vec3(0.10,0.20,0.45), smoothstep(0.2,1.0,h));
        gl_FragColor = vec4(c,1.); }`,
    }),
  );
  s.add(sky);
  const panel = (w: number, h: number, col: THREE.ColorRepresentation, k: number, p: [number, number, number]) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(k), side: THREE.DoubleSide }));
    m.position.set(...p);
    m.lookAt(0, 0, 0);
    s.add(m);
  };
  panel(10, 10, 0xcfe0ff, 9, [-14, 22, 14]); // moon key
  panel(26, 4, 0x9ab8ff, 3, [0, 30, -6]); // top strip
  panel(6, 14, 0xff9a40, 5, [26, 2, 10]); // torch right
  panel(6, 14, 0xff7a30, 4, [-26, 0, 8]); // torch left
  panel(30, 3, 0x60fff0, 1.6, [0, -18, 20]); // pool bounce
  panel(4, 30, 0xffffff, 6, [10, 6, 30]); // studio strip for crisp facet highlights
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromScene(s, 0.02);
  pm.dispose();
  return rt.texture;
}

function sandstoneTex() {
  return canvasTex(512, (g, s) => {
    g.fillStyle = '#b58a5c';
    g.fillRect(0, 0, s, s);
    const rows = 8;
    for (let r = 0; r < rows; r++) {
      const off = (r % 2) * 0.5;
      for (let c = -1; c < 4; c++) {
        const x = (c + off) * (s / 3), y = (r * s) / rows;
        const l = 52 + hash(r * 9 + c) * 14;
        g.fillStyle = `hsl(${28 + hash(r + c * 3) * 8},${36 + hash(c) * 10}%,${l}%)`;
        g.fillRect(x + 3, y + 3, s / 3 - 6, s / rows - 6);
      }
    }
    const img = g.getImageData(0, 0, s, s);
    for (let i = 0; i < img.data.length; i += 4) {
      const n = (Math.random() - 0.5) * 26;
      img.data[i] += n;
      img.data[i + 1] += n;
      img.data[i + 2] += n;
    }
    g.putImageData(img, 0, 0);
  });
}

function makeMarbleTex() {
  return canvasTex(256, (g, s) => {
    g.fillStyle = '#e8eef5';
    g.fillRect(0, 0, s, s);
    g.globalAlpha = 0.35;
    for (let i = 0; i < 14; i++) {
      g.strokeStyle = i % 3 ? '#8fa6c2' : '#c9a465';
      g.lineWidth = 0.5 + hash(i) * 2;
      g.beginPath();
      let x = hash(i * 3) * s, y = 0;
      g.moveTo(x, y);
      while (y < s) {
        y += 12;
        x += (hash(i * 31 + y) - 0.5) * 22;
        g.lineTo(x, y);
      }
      g.stroke();
    }
    g.globalAlpha = 1;
    // bevel shading for the inset tile
    const e = g.createLinearGradient(0, 0, s, s);
    e.addColorStop(0, 'rgba(255,255,255,0.25)');
    e.addColorStop(1, 'rgba(0,0,0,0.25)');
    g.fillStyle = e;
    g.fillRect(0, 0, s, s);
    g.strokeStyle = 'rgba(30,40,60,0.55)';
    g.lineWidth = 6;
    g.strokeRect(3, 3, s - 6, s - 6);
  });
}

function lapisTex() {
  return canvasTex(512, (g, s) => {
    const gr = g.createRadialGradient(s / 2, s / 2, 10, s / 2, s / 2, s * 0.7);
    gr.addColorStop(0, '#1b3a8a');
    gr.addColorStop(1, '#0b163d');
    g.fillStyle = gr;
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 900; i++) {
      g.fillStyle = hash(i) > 0.85 ? 'rgba(255,214,120,0.9)' : 'rgba(120,160,255,0.18)';
      g.fillRect(hash(i * 7) * s, hash(i * 13) * s, 1 + hash(i * 5) * 2, 1 + hash(i * 3) * 2);
    }
  });
}

function roundRect(w: number, h: number, r: number) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2 + r, -h / 2);
  s.lineTo(w / 2 - r, -h / 2);
  s.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r);
  s.lineTo(w / 2, h / 2 - r);
  s.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2);
  s.lineTo(-w / 2 + r, h / 2);
  s.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r);
  s.lineTo(-w / 2, -h / 2 + r);
  s.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2);
  return s;
}

const FLAME_VS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`;
const FLAME_FS = `uniform float uT; uniform float uSeed; varying vec2 vUv;
  float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
  float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
    return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
  void main(){
    vec2 p = vUv; p.x -= 0.5;
    float t = uT*2.4 + uSeed;
    float nn = n(vec2(p.x*5., p.y*4. - t*2.)) * 0.6 + n(vec2(p.x*11., p.y*9. - t*3.7)) * 0.4;
    float w = (0.32 - p.y*0.3) * (0.6 + nn*0.7);
    float body = smoothstep(w, w*0.2, abs(p.x + (nn-0.5)*0.12*p.y)) * smoothstep(1.0, 0.25, p.y + nn*0.2) * smoothstep(0.0,0.08,p.y);
    vec3 c = mix(vec3(1.0,0.25,0.04), vec3(1.0,0.75,0.3), body);
    c = mix(c, vec3(1.4,1.3,1.0), smoothstep(0.75,1.0,body));
    gl_FragColor = vec4(c*body*3.2, body);
  }`;

export type World = {
  board: THREE.Group;
  gemLayer: THREE.Group;
  kit: GemKit;
  update(dt: number, t: number): void;
  cursor: THREE.Mesh;
  boardHalf: number;
};

export function buildScene(renderer: THREE.WebGLRenderer, scene: THREE.Scene): World {
  const env = buildEnvMap(renderer);
  scene.environment = env;
  scene.environmentIntensity = 0.25;
  scene.fog = new THREE.FogExp2(0x0a1430, 0.018);

  // ---- sky dome with stars + moon
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(120, 48, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: { uT: { value: 0 } },
      vertexShader: `varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `uniform float uT; varying vec3 vD;
        float h(vec3 p){ return fract(sin(dot(p, vec3(127.1,311.7,74.7)))*43758.5453); }
        void main(){
          float y = vD.y;
          vec3 c = mix(vec3(0.16,0.12,0.22), vec3(0.03,0.06,0.17), smoothstep(-0.05,0.35,y));
          c = mix(c, vec3(0.01,0.02,0.07), smoothstep(0.35,0.9,y));
          c += vec3(0.25,0.15,0.30) * pow(max(0.0001, 1.0 - abs(y - 0.02)), 18.0) * 0.6;
          vec3 g = vD * 420.0; vec3 cell = floor(g);
          float s = h(cell);
          float d2 = length(fract(g) - 0.5);
          float tw = 0.8;
          c += vec3(0.85,0.9,1.0) * step(0.996, s) * smoothstep(0.5, 0.1, d2) * tw * smoothstep(0.0, 0.3, y) * 2.2;
          // moon halo (moon direction)
          vec3 md = normalize(vec3(-0.35, 0.42, -0.84));
          float d = max(0.0, dot(vD, md));
          c += vec3(0.30,0.40,0.65) * pow(max(0.0001, d), 220.0) * 0.8 + vec3(0.06,0.08,0.16) * pow(max(0.0001,d), 30.0);
          gl_FragColor = vec4(c, 1.0);
        }`,
    }),
  );
  scene.add(sky);
  const moonTex = canvasTex(256, (g, s) => {
    const gr = g.createRadialGradient(s * 0.45, s * 0.45, 0, s / 2, s / 2, s / 2);
    gr.addColorStop(0, '#fbfcff');
    gr.addColorStop(0.92, '#d9e2f5');
    gr.addColorStop(1, 'rgba(217,226,245,0)');
    g.fillStyle = gr;
    g.beginPath();
    g.arc(s / 2, s / 2, s / 2 - 2, 0, Math.PI * 2);
    g.fill();
    for (let i = 0; i < 22; i++) {
      g.fillStyle = `rgba(120,135,170,${0.12 + hash(i) * 0.18})`;
      g.beginPath();
      const r = 4 + hash(i * 3) * 22;
      const a = hash(i * 7) * 6.28, d = hash(i * 11) * s * 0.36;
      g.arc(s / 2 + Math.cos(a) * d, s / 2 + Math.sin(a) * d, r, 0, Math.PI * 2);
      g.fill();
    }
  });
  const moon = new THREE.Sprite(new THREE.SpriteMaterial({ map: moonTex, color: new THREE.Color(1.6, 1.65, 1.8), fog: false, depthWrite: false }));
  moon.position.set(-0.35, 0.42, -0.84).multiplyScalar(110);
  moon.scale.setScalar(13);
  scene.add(moon);

  // ---- lights
  scene.add(new THREE.HemisphereLight(0x6f8cff, 0x3a2410, 0.55));
  const key = new THREE.DirectionalLight(0xc7d6ff, 1.5);
  key.position.set(-5, 9, 11);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 1, far: 40 });
  key.shadow.bias = -0.0008;
  key.shadow.normalBias = 0.02;
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xff9c5a, 1.2);
  rim.position.set(8, -2, 6);
  scene.add(rim);

  // ---- temple architecture
  const sand = sandstoneTex();
  sand.wrapS = sand.wrapT = THREE.RepeatWrapping;
  const stone = new THREE.MeshStandardMaterial({ map: sand, roughness: 0.86, metalness: 0, color: 0x9aa2c4 });
  const temple = new THREE.Group();
  scene.add(temple);
  // back wall with a pointed arch opening onto the moon
  {
    const wall = new THREE.Shape();
    wall.moveTo(-30, -8);
    wall.lineTo(30, -8);
    wall.lineTo(30, 24);
    wall.lineTo(-30, 24);
    wall.closePath();
    const hole = new THREE.Path();
    const aw = 9.5, base = -6, spring = 8;
    hole.moveTo(-aw, base);
    hole.lineTo(aw, base);
    hole.lineTo(aw, spring);
    hole.quadraticCurveTo(aw, spring + 9, 0, spring + 12.5);
    hole.quadraticCurveTo(-aw, spring + 9, -aw, spring);
    hole.closePath();
    wall.holes.push(hole);
    const g = new THREE.ExtrudeGeometry(wall, { depth: 2.4, bevelEnabled: true, bevelSize: 0.3, bevelThickness: 0.3, bevelSegments: 2, curveSegments: 18 });
    const uv = g.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.08, uv.getY(i) * 0.08);
    const m = new THREE.Mesh(g, stone);
    m.position.z = -18;
    temple.add(m);
    // inner arch trim glowing faintly with moonlight
    const trim = new THREE.Mesh(
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3([
          new THREE.Vector3(-aw, base, 0), new THREE.Vector3(-aw, spring, 0), new THREE.Vector3(-aw * 0.72, spring + 7.4, 0),
          new THREE.Vector3(0, spring + 12.5, 0), new THREE.Vector3(aw * 0.72, spring + 7.4, 0), new THREE.Vector3(aw, spring, 0), new THREE.Vector3(aw, base, 0),
        ]),
        80, 0.32, 8,
      ),
      new THREE.MeshStandardMaterial({ color: 0xc9a14a, metalness: 1, roughness: 0.35 }),
    );
    trim.position.z = -15.2;
    temple.add(trim);
  }
  // columns
  const colGeo = new THREE.CylinderGeometry(1.05, 1.15, 22, 20, 1);
  const colTex = canvasTex(256, (g, s) => {
    for (let i = 0; i < 20; i++) {
      const gr = g.createLinearGradient((i * s) / 20, 0, ((i + 1) * s) / 20, 0);
      gr.addColorStop(0, '#6e5a44');
      gr.addColorStop(0.5, '#d9b88a');
      gr.addColorStop(1, '#6e5a44');
      g.fillStyle = gr;
      g.fillRect((i * s) / 20, 0, s / 20, s);
    }
  });
  const colMat = new THREE.MeshStandardMaterial({ map: colTex, roughness: 0.75, color: 0xa8b0d0 });
  const capGeo = new THREE.CylinderGeometry(1.6, 1.1, 1.2, 20);
  const baseGeo = new THREE.BoxGeometry(3, 1.2, 3);
  const gold = new THREE.MeshStandardMaterial({ color: 0xd8a84a, metalness: 1, roughness: 0.28 });
  const torches: { light: THREE.PointLight; flame: THREE.Mesh; seed: number }[] = [];
  const flameGeo = new THREE.PlaneGeometry(1.5, 2.6);
  flameGeo.translate(0, 1.15, 0);
  const bowlGeo = new THREE.LatheGeometry([new THREE.Vector2(0, -0.5), new THREE.Vector2(0.9, -0.2), new THREE.Vector2(1.05, 0.2), new THREE.Vector2(0.9, 0.25)], 16);
  for (const sx of [-1, 1])
    for (const [cx, cz] of [[10.5, -9], [16, -14]] as const) {
      const x = sx * cx;
      const c = new THREE.Mesh(colGeo, colMat);
      c.position.set(x, 3, cz);
      temple.add(c);
      const cap = new THREE.Mesh(capGeo, stone);
      cap.position.set(x, 14.4, cz);
      temple.add(cap);
      const b = new THREE.Mesh(baseGeo, stone);
      b.position.set(x, -7.6, cz);
      temple.add(b);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.12, 0.12, 8, 24), gold);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(x, 12, cz);
      temple.add(ring);
      if (cx === 10.5) {
        // brazier on a stand in front of the near columns
        const bowl = new THREE.Mesh(bowlGeo, gold);
        bowl.position.set(x * 0.86, -2.2, cz + 3.5);
        temple.add(bowl);
        const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.35, 5.5, 10), gold);
        stand.position.set(x * 0.86, -5, cz + 3.5);
        temple.add(stand);
        const flame = new THREE.Mesh(
          flameGeo,
          new THREE.ShaderMaterial({
            uniforms: { uT: { value: 0 }, uSeed: { value: sx * 3.1 } },
            vertexShader: FLAME_VS,
            fragmentShader: FLAME_FS,
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
          }),
        );
        flame.position.set(x * 0.86, -1.95, cz + 3.5);
        temple.add(flame);
        const light = new THREE.PointLight(0xff8a3a, 60, 26, 1.6);
        light.position.set(x * 0.86, 0, cz + 3.5);
        temple.add(light);
        torches.push({ light, flame, seed: sx * 7 });
      }
    }
  // floor: stone terrace + reflecting pool with moon glitter path
  const terrace = new THREE.Mesh(new THREE.BoxGeometry(60, 1, 40), stone);
  terrace.position.set(0, -8.7, -10);
  temple.add(terrace);
  const pool = new THREE.Mesh(
    new THREE.PlaneGeometry(26, 14),
    new THREE.MeshPhysicalMaterial({ color: 0x06222e, roughness: 0.06, metalness: 0.2, clearcoat: 1, envMapIntensity: 1.6 }),
  );
  pool.rotation.x = -Math.PI / 2;
  pool.position.set(0, -8.15, -10);
  temple.add(pool);
  const glitter = new THREE.Mesh(
    new THREE.PlaneGeometry(4, 14),
    new THREE.ShaderMaterial({
      uniforms: { uT: { value: 0 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: FLAME_VS,
      fragmentShader: `uniform float uT; varying vec2 vUv;
        float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)))*43758.5453); }
        void main(){ vec2 g = vec2(vUv.x*70., vUv.y*260. + uT*1.5); float s = h(floor(g));
          float tw = step(0.93, fract(s*7.0 + uT*0.8 + s));
          float fade = smoothstep(0.5, 0.0, abs(vUv.x-0.5)) * smoothstep(0.0, 0.4, vUv.y);
          gl_FragColor = vec4(vec3(0.7,0.8,1.2) * tw * fade * 0.9, 1.0); }`,
    }),
  );
  glitter.rotation.x = -Math.PI / 2;
  glitter.position.set(-1.5, -8.1, -10);
  glitter.visible = false; // moonlight glitter twinkled nonstop; user asked for no idle sparkle
  temple.add(glitter);
  // palms (silhouettes through the arch & at the sides)
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x3a2a1c, roughness: 0.9 });
  const leafTex = canvasTex(256, (g, s) => {
    g.fillStyle = '#fff';
    g.beginPath();
    g.moveTo(s / 2, 0);
    for (let i = 0; i <= 16; i++) {
      const y = (i / 16) * s;
      const w = Math.sin((i / 16) * Math.PI) * s * 0.48;
      g.lineTo(s / 2 + w * (i % 2 ? 1 : 0.7), y);
    }
    for (let i = 16; i >= 0; i--) {
      const y = (i / 16) * s;
      const w = Math.sin((i / 16) * Math.PI) * s * 0.48;
      g.lineTo(s / 2 - w * (i % 2 ? 0.7 : 1), y);
    }
    g.fill();
  });
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x1d3a2a, alphaMap: leafTex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.8 });
  const palm = (x: number, z: number, h: number, lean: number) => {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 6; i++) {
      const t = i / 6;
      pts.push(new THREE.Vector3(x + lean * t * t * h * 0.3, -8 + t * h, z));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    temple.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.35, 8), trunkMat));
    const top = pts[6];
    for (let i = 0; i < 9; i++) {
      const g = new THREE.PlaneGeometry(1.4, 6, 1, 6);
      g.translate(0, 3, 0);
      const p = g.attributes.position as THREE.BufferAttribute;
      for (let k = 0; k < p.count; k++) {
        const yy = p.getY(k);
        p.setZ(k, -yy * yy * 0.09);
      }
      g.computeVertexNormals();
      const leaf = new THREE.Mesh(g, leafMat);
      leaf.position.copy(top);
      leaf.rotation.set(-Math.PI / 2 + 0.6, (i / 9) * Math.PI * 2, 0, 'YXZ');
      temple.add(leaf);
    }
  };
  palm(-10, -34, 20, -0.6);
  palm(9, -40, 25, 0.8);
  palm(-21, -12, 18, 1.2);
  palm(22, -11, 17, -1.2);

  // ---- fireflies
  const ffN = 70;
  const ffPos = new Float32Array(ffN * 3);
  const ffSeed = new Float32Array(ffN);
  for (let i = 0; i < ffN; i++) {
    ffPos.set([(hash(i) - 0.5) * 34, -6 + hash(i * 3) * 18, -16 + hash(i * 5) * 14], i * 3);
    ffSeed[i] = hash(i * 9) * 100;
  }
  const ffGeo = new THREE.BufferGeometry();
  ffGeo.setAttribute('position', new THREE.BufferAttribute(ffPos, 3));
  ffGeo.setAttribute('seed', new THREE.BufferAttribute(ffSeed, 1));
  const ffMat = new THREE.ShaderMaterial({
    uniforms: { uT: { value: 0 }, uMap: { value: glowTex } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `attribute float seed; uniform float uT; varying float vA;
      void main(){ vec3 p = position + vec3(sin(uT*0.5+seed)*1.2, sin(uT*0.7+seed*2.)*0.8, cos(uT*0.4+seed)*1.0);
        vec4 mv = modelViewMatrix*vec4(p,1.); vA = 0.5+0.5*sin(uT*2.3+seed*5.);
        gl_PointSize = (40.0 / -mv.z) * (0.5 + vA) * 4.0; gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `uniform sampler2D uMap; varying float vA; void main(){ float a = texture2D(uMap, gl_PointCoord).a;
      gl_FragColor = vec4(vec3(1.0,0.85,0.4)*2.0*a*vA, a*vA); }`,
  });
  // fireflies removed: constant twinkle was tiring (ffMat kept for uT wiring)
  void ffGeo;

  // ---- the board
  const board = new THREE.Group();
  board.rotation.x = -0.2;
  scene.add(board);
  const boardHalf = 5.45;
  const plate = new THREE.Mesh(
    new THREE.ExtrudeGeometry(roundRect(9.5, 9.5, 0.5), { depth: 0.5, bevelEnabled: true, bevelSize: 0.12, bevelThickness: 0.12, bevelSegments: 3 }),
    new THREE.MeshStandardMaterial({ map: lapisTex(), roughness: 0.45, metalness: 0.2 }),
  );
  {
    const uv = plate.geometry.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 9.5 + 0.5, uv.getY(i) / 9.5 + 0.5);
  }
  plate.position.z = -0.6;
  plate.receiveShadow = true;
  board.add(plate);
  const frameShape = roundRect(11, 11, 0.9);
  frameShape.holes.push(roundRect(9.1, 9.1, 0.35));
  const frame = new THREE.Mesh(
    new THREE.ExtrudeGeometry(frameShape, { depth: 0.55, bevelEnabled: true, bevelSize: 0.16, bevelThickness: 0.16, bevelSegments: 3, curveSegments: 8 }),
    gold,
  );
  frame.position.z = -0.45;
  frame.castShadow = frame.receiveShadow = true;
  board.add(frame);
  // inlay channel (dark enamel) inside the frame
  const inlayShape = roundRect(10.4, 10.4, 0.7);
  inlayShape.holes.push(roundRect(9.9, 9.9, 0.6));
  const inlay = new THREE.Mesh(new THREE.ShapeGeometry(inlayShape, 8), new THREE.MeshStandardMaterial({ color: 0x0d1c4a, roughness: 0.3, metalness: 0.3 }));
  inlay.position.z = 0.27;
  board.add(inlay);
  // corner moonstones + crest
  const moonstone = new THREE.MeshPhysicalMaterial({ color: 0xbfe6ff, emissive: 0x5fb0ff, emissiveIntensity: 0.9, roughness: 0.1, clearcoat: 1, iridescence: 0.8, flatShading: true });
  for (const [cx, cy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.62, 0.3, 24), gold);
    disc.rotation.x = Math.PI / 2;
    disc.position.set(cx * 5.15, cy * 5.15, 0.25);
    board.add(disc);
    const st = new THREE.Mesh(new THREE.OctahedronGeometry(0.36), moonstone);
    st.position.set(cx * 5.15, cy * 5.15, 0.55);
    st.scale.z = 0.6;
    board.add(st);
  }
  const crest = new THREE.Shape();
  crest.absarc(0, 0, 0.9, Math.PI * 0.15, Math.PI * 1.85, false);
  crest.absarc(0.38, 0, 0.72, Math.PI * 1.75, Math.PI * 0.25, true);
  const crestMesh = new THREE.Mesh(new THREE.ExtrudeGeometry(crest, { depth: 0.25, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.06, bevelSegments: 2, curveSegments: 24 }), gold);
  crestMesh.rotation.z = Math.PI / 2;
  crestMesh.position.set(0, 5.75, -0.1);
  board.add(crestMesh);
  const crestGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.3), moonstone);
  crestGem.position.set(0, 5.6, 0.25);
  board.add(crestGem);
  // tiles
  const tileGeo = new THREE.BoxGeometry(0.95, 0.95, 0.12);
  const tileMat = new THREE.MeshStandardMaterial({ map: makeMarbleTex(), roughness: 0.32, metalness: 0.05 });
  const tiles = new THREE.InstancedMesh(tileGeo, tileMat, W * H);
  const m4 = new THREE.Matrix4();
  const col = new THREE.Color();
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      m4.makeTranslation(x - (W - 1) / 2, y - (H - 1) / 2, -0.02);
      tiles.setMatrixAt(i, m4);
      tiles.setColorAt(i, (x + y) % 2 ? col.setRGB(0.2, 0.27, 0.42) : col.setRGB(0.13, 0.18, 0.32));
    }
  tiles.receiveShadow = true;
  board.add(tiles);
  // keyboard cursor
  const cursorShape = roundRect(1.02, 1.02, 0.14);
  cursorShape.holes.push(roundRect(0.88, 0.88, 0.1));
  const cursor = new THREE.Mesh(new THREE.ShapeGeometry(cursorShape, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.9, 1.1), transparent: true }));
  cursor.position.z = 0.06;
  cursor.visible = false;
  board.add(cursor);

  const gemLayer = new THREE.Group();
  board.add(gemLayer);

  const kit = makeGemKit(env);
  const flameMats = torches.map((t) => t.flame.material as THREE.ShaderMaterial);
  const camPos = new THREE.Vector3();
  return {
    board,
    gemLayer,
    kit,
    cursor,
    boardHalf,
    update(_dt, t) {
      (sky.material as THREE.ShaderMaterial).uniforms.uT.value = t;
      ffMat.uniforms.uT.value = t;
      (glitter.material as THREE.ShaderMaterial).uniforms.uT.value = t;
      torches.forEach((tc, i) => {
        flameMats[i].uniforms.uT.value = t;
        tc.light.intensity = 55 + Math.sin(t * 13 + tc.seed) * 6 + Math.sin(t * 29 + tc.seed * 2) * 5;
      });
      // flames are camera-facing around Y
      const cam = scene.userData.camera as THREE.Camera | undefined;
      if (cam) {
        cam.getWorldPosition(camPos);
        for (const tc of torches) tc.flame.rotation.y = Math.atan2(camPos.x - tc.flame.position.x, camPos.z - tc.flame.position.z);
      }
      crestGem.rotation.y = t * 0.8;
    },
  };
}
