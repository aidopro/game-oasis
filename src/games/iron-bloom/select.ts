import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Fighter } from './fighter';
import { ROSTER, type Char } from './roster';

const hex = (n: number) => '#' + n.toString(16).padStart(6, '0');
const STAT_LABEL: [keyof Char['stats'], string][] = [['spd', '스피드'], ['pow', '파워'], ['def', '방어'], ['sp', '필살']];

/**
 * Renders the real in-game models to images: bust portraits for the select cards and a full-body lineup sheet.
 * Uses its own small renderer that is created on demand and released right after.
 */
function snapshot<T>(fn: (shoot: (c: Char, w: number, h: number, mode: 'bust' | 'full') => HTMLCanvasElement) => T): T {
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  r.outputColorSpace = THREE.SRGBColorSpace;
  r.toneMapping = THREE.ACESFilmicToneMapping;
  r.toneMappingExposure = 1.1;
  r.setPixelRatio(1);
  const scene = new THREE.Scene();
  const pm = new THREE.PMREMGenerator(r);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.55;
  scene.add(new THREE.HemisphereLight(0xffe8d8, 0x40305a, 1.2));
  const key = new THREE.DirectionalLight(0xfff0e0, 2.4);
  key.position.set(2, 4, 5);
  const rim = new THREE.DirectionalLight(0xb8a0ff, 2.2);
  rim.position.set(-3, 2, -3);
  scene.add(key, rim);
  const cam = new THREE.PerspectiveCamera(28, 1, 0.05, 50);
  const v = new THREE.Vector3();
  const box = new THREE.Box3();
  const shoot = (c: Char, w: number, h: number, mode: 'bust' | 'full') => {
    const f = new Fighter(c.frame);
    f.reset(0, 1);
    f.animate(0.5, 0); // settle into the idle stance with the idle face drawn
    f.mech.root.rotation.y = -Math.PI / 2 + 0.42;
    scene.add(f.mech.root);
    f.mech.root.updateMatrixWorld(true);
    cam.aspect = w / h;
    if (mode === 'bust') {
      f.mech.head.getWorldPosition(v);
      v.y += 0.36 * (c.frame.H ?? 1);
      cam.fov = 30;
      cam.position.set(v.x + 0.35, v.y + 0.12, v.z + 2.25);
    } else {
      box.setFromObject(f.mech.root);
      box.getCenter(v);
      const hgt = box.max.y - box.min.y;
      cam.fov = 26;
      cam.position.set(v.x + 0.5, v.y + 0.25, v.z + (hgt * 0.62) / Math.tan((13 * Math.PI) / 180) + 0.2);
    }
    cam.updateProjectionMatrix();
    cam.lookAt(v);
    r.setSize(w, h, false);
    r.render(scene, cam);
    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    out.getContext('2d')!.drawImage(r.domElement, 0, 0);
    scene.remove(f.mech.root);
    f.mech.dispose();
    return out;
  };
  try {
    return fn(shoot);
  } finally {
    pm.dispose();
    (scene.environment as THREE.Texture).dispose();
    r.dispose();
    r.forceContextLoss();
  }
}

/** Design sheet: every roster character side by side with name, role, identity and stat bars. Returns a PNG data URL. */
export function rosterLineup(W = 1800, H = 700): string {
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d')!;
  const bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#2a1d3f');
  bg.addColorStop(1, '#4a2a48');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  const font = "'Pretendard','Apple SD Gothic Neo','Malgun Gothic',system-ui,sans-serif";
  g.fillStyle = '#ffe9c8';
  g.font = `900 34px ${font}`;
  g.fillText('IRON BLOOM · 캐릭터 시안', 40, 56);
  g.fillStyle = 'rgba(255,233,200,0.6)';
  g.font = `600 16px ${font}`;
  g.fillText('플레이어블 로스터 6종 · 인게임 3D 모델 렌더', 44, 84);
  const n = ROSTER.length;
  const cw = (W - 80) / n;
  snapshot((shoot) => {
    ROSTER.forEach((c, i) => {
      const x = 40 + i * cw;
      // soft colour pedestal
      const glow = g.createRadialGradient(x + cw / 2, 470, 10, x + cw / 2, 470, cw * 0.55);
      glow.addColorStop(0, hex(c.frame.base) + '66');
      glow.addColorStop(1, hex(c.frame.base) + '00');
      g.fillStyle = glow;
      g.fillRect(x, 110, cw, 420);
      g.drawImage(shoot(c, Math.round(cw), 420, 'full'), x, 105);
      g.textAlign = 'center';
      g.fillStyle = '#fff';
      g.font = `900 40px ${font}`;
      g.fillText(c.frame.name, x + cw / 2, 562);
      g.fillStyle = hex(c.frame.glow);
      g.font = `800 14px ${font}`;
      g.fillText(`${c.en} · ${c.frame.tag}`, x + cw / 2, 586);
      g.fillStyle = 'rgba(255,240,220,0.8)';
      g.font = `600 13px ${font}`;
      g.fillText(c.sig, x + cw / 2, 610);
      g.textAlign = 'left';
      STAT_LABEL.forEach(([k, label], j) => {
        const y = 628 + (j % 2) * 20;
        const sx = x + 22 + Math.floor(j / 2) * (cw / 2 - 10);
        g.fillStyle = 'rgba(255,240,220,0.65)';
        g.font = `700 11px ${font}`;
        g.fillText(label, sx, y + 9);
        for (let s = 0; s < 5; s++) {
          g.fillStyle = s < c.stats[k] ? hex(c.frame.glow) : 'rgba(255,255,255,0.14)';
          g.fillRect(sx + 40 + s * 15, y, 12, 9);
        }
      });
    });
  });
  return cv.toDataURL('image/png');
}

