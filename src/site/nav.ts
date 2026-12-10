import './site.css';
import { GAMES, type GameMeta } from '../shared/registry';

const LOGO = `<svg viewBox="0 0 32 32" aria-hidden="true"><defs><linearGradient id="lg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffcf6b"/><stop offset="1" stop-color="#ff8a3d"/></linearGradient></defs><circle cx="16" cy="13" r="8" fill="url(#lg)"/><path d="M2 24c5-3 9-3 14 0s9 3 14 0v6H2z" fill="#3fe0c5"/><path d="M6 27c4-2 7-2 10 0s6 2 10 0" stroke="#07100f" stroke-width="1.6" fill="none"/></svg>`;

/** Shared header + footer. `current` marks the active nav item. */
export function mountChrome(current: 'home' | 'board' | 'contact') {
  const cur = (k: string) => (k === current ? ' aria-current="page"' : '');
  document.body.insertAdjacentHTML(
    'afterbegin',
    `<header class="nav"><div class="wrap">
      <a class="brand" href="./index.html">${LOGO}<span>Game <b>Oasis</b></span></a>
      <nav aria-label="주요 메뉴">
        <a href="./index.html"${cur('home')}>게임</a>
        <a href="./leaderboard.html"${cur('board')}>랭킹</a>
        <a href="./contact.html"${cur('contact')}>문의·버그 제보</a>
      </nav>
    </div></header>`,
  );
  document.body.insertAdjacentHTML(
    'beforeend',
    `<footer><div class="wrap">
      <span>© ${new Date().getFullYear()} Game Oasis · 브라우저에서 바로 즐기는 3D 미니게임</span>
      <span>게임 ${GAMES.length}종 · <a href="./contact.html">버그 제보</a></span>
    </div></footer>`,
  );
}

export const thumbUrl = (id: string) => `./thumbs/${id}.jpg`;
export const gameHref = (id: string) => `./games/${id}/`;
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Card art: real screenshot if present, otherwise a gradient with the game's glyph. */
export function artHtml(g: GameMeta) {
  return `<div class="art" style="--a:${g.colors[0]};--b:${g.colors[1]}">${g.glyph}</div>
    <img src="${thumbUrl(g.id)}" alt="" loading="lazy" onerror="this.remove()" style="position:absolute;inset:0" />`;
}
