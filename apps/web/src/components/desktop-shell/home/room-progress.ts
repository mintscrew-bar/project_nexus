/** 방 진행 단계 — 홈의 참가 중인 방 카드 막대(대기 → 팀 구성 → 역할 → 경기) */
const STEPS = [
  "WAITING",
  "TEAM_SELECTION",
  "ROLE_SELECTION",
  "IN_PROGRESS",
] as const;

const LABEL: Record<string, string> = {
  WAITING: "대기 중",
  TEAM_SELECTION: "팀 구성 중",
  DRAFT: "드래프트 중",
  DRAFT_COMPLETED: "드래프트 완료",
  ROLE_SELECTION: "역할 선택 중",
  IN_PROGRESS: "경기 진행 중",
};

export function roomStatusLabel(status: string): string {
  return LABEL[status] ?? "진행 중";
}

/** 지금까지 끝난 단계 수(1부터) — DRAFT 계열은 팀 구성 단계로 본다 */
export function roomStepIndex(status: string): number {
  const normalized =
    status === "DRAFT" || status === "DRAFT_COMPLETED"
      ? "TEAM_SELECTION"
      : status;
  const i = STEPS.indexOf(normalized as (typeof STEPS)[number]);
  return i < 0 ? 1 : i + 1;
}

export const ROOM_STEP_COUNT = STEPS.length;
