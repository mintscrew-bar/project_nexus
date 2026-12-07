/**
 * 게임 종료 자동 전환 판단 — 게임을 하다(InProgress·GameStart) 끝나면(EndOfGame·PreEndOfGame)
 * 결과 화면으로 넘긴다. 사용자가 입력 중이거나 창(모달)을 열어 두었으면 넘기지 않고 알림만.
 * 로비에서 바로 종료 단계로 보이는 경우(게임이 끝난 뒤 앱을 켬)는 넘기지 않는다.
 */
const PLAYING = new Set(["InProgress", "GameStart"]);
const ENDED = new Set(["EndOfGame", "PreEndOfGame"]);

export function shouldAutoRoute(
  phase: string | null,
  prevPhase: string | null,
  busy: boolean,
): "route" | "notify" | "none" {
  if (!phase || !prevPhase) return "none";
  if (!ENDED.has(phase) || !PLAYING.has(prevPhase)) return "none";
  return busy ? "notify" : "route";
}

/** 지금 사용자가 무언가 입력 중이거나 창(모달)을 열어 둔 상태인지 */
export function isUserBusy(doc: Document): boolean {
  const el = doc.activeElement as HTMLElement | null;
  const typing =
    !!el &&
    (el.tagName === "INPUT" ||
      el.tagName === "TEXTAREA" ||
      el.isContentEditable === true);
  const dialogOpen = !!doc.querySelector(
    '[role="dialog"][aria-modal="true"], dialog[open]',
  );
  return typing || dialogOpen;
}
