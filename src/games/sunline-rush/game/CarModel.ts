import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Merge static child meshes of a group per material: ~40 draw calls per car down to ~8. */
function mergeByMaterial(group: THREE.Group, keep: Set<THREE.Object3D>): void {
  const buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const remove: THREE.Mesh[] = [];
  group.updateMatrix();
  for (const child of group.children) {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh || keep.has(mesh)) continue;
    mesh.updateMatrix();
    const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
    g.applyMatrix4(mesh.matrix);
    const mat = mesh.material as THREE.Material;
    if (!buckets.has(mat)) buckets.set(mat, []);
    buckets.get(mat)!.push(g);
    remove.push(mesh);
  }
  for (const m of remove) group.remove(m);
  for (const [mat, list] of buckets) {
    const merged = new THREE.Mesh(mergeGeometries(list)!, mat);
    merged.castShadow = true;
    group.add(merged);
  }
}

export type CarParts = {
  root: THREE.Group;
  chassis: THREE.Group;
  wheelSpin: THREE.Object3D[];
  frontPivots: THREE.Object3D[];
  flames: THREE.Mesh[];
  brakeMat: THREE.MeshStandardMaterial;
  glow: THREE.Mesh;
  rearWheelOffsets: THREE.Vector3[];
};

const shared = {
  tire: new THREE.CylinderGeometry(0.39, 0.39, 0.32, 22),
  rim: new THREE.CylinderGeometry(0.27, 0.27, 0.34, 18),
  spoke: new THREE.BoxGeometry(0.05, 0.36, 0.46),
  tireMat: new THREE.MeshStandardMaterial({ color: '#141416', roughness: 0.92 }),
  rimMat: new THREE.MeshStandardMaterial({ color: '#c9ccd4', metalness: 1, roughness: 0.22 }),
  darkMat: new THREE.MeshStandardMaterial({ color: '#0d0e12', roughness: 0.55, metalness: 0.3 }),
  glassMat: new THREE.MeshPhysicalMaterial({
    color: '#0a1020', metalness: 0.2, roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 1.6,
  }),
  headMat: new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#e8f3ff', emissiveIntensity: 3.2 }),
  flameGeo: new THREE.ConeGeometry(0.13, 0.9, 12, 1, true),
};

function profileGeometry(points: Array<[number, number]>, depth: number, bevel: number): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) shape.lineTo(points[i][0], points[i][1]);
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, {
    depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 6,
  });
  // shape x -> car z, extrusion -> car x, centred
  g.rotateY(-Math.PI / 2);
  g.translate(depth / 2, 0, 0);
  g.computeVertexNormals();
  return g;
}

let bodyGeo: THREE.ExtrudeGeometry | null = null;
let cabinGeo: THREE.ExtrudeGeometry | null = null;

