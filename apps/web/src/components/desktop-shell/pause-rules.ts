// 앱 화면을 언제 멈추는지(규칙만 — React·스토어 없이 따로 확인할 수 있게 useGamePause 에서 뺐다)

/** 롤 게임 창이 떠 있는 단계 — 게임 로딩·게임 중·재접속 */
const IN_GAME_PHASES = new Set(["GameStart", "InProgress", "Reconnect"]);

const inGame = (phase: string | null | undefined) =>
  !!phase && IN_GAME_PHASES.has(phase);

/**
 * 꾸미기 효과(라이브 배경 영상·장식)와 캐러셀 자동 넘김을 멈출지.
 * - 게임 중 — 앱 창을 보고 있어도 멈춘다(2026-12-10, 롤과 GPU 를 나눠 썼다)
 * - 최소화(창이 안 보임)
 * - 앱 창이 뒤에 있을 때(포커스 없음, 2026-12-11) — 로비·밴픽에서 롤 클라이언트를 보는 동안
 *   앱 화면이 코어 하나의 80~90% 를 계속 썼다(게임 중엔 7%). 앱 창을 누르면 바로 다시 움직인다.
 */
export function shouldPauseEffects(
  phase: string | null | undefined,
  hidden: boolean,
  focused: boolean,
): boolean {
  return hidden || !focused || inGame(phase);
}

/**
 * 화면의 모든 CSS 애니메이션까지 멈출지(2026-12-11) — 게임 중이고 앱 창이 뒤에 있을 때.
 * 출석 점(animate-ping)·불러오는 중 표시처럼 끝없이 도는 애니메이션이 하나만 있어도 웹뷰는
 * 모니터 주사율대로 계속 새 화면을 내고, 윈도우는 그걸 롤 화면과 함께 합성한다(「앱 켜고 롤 하면
 * 마우스가 늦다」). 앱 창을 누르면(포커스) 바로 다시 움직인다 — 멈춘 채로 쓰게 두지 않는다.
 */
export function shouldFreezeAll(
  phase: string | null | undefined,
  focused: boolean,
): boolean {
  return !focused && inGame(phase);
}
