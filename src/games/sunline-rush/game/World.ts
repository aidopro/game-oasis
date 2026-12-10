import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { radialTexture } from './CarModel';
import { CURB_W, ROAD_HALF, WALL_DIST, type Track } from './Track';

export const SUN_DIR = new THREE.Vector3(0.82, 0.13, -0.56).normalize();

export type BoostPad = { index: number; lateral: number };

function canvasTex(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void, srgb = true): THREE.CanvasTexture {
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

function noise(ctx: CanvasRenderingContext2D, w: number, h: number, rng: () => number, n: number, alpha: number, light = true): void {
  for (let i = 0; i < n; i++) {
    const v = light ? 255 : 0;
    ctx.fillStyle = `rgba(${v},${v},${v},${rng() * alpha})`;
    ctx.fillRect(rng() * w, rng() * h, 1 + rng() * 2, 1 + rng() * 2);
  }
}

export class World {
  readonly root = new THREE.Group();
  readonly pads: BoostPad[] = [];
  private padTex!: THREE.CanvasTexture;
  private seaNormal!: THREE.CanvasTexture;
  private beam!: THREE.Mesh;
  private beacons!: THREE.InstancedMesh;
  readonly skyScene = new THREE.Scene();

  constructor(private readonly track: Track, private readonly rng: () => number) {
    this.buildSky();
    this.buildGround();
    this.buildRoad();
    this.buildWalls();
    this.buildStart();
    this.buildPads();
    this.buildChevrons();
    this.buildGrandstand();
    this.buildTyreStacks();
    this.buildLamps();
    this.buildPalms();
    this.buildCity();
    this.buildMountains();
    this.buildLighthouse();
    this.buildBillboards();
  }

  update(elapsed: number): void {
    this.padTex.offset.y = -elapsed * 1.6;
    this.seaNormal.offset.set(elapsed * 0.006, elapsed * 0.01);
    this.beam.rotation.y = elapsed * 0.9;
    const m = this.beacons.material as THREE.MeshBasicMaterial;
    m.opacity = 0.35 + 0.65 * (Math.sin(elapsed * 3) > 0 ? 1 : 0.1);
    // crowd bounces (a few at a time, every frame is cheap: ~1k matrices)
    if (this.crowd) {
      const tmp = new THREE.Matrix4();
      for (let i = 0; i < this.crowdBase.length; i++) {
        const hop = Math.max(0, Math.sin(elapsed * (5 + (i % 7)) + i * 1.7)) * 0.18 * this.cheer;
        tmp.copy(this.crowdBase[i]);
        tmp.elements[13] += hop;
        this.crowd.setMatrixAt(i, tmp);
      }
      this.crowd.instanceMatrix.needsUpdate = true;
    }
  }

  /** 0 = calm, 1 = cheering (set by the game around the start/finish) */
  cheer = 0.4;
  private crowd: THREE.InstancedMesh | null = null;
  private crowdBase: THREE.Matrix4[] = [];

  // ---------- sky / env ----------
  private buildSky(): void {
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uSun: { value: SUN_DIR },
        uZenith: { value: new THREE.Color(this.track.def.theme.zenith) },
        uMid: { value: new THREE.Color(this.track.def.theme.mid) },
        uHorizon: { value: new THREE.Color(this.track.def.theme.horizon) },
        uCloud: { value: new THREE.Color(this.track.def.theme.cloud) },
      },
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }`,
      fragmentShader: `
        uniform vec3 uSun; uniform vec3 uZenith; uniform vec3 uMid; uniform vec3 uHorizon; uniform vec3 uCloud; varying vec3 vDir;
        void main(){
          vec3 d = normalize(vDir + vec3(1e-5));
          float h = d.y;
          vec3 zenith = uZenith;
          vec3 mid = uMid;
          vec3 horizon = uHorizon;
          vec3 col = mix(horizon, mid, smoothstep(0.0, 0.22, h));
          col = mix(col, zenith, smoothstep(0.18, 0.75, h));
          float sd = max(dot(d, uSun), 0.0);
          col += vec3(1.0,0.55,0.25) * (sd*sd*sd*sd*sd*sd*sd*sd) * 0.9;           // halo
          col += vec3(1.0,0.75,0.45) * smoothstep(0.9975, 0.9988, sd) * 6.0;   // HDR sun disc
          // sun stripes (retro bands) on lower half of disc
          float band = step(0.5, fract((d.y - uSun.y) * 160.0));
          col = mix(col, horizon * 1.1, (1.0 - band) * smoothstep(0.9975,0.9988,sd) * step(d.y, uSun.y));
          // stars in the upper sky
          vec3 sp = floor(d * 420.0);
          float st = fract(sin(dot(sp, vec3(12.9898,78.233,37.719))) * 43758.5453);
          col += vec3(0.9,0.85,1.0) * step(0.9975, st) * smoothstep(0.25, 0.6, h) * 1.4;
          // layered sunset clouds: long streaks lit from the sun side
          vec2 cuv = d.xz / max(h + 0.12, 0.06);
          float n = 0.0; float a = 0.55; vec2 q = cuv * vec2(0.9, 3.2);
          for (int i = 0; i < 5; i++) {
            vec2 iq = floor(q); vec2 fq = fract(q); fq = fq*fq*(3.0-2.0*fq);
            float h00 = fract(sin(dot(iq, vec2(127.1,311.7))) * 43758.5);
            float h10 = fract(sin(dot(iq+vec2(1,0), vec2(127.1,311.7))) * 43758.5);
            float h01 = fract(sin(dot(iq+vec2(0,1), vec2(127.1,311.7))) * 43758.5);
            float h11 = fract(sin(dot(iq+vec2(1,1), vec2(127.1,311.7))) * 43758.5);
            n += a * mix(mix(h00,h10,fq.x), mix(h01,h11,fq.x), fq.y);
            q *= 2.07; a *= 0.5;
          }
          float cloud = smoothstep(0.52, 0.82, n) * smoothstep(0.02, 0.1, h) * (1.0 - smoothstep(0.35, 0.6, h));
          vec3 cloudCol = mix(mid * 0.6, uCloud, 0.35 + 0.65 * pow(sd, 3.0)) * 1.1;
          col = mix(col, cloudCol, cloud * 0.8);
          col = mix(col, mid * 0.45, smoothstep(0.0, -0.25, h));
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(4000, 48, 24), mat);
    sky.frustumCulled = false;
    sky.renderOrder = -10;
    this.root.add(sky);
    this.skyScene.add(sky.clone());
  }

  private buildGround(): void {
    const groundTex = canvasTex(512, 512, (ctx) => {
      ctx.fillStyle = '#2a2a2c';
      ctx.fillRect(0, 0, 512, 512);
      noise(ctx, 512, 512, this.rng, 9000, 0.08);
      noise(ctx, 512, 512, this.rng, 6000, 0.25, false);
    });
    groundTex.repeat.set(120, 60);
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(4000, 2000),
      new THREE.MeshStandardMaterial({ color: '#4a3e44', map: groundTex, roughness: 0.95 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(0, -0.06, 955);
    ground.receiveShadow = true;
    this.root.add(ground);

    const sand = new THREE.Mesh(
      new THREE.PlaneGeometry(4000, 40),
      new THREE.MeshStandardMaterial({ color: '#a8775c', roughness: 1 }),
    );
    sand.rotation.x = -Math.PI / 2;
    sand.position.set(0, -0.2, -60);
    this.root.add(sand);

    this.seaNormal = canvasTex(256, 256, (ctx) => {
      ctx.fillStyle = 'rgb(128,128,255)';
      ctx.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 1400; i++) {
        const x = this.rng() * 256;
        const y = this.rng() * 256;
        const r = 4 + this.rng() * 14;
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        const dx = 128 + (this.rng() - 0.5) * 90;
        const dy = 128 + (this.rng() - 0.5) * 90;
        g.addColorStop(0, `rgba(${dx|0},${dy|0},255,0.5)`);
        g.addColorStop(1, 'rgba(128,128,255,0)');
        ctx.fillStyle = g;
        ctx.fillRect(x - r, y - r, r * 2, r * 2);
      }
    }, false);
    this.seaNormal.repeat.set(60, 30);
    const sea = new THREE.Mesh(
      new THREE.PlaneGeometry(6000, 3000),
      new THREE.MeshStandardMaterial({
        color: '#1a1f3a', metalness: 0.9, roughness: 0.12, normalMap: this.seaNormal,
        normalScale: new THREE.Vector2(0.6, 0.6), envMapIntensity: 1.4,
      }),
    );
    sea.rotation.x = -Math.PI / 2;
    sea.position.set(0, -0.6, -1570);
    this.root.add(sea);
  }

  // ---------- road ----------
  private buildRoad(): void {
    const t = this.track;
    const asphalt = canvasTex(256, 512, (ctx) => {
      ctx.fillStyle = '#2b2b31';
      ctx.fillRect(0, 0, 256, 512);
      noise(ctx, 256, 512, this.rng, 14000, 0.12);
      noise(ctx, 256, 512, this.rng, 8000, 0.25, false);
      // tyre-worn racing groove
      const g = ctx.createLinearGradient(0, 0, 256, 0);
      g.addColorStop(0.2, 'rgba(0,0,0,0)');
      g.addColorStop(0.38, 'rgba(0,0,0,0.18)');
      g.addColorStop(0.5, 'rgba(0,0,0,0.05)');
      g.addColorStop(0.62, 'rgba(0,0,0,0.18)');
      g.addColorStop(0.8, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 256, 512);
      ctx.fillStyle = '#e9e6dc';
      ctx.fillRect(8, 0, 6, 512);
      ctx.fillRect(242, 0, 6, 512);
      ctx.fillStyle = 'rgba(240,236,220,0.85)';
      ctx.fillRect(125, 0, 6, 220);
      // patch seams
      ctx.strokeStyle = 'rgba(10,10,12,0.5)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(30, 380);
      ctx.lineTo(110, 390);
      ctx.lineTo(118, 470);
      ctx.stroke();
    });
    const road = new THREE.Mesh(
      t.ribbon(-ROAD_HALF, ROAD_HALF, 0.02, 0.02, 24),
      new THREE.MeshStandardMaterial({ map: asphalt, roughness: 0.42, metalness: 0.2, envMapIntensity: 1.35 }),
    );
    road.receiveShadow = true;
    this.root.add(road);

    const curbTex = canvasTex(64, 128, (ctx) => {
      ctx.fillStyle = '#d9263a';
      ctx.fillRect(0, 0, 64, 64);
      ctx.fillStyle = '#f3f0e8';
      ctx.fillRect(0, 64, 64, 64);
    });
    const curbMat = new THREE.MeshStandardMaterial({ map: curbTex, roughness: 0.5 });
    const curvy = (i: number) => {
      for (let k = -14; k <= 14; k += 7) if (Math.abs(t.curv[t.wrap(i + k)]) > 0.007) return true;
      return false;
    };
    for (const s of [-1, 1]) {
      const a = s * ROAD_HALF;
      const b = s * (ROAD_HALF + CURB_W);
      const curb = new THREE.Mesh(t.ribbon(Math.min(a, b), Math.max(a, b), 0.07, 0.07, 3.2, curvy), curbMat);
      curb.receiveShadow = true;
      this.root.add(curb);
    }

    const runoffTex = canvasTex(128, 128, (ctx) => {
      ctx.fillStyle = '#3d3538';
      ctx.fillRect(0, 0, 128, 128);
      noise(ctx, 128, 128, this.rng, 3000, 0.3);
      noise(ctx, 128, 128, this.rng, 3000, 0.4, false);
    });
    const runoffMat = new THREE.MeshStandardMaterial({ map: runoffTex, roughness: 1 });
    for (const s of [-1, 1]) {
      const a = s * ROAD_HALF;
      const b = s * (WALL_DIST + 0.4);
      const runoff = new THREE.Mesh(t.ribbon(Math.min(a, b), Math.max(a, b), 0.0, 0.0, 6), runoffMat);
      runoff.receiveShadow = true;
      this.root.add(runoff);
    }
  }

  private buildWalls(): void {
    const t = this.track;
    const wallTex = canvasTex(256, 64, (ctx) => {
      ctx.fillStyle = '#d8d6d0';
      ctx.fillRect(0, 0, 256, 64);
      ctx.fillStyle = '#20222a';
      for (let i = -64; i < 256; i += 40) {
        ctx.beginPath();
        ctx.moveTo(i, 64);
        ctx.lineTo(i + 20, 64);
        ctx.lineTo(i + 44, 0);
        ctx.lineTo(i + 24, 0);
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.fillRect(0, 54, 256, 10);
    });
    // ribbon uv.x runs along height for walls, uv.y along length: rotate texture
    wallTex.rotation = Math.PI / 2;
    const wallMat = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.6, side: THREE.DoubleSide });
    const colors = ['#25e0ff', '#ff3fa4'];
    [-1, 1].forEach((s, k) => {
      const d = s * WALL_DIST;
      const wall = new THREE.Mesh(t.ribbon(d, d, -1.4, 1.05, 10), wallMat);
      wall.castShadow = true;
      wall.receiveShadow = true;
      this.root.add(wall);
      const trim = new THREE.Mesh(
        t.ribbon(d, d, 1.05, 1.22, 10),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(colors[k]).multiplyScalar(2.6), side: THREE.DoubleSide }),
      );
      this.root.add(trim);
    });

    // bridge pillars where the road is elevated
    const pillarGeo = new THREE.BoxGeometry(2.2, 1, 2.2);
    pillarGeo.translate(0, 0.5, 0);
    const list: THREE.Matrix4[] = [];
    const m = new THREE.Matrix4();
    for (let i = 0; i < t.samples; i += 18) {
      const p = t.pos[i];
      if (p.y < 1.2) continue;
      for (const s of [-1, 1]) {
        const x = p.x + t.right[i].x * s * (WALL_DIST - 1);
        const z = p.z + t.right[i].z * s * (WALL_DIST - 1);
        list.push(m.clone().compose(new THREE.Vector3(x, -0.1, z), new THREE.Quaternion(), new THREE.Vector3(1, p.y - 1.3, 1)));
      }
    }
    const pillars = new THREE.InstancedMesh(pillarGeo, new THREE.MeshStandardMaterial({ color: '#5a5560', roughness: 0.8 }), list.length);
    list.forEach((mm, i) => pillars.setMatrixAt(i, mm));
    pillars.castShadow = true;
    this.root.add(pillars);
  }

  private buildStart(): void {
    const t = this.track;
    const i0 = 0;
    const p = t.pos[i0];
    const yaw = Math.atan2(t.tan[i0].x, t.tan[i0].z);
    const g = new THREE.Group();
    g.position.copy(p);
    g.rotation.y = yaw;
    const checker = canvasTex(256, 32, (ctx) => {
      for (let x = 0; x < 32; x++) for (let y = 0; y < 4; y++) {
        ctx.fillStyle = (x + y) % 2 ? '#111' : '#f4f4f4';
        ctx.fillRect(x * 8, y * 8, 8, 8);
      }
    });
    checker.wrapS = checker.wrapT = THREE.ClampToEdgeWrapping;
    const line = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_HALF * 2, 2), new THREE.MeshStandardMaterial({ map: checker, roughness: 0.6 }));
    line.rotation.x = -Math.PI / 2;
    line.position.y = 0.05;
    g.add(line);

    const steel = new THREE.MeshStandardMaterial({ color: '#2d2f38', metalness: 0.8, roughness: 0.35 });
    for (const s of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(1.2, 9, 1.2), steel);
      post.position.set(s * (WALL_DIST + 0.8), 4.5, 0);
      post.castShadow = true;
      g.add(post);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(WALL_DIST * 2 + 3, 2.4, 1.4), steel);
    beam.position.set(0, 9, 0);
    beam.castShadow = true;
    g.add(beam);
    const signTex = canvasTex(1024, 128, (ctx) => {
      const grad = ctx.createLinearGradient(0, 0, 1024, 0);
      grad.addColorStop(0, '#ff3fa4');
      grad.addColorStop(1, '#25e0ff');
      ctx.fillStyle = '#07060d';
      ctx.fillRect(0, 0, 1024, 128);
      ctx.fillStyle = grad;
      ctx.font = 'italic 900 88px Arial Black, Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('SUNLINE  RUSH', 512, 68);
    });
    signTex.wrapS = signTex.wrapT = THREE.ClampToEdgeWrapping;
    for (const z of [-0.72, 0.72]) {
      const sign = new THREE.Mesh(
        new THREE.PlaneGeometry(WALL_DIST * 2, 2),
        new THREE.MeshStandardMaterial({ map: signTex, emissiveMap: signTex, emissive: '#ffffff', emissiveIntensity: 2.2 }),
      );
      sign.position.set(0, 9, z);
      if (z > 0) sign.rotation.y = Math.PI;
      // face oncoming cars: plane faces +z by default; cars approach from -z
      sign.rotation.y = z < 0 ? Math.PI : 0;
      g.add(sign);
    }
    this.root.add(g);
  }

  private buildPads(): void {
    const t = this.track;
    const step = t.length / t.samples;
    const at = (metres: number) => t.wrap(Math.round(metres / step));
    this.pads.push(
      { index: at(180), lateral: -3 },
      { index: at(330), lateral: 3 },
      { index: t.nearestIndex(new THREE.Vector3(375, 0, 150)), lateral: 0 },
      { index: t.nearestIndex(new THREE.Vector3(-60, 6, 330)), lateral: -2.5 },
      { index: t.nearestIndex(new THREE.Vector3(-330, 0, -2)), lateral: 2.5 },
    );
    this.padTex = canvasTex(128, 256, (ctx) => {
      ctx.fillStyle = 'rgba(0,0,0,0)';
      ctx.clearRect(0, 0, 128, 256);
      for (let y = 0; y < 256; y += 64) {
        ctx.fillStyle = 'rgba(255,255,255,0.95)';
        ctx.beginPath();
        ctx.moveTo(16, y + 52);
        ctx.lineTo(64, y + 14);
        ctx.lineTo(112, y + 52);
        ctx.lineTo(112, y + 36);
        ctx.lineTo(64, y + 0);
        ctx.lineTo(16, y + 36);
        ctx.fill();
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.8)';
      ctx.lineWidth = 6;
      ctx.strokeRect(3, 0, 122, 256);
    });
    this.padTex.repeat.set(1, 1.5);
    const mat = new THREE.MeshBasicMaterial({
      map: this.padTex, color: new THREE.Color('#ffb02e').multiplyScalar(2.4), transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const geo = new THREE.PlaneGeometry(4.2, 7);
    for (const pad of this.pads) {
      const k = pad.index;
      const mesh = new THREE.Mesh(geo, mat);
      t.pointAt(k, pad.lateral, mesh.position);
      mesh.position.y += 0.08;
      mesh.rotation.order = 'YXZ';
      mesh.rotation.set(-Math.PI / 2, Math.atan2(t.tan[k].x, t.tan[k].z) + Math.PI, 0);
      this.root.add(mesh);
    }
  }

  private buildChevrons(): void {
    const t = this.track;
    const tex = canvasTex(256, 128, (ctx) => {
      ctx.fillStyle = '#121018';
      ctx.fillRect(0, 0, 256, 128);
      ctx.fillStyle = '#ffd23a';
      for (const x of [30, 110, 190]) {
        ctx.beginPath();
        ctx.moveTo(x, 14);
        ctx.lineTo(x + 34, 64);
        ctx.lineTo(x, 114);
        ctx.lineTo(x + 22, 114);
        ctx.lineTo(x + 56, 64);
        ctx.lineTo(x + 22, 14);
        ctx.fill();
      }
    });
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    const mats: THREE.Matrix4[] = [];
    for (let i = 0; i < t.samples; i += 10) {
      const k = t.curv[i];
      if (Math.abs(k) < 0.016) continue;
      // outside of the turn: right turn (k>0) -> outside is left (negative lateral)
      const side = k > 0 ? -1 : 1;
      const p = t.pointAt(i, side * (WALL_DIST - 0.3), new THREE.Vector3());
      p.y += 1.9;
      const yaw = Math.atan2(t.tan[i].x, t.tan[i].z) + Math.PI; // face oncoming
      const flip = k > 0 ? 1 : -1; // arrows point toward the turn
      mats.push(new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0)), new THREE.Vector3(flip, 1, 1)));
    }
    const mesh = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(3.2, 1.6),
      new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: '#ffffff', emissiveIntensity: 1.7, side: THREE.DoubleSide }),
      mats.length,
    );
    mats.forEach((mm, i) => mesh.setMatrixAt(i, mm));
    this.root.add(mesh);
  }

  /** stands along the start straight, with an instanced crowd and a canopy */
  private buildGrandstand(): void {
    const t = this.track;
    const rng = this.rng;
    const concrete = new THREE.MeshStandardMaterial({ color: '#3a3542', roughness: 0.85 });
    const canopyMat = new THREE.MeshStandardMaterial({ color: '#f6f1ea', roughness: 0.5, emissive: '#ff3fa4', emissiveIntensity: 0.12 });
    const stepGeo = new THREE.BoxGeometry(1.4, 0.6, 9.6);
    const steps: THREE.Matrix4[] = [];
    const crowd: THREE.Matrix4[] = [];
    const colors: THREE.Color[] = [];
    const palette = ['#ff3fa4', '#25e0ff', '#ffd23a', '#7dff6a', '#f6f1ea', '#ff7a2e', '#7a22d6'];
    const q = new THREE.Quaternion();
    const v = new THREE.Vector3();
    const canopies: THREE.Matrix4[] = [];
    for (let i = 20; i < 150; i += 8) {
      const yaw = Math.atan2(t.tan[i].x, t.tan[i].z);
      q.setFromEuler(new THREE.Euler(0, yaw, 0));
      for (let r = 0; r < 6; r++) {
        const lat = -(WALL_DIST + 3 + r * 1.4);
        t.pointAt(i, lat, v);
        v.y += 0.3 + r * 0.6;
        steps.push(new THREE.Matrix4().compose(v.clone(), q, new THREE.Vector3(1, 1 + r * 0.0, 1)));
        for (let k = -4; k <= 4; k++) {
          if (rng() < 0.18) continue;
          const pv = t.pointAt(i, lat, new THREE.Vector3());
          pv.addScaledVector(t.tan[i], k * 1.05 + (rng() - 0.5) * 0.3);
          pv.y += 0.3 + r * 0.6 + 0.62;
          const s = 0.85 + rng() * 0.3;
          crowd.push(new THREE.Matrix4().compose(pv, q, new THREE.Vector3(s, s, s)));
          colors.push(new THREE.Color(palette[(rng() * palette.length) | 0]));
        }
      }
      t.pointAt(i, -(WALL_DIST + 6.5), v);
      v.y += 6.2;
      canopies.push(new THREE.Matrix4().compose(v.clone(), new THREE.Quaternion().setFromEuler(new THREE.Euler(0.12, yaw, 0, 'YXZ')), new THREE.Vector3(1, 1, 1)));
    }
    const stepMesh = new THREE.InstancedMesh(stepGeo, concrete, steps.length);
    steps.forEach((m, i) => stepMesh.setMatrixAt(i, m));
    stepMesh.receiveShadow = true;
    // person = body + head merged into one geometry
    const body = new THREE.CylinderGeometry(0.2, 0.24, 0.65, 6).translate(0, 0, 0);
    const head = new THREE.SphereGeometry(0.15, 6, 5).translate(0, 0.48, 0);
    const personGeo = mergeGeometries([body.toNonIndexed(), head.toNonIndexed()]) as THREE.BufferGeometry;
    const crowdMesh = new THREE.InstancedMesh(personGeo, new THREE.MeshStandardMaterial({ roughness: 0.8 }), crowd.length);
    crowd.forEach((m, i) => {
      crowdMesh.setMatrixAt(i, m);
      crowdMesh.setColorAt(i, colors[i]);
    });
    this.crowd = crowdMesh;
    this.crowdBase = crowd;
    const canopy = new THREE.InstancedMesh(new THREE.BoxGeometry(9.5, 0.18, 10.2), canopyMat, canopies.length);
    canopies.forEach((m, i) => canopy.setMatrixAt(i, m));
    canopy.castShadow = true;
    this.root.add(stepMesh, crowdMesh, canopy);
  }

  /** red/white tyre walls on the outside of tight corners */
  private buildTyreStacks(): void {
    const t = this.track;
    const mats: THREE.Matrix4[] = [];
    const cols: THREE.Color[] = [];
    const red = new THREE.Color('#d8252f');
    const white = new THREE.Color('#e8e6e2');
    const v = new THREE.Vector3();
    const q = new THREE.Quaternion();
    for (let i = 0; i < t.samples; i += 2) {
      const k = t.curv[i];
      if (Math.abs(k) < 0.02) continue;
      const side = k > 0 ? -1 : 1;
      t.pointAt(i, side * (WALL_DIST - 0.55), v);
      for (let h = 0; h < 3; h++) {
        q.setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0));
        mats.push(new THREE.Matrix4().compose(new THREE.Vector3(v.x, v.y + 0.14 + h * 0.27, v.z), q, new THREE.Vector3(1, 1, 1)));
        cols.push(((i >> 1) + h) % 2 ? red : white);
      }
    }
    const mesh = new THREE.InstancedMesh(new THREE.TorusGeometry(0.32, 0.14, 6, 12), new THREE.MeshStandardMaterial({ roughness: 0.75 }), mats.length);
    mats.forEach((m, i) => {
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, cols[i]);
    });
    this.root.add(mesh);
  }

  private buildLamps(): void {
    const t = this.track;
    const pole = new THREE.CylinderGeometry(0.14, 0.2, 9, 8);
    pole.translate(0, 4.5, 0);
    const arm = new THREE.BoxGeometry(0.14, 0.14, 3.2);
    arm.translate(0, 8.9, 1.5);
    const poleGeo = mergeGeometries([pole.toNonIndexed(), arm.toNonIndexed()])!;
    const headGeo = new THREE.BoxGeometry(0.5, 0.16, 1.1);
    headGeo.translate(0, 8.78, 2.8);
    const poleMats: THREE.Matrix4[] = [];
    const pools: THREE.Matrix4[] = [];
    const step = t.length / t.samples;
    const every = Math.round(48 / step);
    let n = 0;
    for (let i = 0; i < t.samples; i += every) {
      const side = n++ % 2 ? 1 : -1;
      const p = t.pointAt(i, side * (WALL_DIST + 1.2), new THREE.Vector3());
      // arm points toward the road: local +z -> -side*right
      const r = t.right[i];
      const yaw = Math.atan2(-side * r.x, -side * r.z);
      poleMats.push(new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0)), new THREE.Vector3(1, 1, 1)));
      const q = t.pointAt(i, side * (WALL_DIST - 2.6), new THREE.Vector3());
      q.y += 0.06;
      pools.push(new THREE.Matrix4().compose(q, new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0)), new THREE.Vector3(1, 1, 1)));
    }
    const poles = new THREE.InstancedMesh(poleGeo, new THREE.MeshStandardMaterial({ color: '#2a2b33', metalness: 0.7, roughness: 0.4 }), poleMats.length);
    const heads = new THREE.InstancedMesh(headGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd9a0').multiplyScalar(3.5) }), poleMats.length);
    poleMats.forEach((mm, i) => {
      poles.setMatrixAt(i, mm);
      heads.setMatrixAt(i, mm);
    });
    poles.castShadow = true;
    const poolMesh = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(12, 12),
      new THREE.MeshBasicMaterial({ map: radialTexture(), color: '#ffb46a', transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false }),
      pools.length,
    );
    pools.forEach((mm, i) => poolMesh.setMatrixAt(i, mm));
    this.root.add(poles, heads, poolMesh);
  }

  private buildPalms(): void {
    const t = this.track;
    const trunkCurve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.3, 5, 0), new THREE.Vector3(1.6, 9.5, 0));
    const trunk = new THREE.TubeGeometry(trunkCurve, 10, 0.28, 7, false);
    const parts: THREE.BufferGeometry[] = [];
    const color = (g: THREE.BufferGeometry, c: string) => {
      const col = new THREE.Color(c);
      const n = g.attributes.position.count;
      const arr = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        const v = 0.75 + 0.25 * Math.sin(i * 1.7);
        arr.set([col.r * v, col.g * v, col.b * v], i * 3);
      }
      g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
      return g;
    };
    parts.push(color(trunk.toNonIndexed(), '#6b4a36'));
    for (let k = 0; k < 8; k++) {
      // drooping frond: a bent, tapered strip
      const shape = new THREE.Shape();
      shape.moveTo(0, -0.05);
      shape.quadraticCurveTo(2.2, 0.55, 4.4, 0);
      shape.quadraticCurveTo(2.2, -0.55, 0, 0.05);
      const g = new THREE.ShapeGeometry(shape, 6);
      const pos = g.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        pos.setXYZ(i, x, -0.09 * x * x, pos.getY(i));
      }
      g.rotateY((k / 8) * Math.PI * 2 + 0.3);
      g.translate(1.6, 9.5, 0);
      g.deleteAttribute('uv');
      parts.push(color(g.toNonIndexed(), k % 2 ? '#1f6b4a' : '#2c8255'));
    }
    for (const p of parts) if (p.attributes.uv) p.deleteAttribute('uv');
    const palmGeo = mergeGeometries(parts)!;
    palmGeo.computeVertexNormals();
    const mats: THREE.Matrix4[] = [];
    for (let i = 0; i < t.samples; i += 7) {
      if (this.rng() < 0.45) continue;
      const side = this.rng() < 0.5 ? -1 : 1;
      const p = t.pointAt(i, side * (WALL_DIST + 4 + this.rng() * 10), new THREE.Vector3());
      p.y = 0;
      if (t.distanceToCentre(p.x, p.z) < WALL_DIST + 2.5) continue;
      const s = 0.8 + this.rng() * 0.5;
      mats.push(new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromEuler(new THREE.Euler(0, this.rng() * 6.28, 0)), new THREE.Vector3(s, s, s)));
    }
    const palms = new THREE.InstancedMesh(palmGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide }), mats.length);
    mats.forEach((mm, i) => palms.setMatrixAt(i, mm));
    palms.castShadow = true;
    this.root.add(palms);
  }

  private buildCity(): void {
    const t = this.track;
    const winTex = canvasTex(256, 256, (ctx) => {
      ctx.fillStyle = '#14121c';
      ctx.fillRect(0, 0, 256, 256);
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 8; x++) {
          const r = this.rng();
          ctx.fillStyle = r < 0.42 ? (this.rng() < 0.7 ? '#ffcf8a' : '#9fe6ff') : r < 0.5 ? '#3a3150' : '#1d1a28';
          ctx.fillRect(x * 32 + 6, y * 16 + 4, 20, 9);
        }
      }
    });
    const emiss = winTex.clone();
    const variants: Array<[number, number, number]> = [[22, 22, 38], [26, 18, 70], [16, 16, 110], [34, 28, 22], [18, 24, 55]];
    const groups: THREE.Matrix4[][] = variants.map(() => []);
    const beacon: THREE.Matrix4[] = [];
    for (let gx = -560; gx <= 560; gx += 46) {
      for (let gz = 20; gz <= 760; gz += 46) {
        const x = gx + (this.rng() - 0.5) * 18;
        const z = gz + (this.rng() - 0.5) * 18;
        const d = t.distanceToCentre(x, z);
        if (d < 34) continue;
        if (this.rng() < 0.18) continue;
        // taller toward the city core
        const core = Math.hypot(x - 20, z - 200);
        let v = this.rng() < 0.3 ? 3 : this.rng() < 0.5 ? 0 : 4;
        if (core < 160 && this.rng() < 0.6) v = this.rng() < 0.5 ? 2 : 1;
        if (d < 60) v = 3;
        const s = 0.85 + this.rng() * 0.3;
        const m = new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.round(this.rng() * 4) * (Math.PI / 2) + 0.05, 0)), new THREE.Vector3(s, s, s));
        groups[v].push(m);
        if (variants[v][2] > 60) beacon.push(new THREE.Matrix4().compose(new THREE.Vector3(x, variants[v][2] * s + 1.5, z), new THREE.Quaternion(), new THREE.Vector3(1, 1, 1)));
      }
    }
    const mat = new THREE.MeshStandardMaterial({ map: winTex, emissiveMap: emiss, emissive: '#ffffff', emissiveIntensity: 0.85, roughness: 0.55, metalness: 0.35 });
    variants.forEach(([w, d, h], k) => {
      const g = new THREE.BoxGeometry(w, h, d);
      g.translate(0, h / 2, 0);
      // scale uvs so windows keep real size (~4 m per window column, 3.5 m per floor)
      const uv = g.attributes.uv;
      const nrm = g.attributes.normal;
      for (let i = 0; i < uv.count; i++) {
        const ny = Math.abs(nrm.getY(i));
        const across = Math.abs(nrm.getX(i)) > 0.5 ? d : w;
        if (ny > 0.5) uv.setXY(i, 0.02, 0.02);
        else uv.setXY(i, (uv.getX(i) * across) / 32, (uv.getY(i) * h) / 56);
      }
      const im = new THREE.InstancedMesh(g, mat, groups[k].length);
      groups[k].forEach((mm, i) => im.setMatrixAt(i, mm));
      im.castShadow = true;
      im.receiveShadow = true;
      this.root.add(im);
    });
    this.beacons = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.9, 8, 6),
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff2040').multiplyScalar(4), transparent: true }),
      beacon.length,
    );
    beacon.forEach((mm, i) => this.beacons.setMatrixAt(i, mm));
    this.root.add(this.beacons);
  }

  private buildMountains(): void {
    const geo = new THREE.ConeGeometry(1, 1, 7, 1);
    geo.translate(0, 0.5, 0);
    const mats: THREE.Matrix4[] = [];
    for (let i = 0; i < 70; i++) {
      const a = (i / 70) * Math.PI * 2;
      // keep the sea side (negative z) open
      if (Math.sin(a) < -0.25) continue;
      const r = 1500 + this.rng() * 500;
      const h = 120 + this.rng() * 260;
      const w = 220 + this.rng() * 260;
      mats.push(new THREE.Matrix4().compose(new THREE.Vector3(Math.cos(a) * r, -5, Math.sin(a) * r + 300), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, this.rng() * 6, 0)), new THREE.Vector3(w, h, w)));
    }
    const im = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: '#3a2450', fog: false }), mats.length);
    mats.forEach((mm, i) => im.setMatrixAt(i, mm));
    this.root.add(im);
  }

  private buildLighthouse(): void {
    const g = new THREE.Group();
    g.position.set(-440, 0, 30);
    const pts: THREE.Vector2[] = [];
    for (let i = 0; i <= 12; i++) pts.push(new THREE.Vector2(3.4 - i * 0.14, i * 2.6));
    const stripes = canvasTex(32, 256, (ctx) => {
      for (let i = 0; i < 8; i++) {
        ctx.fillStyle = i % 2 ? '#e8e2da' : '#c8283a';
        ctx.fillRect(0, i * 32, 32, 32);
      }
    });
    const tower = new THREE.Mesh(new THREE.LatheGeometry(pts, 24), new THREE.MeshStandardMaterial({ map: stripes, roughness: 0.6 }));
    tower.castShadow = true;
    g.add(tower);
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.7, 2.4, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff2c4').multiplyScalar(4) }));
    lamp.position.y = 32.5;
    g.add(lamp);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(2.4, 2.4, 16), new THREE.MeshStandardMaterial({ color: '#202028', metalness: 0.6 }));
    cap.position.y = 34.9;
    g.add(cap);
    const beamGeo = new THREE.ConeGeometry(9, 140, 24, 1, true);
    beamGeo.rotateZ(Math.PI / 2);
    beamGeo.translate(70, 0, 0);
    this.beam = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({
      color: '#ffe8b0', transparent: true, opacity: 0.09, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }));
    this.beam.position.y = 32.5;
    g.add(this.beam);
    this.root.add(g);
  }

  private buildBillboards(): void {
    const ads: Array<[string, string, string, THREE.Vector3]> = [
      ['VOLT CELL', 'ENERGY FOR THE NIGHT', '#25e0ff', new THREE.Vector3(120, 0, 40)],
      ['MIRA TYRES', 'GRIP THE HORIZON', '#ff3fa4', new THREE.Vector3(410, 0, 200)],
      ['KITE AIR', 'FLY THE COAST', '#ffb02e', new THREE.Vector3(-260, 0, 330)],
    ];
    for (const [title, sub, col, p] of ads) {
      const tex = canvasTex(512, 256, (ctx) => {
        const grad = ctx.createLinearGradient(0, 0, 512, 256);
        grad.addColorStop(0, '#0b0a14');
        grad.addColorStop(1, '#241638');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, 512, 256);
        ctx.strokeStyle = col;
        ctx.lineWidth = 10;
        ctx.strokeRect(10, 10, 492, 236);
        ctx.fillStyle = col;
        ctx.font = 'italic 900 84px Arial Black, Arial';
        ctx.textAlign = 'center';
        ctx.fillText(title, 256, 132);
        ctx.fillStyle = '#f2eee8';
        ctx.font = 'bold 30px Arial';
        ctx.fillText(sub, 256, 192);
      });
      tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
      const g = new THREE.Group();
      g.position.copy(p);
      const i = this.track.nearestIndex(p);
      const tp = this.track.pos[i];
      g.lookAt(tp.x, 0, tp.z);
      const board = new THREE.Mesh(new THREE.PlaneGeometry(24, 12), new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: '#ffffff', emissiveIntensity: 1.6 }));
      board.position.y = 14;
      const legs = new THREE.Mesh(new THREE.BoxGeometry(1, 9, 1), new THREE.MeshStandardMaterial({ color: '#2a2b33', metalness: 0.6 }));
      legs.position.y = 4.5;
      g.add(board, legs);
      this.root.add(g);
    }
  }
}
