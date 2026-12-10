import './style.css';
import { Shell } from '../../shared/shell';
import { Game } from './game';
import { Synth } from './audio';
import { Hud } from './hud';

const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
const sfx = new Synth();
const hud = new Hud();
const game = new Game(canvas, sfx, hud);

const shell = new Shell({
  gameId: 'neon-warden',
  onStart: () => {
    sfx.unlock();
    game.reset();
  },
  onPause: () => sfx.suspend(),
  onResume: () => sfx.resume(),
  onRestart: () => {
    sfx.unlock();
    sfx.resume();
    game.reset();
  },
});

game.onGameOver = (r) => {
  void shell.showResult({ score: r.score, lines: [`WAVE ${r.wave}`, `최대 콤보 x${r.maxCombo}`] });
};

// audio needs a user gesture; mute with M or the on-screen button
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
  game.frame(dt, shell.playing);
}
requestAnimationFrame(loop);

if (import.meta.env.DEV) (window as unknown as { __NW__: unknown }).__NW__ = { game, shell };
