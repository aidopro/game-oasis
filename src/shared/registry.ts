/**
 * The game catalogue. The lobby, the leaderboard dashboard and the contact form all read this list.
 * To add a game: create games/<id>/index.html (+ src/games/<id>/), then add one entry here.
 */
export type Board = { id: string; label: string };
export type GameMeta = {
  id: string;
  title: string;
  genre: '레이싱' | '슈팅' | '격투' | '퍼즐' | '액션' | '아케이드';
  tagline: string;
  desc: string;
  /** two CSS colors for the card art gradient */
  colors: [string, string];
  /** short glyph drawn on the card art */
  glyph: string;
  /** leaderboards; most games have one */
  boards: Board[];
  scoreLabel: string;
  /** 'asc' = lower is better (race time), 'desc' = higher is better */
  order: 'asc' | 'desc';
  format: 'time' | 'points';
  controls: string[];
  touch: boolean;
  isNew?: boolean;
};

export const GAMES: GameMeta[] = [
  {
    id: 'sunline-rush',
    title: 'SUNLINE RUSH',
    genre: '레이싱',
    tagline: '노을 해안 서킷 드리프트 레이싱',
    desc: '4개국 서킷에서 라이벌 3대와 3랩 승부. 코너를 드리프트로 돌아 니트로를 채우고 추월하세요.',
    colors: ['#ff8a3d', '#ff3fa4'],
    glyph: 'R',
    boards: [
      { id: 'sunline-kor', label: '부산 · 선라인 해운대' },
      { id: 'sunline-jpn', label: '요코하마 · 네온 베이' },
      { id: 'sunline-ita', label: '아말피 · 코스타 도라' },
      { id: 'sunline-usa', label: '마이애미 · 오션 드라이브' },
    ],
    scoreLabel: '레이스 기록',
    order: 'asc',
    format: 'time',
    controls: ['W/↑ 가속', 'A/D 조향', 'Space 드리프트', 'Shift 니트로', 'Esc 메뉴'],
    touch: true,
  },
  {
    id: 'neon-warden',
    title: 'NEON WARDEN',
    genre: '슈팅',
    tagline: '네온 아레나 트윈스틱 슈터',
    desc: '호버 드론으로 몰려오는 적 파동을 막아내세요. 콤보를 이어 점수 배율을 올리고 보스를 격파하세요.',
    colors: ['#25e0ff', '#7a5cff'],
    glyph: 'S',
    boards: [{ id: 'neon-warden', label: '아레나' }],
    scoreLabel: '점수',
    order: 'desc',
    format: 'points',
    controls: ['WASD 이동', '마우스 조준·클릭 사격', 'Space 대시', 'Esc 메뉴'],
    touch: true,
    isNew: true,
  },
  {
    id: 'iron-bloom',
    title: 'IRON BLOOM',
    genre: '격투',
    tagline: '1:1 기계 격투 서바이벌',
    desc: '연달아 나오는 기계 투사들을 쓰러뜨리세요. 가드, 회피, 콤보와 필살기로 최대한 오래 살아남는 게 목표.',
    colors: ['#ffd23f', '#ff4d4d'],
    glyph: 'F',
    boards: [{ id: 'iron-bloom', label: '서바이벌' }],
    scoreLabel: '점수',
    order: 'desc',
    format: 'points',
    controls: ['A/D 이동', 'J 펀치 · K 킥', 'L 가드', 'Space 회피', 'I 필살기', 'Esc 메뉴'],
    touch: true,
    isNew: true,
  },
  {
    id: 'prism-cascade',
    title: 'PRISM CASCADE',
    genre: '퍼즐',
    tagline: '크리스탈 연쇄 매치 퍼즐',
    desc: '보석을 바꿔 같은 색 3개 이상을 맞추세요. 연쇄가 이어질수록 점수가 폭발합니다. 제한 시간 90초.',
    colors: ['#5dffb0', '#2f8cff'],
    glyph: 'P',
    boards: [{ id: 'prism-cascade', label: '타임 어택' }],
    scoreLabel: '점수',
    order: 'desc',
    format: 'points',
    controls: ['드래그 또는 클릭 두 번으로 교환', 'Esc 메뉴'],
    touch: true,
    isNew: true,
  },
  {
    id: 'dune-dash',
    title: 'DUNE DASH',
    genre: '액션',
    tagline: '사막 유적 질주 러너',
    desc: '오아시스를 향해 끝없는 사막 유적을 달리세요. 장애물을 피하고 수정을 모아 최고 거리에 도전.',
    colors: ['#ffcf6b', '#e0613a'],
    glyph: 'D',
    boards: [{ id: 'dune-dash', label: '무한 질주' }],
    scoreLabel: '점수',
    order: 'desc',
    format: 'points',
    controls: ['A/D ←/→ 차선 이동', 'W/↑/Space 점프', 'S/↓ 슬라이드', 'Esc 메뉴'],
    touch: true,
    isNew: true,
  },
];

export const gameById = (id: string) => GAMES.find((g) => g.id === id);
export const boardOwner = (boardId: string) => GAMES.find((g) => g.boards.some((b) => b.id === boardId));

export function formatScore(g: Pick<GameMeta, 'format'>, v: number): string {
  if (g.format === 'time') {
    const m = Math.floor(v / 60);
    const s = v - m * 60;
    return `${m}:${s.toFixed(2).padStart(5, '0')}`;
  }
  return Math.round(v).toLocaleString('ko-KR');
}