export function buildCar(color: string, accent: string, number: number): CarParts {
  bodyGeo ??= profileGeometry(
    [[-2.2, 0.3], [2.15, 0.3], [2.32, 0.5], [2.1, 0.72], [1.0, 0.92], [-1.4, 0.98], [-2.12, 1.02], [-2.3, 0.72]],
    1.78, 0.1,
  );
  cabinGeo ??= profileGeometry([[0.92, 0.88], [0.05, 1.36], [-0.95, 1.4], [-1.72, 0.98]], 1.42, 0.07);

  const root = new THREE.Group();
  const chassis = new THREE.Group();
  root.add(chassis);

  const paint = new THREE.MeshPhysicalMaterial({
    color, metalness: 0.55, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 1.3,
  });
  const accentMat = new THREE.MeshStandardMaterial({ color: accent, emissive: accent, emissiveIntensity: 1.6, roughness: 0.4 });

  const body = new THREE.Mesh(bodyGeo, paint);
  body.name = 'body';
  body.castShadow = true;
  chassis.add(body);

  const cabin = new THREE.Mesh(cabinGeo, shared.glassMat);
  cabin.name = 'cockpitGlass';
  cabin.castShadow = true;
  chassis.add(cabin);

  // roof panel in paint colour over the glass
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.28, 0.06, 0.9), paint);
  roof.position.set(0, 1.42, -0.48);
  chassis.add(roof);

  // flared wheel arches (paint) with a dark inner lip, plus front canards
  for (const [x, z] of [[-0.93, 1.4], [0.93, 1.4], [-0.93, -1.45], [0.93, -1.45]]) {
    const arch = new THREE.Mesh(new THREE.TorusGeometry(0.47, 0.085, 6, 14, Math.PI), paint);
    arch.rotation.y = Math.PI / 2;
    arch.position.set(x + Math.sign(x) * 0.07, 0.4, z);
    chassis.add(arch);
    const lip = new THREE.Mesh(new THREE.TorusGeometry(0.43, 0.03, 4, 14, Math.PI), shared.darkMat);
    lip.rotation.y = Math.PI / 2;
    lip.position.set(x + Math.sign(x) * 0.1, 0.4, z);
    chassis.add(lip);
  }
  for (const s of [-1, 1]) {
    const canard = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.03, 0.22), shared.darkMat);
    canard.position.set(s * 0.92, 0.52, 2.0);
    canard.rotation.set(0, s * 0.25, s * 0.18);
    chassis.add(canard);
  }

  // splitter, side skirts, diffuser
  const splitter = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.07, 0.5), shared.darkMat);
  splitter.position.set(0, 0.28, 2.15);
  chassis.add(splitter);
  for (const s of [-1, 1]) {
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.16, 2.6), shared.darkMat);
    skirt.position.set(s * 0.98, 0.36, 0);
    chassis.add(skirt);
    // accent stripe along the flank
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.06, 3.4), accentMat);
    stripe.position.set(s * 1.0, 0.66, -0.1);
    chassis.add(stripe);
    // mirror
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.12, 0.16), paint);
    mirror.position.set(s * 0.92, 1.0, 0.75);
    chassis.add(mirror);
    // headlight
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.08, 0.1), shared.headMat);
    head.position.set(s * 0.62, 0.66, 2.22);
    head.rotation.x = -0.35;
    chassis.add(head);
  }
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.18, 0.3), shared.darkMat);
  diffuser.position.set(0, 0.34, -2.25);
  chassis.add(diffuser);

  // full-width tail light bar (HDR emissive, brightens on brake)
  const brakeMat = new THREE.MeshStandardMaterial({ color: '#ff2a3a', emissive: '#ff1030', emissiveIntensity: 1.8 });
  const tail = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.07, 0.06), brakeMat);
  tail.position.set(0, 0.82, -2.33);
  chassis.add(tail);

  // spoiler
  const wing = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.05, 0.42), paint);
  wing.position.set(0, 1.32, -2.0);
  wing.rotation.x = 0.12;
  chassis.add(wing);
  for (const s of [-1, 1]) {
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.32, 0.18), shared.darkMat);
    strut.position.set(s * 0.55, 1.15, -1.98);
    chassis.add(strut);
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.22, 0.5), accentMat);
    plate.position.set(s * 0.96, 1.33, -2.0);
    chassis.add(plate);
  }

  // race number on the hood (canvas decal)
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(64, 64, 58, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#111';
  ctx.font = 'bold 78px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(number), 64, 70);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const decal = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.62), new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.4 }));
  decal.rotation.x = -Math.PI / 2 + 0.11;
  decal.position.set(0, 0.95, 1.35);
  chassis.add(decal);

  // exhausts + boost flames
  const flames: THREE.Mesh[] = [];
  for (const s of [-1, 1]) {
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.3, 10), shared.rimMat);
    pipe.rotation.x = Math.PI / 2;
    pipe.position.set(s * 0.42, 0.4, -2.33);
    chassis.add(pipe);
    const flameMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(accent).multiplyScalar(3), transparent: true, opacity: 0.9,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const flame = new THREE.Mesh(shared.flameGeo, flameMat);
    flame.rotation.x = -Math.PI / 2;
    flame.position.set(s * 0.42, 0.4, -2.85);
    flame.visible = false;
    chassis.add(flame);
    flames.push(flame);
  }

  mergeByMaterial(chassis, new Set<THREE.Object3D>(flames));

  // wheels (not in chassis so they don't roll with body)
  const wheelSpin: THREE.Object3D[] = [];
  const frontPivots: THREE.Object3D[] = [];
  const rearWheelOffsets: THREE.Vector3[] = [];
  for (const [x, z] of [[-0.93, 1.4], [0.93, 1.4], [-0.93, -1.45], [0.93, -1.45]]) {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.39, z);
    const spin = new THREE.Group();
    const tire = new THREE.Mesh(shared.tire, shared.tireMat);
    tire.rotation.z = Math.PI / 2;
    tire.castShadow = true;
    const rim = new THREE.Mesh(shared.rim, shared.rimMat);
    rim.rotation.z = Math.PI / 2;
    spin.add(tire, rim);
    for (let k = 0; k < 3; k++) {
      const spoke = new THREE.Mesh(shared.spoke, shared.darkMat);
      spoke.rotation.x = (k * Math.PI) / 3;
      spin.add(spoke);
    }
    mergeByMaterial(spin, new Set());
    for (const m of spin.children as THREE.Mesh[]) m.castShadow = m.material === shared.tireMat;
    pivot.add(spin);
    root.add(pivot);
    wheelSpin.push(spin);
    if (z > 0) frontPivots.push(pivot);
    else rearWheelOffsets.push(new THREE.Vector3(x, 0, z));
  }

  // underglow
  const glowTex = radialTexture();
  const glow = new THREE.Mesh(
    new THREE.PlaneGeometry(3.4, 5.6),
    new THREE.MeshBasicMaterial({
      map: glowTex, color: new THREE.Color(accent).multiplyScalar(1.4), transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.85,
    }),
  );
  glow.rotation.x = -Math.PI / 2;
  glow.position.y = 0.04;
  glow.renderOrder = 2;
  root.add(glow);

  // contact shadow blob
  const blob = new THREE.Mesh(
    new THREE.PlaneGeometry(2.6, 5.0),
    new THREE.MeshBasicMaterial({ map: glowTex, color: '#000', transparent: true, opacity: 0.55, depthWrite: false }),
  );
  blob.rotation.x = -Math.PI / 2;
  blob.position.y = 0.03;
  root.add(blob);

  return { root, chassis, wheelSpin, frontPivots, flames, brakeMat, glow, rearWheelOffsets };
}

let radial: THREE.CanvasTexture | null = null;
export function radialTexture(): THREE.CanvasTexture {
  if (radial) return radial;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.45)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  radial = new THREE.CanvasTexture(c);
  return radial;
}
