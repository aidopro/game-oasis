import './shell.css';
import { gameById, formatScore, type GameMeta } from './registry';
import { nickname, setNickname, submitScore, topScores } from './leaderboard';

/**
 * Common in-game chrome for Game Oasis titles: intro card, pause menu (resume / restart / back to lobby),
 * results with score submit, toast, and touch helpers. Lessons from SUNLINE RUSH baked in:
 * every game can always pause, always get back to the lobby, and auto-pauses when the tab loses focus.
 */
export const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
export const HOME_URL = '../../index.html';
export const boardUrl = (id: string) => `../../leaderboard.html#${id}`;

type ShellOpts = {
  gameId: string;
  onStart(): void;
  onPause(): void;
  onResume(): void;
  onRestart(): void;
};

export type ResultInfo = { score: number; board?: string; title?: string; lines?: string[] };

const h = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = '') => {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (html) el.innerHTML = html;
  return el;
};

export class Shell {
  readonly meta: GameMeta;
  state: 'intro' | 'play' | 'paused' | 'result' = 'intro';
  private root = h('div', 'oz-shell');
  private intro = h('section', 'oz-overlay oz-intro');
  private pauseEl = h('section', 'oz-overlay oz-hidden');
  private resultEl = h('section', 'oz-overlay oz-hidden');
  private toastEl = h('div', 'oz-toast');
  private pauseBtn = h('button', 'oz-pause-btn oz-hidden', 'II');
  private toastTimer = 0;

  constructor(private opts: ShellOpts) {
    const meta = gameById(opts.gameId);
    if (!meta) throw new Error(`unknown game ${opts.gameId}`);
    this.meta = meta;
    document.title = `${meta.title} · Game Oasis`;
    this.root.style.setProperty('--oz-a', meta.colors[0]);
    this.root.style.setProperty('--oz-b', meta.colors[1]);
    this.buildIntro();
    this.buildPause();
    this.pauseBtn.setAttribute('aria-label', '일시정지');
    this.pauseBtn.addEventListener('click', () => this.pause());
    this.root.append(this.intro, this.pauseEl, this.resultEl, this.toastEl, this.pauseBtn);
    document.body.append(this.root);

    addEventListener('keydown', (e) => {
      if (e.repeat) return;
      const k = e.key.toLowerCase();
      if (this.state === 'intro' && (k === 'enter' || k === ' ')) {
        e.preventDefault();
        this.start();
      } else if (this.state === 'play' && (k === 'escape' || k === 'p')) this.pause();
      else if (this.state === 'paused') {
        if (k === 'escape' || k === 'p') this.resume();
        else if (k === 'r') this.restart();
        else if (k === 'q') location.href = HOME_URL;
      } else if (this.state === 'result' && document.activeElement?.tagName !== 'INPUT') {
        if (k === 'r' || k === 'enter') this.restart();
        else if (k === 'q' || k === 'escape') location.href = HOME_URL;
      }
    });
    // never keep running in a hidden tab
    const autoPause = () => {
      if (this.state === 'play') this.pause();
    };
    addEventListener('blur', autoPause);
    document.addEventListener('visibilitychange', () => document.hidden && autoPause());
  }

  private controlsHtml() {
    const touchLine = this.meta.touch ? '<p class="oz-touch-note">모바일: 화면 터치 컨트롤 지원</p>' : '';
    return `<ul class="oz-controls">${this.meta.controls.map((c) => `<li>${c}</li>`).join('')}</ul>${touchLine}`;
  }

  private buildIntro() {
    const m = this.meta;
    this.intro.innerHTML = `
      <a class="oz-home-link" href="${HOME_URL}">← Game Oasis</a>
      <div class="oz-card">
        <p class="oz-kicker">${m.genre}</p>
        <h1 class="oz-title">${m.title}</h1>
        <p class="oz-tag">${m.desc}</p>
        ${this.controlsHtml()}
        <div class="oz-best">내 최고 기록 <strong data-best>-</strong></div>
        <button class="oz-btn oz-primary" data-start>게임 시작 <kbd>Enter</kbd></button>
        <a class="oz-btn oz-ghost" href="${boardUrl(m.id)}">랭킹 보기</a>
      </div>`;
    this.intro.querySelector('[data-start]')!.addEventListener('click', () => this.start());
    void topScores(m.boards[0].id, m.order, 50).then(({ entries }) => {
      const mine = entries.find((e) => e.mine);
      if (mine) this.intro.querySelector('[data-best]')!.textContent = formatScore(m, mine.score);
    });
  }

