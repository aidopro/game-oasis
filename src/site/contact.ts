import { mountChrome, esc } from './nav';
import { GAMES } from '../shared/registry';
import { cleanName, nickname, online, sendReport } from '../shared/leaderboard';
import { GITHUB_REPO } from '../shared/config';

mountChrome('contact');

const KINDS = [
  { id: 'bug', label: '버그 제보' },
  { id: 'question', label: '문의' },
  { id: 'suggest', label: '게임 제안' },
];
const start = KINDS.find((k) => k.id === location.hash.slice(1))?.id ?? 'bug';

const main = document.querySelector('main')!;
main.innerHTML = `
  <div class="board-head"><div><p class="eyebrow">SUPPORT</p><h1>문의 · 버그 제보</h1></div></div>
  <div class="contact">
    <section class="panel">
      <form class="form" novalidate>
        <fieldset class="field">
          <legend>종류</legend>
          <div class="kinds">
            ${KINDS.map((k) => `<input type="radio" name="kind" id="k-${k.id}" value="${k.id}" ${k.id === start ? 'checked' : ''} /><label for="k-${k.id}">${k.label}</label>`).join('')}
          </div>
        </fieldset>
        <div class="field">
          <label for="f-game">관련 게임</label>
          <select id="f-game" name="game">
            <option value="site">사이트 전체</option>
            ${GAMES.map((g) => `<option value="${g.id}">${esc(g.title)}</option>`).join('')}
          </select>
        </div>
        <div class="two">
          <div class="field"><label for="f-name">닉네임</label><input id="f-name" name="name" maxlength="12" value="${esc(nickname())}" autocomplete="nickname" /></div>
          <div class="field"><label for="f-contact">답변 받을 연락처 (선택)</label><input id="f-contact" name="contact" maxlength="80" placeholder="이메일 등" autocomplete="email" /></div>
        </div>
        <div class="field">
          <label for="f-msg">내용</label>
          <textarea id="f-msg" name="message" maxlength="2000" required placeholder="버그라면: 어떤 기기·브라우저에서, 무엇을 했을 때, 어떻게 됐는지 적어주시면 빨리 고칠 수 있어요."></textarea>
        </div>
        <p class="form-msg" role="status" aria-live="polite"></p>
        <button class="btn primary" type="submit">보내기</button>
      </form>
    </section>
    <aside class="panel faq">
      <h2>자주 묻는 질문</h2>
      <details open><summary>기록이 랭킹에 안 보여요</summary><p>게임이 끝나면 닉네임으로 자동 등록돼요. 랭킹은 플레이어마다 최고 기록 하나만 표시합니다.</p></details>
      <details><summary>모바일에서도 되나요?</summary><p>네. 모든 게임이 터치 조작을 지원해요. 가로 화면을 권장하는 게임은 게임 안에서 안내합니다.</p></details>
      <details><summary>게임이 멈췄어요</summary><p>Esc 또는 화면 오른쪽 위 II 버튼으로 메뉴를 열어 다시 시작하거나 메인 화면으로 돌아갈 수 있어요. 계속되면 버그 제보로 알려주세요.</p></details>
      <details><summary>소리가 안 나요</summary><p>브라우저 정책상 첫 클릭이나 터치 이후에 소리가 켜져요. M 키로 음악을 켜고 끌 수 있어요.</p></details>
    </aside>
  </div>`;

const form = main.querySelector<HTMLFormElement>('form')!;
const msg = form.querySelector<HTMLElement>('.form-msg')!;
const say = (t: string, ok: boolean) => {
  msg.textContent = t;
  msg.className = `form-msg ${ok ? 'ok' : 'err'}`;
};

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(form);
  const r = {
    kind: String(fd.get('kind')),
    game: String(fd.get('game')),
    name: cleanName(String(fd.get('name') ?? '')),
    contact: String(fd.get('contact') ?? '').trim().slice(0, 80),
    message: String(fd.get('message') ?? '').trim().slice(0, 2000),
  };
  if (r.message.length < 5) return say('내용을 조금 더 적어주세요.', false);
  const btn = form.querySelector<HTMLButtonElement>('button[type=submit]')!;
  btn.disabled = true;
  if (online() && (await sendReport(r))) {
    say('보내주셔서 고마워요! 확인 후 반영할게요.', true);
    form.querySelector<HTMLTextAreaElement>('textarea')!.value = '';
  } else {
    // no online inbox: hand off to a prefilled GitHub issue (contact info is left out on purpose; it would be public)
    const kind = KINDS.find((k) => k.id === r.kind)?.label ?? r.kind;
    const game = GAMES.find((g) => g.id === r.game)?.title ?? '사이트 전체';
    const title = `[${kind}] ${game}: ${r.message.slice(0, 40)}`;
    const body = `**종류**: ${kind}\n**게임**: ${game}\n**닉네임**: ${r.name}\n**브라우저**: ${navigator.userAgent}\n\n${r.message}`;
    window.open(`https://github.com/${GITHUB_REPO}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`, '_blank', 'noopener');
    say('GitHub 이슈 작성 창을 열었어요. 내용을 확인하고 등록 버튼을 눌러주세요.', true);
  }
  btn.disabled = false;
});
