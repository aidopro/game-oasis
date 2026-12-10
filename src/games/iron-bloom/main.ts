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
