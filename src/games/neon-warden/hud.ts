/** DOM HUD for NEON WARDEN. Writes only when values change. */
export class Hud {
  readonly root = document.createElement('div');
  private q = <T extends HTMLElement = HTMLElement>(s: string) => this.root.querySelector<T>(s)!;
  private last: Record<string, string | number> = {};
  private bannerTimer = 0;
  readonly muteBtn: HTMLButtonElement;

  constructor() {
    this.root.className = 'nw-hud nw-off';
    this.root.innerHTML = `
      <div class="nw-tl">
        <div class="nw-score" data-score>0</div>
        <div class="nw-mult"><b data-mult>x1</b><span data-combo></span></div>
        <div class="nw-cbar"><i data-cbar></i></div>
        <div class="nw-hp"><div class="nw-lives" data-lives></div><div class="nw-hpbar"><i data-hp></i></div></div>
        <div class="nw-buffs" data-buffs></div>
      </div>
      <div class="nw-tc">
        <div class="nw-wave" data-wave>WAVE 1</div>
        <div class="nw-boss nw-hide" data-boss><span>WARDEN-CLASS HOSTILE</span><div class="nw-bbar"><i data-bhp></i></div></div>
      </div>
      <div class="nw-banner" data-banner></div>
      <div class="nw-dash" data-dashw><i data-dash></i><span>DASH</span></div>`;
    this.muteBtn = document.createElement('button');
    this.muteBtn.className = 'nw-mute';
    this.muteBtn.setAttribute('aria-label', '소리 켜기/끄기 (M)');
    document.body.append(this.root, this.muteBtn);
  }

  private set(key: string, v: string | number, fn: () => void) {
    if (this.last[key] === v) return;
    this.last[key] = v;
    fn();
  }
  show(on: boolean) {
    this.root.classList.toggle('nw-off', !on);
  }
  setMute(muted: boolean) {
    this.muteBtn.textContent = muted ? '🔇' : '🔊';
  }
  score(v: number) {
    this.set('s', v, () => (this.q('[data-score]').textContent = v.toLocaleString('ko-KR')));
  }
  combo(mult: number, combo: number, t01: number) {
    this.set('m', mult, () => {
      const el = this.q('[data-mult]');
      el.textContent = `x${mult}`;
      el.classList.remove('nw-pop');
      void el.offsetWidth;
      el.classList.add('nw-pop');
    });
    this.set('c', combo, () => (this.q('[data-combo]').textContent = combo > 1 ? `${combo} COMBO` : ''));
    this.q('[data-cbar]').style.transform = `scaleX(${t01.toFixed(3)})`;
  }
  hp(hp01: number, lives: number, shield: number) {
    this.set('h', Math.round(hp01 * 200), () => {
      const el = this.q('[data-hp]');
      el.style.transform = `scaleX(${hp01})`;
      el.classList.toggle('low', hp01 < 0.3);
    });
    this.set('l', lives * 10 + shield, () => (this.q('[data-lives]').innerHTML = '<i></i>'.repeat(lives) + (shield ? `<em>SHIELD ${shield}</em>` : '')));
  }
  buffs(list: string) {
    this.set('b', list, () => (this.q('[data-buffs]').innerHTML = list));
  }
  wave(n: number) {
    this.set('w', n, () => (this.q('[data-wave]').textContent = `WAVE ${n}`));
  }
  boss(hp01: number | null) {
    this.set('bv', hp01 === null ? -1 : Math.round(hp01 * 300), () => {
      this.q('[data-boss]').classList.toggle('nw-hide', hp01 === null);
      if (hp01 !== null) this.q('[data-bhp]').style.transform = `scaleX(${hp01})`;
    });
  }
  dash(ready01: number) {
    this.set('d', Math.round(ready01 * 40), () => {
      this.q('[data-dash]').style.transform = `scaleX(${ready01})`;
      this.q('[data-dashw]').classList.toggle('ready', ready01 >= 1);
    });
  }
  banner(html: string, ms = 1800) {
    const b = this.q('[data-banner]');
    b.innerHTML = html;
    b.classList.remove('nw-show');
    void b.offsetWidth;
    b.classList.add('nw-show');
    clearTimeout(this.bannerTimer);
    this.bannerTimer = window.setTimeout(() => b.classList.remove('nw-show'), ms);
  }
}
