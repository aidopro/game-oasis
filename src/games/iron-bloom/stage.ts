import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { glowTexture, rand, rr } from './fx';
import { STAGE_X } from './fighter';

const hdr = (hex: number, k: number) => new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(k) });
const metal = (color: number, roughness = 0.4, metalness = 0.85) => new THREE.MeshStandardMaterial({ color, roughness, metalness });

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, srgb = true): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** "Iron Bloom" greenhouse-factory at dusk: vaulted iron ribs, glass, giant mechanical flowers, gears, lamps. */
export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(36, 1, 0.1, 400);
  aspect = 1;
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private finish: ShaderPass;
  private gears: THREE.Object3D[] = [];
  private blooms: { petals: THREE.Object3D[]; t: number }[] = [];
  private pollen!: THREE.Points;
  private time = 0;

  constructor(canvas: HTMLCanvasElement) {
    const r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    this.renderer = r;
    const s = this.scene;
    s.fog = new THREE.Fog(0x3a2240, 16, 70);

    const sky = this.buildSky();
    // environment reflections come from the dusk sky itself (+ warm panels), baked once
    const envScene = new THREE.Scene();
    envScene.add(sky.clone());
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(30, 6), hdr(0xffa060, 2));
    panel.position.set(0, 12, -30);
    envScene.add(panel);
    const pm = new THREE.PMREMGenerator(r);
    s.environment = pm.fromScene(envScene, 0.02).texture;
    s.environmentIntensity = 0.9;
    pm.dispose();
    s.add(sky);

    s.add(new THREE.HemisphereLight(0xffc4a0, 0x2a1838, 0.55));
    const sun = new THREE.DirectionalLight(0xffa36a, 3.0);
    sun.position.set(-9, 7, -12);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = -14;
    sc.right = 14;
    sc.top = 8;
    sc.bottom = -4;
    sc.near = 1;
    sc.far = 50;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
    s.add(sun);
    const fill = new THREE.DirectionalLight(0xb0c0ff, 1.7);
    fill.position.set(3, 6, 10);
    s.add(fill);

    this.buildFloor();
    this.buildGreenhouse();
    this.buildFlowers();
    this.buildFactory();
    this.buildPollen();

    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(r, target);
    this.composer.addPass(new RenderPass(s, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.5, 0.32, 1.05);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.finish = new ShaderPass({
      uniforms: { tDiffuse: { value: null }, uFx: { value: new THREE.Vector3() } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `uniform sampler2D tDiffuse; uniform vec3 uFx; varying vec2 vUv;
        void main(){
          vec2 c = vUv - 0.5; float r = length(c);
          vec2 off = c * (0.002 + uFx.x * 0.02);
          vec3 col = vec3(texture2D(tDiffuse, vUv + off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - off).b);
          float l = dot(col, vec3(0.299, 0.587, 0.114));
          col = mix(col, col * vec3(0.92, 0.9, 1.08), 1.0 - smoothstep(0.0, 0.4, l)); // cool shadows
          col *= mix(0.55, 1.0, 1.0 - smoothstep(0.38, 0.9, r));
          col = mix(col, vec3(l) * vec3(1.1, 0.95, 0.85), uFx.z); // desaturate on KO / special
          col += vec3(1.0, 0.92, 0.8) * uFx.y;
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    this.composer.addPass(this.finish);
    this.resize();
    addEventListener('resize', () => this.resize());
    addEventListener('orientationchange', () => setTimeout(() => this.resize(), 120));
  }

  private buildSky(): THREE.Mesh {
    return new THREE.Mesh(
      new THREE.SphereGeometry(300, 32, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        vertexShader: `varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: `varying vec3 vD;
          void main(){ float y = vD.y;
            vec3 hor = vec3(1.0, 0.52, 0.28); vec3 mid = vec3(0.55, 0.22, 0.42); vec3 top = vec3(0.07, 0.06, 0.2);
            vec3 col = mix(hor, mid, smoothstep(0.0, 0.18, y)); col = mix(col, top, smoothstep(0.18, 0.6, y));
            col = mix(col, vec3(0.12, 0.06, 0.12), smoothstep(0.0, -0.2, y));
            vec3 sd = normalize(vec3(-0.35, 0.1, -1.0)); float sd2 = max(0.0, dot(vD, sd));
            col += vec3(1.6, 0.8, 0.4) * pow(sd2, 400.0) * 3.0 + vec3(1.0, 0.45, 0.2) * pow(sd2, 12.0) * 0.6;
            gl_FragColor = vec4(col, 1.0); }`,
      }),
    );
  }

  private buildFloor() {
    const plate = canvasTex(512, 512, (g) => {
      g.fillStyle = '#4a4a52';
      g.fillRect(0, 0, 512, 512);
      // diamond tread
      for (let y = 0; y < 512; y += 16)
        for (let x = (y / 16) % 2 ? 8 : 0; x < 512; x += 16) {
          g.save();
          g.translate(x + 4, y + 8);
          g.rotate(((y / 16) % 2 ? 1 : -1) * 0.8);
          g.fillStyle = 'rgba(140,140,150,0.35)';
          g.fillRect(-5, -1.5, 10, 3);
          g.restore();
        }
      for (let i = 0; i < 40; i++) {
        const gr = g.createRadialGradient(0, 0, 0, 0, 0, 1);
        gr.addColorStop(0, 'rgba(120,60,30,0.35)');
        gr.addColorStop(1, 'rgba(120,60,30,0)');
        g.save();
        g.translate(rand() * 512, rand() * 512);
        g.scale(rr(20, 70), rr(15, 50));
        g.fillStyle = gr;
        g.fillRect(-1, -1, 2, 2);
        g.restore();
      }
      g.strokeStyle = 'rgba(15,15,20,0.9)';
      g.lineWidth = 4;
      g.strokeRect(2, 2, 508, 508);
      g.fillStyle = 'rgba(20,20,25,0.9)';
      for (const [x, y] of [[14, 14], [498, 14], [14, 498], [498, 498]]) {
        g.beginPath();
        g.arc(x, y, 5, 0, 7);
        g.fill();
      }
    });
    const rough = canvasTex(256, 256, (g) => {
      g.fillStyle = '#9a9a9a';
      g.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 18; i++) {
        const gr = g.createRadialGradient(0, 0, 0, 0, 0, 1);
        gr.addColorStop(0, 'rgba(20,20,20,0.95)');
        gr.addColorStop(0.7, 'rgba(20,20,20,0.6)');
        gr.addColorStop(1, 'rgba(20,20,20,0)');
        g.save();
        g.translate(rand() * 256, rand() * 256);
        g.scale(rr(15, 45), rr(8, 20));
        g.fillStyle = gr;
        g.fillRect(-1, -1, 2, 2);
        g.restore();
      }
    }, false);
    plate.repeat.set(16, 8);
    rough.repeat.set(3, 1.5);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 20), new THREE.MeshStandardMaterial({ map: plate, roughnessMap: rough, roughness: 1, metalness: 0.75, color: 0xb0a8a8 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.z = -4;
    floor.receiveShadow = true;
    this.scene.add(floor);
    // fight-lane trims + bound posts
    const trim = hdr(0xffb040, 0.7);
    for (const z of [1.6, -1.6]) {
      const t = new THREE.Mesh(new THREE.BoxGeometry(STAGE_X * 2 + 1.4, 0.02, 0.05), trim);
      t.position.set(0, 0.012, z);
      this.scene.add(t);
    }
    const stripe = canvasTex(64, 256, (g) => {
      g.fillStyle = '#18181c';
      g.fillRect(0, 0, 64, 256);
      g.fillStyle = '#e8b020';
      for (let y = -64; y < 256; y += 48) {
        g.beginPath();
        g.moveTo(0, y);
        g.lineTo(64, y + 32);
        g.lineTo(64, y + 56);
        g.lineTo(0, y + 24);
        g.fill();
      }
    });
    for (const sx of [-1, 1]) {
      for (const z of [-1.6, 1.6]) {
        const post = new THREE.Mesh(new RoundedBoxGeometry(0.28, 1.3, 0.28, 2, 0.05), new THREE.MeshStandardMaterial({ map: stripe, metalness: 0.5, roughness: 0.5 }));
        post.position.set(sx * (STAGE_X + 0.9), 0.65, z);
        post.castShadow = true;
        this.scene.add(post);
        const cap = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 8), hdr(0xff5a2a, 5));
        cap.position.set(sx * (STAGE_X + 0.9), 1.38, z);
        this.scene.add(cap);
      }
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 3.2, 8), metal(0x777780, 0.35, 0.9));
      bar.rotation.x = Math.PI / 2;
      bar.position.set(sx * (STAGE_X + 0.9), 1.0, 0);
      this.scene.add(bar);
    }
  }

  private buildGreenhouse() {
    const iron = metal(0x2a2a30, 0.5, 0.85);
    const ribGeo = new THREE.TorusGeometry(10, 0.12, 8, 48, Math.PI / 2); // back half of the vault only: nothing between camera and fighters
    for (let x = -18; x <= 18; x += 3) {
      const rib = new THREE.Mesh(ribGeo, iron);
      rib.rotation.y = Math.PI / 2;
      rib.position.set(x, 0, -3);
      this.scene.add(rib);
    }
    // purlins along the vault
    for (let a = Math.PI / 2 + 0.2; a < Math.PI - 0.2; a += 0.24) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 38, 6), iron);
      p.rotation.z = Math.PI / 2;
      p.position.set(0, Math.sin(a) * 10, -3 + Math.cos(a) * 10);
      if (p.position.z < -3.5) this.scene.add(p);
    }
    // back glass wall with mullions
    const glass = new THREE.Mesh(
      new THREE.PlaneGeometry(40, 10),
      new THREE.MeshStandardMaterial({ color: 0x8fb4c8, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.16, envMapIntensity: 2.5, depthWrite: false }),
    );
    glass.position.set(0, 5, -13);
    this.scene.add(glass);
    for (let x = -20; x <= 20; x += 2.2) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.1, 10, 0.1), iron);
      m.position.set(x, 5, -12.95);
      this.scene.add(m);
    }
    for (let y = 1.2; y < 10; y += 2.4) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(40, 0.08, 0.1), iron);
      m.position.set(0, y, -12.95);
      this.scene.add(m);
    }
    // light shafts through the glass
    const beam = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `varying vec2 vUv; void main(){ float a = smoothstep(0.0, 0.5, vUv.x) * smoothstep(1.0, 0.5, vUv.x) * smoothstep(0.0, 0.7, vUv.y) * 0.13;
        gl_FragColor = vec4(vec3(1.0, 0.62, 0.35) * a, a); }`,
    });
    for (const [x, w] of [[-7, 2.6], [-2, 1.6], [4.5, 3]]) {
      const b = new THREE.Mesh(new THREE.PlaneGeometry(w, 16), beam);
      b.position.set(x, 6, -6);
      b.rotation.z = -0.5;
      this.scene.add(b);
    }
  }

  private flower(x: number, z: number, h: number, petalHex: number, coreHex: number, scale: number) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 0.85, 1.2, 16), metal(0x5a3a2a, 0.6, 0.7));
    pot.position.y = 0.6;
    pot.castShadow = true;
    g.add(pot);
    const potRim = new THREE.Mesh(new THREE.TorusGeometry(1.1, 0.08, 8, 24), metal(0x8a6a3a, 0.35, 0.95));
    potRim.rotation.x = Math.PI / 2;
    potRim.position.y = 1.2;
    g.add(potRim);
    const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 1, 0), new THREE.Vector3(0.4, h * 0.4, 0.2), new THREE.Vector3(-0.3, h * 0.75, -0.1), new THREE.Vector3(0, h, 0)]);
    const stem = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.12 * scale, 8), metal(0x3a4a32, 0.45, 0.8));
    stem.castShadow = true;
    g.add(stem);
    const leafMat = metal(0x4a6a3a, 0.35, 0.85);
    for (let i = 0; i < 3; i++) {
      const leaf = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 8), leafMat);
      leaf.scale.set(0.9 * scale, 0.05, 0.32 * scale);
      const p = curve.getPoint(0.25 + i * 0.2);
      leaf.position.copy(p).add(new THREE.Vector3((i % 2 ? 1 : -1) * 0.7 * scale, 0, 0));
      leaf.rotation.z = (i % 2 ? 1 : -1) * 0.4;
      g.add(leaf);
    }
    const head = new THREE.Group();
    head.position.set(0, h, 0);
    head.rotation.x = 0.5;
    g.add(head);
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.42 * scale, 20, 14), hdr(coreHex, 3));
    head.add(core);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color(coreHex).multiplyScalar(1.2), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    glow.scale.setScalar(4 * scale);
    head.add(glow);
    const pl = new THREE.PointLight(coreHex, 6 * scale, 9, 2);
    head.add(pl);
    const petalGeo = new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2);
    const pm = metal(petalHex, 0.28, 0.95);
    const petals: THREE.Object3D[] = [];
    for (let ring = 0; ring < 2; ring++) {
      const n = ring ? 6 : 9;
      for (let i = 0; i < n; i++) {
        const pivot = new THREE.Group();
        pivot.rotation.y = (i / n) * Math.PI * 2 + ring * 0.3;
        const petal = new THREE.Mesh(petalGeo, ring ? metal(0xd88aa0, 0.3, 0.9) : pm);
        petal.scale.set(0.42 * scale, 0.12 * scale, (ring ? 0.85 : 1.25) * scale);
        petal.position.z = (ring ? 0.6 : 0.95) * scale;
        petal.castShadow = true;
        pivot.add(petal);
        head.add(pivot);
        petals.push(pivot);
        pivot.userData.ring = ring;
      }
    }
    this.blooms.push({ petals, t: rand() * 10 });
    this.scene.add(g);
  }

  private buildFlowers() {
    this.flower(-9.5, -8, 6.2, 0xc08040, 0xffb040, 1.3);
    this.flower(-3.5, -10.5, 4.6, 0xb87050, 0xff5aa0, 1.0);
    this.flower(5, -9, 7, 0xc89048, 0xffc860, 1.5);
    this.flower(11, -7, 4.2, 0xa06a48, 0xff7a40, 1.0);
  }

  private gear(x: number, y: number, z: number, r: number, teeth: number, speed: number) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    const mat = metal(0x4a3a30, 0.45, 0.9);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r, r * 0.12, 8, 40), mat);
    g.add(ring);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.22, r * 0.22, r * 0.25, 16), mat);
    hub.rotation.x = Math.PI / 2;
    g.add(hub);
    for (let i = 0; i < 6; i++) {
      const sp = new THREE.Mesh(new THREE.BoxGeometry(r * 0.1, r * 1.8, r * 0.1), mat);
      sp.rotation.z = (i / 6) * Math.PI;
      g.add(sp);
    }
    for (let i = 0; i < teeth; i++) {
      const a = (i / teeth) * Math.PI * 2;
      const t = new THREE.Mesh(new THREE.BoxGeometry(r * 0.16, r * 0.22, r * 0.2), mat);
      t.position.set(Math.cos(a) * r * 1.12, Math.sin(a) * r * 1.12, 0);
      t.rotation.z = a;
      g.add(t);
    }
    g.userData.speed = speed;
    this.gears.push(g);
    this.scene.add(g);
  }

  private buildFactory() {
    this.gear(-14, 6, -11.5, 2.6, 20, 0.15);
    this.gear(-10.2, 8.2, -11.8, 1.4, 12, -0.28);
    this.gear(15, 5, -11.5, 3, 22, -0.12);
    // pipes along the back
    const pipeMat = metal(0x6a5040, 0.35, 0.95);
    for (const [y, r] of [[1.2, 0.28], [2.0, 0.18], [8.5, 0.35]]) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 40, 16), pipeMat);
      p.rotation.z = Math.PI / 2;
      p.position.set(0, y, -12.2);
      this.scene.add(p);
      for (let x = -18; x <= 18; x += 4) {
        const f = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.35, r * 1.35, 0.12, 16), pipeMat);
        f.rotation.z = Math.PI / 2;
        f.position.set(x, y, -12.2);
        this.scene.add(f);
      }
    }
    // catwalk
    const walkMat = metal(0x303036, 0.5, 0.8);
    const walk = new THREE.Mesh(new THREE.BoxGeometry(40, 0.12, 1.6), walkMat);
    walk.position.set(0, 4.2, -11.4);
    walk.castShadow = true;
    this.scene.add(walk);
    const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 40, 6), walkMat);
    rail.rotation.z = Math.PI / 2;
    rail.position.set(0, 5.1, -10.65);
    this.scene.add(rail);
    for (let x = -19; x <= 19; x += 1.5) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.9, 0.05), walkMat);
      post.position.set(x, 4.7, -10.65);
      this.scene.add(post);
    }
    // hanging lamps
    const shade = new THREE.ConeGeometry(0.5, 0.45, 16, 1, true);
    for (const x of [-6, 0, 6]) {
      const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 3, 4), walkMat);
      chain.position.set(x, 8, -0.5);
      this.scene.add(chain);
      const s = new THREE.Mesh(shade, new THREE.MeshStandardMaterial({ color: 0x2a3a30, metalness: 0.8, roughness: 0.4, side: THREE.DoubleSide }));
      s.position.set(x, 6.4, -0.5);
      this.scene.add(s);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 8), hdr(0xffd08a, 6));
      bulb.position.set(x, 6.2, -0.5);
      this.scene.add(bulb);
      const l = new THREE.PointLight(0xffc080, 14, 14, 2);
      l.position.set(x, 6.0, -0.5);
      this.scene.add(l);
    }
    // crates and drums at the wings
    const crateMat = metal(0x5a4a3a, 0.7, 0.4);
    for (const [x, z, s] of [[-12.5, -3, 1.2], [-13.2, -1.2, 0.9], [12.8, -2.5, 1.3], [13.5, -4.5, 1]]) {
      const c = new THREE.Mesh(new RoundedBoxGeometry(s, s, s, 2, 0.06), crateMat);
      c.position.set(x, s / 2, z);
      c.rotation.y = rr(-0.3, 0.3);
      c.castShadow = c.receiveShadow = true;
      this.scene.add(c);
    }
    const drumMat = metal(0x2a4a5a, 0.4, 0.8);
    for (const [x, z] of [[-11.2, -4.6], [11.4, -1.0], [12.0, -0.2]]) {
      const d = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 1.2, 16), drumMat);
      d.position.set(x, 0.6, z);
      d.castShadow = true;
      this.scene.add(d);
    }
  }

  private buildPollen() {
    const n = 380;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = rr(-16, 16);
      pos[i * 3 + 1] = rr(0.2, 9);
      pos[i * 3 + 2] = rr(-11, 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.pollen = new THREE.Points(
      g,
      new THREE.PointsMaterial({ size: 0.07, map: glowTexture(), color: new THREE.Color(1.6, 1.0, 0.5), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    this.scene.add(this.pollen);
  }

  setFx(chroma: number, flash: number, desat: number) {
    (this.finish.uniforms.uFx.value as THREE.Vector3).set(chroma, flash, desat);
  }

  resize() {
    const w = Math.max(1, innerWidth);
    const h = Math.max(1, innerHeight);
    const dpr = Math.min(devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(w, h);
    this.bloom.resolution.set((w * dpr) / 2, (h * dpr) / 2);
    this.aspect = w / h;
    this.camera.aspect = this.aspect;
    this.camera.fov = this.aspect < 1 ? 60 : 36;
    this.camera.updateProjectionMatrix();
  }

  render(dt: number) {
    this.time += dt;
    for (const g of this.gears) g.rotation.z += dt * g.userData.speed;
    for (const b of this.blooms) {
      b.t += dt;
      const open = 0.55 + Math.sin(b.t * 0.6) * 0.12;
      for (const p of b.petals) p.rotation.x = -(p.userData.ring ? open + 0.35 : open);
    }
    const pos = this.pollen.geometry.attributes.position as THREE.BufferAttribute;
    const a = pos.array as Float32Array;
    for (let i = 0; i < a.length; i += 3) {
      a[i] += Math.sin(this.time * 0.3 + i) * dt * 0.15;
      a[i + 1] += dt * 0.12;
      if (a[i + 1] > 9) a[i + 1] = 0.2;
    }
    pos.needsUpdate = true;
    this.composer.render();
  }
}
