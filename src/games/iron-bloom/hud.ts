/** Fighting-game HUD: mirrored HP bars with damage trails, round pips, bloom meters, timer, combo, banners. */
export class Hud {
  readonly root = document.createElement('div');
  readonly muteBtn = document.createElement('button');
  private q = (s: string) => this.root.querySelector<HTMLElement>(s)!;
  private last: Record<string, string | number> = {};
  private bannerTimer = 0;
  private comboTimer = 0;
  private trail = [1, 1];
  private callTimer = [0, 0];

  constructor() {
    this.root.className = 'ib-hud ib-off';
    const side = (s: 'l' | 'r') => `
      <div class="ib-side ib-${s}">
        <div class="ib-name"><b data-n${s}></b><small data-t${s}></small></div>
        <div class="ib-bar"><i class="ib-trail" data-tr${s}></i><i class="ib-fill" data-hp${s}></i></div>
        <div class="ib-row"><div class="ib-pips" data-pip${s}><i></i><i></i></div><div class="ib-meter" data-mw${s}><i data-m${s}></i><span>BLOOM</span></div></div>
      </div>`;
    this.root.innerHTML = `
      <div class="ib-top">${side('l')}<div class="ib-mid"><div class="ib-timer" data-timer>60</div><div class="ib-info" data-info></div></div>${side('r')}</div>
      <div class="ib-combo" data-combo></div>
      <div class="ib-call l" data-calll></div><div class="ib-call r" data-callr></div>
      <div class="ib-banner" data-banner></div>`;
    this.muteBtn.className = 'ib-mute';
    this.muteBtn.setAttribute('aria-label', '소리 켜기/끄기 (M)');
    document.body.append(this.root, this.muteBtn);
  }
  private set(k: string, v: string | number, fn: () => void) {
    if (this.last[k] === v) return;
    this.last[k] = v;
    fn();
  }
  show(on: boolean) {
    this.root.classList.toggle('ib-off', !on);
  }
  setMute(m: boolean) {
    this.muteBtn.textContent = m ? '🔇' : '🔊';
  }
  names(l: string, lt: string, r: string, rt: string) {
    this.q('[data-nl]').textContent = l;
    this.q('[data-tl]').textContent = lt;
    this.q('[data-nr]').textContent = r;
    this.q('[data-tr]').textContent = rt;
  }
  hp(i: 0 | 1, v: number, dt: number) {
    const s = i ? 'r' : 'l';
    // damage trail lags behind then drains
    if (v > this.trail[i]) this.trail[i] = v;
    else this.trail[i] = Math.max(v, this.trail[i] - dt * 0.5);
    this.set('h' + s, Math.round(v * 400), () => {
      const f = this.q(`[data-hp${s}]`);
      f.style.transform = `scaleX(${v})`;
      f.classList.toggle('low', v < 0.25);
    });
    this.set('t' + s, Math.round(this.trail[i] * 400), () => (this.q(`[data-tr${s}]`).style.transform = `scaleX(${this.trail[i]})`));
  }
  meter(i: 0 | 1, v: number) {
    const s = i ? 'r' : 'l';
    this.set('m' + s, Math.round(v * 100), () => {
      this.q(`[data-m${s}]`).style.transform = `scaleX(${v})`;
      this.q(`[data-mw${s}]`).classList.toggle('full', v >= 1);
    });
  }
  rounds(l: number, r: number) {
    this.set('rd', l * 10 + r, () => {
      this.q('[data-pipl]').innerHTML = [0, 1].map((k) => `<i class="${k < l ? 'on' : ''}"></i>`).join('');
      this.q('[data-pipr]').innerHTML = [0, 1].map((k) => `<i class="${k < r ? 'on' : ''}"></i>`).join('');
    });
  }
  timer(t: number) {
    const v = Math.ceil(Math.max(0, t));
    this.set('tm', v, () => {
      const el = this.q('[data-timer]');
      el.textContent = String(v);
      el.classList.toggle('low', v <= 10);
    });
  }
  info(html: string) {
    this.set('in', html, () => (this.q('[data-info]').innerHTML = html));
  }
  combo(n: number) {
    if (n < 2) return;
    const el = this.q('[data-combo]');
    el.innerHTML = `<b>${n}</b> HIT`;
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
    clearTimeout(this.comboTimer);
    this.comboTimer = window.setTimeout(() => el.classList.remove('show'), 1100);
  }
  /** special-move name flash under that fighter's bar */
  callout(i: 0 | 1, text: string, color: string) {
    const el = this.q(i ? '[data-callr]' : '[data-calll]');
    el.textContent = text;
    el.style.setProperty('--c', color);
    el.classList.add('show');
    clearTimeout(this.callTimer[i]);
    this.callTimer[i] = window.setTimeout(() => el.classList.remove('show'), 900);
  }
  banner(html: string, ms = 1400) {
    const b = this.q('[data-banner]');
    b.innerHTML = html;
    b.classList.remove('show');
    void b.offsetWidth;
    b.classList.add('show');
    clearTimeout(this.bannerTimer);
    this.bannerTimer = window.setTimeout(() => b.classList.remove('show'), ms);
  }
}
