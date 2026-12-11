// 방송 밴픽 오버레이 장면 규칙(React 없이 따로 확인할 수 있게 뺐다)
// docs/features/2026-12-07-live-draft-overlay-design.md 「장면 전환 규칙」

/** 앱 소식이 이만큼 없으면 끊긴 것으로 보고 밴픽 장면을 내린다(앱은 밴픽 중 5초마다 보낸다) */
export const DRAFT_STALE_MS = 15_000;
/** 게임 로딩이 시작되면 최종 밴픽을 이만큼 보여 준 뒤 원래 장면으로 */
export const DRAFT_FINAL_HOLD_MS = 10_000;

type Phase =
  "PLANNING" | "BAN_PICK" | "FINALIZATION" | "GAME_STARTING" | "ENDED";

export interface HeldDraft {
  phase: Phase;
  /** 오버레이가 받은 시각(이 PC 시계) */
  receivedAt: number;
  /** 처음 GAME_STARTING 을 받은 시각 — 최종 밴픽 유지 시간 계산 */
  finalSince: number | null;
}

/** 새 상태를 받았을 때 — 끝났으면(ENDED) null, 아니면 받은 시각과 최종 시작 시각을 적는다 */
export function receiveDraft(
  prev: HeldDraft | null,
  phase: Phase,
  now: number,
): HeldDraft | null {
  if (phase === "ENDED") return null;
  const finalSince =
    phase === "GAME_STARTING"
      ? prev?.phase === "GAME_STARTING"
        ? (prev.finalSince ?? now)
        : now
      : null;
  return { phase, receivedAt: now, finalSince };
}

/**
 * 스냅샷(5초 폴링·새로고침)으로 받은 밴픽을 쓸지.
 * 진행 중인 밴픽만 복원한다 — 최종 밴픽(GAME_STARTING)까지 복원하면 10초 뒤 내렸다가
 * 다음 폴링에 다시 뜨는 깜빡임이 생긴다. 소켓으로 막 받은 게 있으면(3초 안) 그쪽이 더 새롭다.
 */
export function shouldHydrateFromSnapshot(
  held: HeldDraft | null,
  snapshotPhase: Phase | null | undefined,
  now: number,
): boolean {
  if (
    snapshotPhase !== "PLANNING" &&
    snapshotPhase !== "BAN_PICK" &&
    snapshotPhase !== "FINALIZATION"
  ) {
    return false;
  }
  return !held || now - held.receivedAt > 3_000;
}

/** 지금 들고 있는 밴픽이 아직 화면에 둘 만한지(끊김·최종 유지 시간 지남이면 false) */
export function draftStillLive(held: HeldDraft | null, now: number): boolean {
  if (!held) return false;
  if (now - held.receivedAt > DRAFT_STALE_MS) return false;
  if (held.finalSince != null && now - held.finalSince > DRAFT_FINAL_HOLD_MS) {
    return false;
  }
  return true;
}

/**
 * 밴픽 장면을 띄울지 — 조작 패널에서 「밴픽」을 골랐으면 늘(진행 중인 밴픽이 없으면 대기 화면),
 * 자동이면 설정(자동 전환)이 켜져 있고 살아 있는 밴픽이 있을 때.
 */
export function shouldShowDraftScene(
  controlScene: string,
  autoShow: boolean,
  live: boolean,
): boolean {
  if (controlScene === "champ-select") return true;
  return autoShow && live;
}
