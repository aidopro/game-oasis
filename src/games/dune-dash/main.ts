import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { Shell } from '../../shared/shell';
import { buildWorld, LANE, glowTex } from './World';
import { Track, HIT, GAP_LEN, type Ent } from './Entities';
import { Runner, type Pose } from './Runner';
import { DashAudio } from './Audio';
import './style.css';

// ---------------------------------------------------------------- tuning
const LANE_TIME = 0.12;
const GRAVITY = 40;
const JUMP_V = 13.6; // apex ≈ 2.3 m, airtime ≈ 0.68 s
const FAST_FALL = 110;
const SLIDE_TIME = 0.72;
const COYOTE = 0.1;
const JUMP_BUFFER = 0.16;
const MAGNET_TIME = 10;
const SPEED_MIN = 15;
const SPEED_MAX = 36;

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- renderer
const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.9;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 700);
const world = buildWorld(scene, renderer);
const q = new URLSearchParams(location.search);
let seed = q.has('seed') ? +q.get('seed')! : Date.now() & 0xffff;
let rnd = mulberry32(seed);
const track = new Track(scene, () => rnd());
const runner = new Runner();
scene.add(runner.root);
const audio = new DashAudio();

const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.32, 0.3, 1.05);
composer.addPass(bloom);
composer.addPass(new OutputPass());
const post = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uT: { value: 0 }, uSpeed: { value: 0 }, uFlash: { value: new THREE.Vector4() }, uHorizon: { value: 0.6 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uT; uniform float uSpeed; uniform vec4 uFlash; uniform float uHorizon; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
    float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
    void main(){
      vec2 uv = vUv;
      // heat haze shimmer in a band around the horizon
      float band = exp(-pow((uv.y - uHorizon) * 9.0, 2.0));
      uv.x += (n(vec2(uv.x*30.0, uv.y*60.0 - uT*3.0)) - 0.5) * 0.006 * band;
      uv.y += (n(vec2(uv.x*24.0 + 7.0, uv.y*50.0 - uT*2.5)) - 0.5) * 0.004 * band;
      vec2 c = uv - vec2(0.5, 0.55);
      vec3 col = texture2D(tDiffuse, uv).rgb;
      // speed: short radial blur toward the vanishing point
      if (uSpeed > 0.01) {
        vec3 acc = col;
        for (int i = 1; i < 4; i++) acc += texture2D(tDiffuse, uv - c * float(i) * 0.012 * uSpeed).rgb;
        col = mix(col, acc / 4.0, smoothstep(0.15, 0.6, length(c)));
      }
      // grade: warm highlights, slightly teal shadows
      float l = dot(col, vec3(0.299,0.587,0.114));
      col = mix(col * vec3(0.92,0.98,1.04), col * vec3(1.05,0.99,0.9), smoothstep(0.1, 0.7, l));
      float v = 1.0 - smoothstep(0.42, 0.95, length(c * vec2(1.0, 1.15)));
      col *= mix(0.62, 1.0, v);
      col = mix(col, uFlash.rgb, uFlash.a);
      gl_FragColor = vec4(col, 1.0);
    }`,
});
composer.addPass(post);

// ---------------------------------------------------------------- particles (dust + glints)
class Particles {
  private n: number;
  private p: Float32Array;
  private v: Float32Array;
  private c: Float32Array;
  private s: Float32Array;
  private life: Float32Array;
  private max: Float32Array;
  private grow: Float32Array;
  private geo = new THREE.BufferGeometry();
  private i = 0;
  readonly mat: THREE.ShaderMaterial;
  constructor(n: number, additive: boolean) {
    this.n = n;
    this.p = new Float32Array(n * 3);
    this.v = new Float32Array(n * 3);
    this.c = new Float32Array(n * 4);
    this.s = new Float32Array(n);
    this.life = new Float32Array(n);
    this.max = new Float32Array(n).fill(1);
    this.grow = new Float32Array(n);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.p, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.c, 4).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('size', new THREE.BufferAttribute(this.s, 1).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: glowTex }, uScale: { value: 400 } },
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: `attribute float size; attribute vec4 color; uniform float uScale; varying vec4 vC;
        void main(){ vC = color; vec4 mv = modelViewMatrix*vec4(position,1.); gl_PointSize = size*uScale/-mv.z; gl_Position = projectionMatrix*mv; }`,
      fragmentShader: `uniform sampler2D uMap; varying vec4 vC; void main(){ float a = texture2D(uMap, gl_PointCoord).a * vC.a; gl_FragColor = vec4(vC.rgb * ${additive ? 'a' : '1.0'}, a); }`,
    });
    const pts = new THREE.Points(this.geo, this.mat);
    pts.frustumCulled = false;
    pts.renderOrder = 3;
    scene.add(pts);
  }
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, r: number, g: number, b: number, a: number, size: number, life: number, grow = 0) {
    const i = this.i;
    this.i = (this.i + 1) % this.n;
    this.p.set([x, y, z], i * 3);
    this.v.set([vx, vy, vz], i * 3);
    this.c.set([r, g, b, a], i * 4);
    this.s[i] = size;
    this.life[i] = this.max[i] = life;
    this.grow[i] = grow;
  }
  update(dt: number, scroll: number, gravity: number) {
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) {
        this.s[i] = 0;
        continue;
      }
      this.life[i] -= dt;
      const o = i * 3;
      this.v[o + 1] -= gravity * dt;
      this.p[o] += this.v[o] * dt;
      this.p[o + 1] += this.v[o + 1] * dt;
      this.p[o + 2] += (this.v[o + 2] + scroll) * dt;
      this.v[o] *= 1 - dt * 2;
      this.v[o + 2] *= 1 - dt * 2;
      this.s[i] += this.grow[i] * dt;
      const f = Math.max(0, this.life[i] / this.max[i]);
      this.c[i * 4 + 3] = Math.min(this.c[i * 4 + 3], f);
      if (this.life[i] <= 0) this.s[i] = 0;
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
    this.geo.attributes.size.needsUpdate = true;
  }
  clear() {
    this.life.fill(0);
  }
}
const dust = new Particles(260, false);
const sparks = new Particles(300, true);

// ---------------------------------------------------------------- HUD
const hud = document.createElement('div');
hud.className = 'dd-hud';
hud.innerHTML = `
  <div class="dd-score"><b data-score>0</b><span>SCORE</span></div>
  <div class="dd-stats"><span class="dd-dist" data-dist>0 m</span><span class="dd-gems"><i></i><b data-gems>0</b></span></div>
  <div class="dd-powers"><div class="dd-pow mag" data-mag><em></em>자석</div><div class="dd-pow shd" data-shd>방패</div></div>`;
document.body.append(hud);
const $ = (s: string) => hud.querySelector<HTMLElement>(s)!;
const elScore = $('[data-score]'), elDist = $('[data-dist]'), elGems = $('[data-gems]'), elMag = $('[data-mag]'), elShd = $('[data-shd]');
const muteBtn = document.createElement('button');
muteBtn.className = 'dd-mute';
muteBtn.setAttribute('aria-label', '소리 켜기/끄기');
const syncMute = () => (muteBtn.textContent = audio.muted ? '🔇' : '🔊');
syncMute();
muteBtn.addEventListener('click', () => {
  audio.unlock();
  audio.toggleMute();
  syncMute();
});
document.body.append(muteBtn);
const hintEl = document.createElement('div');
hintEl.className = 'dd-hint';
document.body.append(hintEl);

// ---------------------------------------------------------------- state
let mode: 'run' | 'crash' | 'fall' | 'over' = 'run';
let modeT = 0;
let dist = 0, speed = SPEED_MIN, speedMul = 1, crystals = 0;
let lane = 0, laneFrom = 0, laneT = 1, x = 0;
let y = 0, vy = 0, grounded = true, coyote = COYOTE, jumpBuf = 0, slideT = 0, slideQueued = false;
let stumbleT = 0, lastStumble = -99, magnetT = 0, shield = false;
let trauma = 0, flashA = 0, time = 0, playT = 0;
const flashCol = new THREE.Color();
const hitSet = new Set<Ent>();
let lastStride = 0;

function reset() {
  rnd = mulberry32(seed++);
  track.reset();
  dust.clear();
  sparks.clear();
  hitSet.clear();
  mode = 'run';
  modeT = 0;
  dist = 0;
  speed = SPEED_MIN;
  speedMul = 1;
  crystals = 0;
  lane = laneFrom = 0;
  laneT = 1;
  x = 0;
  y = vy = 0;
  grounded = true;
  coyote = COYOTE;
  jumpBuf = slideT = 0;
  slideQueued = false;
  stumbleT = 0;
  lastStumble = -99;
  magnetT = 0;
  shield = false;
  playT = 0;
  runner.root.rotation.set(0, 0, 0);
  hintEl.classList.remove('show');
}

// ---------------------------------------------------------------- actions (never dropped: lane taps always apply, jump/slide buffer)
function moveLane(d: number) {
  if (mode !== 'run' || !shell.playing) return;
  const nl = THREE.MathUtils.clamp(lane + d, -1, 1);
  if (nl === lane) {
    trauma = Math.min(1, trauma + 0.08); // bump the wall: tiny feedback
    return;
  }
  laneFrom = x / LANE;
  lane = nl;
  laneT = 0;
  audio.lane();
}
function jump() {
  if (mode !== 'run' || !shell.playing) return;
  jumpBuf = JUMP_BUFFER;
  slideQueued = false;
}
function slide() {
  if (mode !== 'run' || !shell.playing) return;
  jumpBuf = 0;
  if (grounded) startSlide();
  else {
    slideQueued = true;
    vy = Math.min(vy, -6);
  }
}
function startSlide() {
  slideT = SLIDE_TIME;
  slideQueued = false;
  audio.slide();
  for (let i = 0; i < 8; i++) dust.emit(x + (Math.random() - 0.5) * 0.6, 0.15, 0.2, (Math.random() - 0.5) * 2, 1 + Math.random() * 1.5, 2 + Math.random() * 2, 0.85, 0.68, 0.5, 0.6, 0.6, 0.6, 1.5);
}

addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (k === 'm') {
    audio.unlock();
    audio.toggleMute();
    syncMute();
    return;
  }
  if (!shell.playing) return;
  if (['arrowleft', 'arrowright', 'arrowup', 'arrowdown', ' '].includes(k)) e.preventDefault();
  if (e.repeat) return;
  if (k === 'a' || k === 'arrowleft') moveLane(-1);
  else if (k === 'd' || k === 'arrowright') moveLane(1);
  else if (k === 'w' || k === 'arrowup' || k === ' ') jump();
  else if (k === 's' || k === 'arrowdown') slide();
});

// swipe anywhere (fires as soon as the finger passes the threshold — no waiting for release)
let sw: { id: number; x: number; y: number; fired: boolean } | null = null;
canvas.addEventListener('pointerdown', (e) => {
  audio.unlock();
  sw = { id: e.pointerId, x: e.clientX, y: e.clientY, fired: false };
});
canvas.addEventListener('pointermove', (e) => {
  if (!sw || sw.id !== e.pointerId || sw.fired) return;
  const dx = e.clientX - sw.x, dy = e.clientY - sw.y;
  const th = Math.max(22, Math.min(innerWidth, innerHeight) * 0.045);
  if (Math.hypot(dx, dy) < th) return;
  sw.fired = true;
  if (Math.abs(dx) > Math.abs(dy)) moveLane(Math.sign(dx));
  else if (dy < 0) jump();
  else slide();
});
const swEnd = (e: PointerEvent) => sw && sw.id === e.pointerId && (sw = null);
canvas.addEventListener('pointerup', swEnd);
canvas.addEventListener('pointercancel', swEnd);

// ---------------------------------------------------------------- shell
const shell = new Shell({
  gameId: 'dune-dash',
  onStart() {
    audio.unlock();
    audio.setMusic(true);
    reset();
    hintEl.textContent = matchMedia('(pointer: coarse)').matches ? '← → 스와이프로 차선 · ↑ 점프 · ↓ 슬라이드' : 'A/D 차선 · W/Space 점프 · S 슬라이드';
    hintEl.classList.add('show');
    setTimeout(() => hintEl.classList.remove('show'), 3200);
  },
  onPause() {
    sw = null;
  },
  onResume() {
    audio.unlock();
  },
  onRestart() {
    audio.unlock();
    audio.setMusic(true);
    reset();
  },
});

function gameOver() {
  mode = 'over';
  const d = Math.floor(dist);
  void shell.showResult({ score: d + crystals * 10, lines: [`${d.toLocaleString('ko-KR')} m`, `수정 ${crystals}개`] });
}

function crash(reason: 'hit' | 'fall') {
  if (mode !== 'run') return;
  mode = reason === 'hit' ? 'crash' : 'fall';
  modeT = 0;
  trauma = 1;
  flashCol.setRGB(1, 0.35, 0.2);
  flashA = reason === 'hit' ? 0.45 : 0.2;
  if (reason === 'hit') {
    audio.crash();
    for (let i = 0; i < 24; i++) dust.emit(x, 0.8, -0.3, (Math.random() - 0.5) * 6, Math.random() * 5, (Math.random() - 0.5) * 4, 0.85, 0.66, 0.48, 0.8, 0.8, 0.9, 2);
  } else audio.fall();
}

function stumble() {
  if (playT - lastStumble < 4) return crash('hit');
  lastStumble = playT;
  stumbleT = 0.75;
  speedMul = 0.55;
  // bounce back toward where we came from
  const back = Math.round(laneFrom);
  laneFrom = x / LANE;
  lane = THREE.MathUtils.clamp(back, -1, 1);
  laneT = 0;
  trauma = Math.min(1, trauma + 0.55);
  flashCol.setRGB(1, 0.6, 0.3);
  flashA = 0.22;
  audio.stumble();
  shell.toast('휘청! 한 번 더 부딪히면 끝');
}

function burst(px: number, py: number, pz: number, r: number, g: number, b: number, n: number, sp = 4) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, e = Math.random() * Math.PI - Math.PI / 2;
    sparks.emit(px, py, pz, Math.cos(a) * Math.cos(e) * sp, Math.sin(e) * sp + 1.5, Math.sin(a) * Math.cos(e) * sp, r, g, b, 1, 0.35 + Math.random() * 0.3, 0.35 + Math.random() * 0.35);
  }
}

// ---------------------------------------------------------------- simulation
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
function simulate(dt: number) {
  playT += dt;
  modeT += dt;
  if (mode === 'crash') {
    speed = Math.max(0, speed - dt * 60);
    dist += speed * dt;
    if (modeT > 1.3) gameOver();
    return;
  }
  if (mode === 'fall') {
    vy -= GRAVITY * dt;
    y += vy * dt;
    speed = Math.max(0, speed - dt * 25);
    dist += speed * dt;
    if (modeT > 1.1) gameOver();
    return;
  }
  if (mode !== 'run') return;
  const diff = Math.min(1, dist / 1700);
  speedMul = Math.min(1, speedMul + dt * 0.35);
  speed = THREE.MathUtils.lerp(SPEED_MIN, SPEED_MAX, easeOut(diff)) * speedMul;
  dist += speed * dt;

  // lateral
  laneT = Math.min(1, laneT + dt / LANE_TIME);
  x = THREE.MathUtils.lerp(laneFrom * LANE, lane * LANE, easeOut(laneT));

  // ground under feet (gaps)
  let overGap = false;
  for (const e of track.ents) {
    if (!e.active || e.kind !== 'gap') continue;
    const z = dist - e.s;
    if (Math.abs(z) < GAP_LEN / 2 - 0.2 && Math.abs(x - e.lane * LANE) < 0.85) overGap = true;
  }
  if (grounded) {
    if (overGap) coyote -= dt;
    else coyote = COYOTE;
    if (coyote <= 0) {
      grounded = false;
      vy = 0;
      slideT = 0;
    }
  }
  jumpBuf -= dt;
  if (jumpBuf > 0 && grounded) {
    jumpBuf = 0;
    grounded = false;
    vy = JUMP_V;
    slideT = 0;
    audio.jump();
    for (let i = 0; i < 6; i++) dust.emit(x, 0.1, 0.1, (Math.random() - 0.5) * 2, 0.5, 1.5, 0.85, 0.7, 0.5, 0.5, 0.5, 0.5, 1.2);
  }
  if (!grounded) {
    vy -= (slideQueued ? FAST_FALL : GRAVITY) * dt;
    y += vy * dt;
    if (y <= 0 && !overGap && vy <= 0) {
      y = 0;
      grounded = true;
      coyote = COYOTE;
      if (vy < -8) {
        audio.land();
        for (let i = 0; i < 10; i++) {
          const a = Math.random() * Math.PI * 2;
          dust.emit(x + Math.cos(a) * 0.3, 0.1, Math.sin(a) * 0.3, Math.cos(a) * 2.5, 0.6, Math.sin(a) * 2.5, 0.86, 0.7, 0.5, 0.55, 0.5, 0.55, 1.6);
        }
      }
      vy = 0;
      if (slideQueued) startSlide();
      if (jumpBuf > 0) {
        // buffered jump fires on the landing frame
        jumpBuf = 0;
        grounded = false;
        vy = JUMP_V;
        audio.jump();
      }
    } else if (y < -1.2) {
      crash('fall');
      return;
    }
  }
  slideT = Math.max(0, slideT - dt);
  stumbleT = Math.max(0, stumbleT - dt);
  magnetT = Math.max(0, magnetT - dt);

  // collisions
  const sliding = slideT > 0;
  const pH = sliding ? 0.78 : 1.72;
  const pL = x - 0.32, pR = x + 0.32;
  for (const e of track.ents) {
    if (!e.active) continue;
    const z = dist - e.s;
    if (e.kind === 'wall' || e.kind === 'beam' || e.kind === 'pillar') {
      if (hitSet.has(e)) continue;
      const [hx, y0, y1, hz] = HIT[e.kind];
      if (Math.abs(z) > hz + 0.25) continue;
      const oL = e.lane * LANE - hx, oR = e.lane * LANE + hx;
      const ox = Math.min(pR, oR) - Math.max(pL, oL);
      if (ox <= 0) continue;
      if (y + pH <= y0 || y >= y1) continue;
      hitSet.add(e);
      if (shield) {
        shield = false;
        e.mesh.visible = false;
        audio.shieldBreak();
        trauma = Math.min(1, trauma + 0.5);
        flashCol.setRGB(0.4, 0.7, 1);
        flashA = 0.35;
        burst(e.lane * LANE, 1, z, 0.4, 0.8, 1.6, 40, 7);
        burst(e.lane * LANE, 1, z, 1.6, 1.1, 0.6, 30, 5);
        continue;
      }
      const clipped = (laneT < 1 && ox < 0.55) || ox < 0.3;
      if (clipped) stumble();
      else crash('hit');
      if (mode !== 'run') return;
    } else if (e.kind === 'crystal' || e.kind === 'magnet' || e.kind === 'shield') {
      const ex = e.pull > 0 ? e.px : e.lane * LANE;
      const ey = e.pull > 0 ? e.py : e.y;
      if (e.kind === 'crystal' && magnetT > 0 && z > -16 && z < 0.5 && e.pull <= 0) {
        e.pull = 1;
        e.px = ex;
        e.py = ey;
      }
      if (e.pull > 0) {
        const k = 1 - Math.exp(-dt * 14);
        e.px += (x - e.px) * k;
        e.py += (y + 1 - e.py) * k;
        e.s += (dist - e.s) * k; // pull along z too
      }
      const zz = dist - e.s;
      if (Math.abs(zz) < 0.9 && Math.abs(ex - x) < 1.05 && ey > y - 0.4 && ey < y + pH + 0.5) {
        e.active = false;
        e.mesh.visible = false;
        if (e.kind === 'crystal') {
          crystals++;
          audio.crystal();
          burst(ex, ey, zz, 0.5, 1.6, 2.2, 10, 3);
          elGems.parentElement!.classList.remove('pop');
          void elGems.offsetWidth;
          elGems.parentElement!.classList.add('pop');
        } else {
          audio.power();
          burst(ex, ey, zz, e.kind === 'magnet' ? 2 : 0.6, e.kind === 'magnet' ? 0.6 : 1.1, e.kind === 'magnet' ? 0.6 : 2.2, 36, 5);
          if (e.kind === 'magnet') {
            magnetT = MAGNET_TIME;
            shell.toast('자석! 수정을 끌어당겨요');
          } else {
            shield = true;
            shell.toast('방패! 한 번 막아줘요');
          }
        }
      }
    }
  }

  // footsteps + dust kick
  if (grounded && !sliding && stumbleT <= 0 && runner.stride !== lastStride) {
    lastStride = runner.stride;
    audio.step_();
    dust.emit(x + runner.stride * 0.1, 0.06, 0.25, (Math.random() - 0.5), 0.6 + Math.random() * 0.6, 1.5 + Math.random(), 0.86, 0.7, 0.52, 0.45, 0.35, 0.45, 1.3);
  }
  if (sliding && Math.random() < 0.6) dust.emit(x, 0.1, 0.4, (Math.random() - 0.5) * 2, 0.8 + Math.random(), 3, 0.86, 0.7, 0.52, 0.5, 0.45, 0.5, 1.5);
  audio.setWind((speed - SPEED_MIN) / (SPEED_MAX - SPEED_MIN));
}

// ---------------------------------------------------------------- loop
const look = new THREE.Vector3();
const camPos = new THREE.Vector3();
let portrait = false;
function resize() {
  const w = innerWidth, h = innerHeight;
  const dpr = Math.min(devicePixelRatio || 1, 2);
  renderer.setPixelRatio(dpr);
  renderer.setSize(w, h, false);
  composer.setPixelRatio(dpr);
  composer.setSize(w, h);
  bloom.resolution.set(w * dpr * 0.5, h * dpr * 0.5);
  camera.aspect = w / h;
  portrait = w / h < 0.85;
  const sc = (h * dpr) / (2 * Math.tan(THREE.MathUtils.degToRad(31)));
  dust.mat.uniforms.uScale.value = sc;
  sparks.mat.uniforms.uScale.value = sc;
}
addEventListener('resize', resize);
resize();

reset();
let last = performance.now();
function frame() {
  const now = performance.now();
  const dt = Math.min((now - last) / 1000, 1 / 30);
  last = now;
  time += dt;
  const playing = shell.playing;
  if (playing) simulate(dt);
  else if (shell.state === 'intro') {
    dist += 11 * dt; // attract run behind the intro card
    speed = 11;
  }
  const simDt = playing || shell.state === 'intro' ? dt : 0;
  if (playing) track.update(dist, time, Math.min(1, dist / 1700));
  world.update(simDt, dist, time, playing ? speed : 11);
  dust.update(simDt, playing && mode === 'run' ? speed : speed * 0.5, 2);
  sparks.update(simDt, playing && mode === 'run' ? speed * 0.6 : 0, 6);

  // runner
  const pose: Pose = mode === 'crash' ? 'crash' : stumbleT > 0 ? 'stumble' : slideT > 0 ? 'slide' : !grounded || mode === 'fall' ? 'air' : 'run';
  const leanX = laneT < 1 ? Math.sign(lane * LANE - x) * (1 - laneT) : 0;
  if (simDt > 0) runner.update(simDt, pose, speed, vy, leanX, time);
  runner.root.position.set(x, y, 0);
  if (mode === 'crash') runner.root.position.z = Math.min(1.6, modeT * 3);
  runner.shieldMesh.visible = shield;
  if (shield) runner.shieldMesh.scale.setScalar(1 + Math.sin(time * 6) * 0.03);
  if (magnetT > 0 && Math.random() < 0.5) sparks.emit(x + (Math.random() - 0.5) * 2, y + Math.random() * 2, -Math.random() * 3, 0, 0, 3, 1.6, 0.4, 0.4, 0.8, 0.2, 0.3);

  // camera
  const s01 = (speed - SPEED_MIN) / (SPEED_MAX - SPEED_MIN);
  trauma = Math.max(0, trauma - dt * 1.8);
  const sh = trauma * trauma;
  const back = portrait ? 6.6 : 5.2, up = portrait ? 3.5 : 2.75;
  camPos.set(x * 0.62 + Math.sin(time * 37) * sh * 0.4, up + Math.max(-1, y) * 0.4 + Math.sin(time * 43) * sh * 0.3, back - s01 * 0.6);
  camera.position.lerp(camPos, 1 - Math.exp(-dt * 12));
  look.set(x * 0.75, 1.25 + Math.max(-1, y) * 0.25, -9);
  camera.lookAt(look);
  camera.fov = (portrait ? 72 : 60) + s01 * 10;
  camera.updateProjectionMatrix();
  // horizon position on screen for the haze band
  const hp = new THREE.Vector3(0, 0, -300).project(camera);
  post.uniforms.uHorizon.value = hp.y * 0.5 + 0.5 + 0.02;
  post.uniforms.uT.value = time;
  post.uniforms.uSpeed.value = playing && mode === 'run' ? s01 : 0;
  flashA = Math.max(0, flashA - dt * 2.2);
  (post.uniforms.uFlash.value as THREE.Vector4).set(flashCol.r, flashCol.g, flashCol.b, flashA);

  // HUD
  const d = Math.floor(dist);
  elScore.textContent = (shell.state === 'intro' ? 0 : d + crystals * 10).toLocaleString('ko-KR');
  elDist.textContent = `${shell.state === 'intro' ? 0 : d.toLocaleString('ko-KR')} m`;
  elGems.textContent = String(crystals);
  elMag.classList.toggle('on', magnetT > 0);
  (elMag.firstElementChild as HTMLElement).style.transform = `scaleX(${magnetT / MAGNET_TIME})`;
  elShd.classList.toggle('on', shield);
  hud.classList.toggle('hidden', shell.state === 'intro');

  composer.render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__DD__ = {
  get state() {
    return { mode, dist, speed, lane, x, y, grounded, slideT, crystals, shield, magnetT };
  },
  /** nearest obstacle ahead in each lane: {lane, kind, z} */
  ahead() {
    return track.ents
      .filter((e) => e.active && ['wall', 'beam', 'pillar', 'gap'].includes(e.kind) && dist - e.s < 1 && dist - e.s > -40)
      .map((e) => ({ lane: e.lane, kind: e.kind, z: dist - e.s }))
      .sort((a, b) => b.z - a.z);
  },
};