  private buildPause() {
    this.pauseEl.innerHTML = `
      <div class="oz-card oz-narrow">
        <h2 class="oz-title sm">일시정지</h2>
        <button class="oz-btn oz-primary" data-k="resume">계속하기 <kbd>Esc</kbd></button>
        <button class="oz-btn" data-k="restart">처음부터 다시 <kbd>R</kbd></button>
        <a class="oz-btn oz-ghost" href="${HOME_URL}">메인 화면으로 <kbd>Q</kbd></a>
        ${this.controlsHtml()}
      </div>`;
    this.pauseEl.querySelector('[data-k=resume]')!.addEventListener('click', () => this.resume());
    this.pauseEl.querySelector('[data-k=restart]')!.addEventListener('click', () => this.restart());
  }

  start() {
    if (this.state !== 'intro') return;
    this.intro.classList.add('oz-hidden');
    this.state = 'play';
    this.pauseBtn.classList.remove('oz-hidden');
    this.opts.onStart();
  }
  pause() {
    if (this.state !== 'play') return;
    this.state = 'paused';
    this.pauseEl.classList.remove('oz-hidden');
    this.opts.onPause();
  }
  resume() {
    if (this.state !== 'paused') return;
    this.state = 'play';
    this.pauseEl.classList.add('oz-hidden');
    this.opts.onResume();
  }
  restart() {
    this.pauseEl.classList.add('oz-hidden');
    this.resultEl.classList.add('oz-hidden');
    this.intro.classList.add('oz-hidden');
    this.pauseBtn.classList.remove('oz-hidden');
    this.state = 'play';
    this.opts.onRestart();
  }
  get playing() {
    return this.state === 'play';
  }

  toast(msg: string, ms = 1400) {
    this.toastEl.textContent = msg;
    this.toastEl.classList.add('oz-show');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove('oz-show'), ms);
  }

  /** Game over: shows score, saves it (asks for a nickname the first time), shows the board. */
  async showResult(r: ResultInfo) {
    const m = this.meta;
    const board = r.board ?? m.boards[0].id;
    this.state = 'result';
    this.pauseBtn.classList.add('oz-hidden');
    this.resultEl.classList.remove('oz-hidden');
    this.resultEl.innerHTML = `
      <div class="oz-card">
        <p class="oz-kicker">${r.title ?? 'GAME OVER'}</p>
        <div class="oz-score">${formatScore(m, r.score)}</div>
        <p class="oz-pb" data-pb></p>
        ${(r.lines ?? []).map((l) => `<p class="oz-line">${l}</p>`).join('')}
        <form class="oz-name" data-form>
          <input maxlength="12" placeholder="닉네임" value="${nickname()}" aria-label="닉네임" />
          <button class="oz-btn oz-primary" type="submit">기록 등록</button>
        </form>
        <ol class="oz-board" data-board></ol>
        <div class="oz-row">
          <button class="oz-btn oz-primary" data-k="retry">다시 하기 <kbd>R</kbd></button>
          <a class="oz-btn" href="${boardUrl(m.id)}">전체 랭킹</a>
          <a class="oz-btn oz-ghost" href="${HOME_URL}">메인 화면 <kbd>Q</kbd></a>
        </div>
      </div>`;
    this.resultEl.querySelector('[data-k=retry]')!.addEventListener('click', () => this.restart());
    const form = this.resultEl.querySelector<HTMLFormElement>('[data-form]')!;
    const save = async (name: string) => {
      form.remove();
      setNickname(name);
      const res = await submitScore(board, r.score, m.order, name);
      this.resultEl.querySelector('[data-pb]')!.textContent = res.personalBest ? '★ 개인 최고 기록!' : res.sent ? '랭킹에 등록됨' : '';
      await this.fillBoard(board);
    };
    if (r.score <= 0) {
      form.remove();
      void this.fillBoard(board);
    } else if (nickname()) void save(nickname());
    else {
      void this.fillBoard(board);
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        void save(form.querySelector('input')!.value);
      });
      form.querySelector('input')!.focus();
    }
  }

  private async fillBoard(board: string) {
    const m = this.meta;
    const { entries, online } = await topScores(board, m.order, 5);
    const ol = this.resultEl.querySelector('[data-board]');
    if (!ol) return;
    ol.innerHTML =
      `<li class="oz-board-head">${online ? '전체 TOP 5' : '이 기기 TOP 5'}</li>` +
      (entries.length
        ? entries.map((e, i) => `<li class="${e.mine ? 'me' : ''}"><b>${i + 1}</b><span>${e.name}</span><em>${formatScore(m, e.score)}</em></li>`).join('')
        : '<li class="oz-empty">아직 기록이 없어요</li>');
  }
}

