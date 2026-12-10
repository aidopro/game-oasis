import * as THREE from 'three';

/** Desert world: heat-haze sky + sun, shader-displaced endless dunes, scrolling paved road, recycled ruins & palms, wind dust. */

export const LANE = 2.4;
const ROAD_HALF = 4.3;

export function canvasTex(size: number, draw: (g: CanvasRenderingContext2D, s: number) => void, srgb = true, w = size) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = size;
  draw(c.getContext('2d')!, size);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
export const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 1.7) * 43758.5453;
  return s - Math.floor(s);
};
export const glowTex = canvasTex(128, (g, s) => {
  const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.3, 'rgba(255,255,255,0.45)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, s, s);
});

const NOISE_GLSL = `
  float dh(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
  float dn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
    return mix(mix(dh(i),dh(i+vec2(1,0)),f.x), mix(dh(i+vec2(0,1)),dh(i+vec2(1,1)),f.x), f.y); }
  float fbm(vec2 p){ float a=0.5, s=0.; for(int i=0;i<4;i++){ s+=a*dn(p); p*=2.03; a*=0.5; } return s; }
  float terrain(vec2 p){
    float ax = abs(p.x);
    float side = smoothstep(${(ROAD_HALF + 0.6).toFixed(1)}, 18.0, ax);
    float n = fbm(vec2(p.x*0.045 + 3.0, p.y*0.03));
    float crest = 1.0 - abs(sin(p.x*0.11 + p.y*0.018 + n*3.0));
    float h = side * (1.2 + n*7.0 + crest*crest*3.0*smoothstep(10.0, 30.0, ax));
    h += sin(p.x*1.7 + p.y*0.45 + n*5.0)*0.05*smoothstep(${ROAD_HALF.toFixed(1)}, 7.0, ax);
    return h - 0.08;
  }`;

export type World = { update(dt: number, dist: number, t: number, speed: number): void; sunDir: THREE.Vector3 };

