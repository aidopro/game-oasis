import { TRACKS } from '../game/Track';
import { fmt } from './RaceHud';
import { MODE_LABEL, myId, myRuns, nickname, setNickname, topTen, type Mode } from './Career';

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;

/** Title-screen selection: mode tabs, track cards, nickname, and the per-track record board. */
export class Menu {
  mode: Mode;
  track: string;
  private boardReq = 0;

  constructor(mode: Mode, track: string) {
    this.mode = mode;
    this.track = track;
    const nick = $<HTMLInputElement>('#nick-input');
    nick.value = nickname();
    nick.addEventListener('input', () => setNickname(nick.value.trim()));
    // typing a nickname must not drive the car or trigger shortcuts
    nick.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') e.stopPropagation();
    });
    for (const b of document.querySelectorAll<HTMLButtonElement>('#mode-tabs button')) {
      b.addEventListener('click', () => {
        this.mode = b.dataset.mode as Mode;
        if (this.mode === 'gp') this.track = TRACKS[0].id; // a season always opens in round 1
        this.render();
      });
    }
    this.render();
  }

  render(): void {
    for (const b of document.querySelectorAll<HTMLButtonElement>('#mode-tabs button')) b.classList.toggle('on', b.dataset.mode === this.mode);
    const grid = $('#track-grid');
    grid.innerHTML = '';
    TRACKS.forEach((t, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      const best = myRuns(t.id)[0];
      const gp = this.mode === 'gp';
      b.className = (t.id === this.track ? 'on' : '') + (gp && i > 0 ? ' locked' : '');
      b.innerHTML = '<span class="flag"></span><b></b><span class="where"></span><span class="pb"></span>';
      (b.children[0] as HTMLElement).textContent = t.flag;
      (b.children[1] as HTMLElement).textContent = t.name;
      (b.children[2] as HTMLElement).textContent = gp ? `ROUND ${i + 1} · ${t.country}` : `${t.city} · ${t.blurb}`;
      (b.children[3] as HTMLElement).textContent = best ? `PB ${fmt(best.total)}` : '기록 없음';
      b.addEventListener('click', () => {
        if (gp) return;
        this.track = t.id;
        this.render();
      });
      grid.appendChild(b);
    });
    const tr = TRACKS.find((t) => t.id === this.track) ?? TRACKS[0];
    $('#board-title').textContent = `${tr.flag} ${tr.name} 기록`;
    $('#start-button').firstChild!.textContent = this.mode === 'gp' ? '그랑프리 시작 ' : `${MODE_LABEL[this.mode]} 시작 `;
    this.renderMine();
    void this.renderOnline();
  }

  private renderMine(): void {
    const ol = $('#board-mine');
    ol.innerHTML = '';
    const runs = myRuns(this.track);
    if (!runs.length) return this.empty(ol, '아직 기록이 없어요. 첫 랩을 달려 보세요!');
    runs.forEach((r, i) => this.row(ol, i + 1, fmt(r.total), `랩 ${fmt(r.lap)}`, false));
  }

  private async renderOnline(): Promise<void> {
    const ol = $('#board-online');
    const req = ++this.boardReq;
    ol.innerHTML = '';
    this.empty(ol, '불러오는 중…');
    const [list, me] = await Promise.all([topTen(this.track), myId()]);
    if (req !== this.boardReq) return; // a newer track was picked meanwhile
    ol.innerHTML = '';
    if (list === null) return this.empty(ol, '랭킹을 불러오지 못했어요.');
    if (!list.length) return this.empty(ol, '첫 기록의 주인공이 되어 보세요!');
    list.forEach((e, i) => this.row(ol, i + 1, e.name, fmt(e.total), e.id === me));
  }

  private row(ol: HTMLElement, n: number, a: string, b: string, me: boolean): void {
    const li = document.createElement('li');
    if (me) li.className = 'me';
    for (const t of [String(n), a, b]) {
      const s = document.createElement('span');
      s.textContent = t;
      li.appendChild(s);
    }
    ol.appendChild(li);
  }

  private empty(ol: HTMLElement, msg: string): void {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = msg;
    ol.appendChild(li);
  }
}
