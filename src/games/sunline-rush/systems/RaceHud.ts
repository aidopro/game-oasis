import type { Car } from '../game/Car';
import type { Track } from '../game/Track';
import { TIER_COLORS } from './Effects';

const $ = <T extends HTMLElement = HTMLElement>(sel: string): T => {
  const el = document.querySelector<T>(sel);
  if (!el) throw new Error(`Missing element ${sel}`);
  return el;
};

export function fmt(t: number): string {
  if (!isFinite(t) || t <= 0) return '--:--.--';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, '0')}`;
}

const ORD = ['1ST', '2ND', '3RD', '4TH'];

export class RaceHud {
  readonly hud = $('#hud');
  readonly title = $('#title');
  readonly results = $('#results');
  readonly pause = $('#pause');
  private readonly pos = $('#pos-value');
  private readonly lap = $('#lap-value');
  private readonly time = $('#time-value');
  private readonly best = $('#best-value');
  private readonly speed = $('#speed-value');
  private readonly gear = $('#gear-value');
  private readonly spdArc = $('#spd-arc');
  private readonly nitroArc = $('#nitro-arc');
  private readonly speedo = $('#speedo');
  private readonly drift = $('#drift-badge');
  private readonly toastEl = $('#toast');
  private readonly wrong = $('#wrong-way');
  private readonly rpmArc = $('#rpm-arc');
  private readonly angle = $('#drift-angle');
  private readonly count = $('#countdown');
  private readonly map = $<HTMLCanvasElement>('#minimap');
  private readonly mapCtx: CanvasRenderingContext2D;
  private readonly mapPath = new Path2D();
  private mapScale = 1;
  private mapCx = 0;
  private mapCz = 0;
  private lastTier = -1;
  private flashUntil = 0;
  private lastPos = '';
  private lastLap = '';

  constructor(private readonly track: Track) {
    this.mapCtx = this.map.getContext('2d')!;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of track.pos) {
      minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
      minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
    }
    this.mapCx = (minX + maxX) / 2;
    this.mapCz = (minZ + maxZ) / 2;
    this.mapScale = 150 / Math.max(maxX - minX, maxZ - minZ);
    track.pos.forEach((p, i) => {
      const [x, y] = this.toMap(p.x, p.z);
      if (i === 0) this.mapPath.moveTo(x, y);
      else this.mapPath.lineTo(x, y);
    });
    this.mapPath.closePath();
  }

  private toMap(x: number, z: number): [number, number] {
    // north-up view looking down: screen x = world x, screen y = -world z
    return [110 + (x - this.mapCx) * this.mapScale, 110 - (z - this.mapCz) * this.mapScale];
  }

  showTitle(record: string): void {
    this.title.classList.remove('hidden');
    this.results.classList.add('hidden');
    this.hud.classList.add('hidden');
    $('#record-line').textContent = record;
  }

  showRace(): void {
    this.title.classList.add('hidden');
    this.results.classList.add('hidden');
    this.hud.classList.remove('hidden');
  }

  countdown(text: string): void {
    this.count.textContent = text;
    this.count.classList.toggle('go', text === 'GO!');
    this.count.classList.remove('pop');
    void this.count.offsetWidth;
    this.count.classList.add('pop');
  }

  toast(text: string): void {
    this.toastEl.textContent = text;
    this.toastEl.classList.remove('show');
    void this.toastEl.offsetWidth;
    this.toastEl.classList.add('show');
  }

  update(player: Car, cars: Car[], place: number, laps: number, raceTime: number, wrongWay: boolean): void {
    const posText = String(place);
    if (posText !== this.lastPos) {
      this.pos.textContent = posText;
      this.lastPos = posText;
    }
    const lapText = `${Math.min(laps, Math.max(1, player.crossings))}/${laps}`;
    if (lapText !== this.lastLap) {
      this.lap.textContent = lapText;
      this.lastLap = lapText;
    }
    this.time.textContent = fmt(raceTime - player.lapStart > 0 ? raceTime - player.lapStart : raceTime);
    this.best.textContent = fmt(player.bestLap);
    const kmh = Math.round(player.speed * 3.6);
    this.speed.textContent = String(kmh);
    this.gear.textContent = player.forwardSpeed < -0.5 ? 'R' : player.speed < 0.5 && player.controls.throttle === 0 ? 'N' : String(player.gear);
    this.rpmArc.style.strokeDasharray = `${(Math.min(1, player.rpm) * 100).toFixed(1)} 100`;
    this.speedo.classList.toggle('redline', player.rpm > 0.93);
    this.spdArc.style.strokeDasharray = `${Math.min(100, (kmh / 290) * 100).toFixed(1)} 100`;
    this.nitroArc.style.strokeDasharray = `${(player.nitro * 100).toFixed(1)} 100`;
    this.speedo.classList.toggle('boosting', player.events.boosting);

    const tier = player.events.driftTier;
    if (tier !== this.lastTier && performance.now() > this.flashUntil) {
      this.lastTier = tier;
      this.drift.classList.toggle('on', tier > 0);
      if (tier > 0) {
        const [r, gg, b] = TIER_COLORS[tier];
        this.drift.style.color = `rgb(${(r * 255) | 0},${(gg * 255) | 0},${(b * 255) | 0})`;
        this.drift.textContent = ['', 'DRIFT', 'GREAT DRIFT', 'ULTRA DRIFT'][tier];
      }
    }
    if (tier > 0) this.angle.textContent = `${Math.round(Math.abs(player.driftAngle) * 57.3)}°`;
    this.angle.classList.toggle('on', tier > 0);
    this.wrong.classList.toggle('on', wrongWay);
    this.drawMap(player, cars);
  }

  private drawMap(player: Car, cars: Car[]): void {
    const c = this.mapCtx;
    c.clearRect(0, 0, 220, 220);
    c.lineJoin = 'round';
    c.strokeStyle = 'rgba(246,241,234,0.18)';
    c.lineWidth = 9;
    c.stroke(this.mapPath);
    c.strokeStyle = 'rgba(246,241,234,0.85)';
    c.lineWidth = 3;
    c.stroke(this.mapPath);
    const [sx, sy] = this.toMap(this.track.pos[0].x, this.track.pos[0].z);
    c.fillStyle = '#fff';
    c.fillRect(sx - 1.5, sy - 6, 3, 12);
    for (const car of cars) {
      const [x, y] = this.toMap(car.position.x, car.position.z);
      c.beginPath();
      c.arc(x, y, car === player ? 6 : 4.5, 0, Math.PI * 2);
      c.fillStyle = car.accent;
      c.fill();
      if (car === player) {
        c.lineWidth = 2;
        c.strokeStyle = '#fff';
        c.stroke();
      }
    }
  }

  setExtra(text: string): void {
    $('#result-extra').textContent = text;
  }

  showResults(place: number, total: number, bestLap: number, rows: Array<{ name: string; color: string; time: number; me: boolean }>, record: string, button = '다시 달리기'): void {
    $('#retry-button').firstChild!.textContent = `${button} `;
    this.hud.classList.add('hidden');
    this.results.classList.remove('hidden');
    $('#result-place').textContent = ORD[place - 1] ?? `${place}TH`;
    $('#result-total').textContent = fmt(total);
    $('#result-lap').textContent = fmt(bestLap);
    $('#result-record').textContent = record;
    const ol = $('#standings');
    ol.innerHTML = '';
    rows.forEach((r, i) => {
      const li = document.createElement('li');
      li.style.setProperty('--c', r.color);
      if (r.me) li.className = 'me';
      li.innerHTML = `<em>${i + 1}</em><span></span><span>${r.time > 0 ? fmt(r.time) : 'DNF'}</span>`;
      (li.children[1] as HTMLElement).textContent = r.name;
      ol.appendChild(li);
    });
  }

  shiftFlash(): void {
    this.gear.animate([{ transform: 'scale(1.6)', color: '#fff' }, { transform: 'scale(1)' }], { duration: 220, easing: 'ease-out' });
  }

  driftBoost(tier: number): void {
    this.lastTier = -1;
    this.flashUntil = performance.now() + 700;
    const [r, g, b] = TIER_COLORS[tier];
    this.drift.textContent = 'DRIFT BOOST!';
    this.drift.style.color = `rgb(${(r * 255) | 0},${(g * 255) | 0},${(b * 255) | 0})`;
    this.drift.classList.add('on');
    this.drift.animate([{ transform: 'translateX(-50%) skewX(-10deg) scale(1.4)' }, { transform: 'translateX(-50%) skewX(-10deg) scale(1)' }], { duration: 350 });
  }

  setPaused(p: boolean): void {
    this.pause.classList.toggle('hidden', !p);
  }

  placeLabel(place: number): string {
    return ORD[place - 1] ?? `${place}TH`;
  }
}
