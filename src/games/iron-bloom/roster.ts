import type { Frame } from './mech';

/** Select-screen info for a playable character. Stats are 1–5 bars derived from the frame/kit numbers below. */
export type Char = {
  id: string;
  en: string;
  line: string; // one-line personality
  sig: string; // gameplay identity, one line
  stats: { spd: number; pow: number; def: number; sp: number };
  frame: Frame;
};

export const ROSTER: Char[] = [
  {
    id: 'bloom', en: 'BLOOM', line: '새싹 안테나의 씩씩한 막내 로봇. 뭐든 골고루 잘해요!', sig: '블룸 어퍼 무적 시간 ↑',
    stats: { spd: 3, pow: 3, def: 3, sp: 3 },
    frame: {
      name: '블룸', tag: '올라운더', W: 1, A: 1, L: 1, ears: 'sprout', head: 'round', eyes: 'oval',
      base: 0xf3efe4, trim: 0x7fd8c0, glow: 0x3dffd0, cheek: '#ff9db8', hp: 120, speed: 1, power: 1,
      kit: { moves: { rise: { invuln: [0, 0.27] } } },
    },
  },
  {
    id: 'nyang', en: 'NYANKO', line: '번개처럼 달려드는 장난꾸러기 고양이.', sig: '로켓 태클 돌진 거리 ↑ · 이동 최고속',
    stats: { spd: 5, pow: 2, def: 2, sp: 3 },
    frame: {
      name: '냥코', tag: '스피드 러너', W: 0.92, A: 0.95, L: 1.06, ears: 'cat', head: 'wide', eyes: 'cat', extra: 'tail',
      base: 0xff9a86, trim: 0x5a3046, glow: 0xffb23a, cheek: '#ff6a6a', hp: 100, speed: 1.25, power: 0.9, armor: 1.05,
      kit: { moves: { tackle: { dash: [[0.12, 0.44, 14]], win: [[0.14, 0.44]] } } },
    },
  },
  {
    id: 'toto', en: 'TOTO', line: '귀를 팔랑이며 빙글빙글 도는 토끼 댄서.', sig: '회오리 킥 4연타',
    stats: { spd: 4, pow: 2, def: 3, sp: 4 },
    frame: {
      name: '토토', tag: '콤보 댄서', W: 0.9, A: 1, L: 1.08, H: 1.05, ears: 'bunny', head: 'egg', eyes: 'star', extra: 'pom',
      base: 0xffc4e1, trim: 0xffffff, glow: 0xff4fd0, cheek: '#ff7ab8', hp: 105, speed: 1.12, power: 0.92,
      kit: { moves: { tornado: { win: [[0.18, 0.23], [0.27, 0.32], [0.36, 0.41], [0.46, 0.52]], dmg: 4.5 } } },
    },
  },
  {
    id: 'gomdol', en: 'GOMDOL', line: '느긋하지만 한 방이 묵직한 꿀곰 로봇.', sig: '받는 피해 -15% · 태클이 다운시킴',
    stats: { spd: 1, pow: 5, def: 5, sp: 2 },
    frame: {
      name: '곰돌', tag: '헤비 탱커', W: 1.25, A: 1.05, L: 0.88, H: 1.08, ears: 'bear', head: 'wide', eyes: 'dot',
      base: 0xffdc72, trim: 0x8a5a2c, glow: 0xff8a1f, cheek: '#ff9a5a', hp: 150, speed: 0.8, power: 1.3, armor: 0.85,
      kit: { moves: { tackle: { knock: true, dmg: 12 } } },
    },
  },
  {
    id: 'fin', en: 'FIN', line: '긴 팔다리로 멀리서 콕콕 찌르는 지느러미 로봇.', sig: '펀치·킥 사거리 +20%',
    stats: { spd: 3, pow: 3, def: 3, sp: 2 },
    frame: {
      name: '핀', tag: '리치 마스터', W: 0.92, A: 1.18, L: 1.15, H: 0.95, ears: 'fin', head: 'bean', eyes: 'visor', extra: 'scarf',
      base: 0xa6e3a0, trim: 0x2f6a46, glow: 0x5dff8a, cheek: '#ff9c8a', hp: 115, speed: 1.05, power: 1,
      kit: { reach: 1.2 },
    },
  },
  {
    id: 'luna', en: 'LUNA', line: '뿔과 별빛 고리를 단 꿈나라 마법사.', sig: '에너지 볼 고속·강화 · 게이지 +30%',
    stats: { spd: 3, pow: 2, def: 2, sp: 5 },
    frame: {
      name: '루나', tag: '에너지 마법사', W: 1, A: 1.05, L: 1.05, ears: 'horn', head: 'round', eyes: 'moon', extra: 'halo',
      base: 0xbca6ff, trim: 0x3a2466, glow: 0xd070ff, cheek: '#ff8ad8', hp: 105, speed: 1, power: 0.95, armor: 1.05,
      kit: { shotSpeed: 11, meterGain: 1.3, moves: { shot: { dmg: 10 } } },
    },
  },
];

/** fixed ladder order (light → heavy); the picked character is skipped */
const LADDER = ['nyang', 'toto', 'fin', 'luna', 'gomdol', 'bloom'];
export const ladderFor = (pick: Char) => LADDER.filter((id) => id !== pick.id).map((id) => ROSTER.find((c) => c.id === id)!.frame);

const KEY = 'oasis.ib.char';
export function savedChar(): number {
  try {
    const i = ROSTER.findIndex((c) => c.id === localStorage.getItem(KEY));
    return Math.max(0, i);
  } catch {
    return 0;
  }
}
export function saveChar(c: Char) {
  try {
    localStorage.setItem(KEY, c.id);
  } catch {
    /* private mode: selection just isn't remembered */
  }
}
