/** 팀 구성 방식마다 다른 옅은 색 — 방 줄 맨 앞 방식 칸의 바탕 */
export const MODE_TINT: Record<string, string> = {
  AUCTION: "bg-rose-500/25",
  AUTO_BALANCE: "bg-blue-500/25",
  SNAKE_DRAFT: "bg-emerald-500/25",
  MANUAL_TEAM: "bg-white/[0.08]",
};

/** 좁은 방식 칸에 들어가는 짧은 이름 — 「스네이크 드래프트」는 84px 칸에서 잘린다 */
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
