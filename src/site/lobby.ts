import { mountChrome, artHtml, gameHref, esc, thumbUrl } from './nav';
import { GAMES, formatScore } from '../shared/registry';
import { topScores } from '../shared/leaderboard';

mountChrome('home');

const featured = GAMES.find((g) => g.isNew) ?? GAMES[0];
const genres = ['전체', ...new Set(GAMES.map((g) => g.genre))];

const main = document.querySelector('main')!;
main.innerHTML = `
  <section class="hero">
    <div class="hero-copy">
      <p class="eyebrow">GAME OASIS</p>
      <h1>지루할 틈 없는<br /><span>3D 미니게임 오아시스</span></h1>
      <p class="lead">설치 없이 브라우저에서 바로. 레이싱, 슈팅, 격투, 퍼즐, 러너까지 ${GAMES.length}개의 게임으로 기록을 세우고 랭킹 1위에 이름을 올려보세요.</p>
      <div class="row">
        <a class="btn primary" href="${gameHref(featured.id)}">${esc(featured.title)} 플레이</a>
        <a class="btn" href="./leaderboard.html">랭킹 보기</a>
      </div>
    </div>
    <div class="hero-art">
      <div class="art" style="--a:${featured.colors[0]};--b:${featured.colors[1]};font-size:160px">${featured.glyph}</div>
      <img src="${thumbUrl(featured.id)}" alt="${esc(featured.title)} 게임 화면" onerror="this.remove()" />
      <a class="hero-feature" href="${gameHref(featured.id)}"><span>추천 게임 · ${featured.genre}</span><strong>${esc(featured.title)}</strong></a>
    </div>
  </section>

  <div class="section-head">
    <div><h2>게임</h2><p>카드를 눌러 바로 시작. 모든 게임은 PC 키보드와 모바일 터치를 지원해요.</p></div>
    <div class="chips" role="group" aria-label="장르 필터">
      ${genres.map((g, i) => `<button class="chip" type="button" aria-pressed="${i === 0}" data-genre="${g}">${g}</button>`).join('')}
    </div>
  </div>
  <div class="grid" id="games"></div>

  <div class="strip">
    <a href="./leaderboard.html"><strong>게임별 랭킹 대시보드</strong><span>TOP 10, 1위와의 격차, 최근 기록 피드로 경쟁 구도를 한눈에.</span></a>
    <a href="./contact.html"><strong>버그 제보 · 문의</strong><span>이상한 동작이나 개선 아이디어를 알려주세요. 빠르게 고칠게요.</span></a>
    <a href="./contact.html#suggest"><strong>새 게임 제안</strong><span>보고 싶은 장르가 있나요? 다음 게임은 여러분의 제안으로.</span></a>
  </div>`;

const grid = document.querySelector<HTMLElement>('#games')!;
grid.innerHTML =
  GAMES.map(
    (g) => `
  <article class="card" data-genre="${g.genre}">
    <a class="thumb" href="${gameHref(g.id)}" aria-label="${esc(g.title)} 플레이">
      ${artHtml(g)}
      <span class="badge">${g.genre}</span>
      ${g.isNew ? '<span class="badge new">NEW</span>' : ''}
    </a>
    <div class="card-body">
      <h3>${esc(g.title)}</h3>
      <p>${esc(g.tagline)}</p>
      <div class="king" data-king="${g.id}">&nbsp;</div>
      <div class="row">
        <a class="btn primary" href="${gameHref(g.id)}">플레이</a>
        <a class="btn" href="./leaderboard.html#${g.id}">랭킹</a>
      </div>
    </div>
  </article>`,
  ).join('') +
  `<div class="card soon"><strong>다음 게임 준비 중</strong><span>새 게임이 계속 추가됩니다.</span><a class="btn" href="./contact.html#suggest">게임 제안하기</a></div>`;

for (const chip of document.querySelectorAll<HTMLButtonElement>('.chip')) {
  chip.addEventListener('click', () => {
    for (const c of document.querySelectorAll('.chip')) c.setAttribute('aria-pressed', String(c === chip));
    const genre = chip.dataset.genre;
    for (const card of grid.querySelectorAll<HTMLElement>('.card[data-genre]')) {
      card.hidden = genre !== '전체' && card.dataset.genre !== genre;
    }
  });
}

// current #1 on each card
for (const g of GAMES) {
  void topScores(g.boards[0].id, g.order, 1).then(({ entries, online }) => {
    const el = grid.querySelector(`[data-king="${g.id}"]`);
    if (!el) return;
    const top = entries[0];
    el.innerHTML = top
      ? `${online ? '1위' : '내 최고'} <strong>${esc(top.name)}</strong> · ${formatScore(g, top.score)}${g.boards.length > 1 ? ` <small>(${esc(g.boards[0].label)})</small>` : ''}`
      : '아직 기록 없음 · 첫 1위의 주인공이 되어보세요';
  });
}
