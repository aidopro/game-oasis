import * as THREE from 'three';

/**
 * Procedural articulated desert courier: hooded tunic, brass goggles with glowing lenses, crimson scarf (lagged chain),
 * satchel, wrapped boots. Poses (run / air / slide / stumble / crash) are blended per joint.
 */
export type Pose = 'run' | 'air' | 'slide' | 'stumble' | 'crash';

type J = { o: THREE.Object3D; x: number; z: number };

export class Runner {
  readonly root = new THREE.Group(); // placed by the game (x, y)
  private body = new THREE.Group(); // pelvis
  private torso = new THREE.Group();
  private head = new THREE.Group();
  private j: Record<string, J> = {};
  private scarf: THREE.Mesh[] = [];
  private scarfP: THREE.Vector3[] = [];
  private phase = 0;
  private tmp = new THREE.Vector3();
  private tmp2 = new THREE.Vector3();
  stride = 0; // -1..1 foot plant sign, read for footstep sfx
  shieldMesh: THREE.Mesh;

  constructor() {
    const cloth = new THREE.MeshStandardMaterial({ color: 0x1f6c82, roughness: 0.8 });
    const hoodMat = new THREE.MeshStandardMaterial({ color: 0xc9a274, roughness: 0.85, side: THREE.DoubleSide });
    const pants = new THREE.MeshStandardMaterial({ color: 0x5a3e2b, roughness: 0.9 });
    const leather = new THREE.MeshStandardMaterial({ color: 0x6b4226, roughness: 0.55, metalness: 0.05 });
    const skin = new THREE.MeshStandardMaterial({ color: 0xc58a5c, roughness: 0.6 });
    const brass = new THREE.MeshStandardMaterial({ color: 0xd6a24a, metalness: 1, roughness: 0.25 });
    const lens = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.6, 2.6, 3.0) });
    const scarfMat = new THREE.MeshStandardMaterial({ color: 0xc8283a, roughness: 0.7, side: THREE.DoubleSide });
    const cap = (r: number, l: number, m: THREE.Material) => {
      const g = new THREE.CapsuleGeometry(r, l, 4, 10);
      g.translate(0, -l / 2 - r * 0.6, 0); // pivot at the top
      const mesh = new THREE.Mesh(g, m);
      mesh.castShadow = true;
      mesh.renderOrder = 2;
      return mesh;
    };
    const joint = (name: string, parent: THREE.Object3D, x: number, y: number, z = 0) => {
      const o = new THREE.Group();
      o.position.set(x, y, z);
      parent.add(o);
      this.j[name] = { o, x: 0, z: 0 };
      return o;
    };

    this.root.add(this.body);
    this.body.position.y = 0.98;
    // pelvis + belt + satchel
    const hips = new THREE.Mesh(new THREE.SphereGeometry(0.19, 14, 10), pants);
    hips.scale.set(1.15, 0.8, 0.9);
    hips.castShadow = true;
    this.body.add(hips);
    const belt = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.035, 6, 20), leather);
    belt.rotation.x = Math.PI / 2;
    belt.position.y = 0.08;
    this.body.add(belt);
    const satchel = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.2, 0.22), leather);
    satchel.position.set(-0.24, -0.02, 0.02);
    satchel.castShadow = true;
    this.body.add(satchel);
    // torso
    this.body.add(this.torso);
    this.torso.position.y = 0.08;
    const chest = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.3, 4, 12), cloth);
    chest.position.y = 0.28;
    chest.scale.set(1.08, 1, 0.82);
    chest.castShadow = true;
    this.torso.add(chest);
    const sash = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.5, 0.36), hoodMat);
    sash.position.set(0.02, 0.3, 0);
    sash.rotation.z = 0.7;
    this.torso.add(sash);
    // tunic skirt flaring over hips
    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.3, 0.32, 14, 1, true), cloth);
    skirt.position.y = -0.08;
    skirt.castShadow = true;
    (skirt.material as THREE.Material).side = THREE.DoubleSide;
    this.torso.add(skirt);
    // head + hood + goggles
    this.torso.add(this.head);
    this.head.position.y = 0.66;
    const face = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 12), skin);
    face.castShadow = true;
    this.head.add(face);
    const hood = new THREE.Mesh(new THREE.SphereGeometry(0.17, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.62), hoodMat);
    hood.rotation.x = 0.5;
    hood.position.set(0, 0.02, 0.03);
    hood.castShadow = true;
    this.head.add(hood);
    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.42, 10, 1, true), hoodMat);
    tail.position.set(0, -0.12, 0.13);
    tail.rotation.x = Math.PI + 0.35;
    tail.castShadow = true;
    this.head.add(tail);
    const wrap = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.15, 0.12, 14), scarfMat);
    wrap.position.y = -0.09;
    this.head.add(wrap);
    const strap = new THREE.Mesh(new THREE.TorusGeometry(0.135, 0.018, 6, 24), leather);
    strap.rotation.x = Math.PI / 2;
    strap.position.y = 0.03;
    this.head.add(strap);
    for (const sx of [-1, 1]) {
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.014, 6, 14), brass);
      rim.position.set(sx * 0.055, 0.03, -0.125);
      this.head.add(rim);
      const l = new THREE.Mesh(new THREE.CircleGeometry(0.036, 14), lens);
      l.position.set(sx * 0.055, 0.03, -0.13);
      l.rotation.y = Math.PI;
      this.head.add(l);
    }
    // arms
    for (const [side, sx] of [['l', -1], ['r', 1]] as const) {
      const sh = joint(`sh${side}`, this.torso, sx * 0.25, 0.46);
      sh.add(cap(0.065, 0.2, cloth));
      const el = joint(`el${side}`, sh, 0, -0.3);
      el.add(cap(0.055, 0.2, skin));
      const wristWrap = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.062, 0.08, 10), leather);
      wristWrap.position.y = -0.22;
      el.add(wristWrap);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), skin);
      hand.position.y = -0.32;
      el.add(hand);
      // legs
      const hp = joint(`hp${side}`, this.body, sx * 0.11, -0.04);
      hp.add(cap(0.085, 0.3, pants));
      const kn = joint(`kn${side}`, hp, 0, -0.44);
      kn.add(cap(0.07, 0.3, leather));
      const boot = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.14, 4, 8), leather);
      boot.rotation.x = Math.PI / 2;
      boot.position.set(0, -0.44, -0.06);
      boot.castShadow = true;
      kn.add(boot);
    }
    // scarf: 7 segments trailing from the neck
    const segGeo = new THREE.BoxGeometry(0.15, 0.035, 0.21);
    for (let i = 0; i < 7; i++) {
      const m = new THREE.Mesh(segGeo, scarfMat);
      m.castShadow = true;
      m.scale.setScalar(1 - i * 0.08);
      this.root.add(m);
      this.scarf.push(m);
      this.scarfP.push(new THREE.Vector3(0, 1.6, 0.2 + i * 0.18));
    }
    // shield bubble
    this.shieldMesh = new THREE.Mesh(
      new THREE.SphereGeometry(1.2, 32, 20),
      new THREE.ShaderMaterial({
        uniforms: { uT: { value: 0 }, uA: { value: 1 } },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: `varying vec3 vN; varying vec3 vV; varying vec3 vP; void main(){ vN = normalize(normalMatrix*normal); vec4 mv = modelViewMatrix*vec4(position,1.); vV = normalize(-mv.xyz); vP = position; gl_Position = projectionMatrix*mv; }`,
        fragmentShader: `uniform float uT; uniform float uA; varying vec3 vN; varying vec3 vV; varying vec3 vP;
          void main(){ float f = pow(max(0.0001, 1.0 - abs(dot(vN, vV))), 2.5);
            vec2 hx = vec2(atan(vP.z, vP.x)*3.0, vP.y*5.0); float grid = smoothstep(0.9, 1.0, abs(sin(hx.x*3.0)) ) + smoothstep(0.92,1.0, abs(sin(hx.y*2.0 - uT*2.0)));
            vec3 c = vec3(0.3,0.7,1.6) * (f*1.6 + grid*0.15*f);
            gl_FragColor = vec4(c*uA, 1.0); }`,
      }),
    );
    this.shieldMesh.position.y = 0.95;
    this.shieldMesh.visible = false;
    this.root.add(this.shieldMesh);
  }

  private set(name: string, x: number, z = 0) {
    const jj = this.j[name];
    jj.x = name.startsWith('kn') || name.startsWith('el') ? -x : x; // knees bend back, elbows bend forward
    jj.z = z;
  }

  update(dt: number, pose: Pose, speed: number, vy: number, leanX: number, t: number) {
    // target pose
    const s = Math.sin(this.phase), c = Math.cos(this.phase);
    let bodyY = 0.98, bodyRx = 0, bodyRz = -leanX * 0.25, torsoRx = -0.32, headRx = 0.22;
    if (pose === 'run') {
      this.phase += dt * (6.5 + speed * 0.32);
      const s2 = Math.sin(this.phase), c2 = Math.cos(this.phase);
      this.set('hpl', s2 * 0.95 - 0.15);
      this.set('hpr', -s2 * 0.95 - 0.15);
      this.set('knl', Math.max(0, -c2) * 1.5 + 0.25);
      this.set('knr', Math.max(0, c2) * 1.5 + 0.25);
      this.set('shl', -s2 * 0.9, -0.12);
      this.set('shr', s2 * 0.9, 0.12);
      this.set('ell', -1.25 - Math.max(0, s2) * 0.3);
      this.set('elr', -1.25 - Math.max(0, -s2) * 0.3);
      bodyY = 0.94 + Math.abs(c2) * 0.07;
      this.stride = Math.sign(c2);
    } else if (pose === 'air') {
      const up = THREE.MathUtils.clamp(vy / 12, -1, 1);
      this.set('hpl', 1.2 + up * 0.2);
      this.set('hpr', -0.45);
      this.set('knl', 1.6);
      this.set('knr', 1.0 + up * 0.3);
      this.set('shl', 2.2 - up * 0.4, -0.4);
      this.set('shr', -0.9, 0.5);
      this.set('ell', -0.6);
      this.set('elr', -1.2);
      torsoRx = -0.2 + up * 0.12;
      bodyY = 0.98;
      void s;
      void c;
    } else if (pose === 'slide') {
      this.set('hpl', 0.62);
      this.set('hpr', 0.35);
      this.set('knl', 0.08);
      this.set('knr', 1.25);
      this.set('shl', -0.8, -0.9);
      this.set('shr', -0.6, 0.9);
      this.set('ell', -0.3);
      this.set('elr', -0.3);
      bodyRx = 0.95;
      bodyY = 0.42;
      torsoRx = -0.05;
      headRx = -0.55;
    } else if (pose === 'stumble') {
      this.phase += dt * 10;
      const w = Math.sin(this.phase * 1.7);
      this.set('hpl', 0.5 + w * 0.4);
      this.set('hpr', -0.6 - w * 0.4);
      this.set('knl', 0.6);
      this.set('knr', 1.1);
      this.set('shl', -1.6, -0.9);
      this.set('shr', -1.4, 0.9);
      this.set('ell', -0.4);
      this.set('elr', -0.4);
      torsoRx = -0.75;
      headRx = 0.5;
      bodyRz = w * 0.25;
    } else {
      // crash: knocked back, flat
      this.set('hpl', -0.3);
      this.set('hpr', 0.2);
      this.set('knl', 0.4);
      this.set('knr', 0.2);
      this.set('shl', -2.6, -0.6);
      this.set('shr', -2.4, 0.6);
      this.set('ell', -0.2);
      this.set('elr', -0.2);
      bodyRx = 1.35;
      bodyY = 0.3;
      torsoRx = 0.2;
      headRx = -0.4;
    }
    const k = 1 - Math.exp(-dt * (pose === 'run' ? 30 : 16));
    for (const name in this.j) {
      const jj = this.j[name];
      jj.o.rotation.x += (jj.x - jj.o.rotation.x) * k;
      jj.o.rotation.z += (jj.z - jj.o.rotation.z) * k;
    }
    this.body.position.y += (bodyY - this.body.position.y) * k;
    this.body.rotation.x += (bodyRx - this.body.rotation.x) * k;
    this.body.rotation.z += (bodyRz - this.body.rotation.z) * k;
    this.torso.rotation.x += (torsoRx - this.torso.rotation.x) * k;
    this.head.rotation.x += (headRx - this.head.rotation.x) * k;

    // scarf: anchor at the neck, each segment trails the previous one; wind pushes +z (backwards) and up
    this.head.getWorldPosition(this.tmp);
    this.root.worldToLocal(this.tmp);
    this.tmp.y -= 0.1;
    this.tmp.z += 0.12;
    const wind = 0.16 + Math.min(speed, 40) * 0.0035;
    let prev = this.tmp;
    for (let i = 0; i < this.scarf.length; i++) {
      const p = this.scarfP[i];
      const target = this.tmp2.copy(prev);
      target.z += wind;
      target.y += Math.sin(t * 14 - i * 0.9) * 0.035 + 0.01;
      target.x += Math.sin(t * 9 - i * 0.7) * 0.03;
      p.lerp(target, 1 - Math.exp(-dt * 40));
      // keep segment length
      const d = p.distanceTo(prev);
      if (d > 0.19) p.sub(prev).multiplyScalar(0.19 / d).add(prev);
      const m = this.scarf[i];
      m.position.copy(p).add(prev).multiplyScalar(0.5);
      m.lookAt(this.tmp2.copy(p).add(this.root.position));
      prev = p;
    }
    (this.shieldMesh.material as THREE.ShaderMaterial).uniforms.uT.value = t;
  }
}
