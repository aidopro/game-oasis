import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { Shell } from '../../shared/shell';
import { Board, W, H, BOMB_COLOR, mulberry32, type Gem } from './Board';
import { buildScene, GemView, GEM_HEX, GEM_Z } from './Scene';
import { Fx } from './Fx';
import { Sfx } from './Audio';
import './style.css';

const ROUND_TIME = 90;
const HINT_AFTER = 5;

// ---------------------------------------------------------------- renderer / post
const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.localClippingEnabled = true;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(36, 1, 0.5, 300);
scene.userData.camera = camera;
const world = buildScene(renderer, scene);
const fx = new Fx(world.board);
const sfx = new Sfx();

const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.22, 0.3, 1.1) // soft: user found the old glow tiring;
composer.addPass(bloom);
composer.addPass(new OutputPass());
const finishPass = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uFlash: { value: 0 }, uAb: { value: 0 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uFlash; uniform float uAb; varying vec2 vUv;
    void main(){ vec2 c = vUv-0.5; vec2 o = c*uAb*0.02;
      vec3 col = vec3(texture2D(tDiffuse, vUv+o).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv-o).b);
      float v = 1.0 - smoothstep(0.35, 0.9, length(c*vec2(1.0,0.9)));
      col *= mix(0.6, 1.0, v); col += vec3(0.9,0.95,1.0)*uFlash;
      gl_FragColor = vec4(col,1.0); }`,
});
composer.addPass(finishPass);

// clip falling gems at the top edge of the board so new gems slide in from under the frame
const clip = new THREE.Plane();
function updateClip() {
  world.board.updateMatrixWorld(true);
  const n = new THREE.Vector3(0, -1, 0).transformDirection(world.board.matrixWorld);
  const p = new THREE.Vector3(0, H / 2 + 0.05, 0).applyMatrix4(world.board.matrixWorld);
  clip.setFromNormalAndCoplanarPoint(n, p);
}
updateClip();
for (const m of [...world.kit.mats, ...world.kit.bandMats]) m.clippingPlanes = [clip];

// ---------------------------------------------------------------- HUD
const hud = document.createElement('div');
hud.className = 'pc-hud';
hud.innerHTML = `
  <div class="pc-panel">
    <div class="pc-block"><span class="pc-label">SCORE</span><b class="pc-score" data-score>0</b></div>
    <div class="pc-block pc-timeblock"><span class="pc-label">TIME</span>
      <div class="pc-time"><div class="pc-bar"><i data-bar></i></div><b data-time>90</b></div></div>
    <div class="pc-block pc-chainblock"><span class="pc-label">CHAIN</span><b class="pc-chain" data-chain>x1</b></div>
  </div>`;
document.body.append(hud);
const $ = (s: string) => hud.querySelector<HTMLElement>(s)!;
const elScore = $('[data-score]'), elTime = $('[data-time]'), elBar = $('[data-bar]'), elChain = $('[data-chain]');
const muteBtn = document.createElement('button');
muteBtn.className = 'pc-mute';
muteBtn.setAttribute('aria-label', '소리 켜기/끄기');
const syncMute = () => (muteBtn.textContent = sfx.muted ? '🔇' : '🔊');
syncMute();
muteBtn.addEventListener('click', () => {
  sfx.unlock();
  sfx.toggleMute();
  syncMute();
});
document.body.append(muteBtn);
const popLayer = document.createElement('div');
popLayer.className = 'pc-pops';
document.body.append(popLayer);

// ---------------------------------------------------------------- game state
type Phase = 'idle' | 'swap' | 'swapback' | 'clear' | 'fall' | 'shuffle' | 'over';
let board: Board;
const views = new Map<number, GemView>();
let phase: Phase = 'idle';
let phaseT = 0;
let swapPair: [Gem, Gem] | null = null;
let pending: [number, number, number, number] | null = null;
let selected: Gem | null = null;
let score = 0, shownScore = 0, timeLeft = ROUND_TIME, chain = 0, maxChain = 0, specials = 0, matches = 0;
let idleT = 0, hinted: GemView[] = [];
let trauma = 0, flash = 0;
let cursorX = 3, cursorY = 3, cursorOn = false;
let started = false;
let seed = (Date.now() & 0xffff) + 1;
const q = new URLSearchParams(location.search);
if (q.has('seed')) seed = +q.get('seed')!;

function addView(g: Gem) {
  const v = new GemView(g, world.kit);
  (v.root.children.filter((c) => c instanceof THREE.Sprite) as THREE.Sprite[]).forEach((s) => (s.material.clippingPlanes = [clip]));
  v.place(g.x, g.y);
  world.gemLayer.add(v.root);
  views.set(g.id, v);
  return v;
}
function removeView(v: GemView) {
  world.gemLayer.remove(v.root);
  v.dispose();
  views.delete(v.gem.id);
}

function reset() {
  for (const v of [...views.values()]) removeView(v);
  fx.clear();
  board = new Board(mulberry32(seed++));
  for (const g of board.fill()) {
    const v = addView(g);
    v.py = g.y + H + 1 + g.x * 0.15; // opening rain-in
    v.falling = true;
  }
  phase = 'fall';
  score = shownScore = 0;
  timeLeft = ROUND_TIME;
  chain = maxChain = specials = matches = 0;
  selected = null;
  pending = null;
  idleT = 0;
  clearHint();
  popLayer.innerHTML = '';
}

const adjacent = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) === 1;

function setSelected(g: Gem | null) {
  if (selected) views.get(selected.id) && (views.get(selected.id)!.selected = false);
  selected = g;
  if (g) {
    views.get(g.id)!.selected = true;
    sfx.select();
  }
}
function clearHint() {
  hinted.forEach((v) => (v.hint = 0));
  hinted = [];
}
function poke() {
  idleT = 0;
  clearHint();
}

function requestSwap(ax: number, ay: number, bx: number, by: number) {
  poke();
  setSelected(null);
  if (timeLeft <= 0) return;
  if (bx < 0 || by < 0 || bx >= W || by >= H) return;
  if (phase !== 'idle') {
    pending = [ax, ay, bx, by]; // buffered, runs as soon as the board settles
    return;
  }
  const a = board.get(ax, ay), b = board.get(bx, by);
  if (!a || !b) return;
  swapPair = [a, b];
  board.swap(a, b);
  views.get(a.id)!.tween(a.x, a.y, 0.17);
  views.get(b.id)!.tween(b.x, b.y, 0.17);
  phase = 'swap';
  phaseT = 0;
  sfx.swap();
}

function popup(text: string, x: number, y: number, cls: string) {
  const el = document.createElement('div');
  el.className = `pc-pop ${cls}`;
  el.textContent = text;
  const p = new THREE.Vector3(x - (W - 1) / 2, y - (H - 1) / 2, GEM_Z + 0.6).applyMatrix4(world.board.matrixWorld).project(camera);
  el.style.left = `${((p.x + 1) / 2) * innerWidth}px`;
  el.style.top = `${((1 - p.y) / 2) * innerHeight}px`;
  popLayer.append(el);
  setTimeout(() => el.remove(), 1300);
}

function resolveStep(focus: Gem[]) {
  const r = board.resolve(focus);
  if (!r.cleared.length) return false;
  chain++;
  matches++;
  maxChain = Math.max(maxChain, chain);
  let gained = r.cleared.length * 10 * chain + r.created.length * 60 + r.activations.length * 120 * chain;
  score += gained;
  let cx = 0, cy = 0;
  for (const g of r.cleared) {
    const v = views.get(g.id);
    if (!v) continue;
    v.dying = 0;
    v.selected = false;
    cx += g.x;
    cy += g.y;
    const hex = g.color === BOMB_COLOR ? 0xffffff : GEM_HEX[g.color];
    fx.shatter(g.x - (W - 1) / 2, g.y - (H - 1) / 2, hex, r.cleared.length > 20 ? 6 : 11, 1 + chain * 0.08);
  }
  cx /= r.cleared.length;
  cy /= r.cleared.length;
  for (const g of r.created) {
    const v = addView(g);
    v.spawnT = 0;
    specials++;
    fx.glints(g.x - (W - 1) / 2, g.y - (H - 1) / 2, g.color === BOMB_COLOR ? 0xffffff : GEM_HEX[g.color], 22, 0, 0.7, true);
    sfx.forge();
  }
  for (const a of r.activations) {
    const lx = a.x - (W - 1) / 2, ly = a.y - (H - 1) / 2;
    const hex = a.color === BOMB_COLOR || a.color >= GEM_HEX.length ? 0xffffff : GEM_HEX[a.color];
    if (a.kind === 1 || a.kind === 3) fx.beam(lx, ly, true, hex);
    if (a.kind === 2 || a.kind === 3) fx.beam(lx, ly, false, hex);
    if (a.kind === 4) {
      fx.ring(lx, ly);
      sfx.bomb();
      flash = 0.35;
      trauma = Math.min(1, trauma + 0.55);
    } else {
      sfx.blast();
      trauma = Math.min(1, trauma + 0.3);
    }
  }
  sfx.match(chain, r.biggest);
  fx.flash(cx - (W - 1) / 2, cy - (H - 1) / 2, 0xffffff, 2 + chain);
  popup(`+${gained}`, cx, cy, chain >= 3 ? 'big' : '');
  if (chain >= 2) {
    const bonus = chain >= 4 ? 2 : 1;
    timeLeft = Math.min(ROUND_TIME, timeLeft + bonus);
    popup(`${chain} 연쇄!`, 3.5, 4.4, 'chain');
    popup(`+${bonus}초`, 3.5, 3.2, 'time');
    sfx.timeBonus();
    if (chain >= 3) trauma = Math.min(1, trauma + 0.12 * chain);
    elChain.classList.remove('bump');
    void elChain.offsetWidth;
    elChain.classList.add('bump');
  }
  phase = 'clear';
  phaseT = 0;
  return true;
}

function afterClear() {
  for (const v of [...views.values()]) if (v.dying >= 0) removeView(v);
  const spawned = board.gravity();
  for (const v of views.values()) {
    if (v.py > v.gem.y + 0.01) {
      v.falling = true;
      v.vy = 0;
    }
  }
  for (const { gem, stack } of spawned) {
    const v = addView(gem);
    v.py = H + stack + 0.2;
    v.falling = true;
  }
  phase = 'fall';
}

function endCascade() {
  chain = 0;
  if (timeLeft <= 0) return finish();
  if (!board.hasMove()) {
    board.shuffle();
    for (const v of views.values()) v.tween(v.gem.x, v.gem.y, 0.55);
    shell.toast('움직일 곳이 없어요 · 섞는 중');
    sfx.shuffle();
    phase = 'shuffle';
    phaseT = 0;
    return;
  }
  phase = 'idle';
  if (pending) {
    const p = pending;
    pending = null;
    requestSwap(...p);
  }
}

function finish() {
  phase = 'over';
  setSelected(null);
  sfx.end();
  sfx.setMusic(false);
  setTimeout(() => void shell.showResult({ score, lines: [`최대 연쇄 x${maxChain}`, `특수 보석 ${specials}개 · 매치 ${matches}회`] }), 900);
}

function step(dt: number) {
  phaseT += dt;
  if (phase !== 'over') {
    const before = timeLeft;
    timeLeft = Math.max(0, timeLeft - dt);
    if (timeLeft <= 10 && Math.ceil(timeLeft) !== Math.ceil(before) && timeLeft > 0) sfx.tick(timeLeft <= 5);
    if (before > 0 && timeLeft <= 0) {
      shell.toast('TIME UP!');
      pending = null;
      if (phase === 'idle') finish();
    }
  }
  switch (phase) {
    case 'swap': {
      if (phaseT < 0.17) break;
      const [a, b] = swapPair!;
      const productive = a.color === BOMB_COLOR || b.color === BOMB_COLOR || board.findGroups().length > 0;
      if (productive) resolveStep([a, b]);
      else {
        board.swap(a, b);
        views.get(a.id)!.tween(a.x, a.y, 0.2);
        views.get(b.id)!.tween(b.x, b.y, 0.2);
        sfx.invalid();
        phase = 'swapback';
        phaseT = 0;
      }
      break;
    }
    case 'swapback':
      if (phaseT >= 0.2) endCascade();
      break;
    case 'clear':
      if (phaseT >= 0.16) afterClear();
      break;
    case 'fall':
    case 'shuffle': {
      let busy = false;
      for (const v of views.values()) if (v.busy) busy = true;
      if (!busy && phaseT > 0.05) {
        if (!resolveStep([])) endCascade();
      }
      break;
    }
    case 'idle':
      idleT += dt;
      if (idleT > HINT_AFTER && !hinted.length && !selected) {
        const mv = board.hasMove();
        if (mv) hinted = mv.map((g) => views.get(g.id)!).filter(Boolean);
        hinted.forEach((v) => (v.hint = 1));
      }
      break;
  }
}

// ---------------------------------------------------------------- input
const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const plane = new THREE.Plane();
const hitP = new THREE.Vector3();
function boardPoint(e: PointerEvent): { x: number; y: number } | null {
  ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const n = new THREE.Vector3(0, 0, 1).transformDirection(world.board.matrixWorld);
  const p = new THREE.Vector3(0, 0, GEM_Z).applyMatrix4(world.board.matrixWorld);
  plane.setFromNormalAndCoplanarPoint(n, p);
  if (!ray.ray.intersectPlane(plane, hitP)) return null;
  world.board.worldToLocal(hitP);
  return { x: hitP.x + (W - 1) / 2, y: hitP.y + (H - 1) / 2 };
}
let drag: { x: number; y: number; px: number; py: number; id: number; done: boolean } | null = null;
canvas.addEventListener('pointerdown', (e) => {
  sfx.unlock();
  if (!shell.playing) return;
  const p = boardPoint(e);
  cursorOn = false;
  if (!p) return;
  const cx = Math.round(p.x), cy = Math.round(p.y);
  if (cx < 0 || cy < 0 || cx >= W || cy >= H) {
    setSelected(null);
    return;
  }
  canvas.setPointerCapture(e.pointerId);
  drag = { x: cx, y: cy, px: p.x, py: p.y, id: e.pointerId, done: false };
  poke();
});
canvas.addEventListener('pointermove', (e) => {
  if (!drag || drag.done || e.pointerId !== drag.id || !shell.playing) return;
  const p = boardPoint(e);
  if (!p) return;
  const dx = p.x - drag.px, dy = p.y - drag.py;
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 0.42) return;
  drag.done = true;
  if (Math.abs(dx) > Math.abs(dy)) requestSwap(drag.x, drag.y, drag.x + Math.sign(dx), drag.y);
  else requestSwap(drag.x, drag.y, drag.x, drag.y + Math.sign(dy));
});
const endDrag = (e: PointerEvent) => {
  if (!drag || e.pointerId !== drag.id) return;
  const d = drag;
  drag = null;
  if (d.done || !shell.playing || timeLeft <= 0) return;
  const g = board.get(d.x, d.y);
  if (!g) return;
  if (selected && selected !== g && adjacent(selected, g)) requestSwap(selected.x, selected.y, g.x, g.y);
  else setSelected(selected === g ? null : g);
};
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', (e) => drag && e.pointerId === drag.id && (drag = null));

addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (k === 'm') {
    sfx.unlock();
    sfx.toggleMute();
    syncMute();
    return;
  }
  if (!shell.playing) return;
  const dirs: Record<string, [number, number]> = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, 1], arrowdown: [0, -1] };
  const d = dirs[k];
  if (d) {
    e.preventDefault();
    poke();
    if (!cursorOn) {
      cursorOn = true;
      return;
    }
    if (selected) requestSwap(selected.x, selected.y, selected.x + d[0], selected.y + d[1]);
    else {
      cursorX = THREE.MathUtils.clamp(cursorX + d[0], 0, W - 1);
      cursorY = THREE.MathUtils.clamp(cursorY + d[1], 0, H - 1);
    }
  } else if (k === ' ' || k === 'enter') {
    e.preventDefault();
    poke();
    cursorOn = true;
    const g = board.get(cursorX, cursorY);
    if (g) setSelected(selected === g ? null : g);
  }
});

// ---------------------------------------------------------------- shell
const shell = new Shell({
  gameId: 'prism-cascade',
  onStart() {
    sfx.unlock();
    sfx.setMusic(true);
    if (!started) started = true;
    reset();
  },
  onPause() {
    drag = null;
  },
  onResume() {
    sfx.unlock();
  },
  onRestart() {
    sfx.unlock();
    sfx.setMusic(true);
    reset();
  },
});

// attract mode board behind the intro card
board = new Board(mulberry32(99));
for (const g of board.fill()) addView(g);

// ---------------------------------------------------------------- loop
const basePos = new THREE.Vector3();
const look = new THREE.Vector3();
function resize() {
  const w = innerWidth, h = innerHeight;
  const dpr = Math.min(devicePixelRatio || 1, 2);
  renderer.setPixelRatio(dpr);
  renderer.setSize(w, h, false);
  composer.setPixelRatio(dpr);
  composer.setSize(w, h);
  bloom.resolution.set(w * dpr * 0.5, h * dpr * 0.5);
  const aspect = w / h;
  camera.aspect = aspect;
  // landscape: HUD lives on the left, so shift the board right a bit; portrait: HUD on top, board lower
  const portrait = aspect < 0.9;
  camera.fov = portrait ? 40 : 34;
  camera.updateProjectionMatrix();
  const tv = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const halfW = 5.8, halfH = 6.9;
  const hudW = portrait ? 0 : Math.min(0.3, 230 / w); // fraction of width eaten by the HUD column
  const hudH = portrait ? Math.min(0.2, 150 / h) : 0;
  const dW = halfW / (tv * aspect * (1 - hudW * 1.6));
  const dH = halfH / (tv * (1 - hudH * 1.4));
  const d = Math.max(dW, dH) * 1.03;
  const shiftX = portrait ? 0 : -hudW * tv * aspect * d * 0.9;
  const shiftY = portrait ? hudH * tv * d * 0.55 : 0.2;
  look.set(shiftX, shiftY, 0);
  basePos.set(shiftX, shiftY + 0.9, d);
  fx.setPixelScale(h * dpr * 0.5 / tv);
}
addEventListener('resize', resize);
resize();

let last = performance.now();
let time = 0;
const camTmp = new THREE.Vector3();
function frame() {
  const now = performance.now();
  const dt = Math.min((now - last) / 1000, 1 / 30);
  last = now;
  time += dt;
  if (shell.playing) {
    step(dt);
    for (const v of views.values()) v.update(dt, time);
    fx.update(dt);
  } else if (shell.state === 'intro') {
    for (const v of views.values()) v.update(dt, time);
  }
  world.update(dt, time);
  // keyboard cursor
  world.cursor.visible = cursorOn && shell.playing;
  if (cursorOn) {
    world.cursor.position.x = cursorX - (W - 1) / 2;
    world.cursor.position.y = cursorY - (H - 1) / 2;
    (world.cursor.material as THREE.MeshBasicMaterial).opacity = 0.65 + Math.sin(time * 8) * 0.35;
  }
  // camera: gentle breathing + trauma shake
  trauma = Math.max(0, trauma - dt * 1.6);
  const sh = trauma * trauma;
  camTmp.copy(basePos);
  camTmp.x += Math.sin(time * 0.31) * 0.25 + Math.sin(time * 47) * sh * 0.35;
  camTmp.y += Math.sin(time * 0.23) * 0.18 + Math.sin(time * 53 + 1) * sh * 0.35;
  camera.position.copy(camTmp);
  camera.lookAt(look);
  camera.rotation.z += Math.sin(time * 41) * sh * 0.01;
  flash = Math.max(0, flash - dt * 2.5);
  finishPass.uniforms.uFlash.value = flash * 0.12;
  finishPass.uniforms.uAb.value = sh * 0.8;
  // HUD
  shownScore += (score - shownScore) * Math.min(1, dt * 10);
  if (Math.abs(score - shownScore) < 1) shownScore = score;
  elScore.textContent = Math.round(shownScore).toLocaleString('ko-KR');
  elTime.textContent = Math.ceil(timeLeft).toString();
  elBar.style.transform = `scaleX(${timeLeft / ROUND_TIME})`;
  hud.classList.toggle('low', timeLeft <= 10 && shell.state === 'play');
  elChain.textContent = `x${Math.max(1, chain)}`;
  composer.render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// test / debug hooks (real input is still driven through pointer events)
if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__PC__ = {
  get phase() {
    return phase;
  },
  get score() {
    return score;
  },
  get maxChain() {
    return maxChain;
  },
  setTime(t: number) {
    timeLeft = t;
  },
  /** screen-space centre of a cell (CSS px) */
  cellToScreen(x: number, y: number) {
    const p = new THREE.Vector3(x - (W - 1) / 2, y - (H - 1) / 2, GEM_Z).applyMatrix4(world.board.matrixWorld).project(camera);
    return { x: ((p.x + 1) / 2) * innerWidth, y: ((1 - p.y) / 2) * innerHeight };
  },
  findMove() {
    const m = board.hasMove();
    return m && m.map((g) => ({ x: g.x, y: g.y }));
  },
};
