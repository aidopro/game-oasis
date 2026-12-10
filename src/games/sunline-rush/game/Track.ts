import * as THREE from 'three';

export const ROAD_HALF = 7.5;
export const CURB_W = 1.4;
export const WALL_DIST = 13;

export type TrackQuery = {
  index: number;
  /** signed lateral offset along sample right vector (+ = right) */
  lateral: number;
  /** distance along the loop, 0..length */
  s: number;
  y: number;
};

/** Visual mood for a circuit: sky gradient (zenith, mid, horizon, cloud), fog colour and density. */
export type TrackTheme = { zenith: string; mid: string; horizon: string; cloud: string; fog: string; fogDensity: number; exposure: number };

export type TrackDef = {
  id: string;
  name: string;
  city: string;
  country: string;
  flag: string;
  blurb: string;
  /** x, z, y(height). Every circuit starts with a straight along +x at z=0 (seafront side). */
  points: Array<[number, number, number]>;
  theme: TrackTheme;
};

// Original fictional circuits, themed by country. Keep z >= -5 so the sea side stays open.
export const TRACKS: TrackDef[] = [
  {
    id: 'kor', name: '선라인 해운대', city: '부산', country: '대한민국', flag: '🇰🇷', blurb: '노을 해안 직선과 다리 언덕',
    points: [
      [-200, 0, 0], [-60, 0, 0], [80, 0, 0], [230, 0, 0],
      [340, 30, 0], [380, 130, 0], [340, 225, 0], [255, 250, 0],
      [190, 215, 0], [130, 245, 0.5], [65, 300, 2.5],
      [-20, 330, 6.5], [-115, 322, 6.5], [-195, 275, 2.5],
      [-225, 205, 0], [-170, 150, 0], [-205, 92, 0],
      [-310, 118, 0], [-385, 72, 0], [-368, 12, 0], [-300, -4, 0],
    ],
    theme: { zenith: '#120d38', mid: '#8c2a6b', horizon: '#ff8542', cloud: '#ff8c59', fog: '#8d4a72', fogDensity: 0.0019, exposure: 1.0 },
  },
  {
    id: 'jpn', name: '네온 베이', city: '요코하마', country: '일본', flag: '🇯🇵', blurb: '헤어핀이 많은 테크니컬 야간 코스',
    points: [
      [-200, 0, 0], [0, 0, 0], [200, 0, 0], [300, 40, 0], [310, 140, 0],
      [240, 190, 0], [150, 160, 0], [90, 210, 0], [120, 290, 1.5], [60, 350, 3],
      [-60, 340, 3], [-120, 270, 1], [-80, 200, 0], [-150, 150, 0],
      [-280, 170, 0], [-340, 110, 0], [-320, 30, 0], [-260, 0, 0],
    ],
    theme: { zenith: '#04030f', mid: '#1b0f3d', horizon: '#c2186b', cloud: '#5a2a8a', fog: '#2a1640', fogDensity: 0.0024, exposure: 1.1 },
  },
  {
    id: 'ita', name: '코스타 도라', city: '아말피', country: '이탈리아', flag: '🇮🇹', blurb: '언덕을 넘는 고속 와인딩',
    points: [
      [-250, 0, 0], [-50, 0, 0], [150, 0, 0], [330, 20, 0], [420, 100, 1],
      [400, 200, 4], [320, 260, 7], [200, 250, 7], [100, 300, 4], [-20, 380, 2],
      [-150, 360, 0], [-230, 280, 0], [-200, 190, 0], [-280, 130, 0],
      [-380, 90, 0], [-390, 20, 0], [-320, -2, 0],
    ],
    theme: { zenith: '#2a5fae', mid: '#7fb0dc', horizon: '#ffd9a0', cloud: '#fff2dc', fog: '#c9a98c', fogDensity: 0.0013, exposure: 0.95 },
  },
  {
    id: 'usa', name: '오션 드라이브', city: '마이애미', country: '미국', flag: '🇺🇸', blurb: '긴 직선과 시케인, 최고속 승부',
    points: [
      [-260, 0, 0], [0, 0, 0], [260, 0, 0], [380, 50, 0], [420, 160, 0],
      [380, 270, 0], [260, 320, 0], [120, 320, 0], [60, 280, 0], [0, 320, 0],
      [-140, 330, 0], [-280, 300, 0], [-370, 220, 0], [-390, 110, 0], [-340, 30, 0],
    ],
    theme: { zenith: '#1a0b3a', mid: '#6a2c8f', horizon: '#ff6f91', cloud: '#ffa0b4', fog: '#6b3a7a', fogDensity: 0.0017, exposure: 1.0 },
  },
];

export function trackById(id: string | null): TrackDef {
  return TRACKS.find((t) => t.id === id) ?? TRACKS[0];
}

export class Track {
  readonly samples = 1600;
  readonly pos: THREE.Vector3[] = [];
  readonly tan: THREE.Vector3[] = [];
  readonly right: THREE.Vector3[] = [];
  readonly dist: number[] = [];
  /** signed curvature (1/m), + = turning right */
  readonly curv: number[] = [];
  length = 0;
  readonly curve: THREE.CatmullRomCurve3;

