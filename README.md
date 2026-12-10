# Game Oasis

브라우저 3D 미니게임 포털 (Vite + TypeScript + three.js, 모든 에셋·사운드 절차 생성).

- 로비 `index.html` · 랭킹 대시보드 `leaderboard.html` · 문의/버그 제보 `contact.html`
- 게임: `games/<id>/index.html` + `src/games/<id>/`

```
npm install
npm run dev      # http://127.0.0.1:5199
npm run build    # dist/
```

## 게임 추가하는 법
1. `games/<id>/index.html` 만들기 (`<canvas class="oz-game">` + `/src/games/<id>/main.ts` 스크립트)
2. `src/games/<id>/main.ts`에서 `new Shell({ gameId, onStart, onPause, onResume, onRestart })` 사용
   - 인트로, 일시정지(계속/재시작/메인 화면), 탭 이탈 시 자동 일시정지, 결과+랭킹 등록을 공통으로 제공
   - 끝나면 `shell.showResult({ score, lines })`
   - 모바일: `touchLayer()`, `Stick`, `TouchButton`
3. `src/shared/registry.ts`의 `GAMES`에 항목 하나 추가 → 로비 카드, 랭킹 탭, 문의 폼 게임 목록에 자동 반영
4. (선택) `public/thumbs/<id>.jpg` 썸네일 (없으면 그라데이션 카드)

빌드 엔트리는 `vite.config.ts`가 `games/*/index.html`을 자동으로 찾습니다.

## 공유 랭킹 / 문의함 (Supabase, 무료)
1. supabase.com 에서 프로젝트 생성
2. SQL Editor에서 `supabase/schema.sql` 실행
3. Project Settings → API의 URL과 anon public 키를 `src/shared/config.ts`에 입력 후 배포

설정 전에는 랭킹이 기기 내 저장(localStorage)으로 동작하고, 문의는 GitHub 이슈 작성 창으로 연결됩니다.

## 배포
`main`에 push하면 `.github/workflows/pages.yml`이 GitHub Pages로 배포합니다.
