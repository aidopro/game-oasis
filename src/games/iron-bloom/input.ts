import { Stick, TouchButton, touchLayer, isTouch } from '../../shared/shell';
import type { Intent } from './fighter';

/** Keyboard (A/D J K L Space · U O H Y I) + touch (stick + 9 buttons). Edge presses are latched until read once. */
export class PlayerInput {
  private keys = new Set<string>();
  private hits = new Set<string>();
  private stick?: Stick;
  private b: Record<'p' | 'k' | 'g' | 'd' | 's' | 't' | 'r' | 'w' | 'e', TouchButton> | null = null;

  constructor() {
    addEventListener('keydown', (e) => {
      if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
      if (!e.repeat) this.hits.add(e.code);
      this.keys.add(e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.reset());
    if (isTouch) {
      const layer = touchLayer();
      const zone = document.createElement('div');
      zone.className = 'ib-zone';
      layer.append(zone);
      this.stick = new Stick(zone, 54);
      const pad = document.createElement('div');
      pad.className = 'ib-pad';
      layer.append(pad);
      // 3x3 grid, thumb-reach order: specials on top, basics at the bottom
      this.b = {
        e: new TouchButton(pad, '에너지볼', 'ib-b ib-x ib-xe'),
        t: new TouchButton(pad, '태클', 'ib-b ib-x ib-xt'),
        s: new TouchButton(pad, '필살', 'ib-b ib-s'),
        r: new TouchButton(pad, '어퍼', 'ib-b ib-x ib-xr'),
        w: new TouchButton(pad, '회오리', 'ib-b ib-x ib-xw'),
        d: new TouchButton(pad, '회피', 'ib-b ib-d'),
        g: new TouchButton(pad, '가드', 'ib-b ib-g'),
        k: new TouchButton(pad, '킥', 'ib-b ib-k'),
        p: new TouchButton(pad, '펀치', 'ib-b ib-p'),
      };
    }
  }

  reset() {
    this.keys.clear();
    this.hits.clear();
    if (this.b) for (const k of Object.values(this.b)) k.take();
  }

  private take(...codes: string[]) {
    let any = false;
    for (const c of codes) if (this.hits.delete(c)) any = true;
    return any;
  }

  read(out: Intent): Intent {
    const k = this.keys;
    let mv = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    if (this.stick?.active && Math.abs(this.stick.x) > 0.25) mv = Math.sign(this.stick.x);
    out.move = mv;
    out.punch = this.take('KeyJ') || !!this.b?.p.take();
    out.kick = this.take('KeyK') || !!this.b?.k.take();
    out.dodge = this.take('Space') || !!this.b?.d.take();
    out.special = this.take('KeyI') || !!this.b?.s.take();
    out.tackle = this.take('KeyU') || !!this.b?.t.take();
    out.rise = this.take('KeyO') || !!this.b?.r.take();
    out.tornado = this.take('KeyH') || !!this.b?.w.take();
    out.shot = this.take('KeyY') || !!this.b?.e.take();
    out.guard = k.has('KeyL') || !!this.b?.g.down;
    this.hits.clear();
    return out;
  }
}
