import type { CarControls } from '../game/Car';

/** Keyboard + touch + gamepad → car control intents. Keyboard steering is ramped for analog feel. */
export class InputController {
  private readonly keys = new Set<string>();
  private readonly touch = new Set<string>();
  private steer = 0;
  touchMode = false;
  /** drag-to-steer: finger anywhere on the road acts like a wheel; offset from where it landed = steering */
  private dragId: number | null = null;
  private dragX0 = 0;
  private dragSteer = 0;
  private readonly dragDown = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' || this.dragId !== null) return;
    this.touchMode = true;
    this.dragId = e.pointerId;
    this.dragX0 = e.clientX;
    this.dragSteer = 0;
  };
  private readonly dragMove = (e: PointerEvent) => {
    if (e.pointerId !== this.dragId) return;
    // ~22% of screen width = full lock; the anchor follows past full lock so reversing is instant
    const full = Math.max(60, window.innerWidth * 0.22);
    let dx = e.clientX - this.dragX0;
    if (Math.abs(dx) > full) {
      this.dragX0 = e.clientX - Math.sign(dx) * full;
      dx = Math.sign(dx) * full;
    }
    this.dragSteer = dx / full;
  };
  private readonly dragUp = (e: PointerEvent) => {
    if (e.pointerId !== this.dragId) return;
    this.dragId = null;
    this.dragSteer = 0;
  };
  onAction: ((action: 'restart' | 'pause' | 'music' | 'start' | 'menu') => void) | null = null;

  private readonly down = (e: KeyboardEvent) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    if (e.repeat) return;
    this.keys.add(e.code);
    if (e.code === 'KeyR') this.onAction?.('restart');
    if (e.code === 'KeyP' || e.code === 'Escape') this.onAction?.('pause');
    if (e.code === 'KeyM') this.onAction?.('music');
    if (e.code === 'Enter') this.onAction?.('start');
    if (e.code === 'KeyQ') this.onAction?.('menu');
  };
  private readonly up = (e: KeyboardEvent) => this.keys.delete(e.code);
  private readonly blur = () => {
    this.keys.clear();
    this.touch.clear();
    this.dragId = null;
    this.dragSteer = 0;
  };

  constructor() {
    window.addEventListener('keydown', this.down);
    window.addEventListener('keyup', this.up);
    window.addEventListener('blur', this.blur);
    const canvas = document.querySelector('#game-canvas');
    canvas?.addEventListener('pointerdown', this.dragDown as EventListener);
    window.addEventListener('pointermove', this.dragMove);
    window.addEventListener('pointerup', this.dragUp);
    window.addEventListener('pointercancel', this.dragUp);
    document.querySelectorAll<HTMLElement>('[data-touch]').forEach((el) => {
      const id = el.dataset.touch!;
      const on = (e: PointerEvent) => {
        e.preventDefault();
        this.touchMode = true;
        this.touch.add(id);
        el.classList.add('held');
        try {
          el.setPointerCapture(e.pointerId);
        } catch {
          /* synthetic events */
        }
      };
      const off = (e: PointerEvent) => {
        e.preventDefault();
        this.touch.delete(id);
        el.classList.remove('held');
      };
      el.addEventListener('pointerdown', on);
      el.addEventListener('pointerup', off);
      el.addEventListener('pointercancel', off);
      el.addEventListener('lostpointercapture', off);
    });
  }

  read(dt: number, out: CarControls): CarControls {
    const k = this.keys;
    const t = this.touch;
    const pad = navigator.getGamepads?.()[0] ?? null;
    let target = 0;
    if (k.has('KeyA') || k.has('ArrowLeft') || t.has('left')) target -= 1;
    if (k.has('KeyD') || k.has('ArrowRight') || t.has('right')) target += 1;
    const ramp = target === 0 ? 9 : Math.sign(target) !== Math.sign(this.steer) ? 14 : 8;
    this.steer += (target - this.steer) * Math.min(1, dt * ramp);
    if (Math.abs(this.steer) < 0.01) this.steer = 0;
    out.steer = this.dragId !== null && target === 0 ? this.dragSteer : this.steer;
    out.throttle = k.has('KeyW') || k.has('ArrowUp') || (this.touchMode && !t.has('brake')) ? 1 : 0;
    out.brake = k.has('KeyS') || k.has('ArrowDown') || t.has('brake') ? 1 : 0;
    out.drift = k.has('Space') || t.has('drift');
    out.boost = k.has('ShiftLeft') || k.has('ShiftRight') || t.has('boost');
    if (pad) {
      const ax = pad.axes[0] ?? 0;
      if (Math.abs(ax) > 0.12) out.steer = ax;
      const rt = pad.buttons[7]?.value ?? 0;
      const lt = pad.buttons[6]?.value ?? 0;
      if (rt > 0.05) out.throttle = rt;
      if (lt > 0.05) out.brake = lt;
      if (pad.buttons[2]?.pressed || pad.buttons[5]?.pressed) out.drift = true;
      if (pad.buttons[0]?.pressed) out.boost = true;
    }
    return out;
  }

  dispose(): void {
    window.removeEventListener('keydown', this.down);
    window.removeEventListener('keyup', this.up);
    window.removeEventListener('blur', this.blur);
  }
}
