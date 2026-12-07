/**
 * 게임 종료 자동 전환 판단 — **새 사설방 결과창이 도착하면** 결과 화면으로.
 * 롤 단계 순서(게임 중 → 통계 대기 → 종료 직전 → 종료)에 기대지 않는다(2초 간격 관찰이라 중간 단계를 본다).
 * 결과창은 사설방 게임에서만 만들어지므로 랭크·일반 게임에서는 넘기지 않는다.
 * 사용자가 입력 중이거나 창(모달)을 열어 두었으면 넘기지 않고 알림만.
 *
 * @param prevEogId 직전에 본 결과창 게임 번호 — undefined 면 첫 관찰(기준값, 넘기지 않음)
 * @param eogId 지금 결과창 게임 번호(없으면 null)
 */
export function eogAutoRoute(
  prevEogId: number | null | undefined,
  eogId: number | null,
  busy: boolean,
): "route" | "notify" | "none" {
  if (prevEogId === undefined) return "none";
  if (eogId == null || eogId === prevEogId) return "none";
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
