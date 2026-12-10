import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { glowTexture, rand, rr } from './fx';

export const ARENA_R = 21;
/** interior cover pylons: block movement and bullets */
export const PYLONS = [0, 1, 2, 3].map((i) => {
  const a = Math.PI / 4 + (i * Math.PI) / 2;
  return { x: Math.cos(a) * 9.5, z: Math.sin(a) * 9.5, r: 1.15 };
});

const hdr = (hex: number, k: number) => new THREE.Color(hex).multiplyScalar(k);
export const glowMat = (hex: number, k: number) => new THREE.MeshBasicMaterial({ color: hdr(hex, k) });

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

/** Renderer, HDR post chain and the authored arena (hex-grid floor shader, rim wall, pylons, skyline, sky). */
export class View {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(46, 1, 0.5, 600);
  aspect = 1;
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private finish: ShaderPass;
  private floorU = {
    uPlayer: { value: new THREE.Vector2() },
    uTime: { value: 0 },
    uRip: { value: Array.from({ length: 6 }, () => new THREE.Vector4(0, 0, -99, 0)) },
  };
  private ripI = 0;
  private time = 0;
  private spin: THREE.Object3D[] = [];

  constructor(canvas: HTMLCanvasElement) {
    const r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.15;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    this.renderer = r;
    const s = this.scene;
    s.background = new THREE.Color(0x04020a);
    s.fog = new THREE.FogExp2(0x0b0620, 0.011);
    const pm = new THREE.PMREMGenerator(r);
    s.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    s.environmentIntensity = 0.32;
    pm.dispose();

    s.add(new THREE.HemisphereLight(0x5a6cff, 0x1a0820, 0.5));
    const moon = new THREE.DirectionalLight(0xa8b8ff, 1.6);
    moon.position.set(-14, 34, 10);
    moon.castShadow = true;
    moon.shadow.mapSize.set(2048, 2048);
    const sc = moon.shadow.camera;
    sc.left = sc.bottom = -26;
    sc.right = sc.top = 26;
    sc.near = 5;
    sc.far = 80;
    moon.shadow.bias = -0.0004;
    moon.shadow.normalBias = 0.04;
    s.add(moon);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const pl = new THREE.PointLight(i % 2 ? 0xff3fb0 : 0x25d8ff, 90, 0, 2);
      pl.position.set(Math.cos(a) * 17, 4.5, Math.sin(a) * 17);
      s.add(pl);
    }

