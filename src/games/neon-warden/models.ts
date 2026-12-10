import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { glowTexture } from './fx';
import { glowMat } from './view';

export type EType = 'chaser' | 'shooter' | 'splitter' | 'mini' | 'tank' | 'boss';

const metal = (color: number, roughness = 0.32, metalness = 0.88, emissive = 0x000000, ei = 1) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness, emissive, emissiveIntensity: ei });

const shadow = <T extends THREE.Object3D>(o: T) => {
  o.traverse((c) => {
    if ((c as THREE.Mesh).isMesh) c.castShadow = true;
  });
  return o;
};

export type DroneModel = { group: THREE.Group; rotors: THREE.Object3D[]; gunTip: THREE.Object3D; shield: THREE.Mesh; muzzle: THREE.Sprite; thrust: THREE.Mesh };

/** Player hover drone: chrome hull, cyan canopy, four ducted rotors, nose cannon. Faces +Z. */
export function makeDrone(): DroneModel {
  const g = new THREE.Group();
  const hullMat = metal(0x3a4458, 0.22, 0.92);
  const darkMat = metal(0x161a24, 0.4, 0.85);
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.6, 32, 16), hullMat);
  body.scale.set(0.95, 0.42, 1.2);
  g.add(body);
  const keel = new THREE.Mesh(new RoundedBoxGeometry(0.5, 0.22, 1.5, 3, 0.08), darkMat);
  keel.position.y = -0.12;
  g.add(keel);
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.32, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), glowMat(0x48f0ff, 2.4));
  canopy.scale.set(0.9, 0.7, 1.35);
  canopy.position.set(0, 0.14, 0.12);
  g.add(canopy);
  const strutGeo = new RoundedBoxGeometry(1.9, 0.09, 0.18, 2, 0.03);
  for (const s of [-1, 1]) {
    const st = new THREE.Mesh(strutGeo, darkMat);
    st.rotation.y = s * 0.72;
    g.add(st);
  }
  const rotors: THREE.Object3D[] = [];
  const podGeo = new THREE.CylinderGeometry(0.34, 0.38, 0.16, 24, 1, true);
  const ringGeo = new THREE.TorusGeometry(0.36, 0.035, 8, 40);
  const discMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.3, 1.2, 1.6), transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const bladeGeo = new THREE.PlaneGeometry(0.62, 0.08);
  for (const [x, z] of [[-0.72, 0.62], [0.72, 0.62], [-0.72, -0.62], [0.72, -0.62]]) {
    const pod = new THREE.Group();
    pod.position.set(x, 0.02, z);
    pod.add(new THREE.Mesh(podGeo, hullMat));
    const ring = new THREE.Mesh(ringGeo, glowMat(z > 0 ? 0x37e6ff : 0xff4fc0, 3.5));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = -0.07;
    pod.add(ring);
    const rot = new THREE.Group();
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.31, 24), discMat);
    disc.rotation.x = -Math.PI / 2;
    rot.add(disc);
    for (let i = 0; i < 2; i++) {
      const b = new THREE.Mesh(bladeGeo, darkMat);
      b.rotation.x = -Math.PI / 2;
      b.rotation.z = (i * Math.PI) / 2;
      rot.add(b);
    }
    pod.add(rot);
    rotors.push(rot);
    g.add(pod);
  }
  const gun = new THREE.Mesh(new RoundedBoxGeometry(0.16, 0.14, 0.75, 2, 0.04), darkMat);
  gun.position.set(0, -0.04, 0.78);
  g.add(gun);
  const tipMat = glowMat(0xaef6ff, 4);
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), tipMat);
  tip.position.set(0, -0.04, 1.17);
  g.add(tip);
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.05, 0.05), glowMat(0xff4fc0, 4));
  tail.position.set(0, 0.02, -0.72);
  g.add(tail);
  shadow(g);
  const muzzle = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color(1.5, 3, 3.5), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  muzzle.position.set(0, -0.04, 1.35);
  muzzle.scale.setScalar(0.001);
  g.add(muzzle);
  const thrust = new THREE.Mesh(
    new THREE.PlaneGeometry(3.2, 3.2),
    new THREE.MeshBasicMaterial({ map: glowTexture(), color: new THREE.Color(0.2, 0.9, 1.3), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  thrust.rotation.x = -Math.PI / 2;
  const shield = new THREE.Mesh(
    new THREE.SphereGeometry(1.35, 32, 16),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uT: { value: 0 }, uA: { value: 1 } },
      vertexShader: `varying vec3 vN; varying vec3 vV; varying vec3 vP; void main(){ vP = position; vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform float uT; uniform float uA; varying vec3 vN; varying vec3 vV; varying vec3 vP;
        void main(){ float f = 1.0 - abs(dot(normalize(vN + vec3(1e-5)), vV)); f = pow(max(0.0001, f), 2.5);
        float hex = step(0.92, fract(vP.y * 6.0 + uT * 0.8)) * 0.35;
        vec3 c = vec3(0.3, 1.1, 1.6) * (f * 1.6 + hex * f) * uA; gl_FragColor = vec4(c, 1.0); }`,
    }),
  );
  shield.visible = false;
  g.add(shield);
  return { group: g, rotors, gunTip: tip, shield, muzzle, thrust };
}

