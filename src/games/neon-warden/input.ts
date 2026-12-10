import * as THREE from 'three';
import { Stick, TouchButton, touchLayer, isTouch } from '../../shared/shell';

/** Keyboard + mouse twin-stick, with dual floating touch sticks on mobile. Never latches: blur clears everything. */
export class Input {
  private keys = new Set<string>();
  private ndc = new THREE.Vector2();
  private mouseDown = false;
  private mouseSeen = false;
  private dash = false;
  private ray = new THREE.Raycaster();
  private plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -1);
  private hit = new THREE.Vector3();
  left?: Stick;
  right?: Stick;
  dashBtn?: TouchButton;

  constructor(canvas: HTMLCanvasElement) {
    addEventListener('keydown', (e) => {
      this.keys.add(e.code);
      if (e.code === 'Space' || e.code === 'ShiftLeft') {
        if (!e.repeat) this.dash = true;
      }
      if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.reset());
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      this.ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
      this.mouseSeen = true;
    });
    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse') return;
      this.ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
      this.mouseSeen = true;
      if (e.button === 0) this.mouseDown = true;
      if (e.button === 2) this.dash = true;
    });
    addEventListener('pointerup', (e) => {
      if (e.pointerType === 'mouse' && e.button === 0) this.mouseDown = false;
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    if (isTouch) {
      const layer = touchLayer();
      const l = document.createElement('div');
      l.className = 'nw-zone nw-zone-l';
      const r = document.createElement('div');
      r.className = 'nw-zone nw-zone-r';
      layer.append(l, r);
      this.left = new Stick(l, 60);
      this.right = new Stick(r, 60);
      this.dashBtn = new TouchButton(layer, 'DASH', 'nw-dash-btn');
    }
  }

  reset() {
    this.keys.clear();
    this.mouseDown = false;
    this.dash = false;
  }

  move(out: THREE.Vector2): THREE.Vector2 {
    const k = this.keys;
    out.set((k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0), (k.has('KeyS') ? 1 : 0) - (k.has('KeyW') ? 1 : 0));
    if (this.left?.active) out.set(this.left.x, this.left.y);
    const l = out.length();
    if (l > 1) out.divideScalar(l);
    else if (this.left?.active && l < 0.15) out.set(0, 0);
    return out;
  }

  /** Writes a unit aim direction (x,z) into `out`; returns whether the player is firing. */
  aim(out: THREE.Vector2, px: number, pz: number, camera: THREE.Camera): boolean {
    const k = this.keys;
    const ax = (k.has('ArrowRight') ? 1 : 0) - (k.has('ArrowLeft') ? 1 : 0);
    const az = (k.has('ArrowDown') ? 1 : 0) - (k.has('ArrowUp') ? 1 : 0);
    if (this.right?.active) {
      const l = Math.hypot(this.right.x, this.right.y);
      if (l > 0.2) out.set(this.right.x / l, this.right.y / l);
      return l > 0.2;
    }
    if (ax || az) {
      out.set(ax, az).normalize();
      return true;
    }
    if (this.mouseSeen) {
      this.ray.setFromCamera(this.ndc, camera);
      if (this.ray.ray.intersectPlane(this.plane, this.hit)) {
        const dx = this.hit.x - px;
        const dz = this.hit.z - pz;
        const l = Math.hypot(dx, dz);
        if (l > 0.3) out.set(dx / l, dz / l);
      }
    }
    return this.mouseDown || k.has('KeyJ');
  }

  takeDash(): boolean {
    const d = this.dash || !!this.dashBtn?.take();
    this.dash = false;
    return d;
  }
}