    this.buildFloor();
    this.buildWall();
    this.buildPylons();
    this.buildSkyline();
    this.buildSky();

    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(r, target);
    this.composer.addPass(new RenderPass(s, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.5, 0.3, 1.05);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.finish = new ShaderPass({
      uniforms: { tDiffuse: { value: null }, uFx: { value: new THREE.Vector3() } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `uniform sampler2D tDiffuse; uniform vec3 uFx; varying vec2 vUv;
        void main(){
          vec2 c = vUv - 0.5; float r = length(c);
          vec2 off = c * (0.0025 + uFx.x * 0.018);
          vec3 col = vec3(texture2D(tDiffuse, vUv + off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - off).b);
          col *= mix(0.5, 1.0, 1.0 - smoothstep(0.35, 0.85, r));
          col += vec3(0.9, 0.05, 0.12) * uFx.y * smoothstep(0.25, 0.75, r);
          col += vec3(0.85, 0.95, 1.0) * uFx.z;
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    this.composer.addPass(this.finish);
    this.resize();
    addEventListener('resize', () => this.resize());
    addEventListener('orientationchange', () => setTimeout(() => this.resize(), 120));
  }

  private buildFloor() {
    const tile = canvasTex(512, 512, (g) => {
      g.fillStyle = '#16192a';
      g.fillRect(0, 0, 512, 512);
      for (let i = 0; i < 2600; i++) {
        const v = 18 + Math.floor(rand() * 22);
        g.fillStyle = `rgba(${v},${v + 3},${v + 14},${rr(0.2, 0.6)})`;
        g.fillRect(rand() * 512, rand() * 512, rr(1, 3), rr(1, 3));
      }
      g.strokeStyle = 'rgba(4,5,10,0.9)';
      g.lineWidth = 5;
      for (let k = 0; k <= 2; k++) {
        g.strokeRect(k * 256 - 2, -10, 256, 540);
        g.strokeRect(-10, k * 256 - 2, 540, 256);
      }
      g.strokeStyle = 'rgba(120,140,190,0.12)';
      g.lineWidth = 1;
      for (let i = 0; i < 40; i++) {
        g.beginPath();
        const x = rand() * 512;
        const y = rand() * 512;
        g.moveTo(x, y);
        g.lineTo(x + rr(-40, 40), y + rr(-8, 8));
        g.stroke();
      }
    });
    const rough = canvasTex(256, 256, (g) => {
      g.fillStyle = '#6a6a6a';
      g.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 70; i++) {
        const v = Math.floor(rr(30, 150));
        g.fillStyle = `rgba(${v},${v},${v},0.35)`;
        g.beginPath();
        g.ellipse(rand() * 256, rand() * 256, rr(6, 40), rr(4, 20), rand() * 3, 0, 7);
        g.fill();
      }
    }, false);
    const size = ARENA_R + 16;
    const rep = (size * 2) / 4;
    tile.repeat.set(rep, rep);
    rough.repeat.set(rep * 0.5, rep * 0.5);
    const mat = new THREE.MeshStandardMaterial({ map: tile, roughnessMap: rough, roughness: 0.55, metalness: 0.75, emissive: 0xffffff });
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.floorU);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec3 vWPos; uniform vec2 uPlayer; uniform float uTime; uniform vec4 uRip[6];
          vec2 hexC(vec2 p){ const vec2 s = vec2(1.0, 1.7320508); vec4 hc = floor(vec4(p, p - vec2(0.5, 1.0)) / s.xyxy) + 0.5;
            vec4 h = vec4(p - hc.xy * s, p - (hc.zw + 0.5) * s); return dot(h.xy, h.xy) < dot(h.zw, h.zw) ? h.xy : h.zw; }
          float hexE(vec2 h){ h = abs(h); return max(dot(h, vec2(0.5, 0.8660254)), h.x); }`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          `totalEmissiveRadiance = vec3(0.0);
          {
            vec2 p = vWPos.xz; float rad = length(p);
            vec2 h = hexC(p * 0.55); float e = hexE(h); float w = fwidth(e) * 1.2;
            float line = smoothstep(0.468 - w, 0.474, e);
            float inside = 1.0 - smoothstep(${(ARENA_R + 0.2).toFixed(1)}, ${(ARENA_R + 1.0).toFixed(1)}, rad);
            float dP = length(p - uPlayer);
            float pool = exp(-dP * dP * 0.045);
            float rip = 0.0;
            for (int i = 0; i < 6; i++) { vec4 q = uRip[i]; float age = uTime - q.z;
              if (age > 0.0 && age < 1.4) { float d = abs(length(p - q.xy) - age * 17.0); rip += q.w * exp(-d * d * 0.9) * (1.0 - age / 1.4); } }
            float edge = smoothstep(${(ARENA_R - 4).toFixed(1)}, ${ARENA_R.toFixed(1)}, rad);
            float scan = pow(0.5 + 0.5 * sin(rad * 0.9 - uTime * 2.4), 8.0);
            vec3 cy = vec3(0.08, 0.75, 1.0); vec3 mg = vec3(1.0, 0.16, 0.7);
            vec3 gc = mix(cy, mg, edge);
            float k = 0.012 + pool * 0.55 + rip * 2.6 + edge * 0.3 + scan * 0.08;
            totalEmissiveRadiance += gc * line * k * inside;
            totalEmissiveRadiance += cy * pool * 0.05 * inside;
            // painted center sigil ring + danger band
            float c1 = abs(rad - 4.0); totalEmissiveRadiance += cy * smoothstep(0.08, 0.0, c1) * 0.6;
            float c2 = abs(rad - ${(ARENA_R - 0.6).toFixed(1)}); totalEmissiveRadiance += mg * smoothstep(0.25, 0.0, c2) * 0.9;
          }`,
        );
    };
    const floor = new THREE.Mesh(new THREE.CircleGeometry(size, 128), mat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);
  }

  private buildWall() {
    const R = ARENA_R + 0.4;
    const stripe = canvasTex(256, 64, (g) => {
      g.fillStyle = '#000';
      g.fillRect(0, 0, 256, 64);
      g.fillStyle = '#ffffff';
      g.fillRect(0, 6, 256, 3);
      for (let i = 0; i < 8; i++) {
        g.beginPath();
        const x = i * 32;
        g.moveTo(x, 22);
        g.lineTo(x + 14, 22);
        g.lineTo(x + 24, 36);
        g.lineTo(x + 14, 50);
        g.lineTo(x, 50);
        g.lineTo(x + 10, 36);
        g.closePath();
        g.globalAlpha = 0.35;
        g.fill();
        g.globalAlpha = 1;
      }
    });
    stripe.repeat.set(40, 1);
    const wall = new THREE.Mesh(
      new THREE.CylinderGeometry(R, R, 1.3, 160, 1, true),
      new THREE.MeshStandardMaterial({ color: 0x1a1e30, metalness: 0.85, roughness: 0.35, side: THREE.DoubleSide, emissive: hdr(0x30d0ff, 0.9), emissiveMap: stripe }),
    );
    wall.position.y = 0.65;
    wall.receiveShadow = true;
    this.scene.add(wall);
    const cap = new THREE.Mesh(new THREE.RingGeometry(R, R + 1.4, 160), new THREE.MeshStandardMaterial({ color: 0x232842, metalness: 0.9, roughness: 0.3 }));
    cap.rotation.x = -Math.PI / 2;
    cap.position.y = 1.3;
    this.scene.add(cap);
    const rail = new THREE.Mesh(new THREE.TorusGeometry(R, 0.07, 8, 200), glowMat(0x37e6ff, 2.4));
    rail.rotation.x = Math.PI / 2;
    rail.position.y = 1.32;
    this.scene.add(rail);
    const base = new THREE.Mesh(new THREE.TorusGeometry(R - 0.05, 0.05, 6, 200), glowMat(0xff3fb0, 1.8));
    base.rotation.x = Math.PI / 2;
    base.position.y = 0.05;
    this.scene.add(base);
  }

  private pylonMesh(rad: number, h: number, accent: number): THREE.Group {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(rad * 0.88, rad, h, 6), new THREE.MeshStandardMaterial({ color: 0x1c2134, metalness: 0.9, roughness: 0.32 }));
    body.position.y = h / 2;
    body.castShadow = body.receiveShadow = true;
    g.add(body);
    const bandGeo = new THREE.CylinderGeometry(rad * 0.95, rad * 0.95, 0.08, 6);
    for (const f of [0.3, 0.62]) {
      const b = new THREE.Mesh(bandGeo, glowMat(accent, 2.2));
      b.position.y = h * f;
      b.scale.setScalar(1 + (1 - f) * 0.1);
      g.add(b);
    }
    const top = new THREE.Mesh(new THREE.CylinderGeometry(rad * 0.5, rad * 0.88, 0.35, 6), new THREE.MeshStandardMaterial({ color: 0x2b3150, metalness: 0.9, roughness: 0.25 }));
    top.position.y = h + 0.17;
    g.add(top);
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(rad * 0.32), glowMat(accent, 3));
    gem.position.y = h + 0.75;
    g.add(gem);
    this.spin.push(gem);
    return g;
  }

  private buildPylons() {
    const halo = new THREE.MeshBasicMaterial({ map: glowTexture(), color: hdr(0x25d8ff, 0.6), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    for (const p of PYLONS) {
      const g = this.pylonMesh(p.r, 2.4, 0x2ee6ff);
      g.position.set(p.x, 0, p.z);
      this.scene.add(g);
      const h = new THREE.Mesh(new THREE.PlaneGeometry(5, 5), halo);
      h.rotation.x = -Math.PI / 2;
      h.position.set(p.x, 0.03, p.z);
      this.scene.add(h);
    }
    // rim towers with volumetric searchlight beams
    const beamMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
      uniforms: { uCol: { value: new THREE.Color(0.35, 0.6, 1.0) } },
      vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV;
        void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform vec3 uCol; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
        void main(){ float f = abs(dot(normalize(vN + vec3(1e-5)), vV)); float a = pow(max(0.0001, 1.0 - vUv.y), 2.2) * pow(max(0.0001, f), 1.5) * 0.22;
        gl_FragColor = vec4(uCol * a, a); }`,
    });
    const beamGeo = new THREE.CylinderGeometry(2.4, 0.35, 34, 20, 1, true);
    beamGeo.translate(0, 17, 0);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + Math.PI / 12;
      const h = i % 2 ? 6.5 : 4.5;
      const g = this.pylonMesh(0.85, h, i % 2 ? 0xff3fb0 : 0x2ee6ff);
      const R = ARENA_R + 3.2;
      g.position.set(Math.cos(a) * R, 0, Math.sin(a) * R);
      this.scene.add(g);
      if (i % 2) {
        const b = new THREE.Mesh(beamGeo, beamMat);
        b.position.set(g.position.x, h + 0.7, g.position.z);
        b.rotation.z = (rand() - 0.5) * 0.35;
        b.rotation.x = (rand() - 0.5) * 0.35;
        this.scene.add(b);
      }
    }
  }

  private buildSkyline() {
    const win = canvasTex(64, 256, (g) => {
      g.fillStyle = '#000';
      g.fillRect(0, 0, 64, 256);
      const cols = ['#56e8ff', '#ff4fc0', '#ffd27a', '#8d7bff'];
      for (let y = 4; y < 256; y += 8)
        for (let x = 4; x < 64; x += 8) {
          if (rand() < 0.38) {
            g.fillStyle = cols[Math.floor(rand() * 4)];
            g.globalAlpha = rr(0.25, 1);
            g.fillRect(x, y, 4, 4);
          }
        }
      g.globalAlpha = 1;
    });
    const n = 170;
    const mesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ color: 0x0a0c16, roughness: 0.7, metalness: 0.4, emissive: hdr(0xffffff, 1.6), emissiveMap: win }),
      n,
    );
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    for (let i = 0; i < n; i++) {
      const a = rand() * Math.PI * 2;
      const d = rr(36, 90);
      const h = rr(6, 18) + (d - 36) * rr(0.2, 0.6);
      const w = rr(3, 8);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -a);
      m.compose(new THREE.Vector3(Math.cos(a) * d, h / 2 - 0.5, Math.sin(a) * d), q, new THREE.Vector3(w, h, rr(3, 8)));
      mesh.setMatrixAt(i, m);
    }
    this.scene.add(mesh);
    // roof beacons
    const bGeo = new THREE.SphereGeometry(0.35, 8, 6);
    const bMat = glowMat(0xff2050, 6);
    for (let i = 0; i < 26; i++) {
      const a = rand() * Math.PI * 2;
      const d = rr(40, 80);
      const b = new THREE.Mesh(bGeo, bMat);
      b.position.set(Math.cos(a) * d, rr(16, 36), Math.sin(a) * d);
      this.scene.add(b);
    }
  }

  private buildSky() {
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(400, 32, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        vertexShader: `varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: `varying vec3 vD;
          float h(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719))) * 43758.5453); }
          void main(){ float y = vD.y;
            vec3 col = mix(vec3(0.16,0.04,0.22), vec3(0.01,0.01,0.04), smoothstep(-0.05, 0.5, y));
            col += vec3(0.5,0.1,0.4) * exp(-abs(y) * 14.0) * 0.5;
            vec3 g = floor(vD * 260.0); float st = step(0.9975, h(g)) * smoothstep(0.05, 0.4, y);
            col += vec3(0.8,0.9,1.0) * st;
            gl_FragColor = vec4(col, 1.0); }`,
      }),
    );
    this.scene.add(sky);
  }

  addRipple(x: number, z: number, strength: number) {
    const v = this.floorU.uRip.value[this.ripI];
    this.ripI = (this.ripI + 1) % 6;
    v.set(x, z, this.time, strength);
  }
  setPlayer(x: number, z: number) {
    this.floorU.uPlayer.value.set(x, z);
  }
  setFx(chroma: number, hurt: number, flash: number) {
    (this.finish.uniforms.uFx.value as THREE.Vector3).set(chroma, hurt, flash);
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
    this.camera.fov = this.aspect < 1 ? 58 : 46;
    this.camera.updateProjectionMatrix();
  }

  render(dt: number) {
    this.time += dt;
    this.floorU.uTime.value = this.time;
    for (const o of this.spin) o.rotation.y += dt * 1.5;
    this.composer.render();
  }
}