export type EnemyModel = { group: THREE.Group; flash: THREE.MeshStandardMaterial[]; spin: THREE.Object3D[]; core: THREE.MeshBasicMaterial; coreBase: THREE.Color };

const geoCache = new Map<string, THREE.BufferGeometry>();
const geo = (k: string, f: () => THREE.BufferGeometry) => {
  let g = geoCache.get(k);
  if (!g) geoCache.set(k, (g = f()));
  return g;
};

/** Hostile machines. Each type has a distinct silhouette + accent color. Body materials are per-instance (hit flash). */
export function makeEnemy(type: EType): EnemyModel {
  const g = new THREE.Group();
  const flash: THREE.MeshStandardMaterial[] = [];
  const spin: THREE.Object3D[] = [];
  const body = (color: number, em: number, ei: number) => {
    const m = metal(color, 0.3, 0.85, em, ei);
    flash.push(m);
    return m;
  };
  let coreHex = 0xff3050;
  let coreK = 4;
  const inner = new THREE.Group();
  g.add(inner);
  if (type === 'chaser' || type === 'mini') {
    coreHex = 0xff3a3a;
    const m = body(0x40141c, 0x400008, 1);
    const cone = new THREE.Mesh(geo('chc', () => new THREE.ConeGeometry(0.5, 1.35, 5).rotateX(Math.PI / 2)), m);
    inner.add(cone);
    const finGeo = geo('chf', () => new RoundedBoxGeometry(1.4, 0.06, 0.45, 2, 0.02));
    const fin = new THREE.Mesh(finGeo, m);
    fin.position.z = -0.35;
    inner.add(fin);
    const fin2 = fin.clone();
    fin2.rotation.z = Math.PI / 2;
    fin2.scale.x = 0.6;
    inner.add(fin2);
    inner.position.y = 0.75;
  } else if (type === 'shooter') {
    coreHex = 0xb070ff;
    const m = body(0x221a44, 0x12052a, 1);
    const oct = new THREE.Mesh(geo('sho', () => new THREE.OctahedronGeometry(0.72, 0)), m);
    oct.scale.set(1, 1.35, 1);
    inner.add(oct);
    const ring = new THREE.Mesh(geo('shr', () => new THREE.TorusGeometry(1.05, 0.06, 8, 48)), glowMat(0xa060ff, 3));
    ring.rotation.x = Math.PI / 2;
    inner.add(ring);
    spin.push(ring);
    const pods = new THREE.Group();
    for (let i = 0; i < 3; i++) {
      const p = new THREE.Mesh(geo('shp', () => new THREE.SphereGeometry(0.16, 12, 8)), m);
      const a = (i / 3) * Math.PI * 2;
      p.position.set(Math.cos(a) * 1.05, 0, Math.sin(a) * 1.05);
      pods.add(p);
    }
    inner.add(pods);
    spin.push(pods);
    inner.position.y = 1.3;
  } else if (type === 'splitter') {
    coreHex = 0x3dff8a;
    const m = body(0x0e2a1c, 0x022a10, 1);
    const ico = new THREE.Mesh(geo('spi', () => new THREE.IcosahedronGeometry(0.85, 0)), m);
    m.flatShading = true;
    inner.add(ico);
    const wire = new THREE.Mesh(geo('spw', () => new THREE.IcosahedronGeometry(0.93, 0)), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.3, 2.4, 1.0), wireframe: true }));
    inner.add(wire);
    spin.push(inner);
    inner.position.y = 1.0;
  } else if (type === 'tank') {
    coreHex = 0xff9a2a;
    coreK = 3.5;
    const m = body(0x3a2a18, 0x1a0a00, 1);
    const hull = new THREE.Mesh(geo('tkh', () => new THREE.CylinderGeometry(1.2, 1.45, 0.95, 6)), m);
    inner.add(hull);
    const band = new THREE.Mesh(geo('tkb', () => new THREE.CylinderGeometry(1.33, 1.33, 0.1, 6)), glowMat(0xff8a20, 3.2));
    inner.add(band);
    const tur = new THREE.Mesh(geo('tkt', () => new RoundedBoxGeometry(1.1, 0.55, 1.1, 3, 0.12)), m);
    tur.position.y = 0.7;
    inner.add(tur);
    const barrel = new THREE.Mesh(geo('tkg', () => new THREE.CylinderGeometry(0.13, 0.16, 1.2, 10).rotateX(Math.PI / 2)), m);
    barrel.position.set(0, 0.7, 0.9);
    inner.add(barrel);
    inner.position.y = 0.5;
  } else {
    coreHex = 0xff2fd0;
    coreK = 3;
    const m = body(0x1d1430, 0x200018, 1);
    const shell = new THREE.Mesh(geo('bsh', () => new THREE.DodecahedronGeometry(1.9, 0)), m);
    m.flatShading = true;
    inner.add(shell);
    const ring = new THREE.Mesh(geo('bsr', () => new THREE.TorusGeometry(3.3, 0.09, 8, 80)), glowMat(0xff3fd0, 3.5));
    ring.rotation.x = Math.PI / 2;
    inner.add(ring);
    const plates = new THREE.Group();
    const pm = body(0x2c2244, 0x100010, 1);
    for (let i = 0; i < 6; i++) {
      const p = new THREE.Mesh(geo('bsp', () => new RoundedBoxGeometry(0.9, 1.7, 0.28, 2, 0.08)), pm);
      const a = (i / 6) * Math.PI * 2;
      p.position.set(Math.cos(a) * 2.7, 0, Math.sin(a) * 2.7);
      p.lookAt(0, 0, 0);
      const s = new THREE.Mesh(geo('bss', () => new THREE.BoxGeometry(0.1, 1.2, 0.05)), glowMat(0xff3fd0, 4));
      s.position.z = -0.17;
      p.add(s);
      plates.add(p);
    }
    inner.add(plates);
    spin.push(plates);
    inner.position.y = 2.4;
  }
  const coreMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(coreHex).multiplyScalar(coreK) });
  const coreR = type === 'boss' ? 1.0 : type === 'tank' ? 0.32 : type === 'chaser' || type === 'mini' ? 0.2 : 0.3;
  const core = new THREE.Mesh(geo('core' + coreR, () => new THREE.SphereGeometry(coreR, 16, 10)), coreMat);
  if (type === 'chaser' || type === 'mini') core.position.z = -0.55;
  if (type === 'tank') core.position.set(0, 0.7, 0.58);
  inner.add(core);
  if (type === 'boss') {
    // boss core is exposed through the shell: draw it on top as an inner glow card
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color(coreHex).multiplyScalar(1.5), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    glow.scale.setScalar(7);
    inner.add(glow);
  }
  // floor light pool so enemies read on the grid
  const pool = new THREE.Mesh(
    geo('pool', () => new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)),
    new THREE.MeshBasicMaterial({ map: glowTexture(), color: new THREE.Color(coreHex).multiplyScalar(0.5), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  pool.position.y = 0.04;
  pool.scale.setScalar(type === 'boss' ? 9 : type === 'tank' ? 4.5 : 3);
  g.add(pool);
  if (type === 'mini') g.scale.setScalar(0.6);
  shadow(inner);
  for (const f of flash) f.userData.e = f.emissive.clone();
  return { group: g, flash, spin, core: coreMat, coreBase: coreMat.color.clone() };
}