  constructor(readonly def: TrackDef = TRACKS[0]) {
    this.curve = new THREE.CatmullRomCurve3(
      def.points.map(([x, z, y]) => new THREE.Vector3(x, y, z)),
      true,
      'centripetal',
    );
    const pts = this.curve.getSpacedPoints(this.samples);
    pts.pop();
    for (let i = 0; i < this.samples; i++) this.pos.push(pts[i]);
    let acc = 0;
    for (let i = 0; i < this.samples; i++) {
      const a = this.pos[(i - 1 + this.samples) % this.samples];
      const b = this.pos[(i + 1) % this.samples];
      const t = b.clone().sub(a);
      t.y = 0;
      t.normalize();
      this.tan.push(t);
      // right of a forward vector (x,z) in a y-up world, viewed from above
      this.right.push(new THREE.Vector3(-t.z, 0, t.x));
      this.dist.push(acc);
      acc += this.pos[i].distanceTo(this.pos[(i + 1) % this.samples]);
    }
    this.length = acc;
    for (let i = 0; i < this.samples; i++) {
      const t0 = this.tan[(i - 4 + this.samples) % this.samples];
      const t1 = this.tan[(i + 4) % this.samples];
      const cross = t0.x * t1.z - t0.z * t1.x;
      const ang = Math.asin(THREE.MathUtils.clamp(cross, -1, 1));
      const d = (this.length / this.samples) * 8;
      this.curv.push(ang / d);
    }
  }

  wrap(i: number): number {
    return ((i % this.samples) + this.samples) % this.samples;
  }

  /** Local nearest-sample search around a hint index. */
  query(p: THREE.Vector3, hint: number, out: TrackQuery, range = 40): TrackQuery {
    let best = hint;
    let bestD = Infinity;
    for (let k = -range; k <= range; k++) {
      const i = this.wrap(hint + k);
      const q = this.pos[i];
      const dx = p.x - q.x;
      const dz = p.z - q.z;
      const d = dx * dx + dz * dz;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    const q = this.pos[best];
    const r = this.right[best];
    const t = this.tan[best];
    const dx = p.x - q.x;
    const dz = p.z - q.z;
    out.index = best;
    out.lateral = dx * r.x + dz * r.z;
    const along = dx * t.x + dz * t.z;
    out.s = (this.dist[best] + along + this.length) % this.length;
    // interpolate height toward the neighbour on our side
    const n = this.pos[this.wrap(best + (along >= 0 ? 1 : -1))];
    const seg = Math.max(0.001, Math.hypot(n.x - q.x, n.z - q.z));
    out.y = THREE.MathUtils.lerp(q.y, n.y, Math.min(1, Math.abs(along) / seg));
    return out;
  }

  /** Global search (spawn / teleport). */
  nearestIndex(p: THREE.Vector3): number {
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < this.samples; i++) {
      const d = this.pos[i].distanceToSquared(p);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }

  /** Point on track at sample index with a lateral offset. */
  pointAt(i: number, lateral: number, target: THREE.Vector3): THREE.Vector3 {
    const k = this.wrap(Math.round(i));
    return target.copy(this.pos[k]).addScaledVector(this.right[k], lateral);
  }

  /** Min distance (xz) from point to centreline, coarse. */
  distanceToCentre(x: number, z: number): number {
    let best = Infinity;
    for (let i = 0; i < this.samples; i += 4) {
      const q = this.pos[i];
      const d = (x - q.x) ** 2 + (z - q.z) ** 2;
      if (d < best) best = d;
    }
    return Math.sqrt(best);
  }

  /**
   * Builds a ribbon between lateral offsets a..b, with optional vertical extrusion (walls).
   * uv.x across, uv.y = distance / uvScale.
   */
  ribbon(a: number, b: number, yA: number, yB: number, uvScale: number, filter?: (i: number) => boolean): THREE.BufferGeometry {
    const positions: number[] = [];
    const uvs: number[] = [];
    const normals: number[] = [];
    const indices: number[] = [];
    const n = this.samples;
    let vert = 0;
    let open = false;
    for (let j = 0; j <= n; j++) {
      const i = j % n;
      const ok = !filter || filter(i);
      if (!ok) {
        open = false;
        continue;
      }
      const p = this.pos[i];
      const r = this.right[i];
      const v = (j === n ? this.length : this.dist[i]) / uvScale;
      positions.push(p.x + r.x * a, p.y + yA, p.z + r.z * a, p.x + r.x * b, p.y + yB, p.z + r.z * b);
      uvs.push(0, v, 1, v);
      if (yA === yB) normals.push(0, 1, 0, 0, 1, 0);
      else {
        const s = Math.sign(a) || 1;
        normals.push(-r.x * s, 0, -r.z * s, -r.x * s, 0, -r.z * s);
      }
      if (open) {
        const k = vert - 2;
        indices.push(k, k + 1, vert, k + 1, vert + 1, vert);
      }
      vert += 2;
      open = true;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(indices);
    // ribbons are viewed from both sides for walls; fix winding per side via DoubleSide on materials
    return g;
  }
}
