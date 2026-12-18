/**
 * 역할 퀘스트 칸의 아이템 — 우리 이름(item7)이 있으면 그것, 없으면 Riot 이름(roleBoundItem).
 * 빈 칸(0·없음)은 null. 예전에는 item7 만 읽어서 Riot 기록의 이 칸이 통째로 버려졌다.
 */
export function roleQuestItemOf(participant: {
  item7?: unknown;
  roleBoundItem?: unknown;
}): number | null {
  for (const value of [participant.item7, participant.roleBoundItem]) {
    if (typeof value === "number" && value > 0) return value;
  }
  return null;
}
