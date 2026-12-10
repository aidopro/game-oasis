import { mountChrome, gameHref, esc } from './nav';
import { GAMES, boardOwner, formatScore, gameById, type GameMeta } from '../shared/registry';
import { boardStats, online, recentScores, topScores, localBest } from '../shared/leaderboard';

mountChrome('board');

const main = document.querySelector('main')!;
main.innerHTML = `
  <div class="tabs" role="tablist" aria-label="게임 선택">
    ${GAMES.map((g) => `<button class="tab" role="tab" data-id="${g.id}" style="--a:${g.colors[0]};--b:${g.colors[1]}"><i>${g.glyph}</i>${esc(g.title)}</button>`).join('')}
  </div>
  <div id="view"></div>`;

const view = document.querySelector<HTMLElement>('#view')!;
const ago = (t: number) => {
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 60) return '방금';
  if (s < 3600) return `${Math.floor(s / 60)}분 전`;
  if (s < 86400) return `${Math.floor(s / 3600)}시간 전`;
  return `${Math.floor(s / 86400)}일 전`;
};
const gapText = (g: GameMeta, top: number, v: number) => {
  const d = Math.abs(v - top);
  if (d === 0) return '';
  return g.format === 'time' ? `1위와 +${d.toFixed(2)}초` : `1위와 -${Math.round(d).toLocaleString('ko-KR')}점`;
};

let token = 0;
async function render(id: string, boardId?: string) {
  const g = gameById(id) ?? GAMES[0];
  const board = g.boards.find((b) => b.id === boardId) ?? g.boards[0];
  const my = ++token;
  for (const t of document.querySelectorAll<HTMLElement>('.tab')) t.setAttribute('aria-selected', String(t.dataset.id === g.id));

  view.innerHTML = `
    <div class="board-head">
      <div>
        <p class="eyebrow">${g.genre} · ${esc(g.scoreLabel)} ${g.order === 'asc' ? '(낮을수록 좋음)' : '(높을수록 좋음)'}</p>
        <h1>${esc(g.title)}</h1>
      </div>
      <div class="stats">
        <div class="stat"><span>${online() ? '참가자' : '내 플레이'}</span><strong data-s="players">-</strong></div>
        <div class="stat"><span>총 기록</span><strong data-s="runs">-</strong></div>
        <div class="stat"><span>내 최고</span><strong data-s="mine">-</strong></div>
        <a class="btn primary" href="${gameHref(g.id)}">도전하기</a>
      </div>
    </div>
    ${online() ? '' : '<p class="note">전체 랭킹 서버 연결 전이라 지금은 이 기기에서 플레이한 기록만 보여요. 서버가 연결되면 모든 플레이어의 순위가 이곳에 모입니다.</p>'}
    <div class="board-layout">
      <section class="panel">
        ${g.boards.length > 1 ? `<div class="subtabs">${g.boards.map((b) => `<button class="chip" type="button" data-board="${b.id}" aria-pressed="${b.id === board.id}">${esc(b.label)}</button>`).join('')}</div>` : ''}
        <h2>${esc(board.label)} TOP 10</h2>
        <div data-list><p class="empty">불러오는 중…</p></div>
      </section>
      <aside class="panel">
        <h2>최근 기록</h2>
        <ul class="feed" data-feed><li class="empty">불러오는 중…</li></ul>
      </aside>
    </div>`;

  for (const c of view.querySelectorAll<HTMLButtonElement>('[data-board]')) {
    c.addEventListener('click', () => {
      history.replaceState(null, '', `#${g.id}/${c.dataset.board}`);
      void render(g.id, c.dataset.board);
    });
  }

  const mine = localBest(board.id, g.order);
  view.querySelector('[data-s=mine]')!.textContent = mine === null ? '-' : formatScore(g, mine);

  const [{ entries }, stats, recent] = await Promise.all([topScores(board.id, g.order, 10), boardStats(board.id), recentScores(12)]);
  if (my !== token) return;
  view.querySelector('[data-s=players]')!.textContent = stats.players.toLocaleString('ko-KR');
  view.querySelector('[data-s=runs]')!.textContent = stats.runs.toLocaleString('ko-KR');

  const list = view.querySelector<HTMLElement>('[data-list]')!;
  if (!entries.length) {
    list.innerHTML = `<p class="empty">아직 기록이 없어요. 첫 번째 1위가 되어보세요!</p>`;
  } else {
    const top = entries[0].score;
    const pod = (i: number) => {
      const e = entries[i];
      if (!e) return `<div class="pod p${i + 1} vacant"><div class="medal">${i + 1}</div><strong>비어 있음</strong><em>-</em></div>`;
      return `<div class="pod p${i + 1}"><div class="medal">${i + 1}</div><strong>${esc(e.name)}</strong><em>${formatScore(g, e.score)}</em></div>`;
    };
    list.innerHTML = `
      <div class="podium">${pod(1)}${pod(0)}${pod(2)}</div>
      <table class="rank">
        <thead><tr><th>순위</th><th>플레이어</th><th>${esc(g.scoreLabel)}</th></tr></thead>
        <tbody>${entries
          .map(
            (e, i) => `<tr class="${e.mine ? 'me' : ''}"><td class="pos">${i + 1}</td><td>${esc(e.name)}${e.mine ? ' <small>(나)</small>' : ''}<span class="gap">${ago(e.at)}</span></td><td class="num">${formatScore(g, e.score)}<span class="gap">${gapText(g, top, e.score)}</span></td></tr>`,
          )
          .join('')}</tbody>
      </table>`;
  }

  const feed = view.querySelector<HTMLElement>('[data-feed]')!;
  feed.innerHTML = recent.length
    ? recent
        .map((r) => {
          const og = boardOwner(r.board);
          if (!og) return '';
          const label = og.boards.length > 1 ? ` · ${og.boards.find((b) => b.id === r.board)?.label ?? ''}` : '';
          return `<li style="--a:${og.colors[0]};--b:${og.colors[1]}"><i>${og.glyph}</i><div><strong>${esc(r.name)}</strong><small>${esc(og.title)}${esc(label)} · ${ago(r.at)}</small></div><em>${formatScore(og, r.score)}</em></li>`;
        })
        .join('')
    : '<li class="empty">아직 기록이 없어요</li>';
}

function fromHash() {
  const [id, b] = location.hash.slice(1).split('/');
  void render(id || GAMES[0].id, b);
}
for (const t of document.querySelectorAll<HTMLButtonElement>('.tab')) {
  t.addEventListener('click', () => {
    location.hash = t.dataset.id!;
  });
}
addEventListener('hashchange', fromHash);
fromHash();
