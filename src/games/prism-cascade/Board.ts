/** Pure match-3 logic for PRISM CASCADE. y = 0 is the bottom row. No three.js here. */
export const W = 8;
export const H = 8;
export const COLORS = 6;
export const BOMB_COLOR = 6;

/** 0 normal · 1 row blaster · 2 column blaster · 3 cross blaster · 4 prism bomb */
export type Kind = 0 | 1 | 2 | 3 | 4;
export type Gem = { id: number; color: number; kind: Kind; x: number; y: number };
export type Activation = { kind: Kind; x: number; y: number; color: number };
export type Resolve = { cleared: Gem[]; created: Gem[]; activations: Activation[]; groups: number; biggest: number };

export function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Board {
  cells: (Gem | null)[] = new Array(W * H).fill(null);
  private nextId = 1;
  constructor(public rnd: () => number) {}

  get(x: number, y: number): Gem | null {
    return x < 0 || y < 0 || x >= W || y >= H ? null : this.cells[y * W + x];
  }
  private put(x: number, y: number, g: Gem | null) {
    this.cells[y * W + x] = g;
    if (g) {
      g.x = x;
      g.y = y;
    }
  }
  private make(color: number, kind: Kind = 0): Gem {
    return { id: this.nextId++, color, kind, x: 0, y: 0 };
  }
  private randColor() {
    return Math.floor(this.rnd() * COLORS);
  }

  /** Fresh board: no standing matches, at least one move. */
  fill(): Gem[] {
    for (let tries = 0; tries < 50; tries++) {
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          let c = this.randColor();
          for (let k = 0; k < 10 && this.makesRun(x, y, c); k++) c = this.randColor();
          this.put(x, y, this.make(c));
        }
      if (this.findGroups().length === 0 && this.hasMove()) break;
    }
    return this.cells.filter((g): g is Gem => !!g);
  }
  /** would colour c at (x,y) complete a run with the two cells left or below (fill order) */
  private makesRun(x: number, y: number, c: number) {
    const l1 = this.get(x - 1, y), l2 = this.get(x - 2, y);
    const d1 = this.get(x, y - 1), d2 = this.get(x, y - 2);
    return (!!l1 && !!l2 && l1.color === c && l2.color === c) || (!!d1 && !!d2 && d1.color === c && d2.color === c);
  }

  swap(a: Gem, b: Gem) {
    const ax = a.x, ay = a.y;
    this.put(b.x, b.y, a);
    this.put(ax, ay, b);
  }

  /** Connected match groups (runs of 3+ that share cells are merged: L / T shapes). */
  findGroups(): { gems: Gem[]; hRun: number; vRun: number; runs: Gem[][] }[] {
    const runs: { gems: Gem[]; dir: 0 | 1 }[] = [];
    for (let dir = 0 as 0 | 1; dir < 2; dir = (dir + 1) as 0 | 1) {
      for (let a = 0; a < (dir ? W : H); a++) {
        let run: Gem[] = [];
        for (let b = 0; b <= (dir ? H : W); b++) {
          const g = dir ? this.get(a, b) : this.get(b, a);
          const ok = g && g.color !== BOMB_COLOR && run.length && run[0].color === g.color;
          if (ok) run.push(g!);
          else {
            if (run.length >= 3) runs.push({ gems: run, dir });
            run = g && g.color !== BOMB_COLOR ? [g] : [];
          }
        }
      }
    }
    // union runs sharing a gem
    const parent = runs.map((_, i) => i);
    const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    const owner = new Map<number, number>();
    runs.forEach((r, i) =>
      r.gems.forEach((g) => {
        const o = owner.get(g.id);
        if (o === undefined) owner.set(g.id, i);
        else parent[find(i)] = find(o);
      }),
    );
    const out = new Map<number, { gems: Gem[]; hRun: number; vRun: number; runs: Gem[][] }>();
    runs.forEach((r, i) => {
      const root = find(i);
      let grp = out.get(root);
      if (!grp) out.set(root, (grp = { gems: [], hRun: 0, vRun: 0, runs: [] }));
      for (const g of r.gems) if (!grp.gems.includes(g)) grp.gems.push(g);
      if (r.dir === 0) grp.hRun = Math.max(grp.hRun, r.gems.length);
      else grp.vRun = Math.max(grp.vRun, r.gems.length);
      grp.runs.push(r.gems);
    });
    return [...out.values()];
  }

  /**
   * Resolve the current matches (and, for a bomb swap, the bomb) into cleared gems + new specials.
   * `focus` = gems the player just swapped (specials are born where the player acted).
   */
  resolve(focus: Gem[] = []): Resolve {
    const cleared = new Set<Gem>();
    const created: Gem[] = [];
    const keep = new Set<Gem>();
    const activations: Activation[] = [];
    const groups = this.findGroups();
    let biggest = 0;

    // bomb swaps
    const [a, b] = focus;
    if (a && b && (a.color === BOMB_COLOR || b.color === BOMB_COLOR)) {
      if (a.color === BOMB_COLOR && b.color === BOMB_COLOR) {
        for (const g of this.cells) if (g) cleared.add(g);
        activations.push({ kind: 4, x: a.x, y: a.y, color: BOMB_COLOR });
      } else {
        const bomb = a.color === BOMB_COLOR ? a : b;
        const other = bomb === a ? b : a;
        cleared.add(bomb);
        activations.push({ kind: 4, x: bomb.x, y: bomb.y, color: other.color });
        for (const g of this.cells) if (g && g.color === other.color) cleared.add(g);
      }
    }

    for (const grp of groups) {
      biggest = Math.max(biggest, grp.gems.length);
      let kind: Kind = 0;
      const longest = grp.runs.reduce((m, r) => (r.length > m.length ? r : m), grp.runs[0]);
      if (longest.length >= 5) kind = 4;
      else if (grp.hRun >= 3 && grp.vRun >= 3) kind = 3;
      else if (grp.hRun === 4) kind = 1;
      else if (grp.vRun === 4) kind = 2;
      let born: Gem | null = null;
      if (kind) {
        const cand = grp.gems.filter((g) => g.kind === 0 && !keep.has(g));
        born =
          cand.find((g) => focus.includes(g)) ??
          (kind === 3 ? cand.find((g) => grp.runs.filter((r) => r.includes(g)).length > 1) : undefined) ??
          (cand.includes(longest[longest.length >> 1]) ? longest[longest.length >> 1] : cand[0]) ??
          null;
      }
      for (const g of grp.gems) if (g !== born) cleared.add(g);
      if (born) {
        // replace in place by a new special gem (new id so the view can play a "forge" animation)
        const s = this.make(kind === 4 ? BOMB_COLOR : born.color, kind);
        cleared.add(born);
        this.put(born.x, born.y, s);
        keep.add(s);
        created.push(s);
      }
    }

    // chain-trigger specials caught in the blast
    const queue = [...cleared].filter((g) => g.kind !== 0 && !activations.some((a) => a.x === g.x && a.y === g.y && a.kind === 4));
    const done = new Set<Gem>();
    while (queue.length) {
      const s = queue.shift()!;
      if (done.has(s)) continue;
      done.add(s);
      const hit = (g: Gem | null) => {
        if (!g || keep.has(g) || cleared.has(g)) return;
        cleared.add(g);
        if (g.kind !== 0) queue.push(g);
      };
      if (s.kind === 4) {
        const c = this.mostCommonColor();
        activations.push({ kind: 4, x: s.x, y: s.y, color: c });
        for (const g of this.cells) if (g && g.color === c) hit(g);
      } else {
        activations.push({ kind: s.kind, x: s.x, y: s.y, color: s.color });
        if (s.kind === 1 || s.kind === 3) for (let x = 0; x < W; x++) hit(this.get(x, s.y));
        if (s.kind === 2 || s.kind === 3) for (let y = 0; y < H; y++) hit(this.get(s.x, y));
      }
    }

    for (const g of cleared) if (this.get(g.x, g.y) === g) this.put(g.x, g.y, null);
    return { cleared: [...cleared], created, activations, groups: groups.length, biggest };
  }

  private mostCommonColor() {
    const n = new Array(COLORS).fill(0);
    for (const g of this.cells) if (g && g.color < COLORS) n[g.color]++;
    return n.indexOf(Math.max(...n));
  }

  /** Drop gems down, spawn new ones on top. Returns spawned gems with spawn order per column. */
  gravity(): { gem: Gem; stack: number }[] {
    const spawned: { gem: Gem; stack: number }[] = [];
    for (let x = 0; x < W; x++) {
      let wy = 0;
      for (let y = 0; y < H; y++) {
        const g = this.get(x, y);
        if (!g) continue;
        if (y !== wy) {
          this.put(x, y, null);
          this.put(x, wy, g);
        }
        wy++;
      }
      for (let y = wy, k = 0; y < H; y++, k++) {
        const g = this.make(this.randColor());
        this.put(x, y, g);
        spawned.push({ gem: g, stack: k });
      }
    }
    return spawned;
  }

  private runAt(x: number, y: number): boolean {
    const g = this.get(x, y);
    if (!g || g.color === BOMB_COLOR) return false;
    const same = (gx: number, gy: number) => this.get(gx, gy)?.color === g.color;
    let h = 1, v = 1;
    for (let i = x - 1; same(i, y); i--) h++;
    for (let i = x + 1; same(i, y); i++) h++;
    for (let i = y - 1; same(x, i); i--) v++;
    for (let i = y + 1; same(x, i); i++) v++;
    return h >= 3 || v >= 3;
  }

  /** Is swapping a with b productive? Leaves the board unchanged. */
  wouldMatch(a: Gem, b: Gem): boolean {
    if (a.color === BOMB_COLOR || b.color === BOMB_COLOR) return true;
    this.swap(a, b);
    const ok = this.runAt(a.x, a.y) || this.runAt(b.x, b.y);
    this.swap(a, b);
    return ok;
  }

  hasMove(): [Gem, Gem] | null {
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const g = this.get(x, y)!;
        const r = this.get(x + 1, y), u = this.get(x, y + 1);
        if (r && this.wouldMatch(g, r)) return [g, r];
        if (u && this.wouldMatch(g, u)) return [g, u];
      }
    return null;
  }

  /** Rearrange (keeping gems) until there is a move and no standing match. */
  shuffle() {
    const gems = this.cells.filter((g): g is Gem => !!g);
    for (let t = 0; t < 200; t++) {
      for (let i = gems.length - 1; i > 0; i--) {
        const j = Math.floor(this.rnd() * (i + 1));
        [gems[i], gems[j]] = [gems[j], gems[i]];
      }
      gems.forEach((g, i) => this.put(i % W, Math.floor(i / W), g));
      if (t > 100) for (const g of gems) if (g.kind === 0) g.color = this.randColor();
      if (this.findGroups().length === 0 && this.hasMove()) return;
    }
  }
}

/** Dev self-check: `import('./Board').then(m => m.selfTest())` in the console. */
export function selfTest() {
  const b = new Board(mulberry32(7));
  b.fill();
  console.assert(b.findGroups().length === 0 && !!b.hasMove(), 'fill invariant');
  // force a horizontal 4 on row 0 → row blaster
  for (let x = 0; x < 4; x++) b.get(x, 0)!.color = 5;
  b.get(4, 0)!.color = 0;
  b.get(0, 1)!.color = 1; b.get(1, 1)!.color = 2; b.get(2, 1)!.color = 3; b.get(3, 1)!.color = 4;
  const r = b.resolve();
  console.assert(r.created.length >= 1 && r.created.some((g) => g.kind === 1), '4-run makes row blaster');
  b.gravity();
  console.assert(b.cells.every((g) => !!g), 'gravity refills');
  return true;
}
