/** 팀 구성 방식마다 다른 옅은 색 — 인원 칸 바탕(다른 내전)과 그림 없는 큰 칸 바탕에 쓴다 */
export const MODE_TINT: Record<string, string> = {
  AUCTION: "bg-rose-500/25",
  AUTO_BALANCE: "bg-blue-500/25",
  SNAKE_DRAFT: "bg-emerald-500/25",
  MANUAL_TEAM: "bg-white/[0.08]",
};

/** 큰 칸에 방장 프로필 배경이 없을 때 깔리는 빛 — 방식 색이 오른쪽 위에서 번진다 */
export const MODE_GLOW: Record<string, string> = {
  AUCTION: "rgba(244, 63, 94, 0.42)",
  AUTO_BALANCE: "rgba(59, 130, 246, 0.42)",
  SNAKE_DRAFT: "rgba(16, 185, 129, 0.4)",
  MANUAL_TEAM: "rgba(148, 163, 184, 0.3)",
};

/** 좁은 인원 칸에 들어가는 짧은 방식 이름 — 「스네이크 드래프트」는 74px 칸에서 잘린다 */
const MODE_SHORT: Record<string, string> = {
  AUCTION: "경매",
  SNAKE_DRAFT: "스네이크",
  AUTO_BALANCE: "자동 밸런스",
  MANUAL_TEAM: "자유 선택",
};
export const roomModeShort = (mode: string) => MODE_SHORT[mode] ?? mode;

export const PLATFORM_LABEL: Record<string, string> = {
  CHZZK: "치지직",
  SOOP: "숲",
};

/** 들어가기 버튼 글자 — 방 들어가기 규칙(room-entry)의 결과를 그대로 옮긴다 */
export function enterLabel(enterAs: "return" | "join" | "watch" | null) {
  if (enterAs === "return") return "돌아가기";
  if (enterAs === "watch") return "관전하기";
  if (enterAs === "join") return "참가하기";
  return null;
}