type SelectOpts = {
  canAct(): boolean;
  onHighlight(i: number): void;
  onConfirm(i: number): void;
};

/** Character-select overlay: card grid with real-model portraits, info + stat bars; keyboard, mouse and touch. */
export class CharSelect {
  readonly el = document.createElement('section');
  private cards: HTMLButtonElement[] = [];
  private idx = 0;
  private openedAt = 0;
  private built = false;
  open = false;

  constructor(private o: SelectOpts) {
    this.el.className = 'ib-sel ib-off';
    this.el.innerHTML = `
      <header class="ib-sel-head"><p>CHARACTER SELECT</p><h2>캐릭터 선택</h2></header>
      <div class="ib-sel-panel">
        <div class="ib-sel-info" data-info></div>
        <div class="ib-grid" data-grid role="listbox" aria-label="캐릭터"></div>
        <button class="oz-btn oz-primary ib-go" data-go>이 캐릭터로 시작 <kbd>Enter</kbd></button>
        <p class="ib-sel-hint">←→↑↓ / A·D 선택 · Enter / J 결정</p>
      </div>`;
    document.body.append(this.el);
    this.el.querySelector('[data-go]')!.addEventListener('click', () => this.confirm());
    addEventListener('keydown', (e) => {
      if (!this.open || !this.o.canAct() || e.timeStamp <= this.openedAt || e.repeat) return;
      const step: Record<string, number> = { ArrowLeft: -1, KeyA: -1, ArrowRight: 1, KeyD: 1, ArrowUp: -3, KeyW: -3, ArrowDown: 3, KeyS: 3 };
      if (e.code in step) {
        e.preventDefault();
        this.highlight((this.idx + step[e.code] + ROSTER.length) % ROSTER.length);
      } else if (e.code === 'Enter' || e.code === 'KeyJ' || e.code === 'Space') {
        e.preventDefault();
        this.confirm();
      }
    });
  }

  private build() {
    this.built = true;
    const grid = this.el.querySelector('[data-grid]')!;
    const portraits = snapshot((shoot) => ROSTER.map((c) => shoot(c, 192, 192, 'bust').toDataURL('image/png')));
    ROSTER.forEach((c, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ib-card';
      b.setAttribute('role', 'option');
      b.style.setProperty('--c', hex(c.frame.base));
      b.style.setProperty('--g', hex(c.frame.glow));
      b.innerHTML = `<img alt="" src="${portraits[i]}" draggable="false"><b>${c.frame.name}</b><small>${c.frame.tag}</small>`;
      // first tap/click highlights, a second one on the same card confirms
      b.addEventListener('click', () => (i === this.idx ? this.confirm() : this.highlight(i)));
      grid.append(b);
      this.cards.push(b);
    });
  }

  show(i: number) {
    if (!this.built) this.build();
    this.open = true;
    this.openedAt = performance.now();
    this.el.classList.remove('ib-off');
    document.body.classList.add('ib-selecting'); // hides the fight touch pad underneath
    this.highlight(i, true);
  }

  hide() {
    this.open = false;
    this.el.classList.add('ib-off');
    document.body.classList.remove('ib-selecting');
  }

  get index() {
    return this.idx;
  }

  highlight(i: number, force = false) {
    if (i === this.idx && !force) return;
    this.idx = i;
    const c = ROSTER[i];
    this.cards.forEach((b, k) => {
      b.classList.toggle('on', k === i);
      b.setAttribute('aria-selected', String(k === i));
    });
    this.el.style.setProperty('--g', hex(c.frame.glow));
    const bars = STAT_LABEL.map(
      ([k, label]) => `<div class="ib-stat"><span>${label}</span><i>${[0, 1, 2, 3, 4].map((s) => `<u class="${s < c.stats[k] ? 'on' : ''}"></u>`).join('')}</i></div>`,
    ).join('');
    this.el.querySelector('[data-info]')!.innerHTML = `
      <div class="ib-sel-name"><b>${c.frame.name}</b><small>${c.en} · ${c.frame.tag}</small></div>
      <p class="ib-sel-line">${c.line}</p>
      <div class="ib-stats">${bars}</div>
      <p class="ib-sel-sig">★ ${c.sig}</p>`;
    this.o.onHighlight(i);
  }

  private confirm() {
    if (!this.open || !this.o.canAct()) return;
    this.hide();
    this.o.onConfirm(this.idx);
  }
}