export function buildWorld(scene: THREE.Scene, renderer: THREE.WebGLRenderer): World {
  const fogCol = new THREE.Color(0xe7b98c);
  scene.fog = new THREE.Fog(fogCol, 70, 230);
  const sunDir = new THREE.Vector3(0.42, 0.2, -1).normalize();

  // ---- sky
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: { uSun: { value: sunDir }, uT: { value: 0 } },
    vertexShader: `varying vec3 vD; void main(){ vD = normalize(position); vec4 p = projectionMatrix*modelViewMatrix*vec4(position,1.); gl_Position = p.xyww; }`,
    fragmentShader: `uniform vec3 uSun; uniform float uT; varying vec3 vD;
      void main(){
        float y = vD.y;
        vec3 zen = vec3(0.08,0.26,0.62), mid = vec3(0.38,0.56,0.80), hor = vec3(0.98,0.74,0.52);
        vec3 c = mix(hor, mid, smoothstep(-0.02, 0.18, y));
        c = mix(c, zen, smoothstep(0.18, 0.75, y));
        float d = max(0.0, dot(vD, uSun));
        c += vec3(1.0,0.55,0.25) * pow(max(0.0001,d), 14.0) * 0.35;
        c += vec3(1.0,0.85,0.6) * pow(max(0.0001,d), 160.0) * 0.9;
        float disc = smoothstep(0.9993, 0.9996, d);
        c = mix(c, vec3(6.0,4.6,3.0), disc);
        // heat band near the horizon
        c = mix(c, vec3(0.98,0.80,0.62), exp(-abs(y)*30.0)*0.45);
        if (y < 0.0) c = mix(c, vec3(0.94,0.74,0.52), smoothstep(0.0,-0.08,y));
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(400, 40, 20), skyMat);
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  scene.add(sky);

  // distant mesa / oasis silhouette band
  const bandTex = canvasTex(
    256,
    (g, s) => {
      const w = s * 8;
      g.clearRect(0, 0, w, s);
      const layer = (col: string, base: number, amp: number, seed: number, mesa: boolean) => {
        g.fillStyle = col;
        g.beginPath();
        g.moveTo(0, s);
        for (let x = 0; x <= w; x += 8) {
          const u = x / w;
          let h = Math.sin(u * 40 + seed) * 0.3 + Math.sin(u * 97 + seed * 2) * 0.15 + Math.sin(u * 13 + seed) * 0.5;
          if (mesa) h = Math.round(h * 2.2) / 2.2;
          g.lineTo(x, s - base - (h * 0.5 + 0.5) * amp);
        }
        g.lineTo(w, s);
        g.fill();
      };
      layer('rgba(200,150,140,0.55)', 30, 70, 1, true);
      layer('rgba(170,115,100,0.8)', 18, 40, 4, false);
      // the oasis: palms straight ahead (u=0.75 faces -z)
      g.fillStyle = 'rgba(70,90,70,0.9)';
      for (let i = 0; i < 9; i++) {
        const cx = w * 0.75 + (i - 4) * 22 + hash(i) * 10;
        const top = s - 40 - hash(i * 3) * 40;
        g.fillRect(cx - 1.5, top, 3, s - top);
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2;
          g.beginPath();
          g.ellipse(cx + Math.cos(a) * 9, top + Math.sin(a) * 3 + 2, 11, 2.5, a * 0.5, 0, Math.PI * 2);
          g.fill();
        }
      }
      g.fillStyle = 'rgba(150,220,255,0.9)';
      g.fillRect(w * 0.75 - 110, s - 22, 220, 4);
    },
    true,
    2048,
  );
  bandTex.wrapS = THREE.RepeatWrapping;
  const band = new THREE.Mesh(
    new THREE.CylinderGeometry(330, 330, 60, 64, 1, true),
    new THREE.MeshBasicMaterial({ map: bandTex, transparent: true, side: THREE.BackSide, fog: false, depthWrite: false, color: 0xfff0e0 }),
  );
  band.position.y = 24;
  band.renderOrder = -9;
  scene.add(band);

  // ---- lights
  scene.add(new THREE.HemisphereLight(0xa8c8ff, 0xa06a3a, 0.65));
  const sun = new THREE.DirectionalLight(0xffdcaa, 2.7);
  sun.position.set(-14, 26, 16);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 18, bottom: -30, near: 1, far: 80 });
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.03;
  sun.target.position.set(0, 0, -6);
  scene.add(sun, sun.target);
  const rimL = new THREE.DirectionalLight(0xff9a50, 1.4);
  rimL.position.set(6, 5, -30);
  scene.add(rimL);
  const pm = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 24, 12), skyMat.clone()));
  scene.environment = pm.fromScene(envScene, 0.04).texture;
  scene.environmentIntensity = 0.35;
  pm.dispose();

  // ---- dunes
  const dGeo = new THREE.PlaneGeometry(260, 300, 180, 200);
  dGeo.rotateX(-Math.PI / 2);
  const dZ = -120;
  const duneUniforms = { uDist: { value: 0 }, uZ0: { value: dZ } };
  const duneMat = new THREE.MeshStandardMaterial({ color: 0xe8b47a, roughness: 0.92, metalness: 0 });
  duneMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, duneUniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float uDist; uniform float uZ0; varying vec2 vTP; varying float vH;\n${NOISE_GLSL}`)
      .replace(
        '#include <beginnormal_vertex>',
        `vec2 tp = vec2(position.x, position.z + uZ0 - uDist);
         float e = 0.35;
         vec3 objectNormal = normalize(vec3(terrain(tp - vec2(e,0.)) - terrain(tp + vec2(e,0.)), 2.0*e, terrain(tp + vec2(0.,e)) - terrain(tp - vec2(0.,e))));
         #ifdef USE_TANGENT
         vec3 objectTangent = vec3(1.,0.,0.);
         #endif`,
      )
      .replace('#include <begin_vertex>', `vec3 transformed = position; float th = terrain(tp); transformed.y = th; vTP = tp; vH = th;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vTP; varying float vH;\n${NOISE_GLSL}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         float rip = sin(vTP.x*2.2 + vTP.y*0.6 + dn(vTP*0.3)*6.0);
         float n2 = dn(vTP*0.15);
         vec3 lo = vec3(0.80,0.52,0.32), hi = vec3(1.0,0.80,0.56);
         diffuseColor.rgb = mix(lo, hi, clamp(vH*0.12 + n2*0.5 + rip*0.06, 0.0, 1.0));
         diffuseColor.rgb *= 0.92 + dn(vTP*6.0)*0.12;`,
      );
  };
  const dunes = new THREE.Mesh(dGeo, duneMat);
  dunes.position.z = dZ;
  dunes.receiveShadow = true;
  dunes.frustumCulled = false;
  scene.add(dunes);

  // ---- road
  const tileLen = 8;
  const roadTex = canvasTex(512, (g, s) => {
    g.fillStyle = '#6e4c31';
    g.fillRect(0, 0, s, s);
    const rows = 6;
    for (let r = 0; r < rows; r++) {
      const off = (r % 2) * 0.5;
      for (let c = -1; c < 5; c++) {
        const x = ((c + off) * s) / 4, y = (r * s) / rows;
        const l = 46 + hash(r * 7 + c) * 14;
        g.fillStyle = `hsl(${30 + hash(r * 3 + c) * 8}, 38%, ${l}%)`;
        g.beginPath();
        g.roundRect(x + 4, y + 4, s / 4 - 8, s / rows - 8, 10);
        g.fill();
        // worn edges + cracks
        g.strokeStyle = 'rgba(80,50,30,0.35)';
        g.lineWidth = 2;
        g.stroke();
        if (hash(r * 11 + c * 5) > 0.7) {
          g.beginPath();
          let cx = x + hash(c) * s * 0.2 + 10, cy = y + 8;
          g.moveTo(cx, cy);
          for (let k = 0; k < 5; k++) g.lineTo((cx += (hash(k + c) - 0.5) * 20), (cy += 10));
          g.stroke();
        }
      }
    }
    // lane dividers: inlaid turquoise tiles
    g.fillStyle = 'rgba(40,160,170,0.85)';
    for (const u of [1 / 3, 2 / 3]) for (let k = 0; k < 6; k++) g.fillRect(u * s - 4, k * (s / 6) + 14, 8, s / 12);
    const img = g.getImageData(0, 0, s, s);
    for (let i = 0; i < img.data.length; i += 4) {
      const n = (Math.random() - 0.5) * 22;
      img.data[i] += n;
      img.data[i + 1] += n;
      img.data[i + 2] += n;
    }
    g.putImageData(img, 0, 0);
  });
  roadTex.wrapS = roadTex.wrapT = THREE.RepeatWrapping;
  const roadLen = 240;
  roadTex.repeat.set(1, roadLen / tileLen);
  const road = new THREE.Mesh(new THREE.PlaneGeometry(LANE * 3 + 0.6, roadLen), new THREE.MeshStandardMaterial({ map: roadTex, roughness: 0.8 }));
  road.rotation.x = -Math.PI / 2;
  road.position.set(0, 0.0, -roadLen / 2 + 20);
  road.receiveShadow = true;
  scene.add(road);
  // curbs
  const curbTex = roadTex.clone();
  curbTex.repeat.set(0.3, roadLen / 2);
  const curbMat = new THREE.MeshStandardMaterial({ map: curbTex, color: 0xd9b48a, roughness: 0.85 });
  for (const sx of [-1, 1]) {
    const c = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.35, roadLen), curbMat);
    c.position.set(sx * (LANE * 1.5 + 0.55), 0.1, -roadLen / 2 + 20);
    c.receiveShadow = c.castShadow = true;
    scene.add(c);
  }

  // ---- decor kit (shared geometry/materials, recycled along both sides)
  const sandTex = canvasTex(256, (g, s) => {
    g.fillStyle = '#c9a070';
    g.fillRect(0, 0, s, s);
    for (let r = 0; r < 6; r++) {
      g.fillStyle = 'rgba(90,60,35,0.35)';
      g.fillRect(0, (r * s) / 6, s, 3);
    }
    for (let i = 0; i < 3000; i++) {
      g.fillStyle = `rgba(${hash(i) > 0.5 ? '255,235,200' : '90,60,40'},${0.08 + hash(i * 3) * 0.12})`;
      g.fillRect(hash(i * 7) * s, hash(i * 13) * s, 2, 2);
    }
  });
  sandTex.wrapS = sandTex.wrapT = THREE.RepeatWrapping;
  const stone = new THREE.MeshStandardMaterial({ map: sandTex, roughness: 0.88, color: 0xf2d6b0 });
  const fluteTex = canvasTex(128, (g, s) => {
    for (let i = 0; i < 16; i++) {
      const gr = g.createLinearGradient((i * s) / 16, 0, ((i + 1) * s) / 16, 0);
      gr.addColorStop(0, '#8a6a48');
      gr.addColorStop(0.5, '#f1d3a6');
      gr.addColorStop(1, '#8a6a48');
      g.fillStyle = gr;
      g.fillRect((i * s) / 16, 0, s / 16, s);
    }
  });
  const colMat = new THREE.MeshStandardMaterial({ map: fluteTex, roughness: 0.8 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xd9a64a, metalness: 1, roughness: 0.3 });
  const colGeo = new THREE.CylinderGeometry(0.75, 0.85, 1, 16);
  colGeo.translate(0, 0.5, 0);
  const blockGeo = new THREE.BoxGeometry(1, 1, 1);
  blockGeo.translate(0, 0.5, 0);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x7a5a3a, roughness: 0.95 });
  const leafTex = canvasTex(256, (g, s) => {
    g.fillStyle = '#fff';
    g.beginPath();
    g.moveTo(s / 2, 0);
    for (let i = 0; i <= 24; i++) {
      const y = (i / 24) * s;
      const w = Math.sin((i / 24) * Math.PI) ** 0.7 * s * 0.48;
      g.lineTo(s / 2 + w * (i % 2 ? 1 : 0.55), y);
    }
    for (let i = 24; i >= 0; i--) {
      const y = (i / 24) * s;
      const w = Math.sin((i / 24) * Math.PI) ** 0.7 * s * 0.48;
      g.lineTo(s / 2 - w * (i % 2 ? 0.55 : 1), y);
    }
    g.fill();
  });
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x4f8a3a, alphaMap: leafTex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.7 });
  const frondGeo = (() => {
    const g = new THREE.PlaneGeometry(1.6, 5.2, 1, 8);
    g.translate(0, 2.6, 0);
    const p = g.attributes.position as THREE.BufferAttribute;
    for (let k = 0; k < p.count; k++) {
      const yy = p.getY(k);
      p.setZ(k, -yy * yy * 0.1);
      p.setX(k, p.getX(k) * (1 - Math.abs(p.getX(k)) * 0.2));
    }
    g.computeVertexNormals();
    return g;
  })();

  type Decor = { g: THREE.Group; s: number; side: number };
  const decor: Decor[] = [];
  const makePalm = () => {
    const g = new THREE.Group();
    const h = 7 + Math.random() * 4;
    const lean = (Math.random() - 0.5) * 2;
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 5; i++) {
      const t = i / 5;
      pts.push(new THREE.Vector3(lean * t * t * 1.6, t * h, 0));
    }
    const trunk = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.22, 7), trunkMat);
    trunk.castShadow = true;
    g.add(trunk);
    for (let i = 0; i < 9; i++) {
      const f = new THREE.Mesh(frondGeo, leafMat);
      f.position.copy(pts[5]);
      f.rotation.set(-Math.PI / 2 + 0.5 + Math.random() * 0.3, (i / 9) * Math.PI * 2 + Math.random() * 0.3, 0, 'YXZ');
      f.castShadow = true;
      g.add(f);
    }
    return g;
  };
  const makeColumn = () => {
    const g = new THREE.Group();
    const broken = Math.random() < 0.45;
    const h = broken ? 2 + Math.random() * 3 : 7 + Math.random() * 2;
    const c = new THREE.Mesh(colGeo, colMat);
    c.scale.set(1, h, 1);
    c.castShadow = true;
    g.add(c);
    const base = new THREE.Mesh(blockGeo, stone);
    base.scale.set(2, 0.6, 2);
    g.add(base);
    if (!broken) {
      const cap = new THREE.Mesh(blockGeo, stone);
      cap.scale.set(2.1, 0.7, 2.1);
      cap.position.y = h;
      g.add(cap);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.07, 6, 18), gold);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = h - 0.6;
      g.add(ring);
    } else {
      c.rotation.z = (Math.random() - 0.5) * 0.25;
      const chunk = new THREE.Mesh(colGeo, colMat);
      chunk.scale.set(1, 1.2, 1);
      chunk.rotation.set(Math.PI / 2, 0, Math.random() * 3);
      chunk.position.set(1.6, 0.75, 0.8);
      g.add(chunk);
    }
    return g;
  };
  const makeWall = () => {
    const g = new THREE.Group();
    const n = 3 + Math.floor(Math.random() * 4);
    for (let i = 0; i < n; i++) {
      const hgt = 1 + Math.random() * 3.5;
      const b = new THREE.Mesh(blockGeo, stone);
      b.scale.set(1.8, hgt, 1.2);
      b.position.set(0, 0, -i * 1.85);
      b.castShadow = true;
      g.add(b);
    }
    g.rotation.y = (Math.random() - 0.5) * 0.4;
    return g;
  };
  const makeObelisk = () => {
    const g = new THREE.Group();
    const o = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.8, 9, 4), stone);
    o.rotation.y = Math.PI / 4;
    o.position.y = 4.5;
    o.castShadow = true;
    g.add(o);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.2, 4), gold);
    tip.rotation.y = Math.PI / 4;
    tip.position.y = 9.6;
    g.add(tip);
    const base = new THREE.Mesh(blockGeo, stone);
    base.scale.set(2.2, 0.8, 2.2);
    g.add(base);
    return g;
  };
  const makers = [makePalm, makePalm, makeColumn, makeColumn, makeWall, makeObelisk];
  const SPAN = 190;
  for (let i = 0; i < 46; i++) {
    const g = makers[i % makers.length]();
    const side = i % 2 ? 1 : -1;
    const d = { g, s: (i / 46) * SPAN, side };
    g.position.x = side * (ROAD_HALF + 2.2 + Math.random() * 9);
    g.rotation.y += Math.random() * Math.PI * 2 * (makers[i % makers.length] === makeWall ? 0 : 1);
    scene.add(g);
    decor.push(d);
  }
  // big ceremonial gate over the road every ~140 m (landmark)
  const gate = new THREE.Group();
  for (const sx of [-1, 1]) {
    const p = new THREE.Mesh(colGeo, colMat);
    p.scale.set(1.3, 11, 1.3);
    p.position.x = sx * 6.2;
    p.castShadow = true;
    gate.add(p);
    const b = new THREE.Mesh(blockGeo, stone);
    b.scale.set(2.6, 1, 2.6);
    b.position.x = sx * 6.2;
    gate.add(b);
  }
  const lintel = new THREE.Mesh(blockGeo, stone);
  lintel.scale.set(16, 1.6, 2.2);
  lintel.position.y = 11;
  lintel.castShadow = true;
  gate.add(lintel);
  const lintelTrim = new THREE.Mesh(blockGeo, gold);
  lintelTrim.scale.set(16.3, 0.2, 2.35);
  lintelTrim.position.y = 11.3;
  gate.add(lintelTrim);
  const sunDisc = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 0.3, 24), gold);
  sunDisc.rotation.x = Math.PI / 2;
  sunDisc.position.set(0, 13.4, 0);
  gate.add(sunDisc);
  const disc2 = new THREE.Mesh(new THREE.TorusGeometry(1.6, 0.12, 6, 32), gold);
  disc2.position.set(0, 13.4, 0);
  gate.add(disc2);
  scene.add(gate);
  const GATE_EVERY = 140;

  // ---- wind dust streaks
  const DN = 260;
  const dPos = new Float32Array(DN * 3);
  for (let i = 0; i < DN; i++) dPos.set([(Math.random() - 0.5) * 40, Math.random() * 5, -Math.random() * 120], i * 3);
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3).setUsage(THREE.DynamicDrawUsage));
  const dust = new THREE.Points(
    dustGeo,
    new THREE.PointsMaterial({ map: glowTex, size: 0.18, color: 0xfff0d8, transparent: true, opacity: 0.55, depthWrite: false, sizeAttenuation: true }),
  );
  dust.frustumCulled = false;
  scene.add(dust);

  return {
    sunDir,
    update(dt, dist, t, speed) {
      skyMat.uniforms.uT.value = t;
      duneUniforms.uDist.value = dist;
      roadTex.offset.y = (dist / tileLen) % 1;
      curbTex.offset.y = (dist / 2) % 1;
      for (const d of decor) {
        const z = ((dist + d.s) % SPAN) - (SPAN - 25); // [-165, 25): drifts toward camera, wraps to the far end
        if (z < d.g.position.z - 1) d.g.position.x = d.side * (ROAD_HALF + 2.2 + Math.random() * 10); // re-roll on wrap
        d.g.position.z = z;
      }
      const gz = (dist % GATE_EVERY) - GATE_EVERY + 20;
      gate.position.z = gz;
      for (let i = 0; i < DN; i++) {
        const o = i * 3;
        dPos[o + 2] += (speed + 8) * dt;
        dPos[o] += 3 * dt;
        if (dPos[o + 2] > 8) {
          dPos[o + 2] -= 125;
          dPos[o] = (Math.random() - 0.5) * 40;
          dPos[o + 1] = Math.random() * 5;
        }
      }
      (dustGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    },
  };
}
