import './style.css';
import { Shell } from '../../shared/shell';
import { Fight } from './fight';
import { Synth } from './audio';
import { Hud } from './hud';

const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
const sfx = new Synth();
const hud = new Hud();
const fight = new Fight(canvas, sfx, hud);

const shell = new Shell({
  gameId: 'iron-bloom',
  onStart: () => {
    sfx.unlock();
    fight.reset();
  },
  onPause: () => sfx.suspend(),
  onResume: () => sfx.resume(),
  onRestart: () => {
    sfx.unlock();
    sfx.resume();
    fight.reset();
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

fight.onGameOver = (r) => {
  void shell.showResult({ score: r.score, lines: [`격파 ${r.defeated}명`, `도달 STAGE ${r.stage} · ${r.reached}`] });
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

if (import.meta.env.DEV) (window as unknown as { __IB__: unknown }).__IB__ = { fight, shell };
