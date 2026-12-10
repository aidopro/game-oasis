import './style.css';
import { Shell } from '../../shared/shell';
import { Fight } from './fight';
import { Synth } from './audio';
import { Hud } from './hud';
import { CharSelect, rosterLineup } from './select';
import { ROSTER } from './roster';

const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
const sfx = new Synth();
const hud = new Hud();
const fight = new Fight(canvas, sfx, hud);

const select = new CharSelect({
  canAct: () => shell.playing,
  onHighlight: (i) => fight.previewChar(i),
  onConfirm: (i) => fight.choose(i),
});
const openSelect = () => {
  fight.openSelect(ROSTER.indexOf(fight.pick));
  select.show(ROSTER.indexOf(fight.pick));
};
let wantSelect = false;

const shell = new Shell({
  gameId: 'iron-bloom',
  onStart: () => {
    sfx.unlock();
    openSelect();
  },
  onPause: () => sfx.suspend(),
  onResume: () => sfx.resume(),
  onRestart: () => {
    sfx.unlock();
    sfx.resume();
    select.hide();
    if (wantSelect) openSelect();
    else fight.reset();
    wantSelect = false;
  },
});

// move list: replace the registry's generic control chips on the intro and pause cards
const BASIC = ['A/D 이동', 'J 펀치 (연타 콤보)', 'K 킥', 'L 가드', 'Space 회피', 'Esc 메뉴'];
const SPECIAL = [
  ['U', '로켓 태클', '돌진 박치기'],
  ['O', '블룸 어퍼', '무적 대공 반격'],
  ['H', '회오리 킥', '3연타'],
  ['Y', '에너지 볼', '장풍'],
  ['I', '블룸 버스트', '게이지 MAX 필살기'],
];
const moveList =
  BASIC.map((c) => `<li>${c}</li>`).join('') +
  SPECIAL.map(([k, n, d]) => `<li class="ib-sp">${k} <b>${n}</b> · ${d}</li>`).join('') +
  '<li class="ib-sp">펀치·킥 적중 직후 기술 입력 → 캔슬 콤보</li>';
document.querySelectorAll<HTMLElement>('.oz-shell .oz-controls').forEach((ul) => (ul.innerHTML = moveList));

/** "캐릭터 변경" goes through the shell's restart path so pause/result overlays and shell state stay consistent */
const changeBtn = () => {
  const b = document.createElement('button');
  b.className = 'oz-btn ib-change';
  b.innerHTML = '캐릭터 변경 <kbd>C</kbd>';
  b.addEventListener('click', () => {
    wantSelect = true;
    shell.restart();
  });
  return b;
};
const [, pauseEl, resultEl] = document.querySelectorAll<HTMLElement>('.oz-shell > .oz-overlay');
pauseEl.querySelector('[data-k=restart]')!.after(changeBtn());
addEventListener('keydown', (e) => {
  if (e.code !== 'KeyC' || e.repeat || document.activeElement?.tagName === 'INPUT') return;
  if (shell.state === 'paused' || shell.state === 'result') {
    wantSelect = true;
    shell.restart();
  }
});

fight.onGameOver = (r) => {
  void shell.showResult({ score: r.score, lines: [`${fight.pick.frame.name} · 격파 ${r.defeated}명`, `도달 STAGE ${r.stage} · ${r.reached}`] });
  resultEl.querySelector('[data-k=retry]')?.after(changeBtn());
};

const unlock = () => sfx.unlock();
addEventListener('pointerdown', unlock);
addEventListener('keydown', (e) => {
  unlock();
  if (e.code === 'KeyM' && !e.repeat) hud.setMute(sfx.toggleMute());
});
hud.setMute(sfx.muted);
hud.muteBtn.addEventListener('click', () => {
  sfx.unlock();
  hud.setMute(sfx.toggleMute());
});

let last = performance.now();
function loop(now: number) {
  requestAnimationFrame(loop);
  const dt = Math.min(1 / 30, Math.max(0, (now - last) / 1000));
  last = now;
  fight.frame(dt, shell.playing);
}
requestAnimationFrame(loop);

// dev hook: __IB__.pick(i) jumps straight into a fight as roster[i]; __IB__.lineup() returns the roster design sheet PNG
if (import.meta.env.DEV)
  (window as unknown as { __IB__: unknown }).__IB__ = {
    fight,
    shell,
    select,
    roster: ROSTER,
    pick: (i: number) => {
      if (shell.state === 'intro') shell.start();
      select.hide();
      fight.choose(i);
    },
    lineup: rosterLineup,
  };