// ---------------- touch helpers ----------------

/** Floating virtual stick inside `zone`. x/y in -1..1, y down = +1 (screen space). */
export class Stick {
  x = 0;
  y = 0;
  active = false;
  private id = -1;
  private ox = 0;
  private oy = 0;
  private base = h('div', 'oz-stick');
  private knob = h('div', 'oz-knob');
  constructor(zone: HTMLElement, private radius = 56) {
    this.base.append(this.knob);
    zone.append(this.base);
    zone.addEventListener('pointerdown', (e) => {
      if (this.id !== -1) return;
      this.id = e.pointerId;
      zone.setPointerCapture(e.pointerId);
      this.ox = e.clientX;
      this.oy = e.clientY;
      this.active = true;
      const r = zone.getBoundingClientRect();
      this.base.style.cssText = `left:${e.clientX - r.left}px;top:${e.clientY - r.top}px;opacity:1`;
      this.move(e.clientX, e.clientY);
    });
    zone.addEventListener('pointermove', (e) => e.pointerId === this.id && this.move(e.clientX, e.clientY));
    const end = (e: PointerEvent) => {
      if (e.pointerId !== this.id) return;
      this.id = -1;
      this.active = false;
      this.x = this.y = 0;
      this.base.style.opacity = '0';
      this.knob.style.transform = '';
    };
    zone.addEventListener('pointerup', end);
    zone.addEventListener('pointercancel', end);
  }
  private move(cx: number, cy: number) {
    let dx = cx - this.ox;
    let dy = cy - this.oy;
    const d = Math.hypot(dx, dy);
    if (d > this.radius) {
      dx *= this.radius / d;
      dy *= this.radius / d;
    }
    this.x = dx / this.radius;
    this.y = dy / this.radius;
    this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
  }
}

/** Hold-style touch button. `down` while held, `take()` returns true once per press. */
export class TouchButton {
  down = false;
  private pressed = false;
  readonly el: HTMLButtonElement;
  constructor(parent: HTMLElement, label: string, cls = '') {
    this.el = h('button', `oz-tbtn ${cls}`, label) as HTMLButtonElement;
    this.el.type = 'button';
    const on = (e: PointerEvent) => {
      e.preventDefault();
      this.el.setPointerCapture(e.pointerId);
      this.down = true;
      this.pressed = true;
      this.el.classList.add('on');
    };
    const off = () => {
      this.down = false;
      this.el.classList.remove('on');
    };
    this.el.addEventListener('pointerdown', on);
    this.el.addEventListener('pointerup', off);
    this.el.addEventListener('pointercancel', off);
    this.el.addEventListener('contextmenu', (e) => e.preventDefault());
    parent.append(this.el);
  }
  take() {
    const p = this.pressed;
    this.pressed = false;
    return p;
  }
}

/** Full-screen container for touch controls; hidden on non-touch devices. Children use pointer-events. */
export function touchLayer(): HTMLElement {
  const el = h('div', 'oz-touch');
  if (!isTouch) el.style.display = 'none';
  document.body.append(el);
  return el;
}
