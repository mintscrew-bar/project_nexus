/**
 * 방 카드를 눌렀을 때 들어갈 수 있는지 — 사이트 방 카드(RoomCard)와 데스크톱 앱 카드가 같이 쓴다.
 * - 대기 중이고 자리가 있으면 참가
 * - 대기 중이고 꽉 찼으면 관전(관전 허용 방)
 * - 내가 참가 중인 방이면 돌아가기
 * - 그 밖(진행 중인 남의 방 등)은 들어갈 수 없다
 */
export interface RoomEntryInput {
  status: string;
  maxParticipants: number;
  allowSpectators?: boolean;
  participants?: { userId?: string; role?: string }[];
}

export type RoomEnterAs = "return" | "join" | "watch" | null;

export function getRoomEntry(
  room: RoomEntryInput,
  currentUserId?: string | null,
) {
  const participants = room.participants ?? [];
  const currentPlayers = participants.filter(
    (p) => p.role !== "SPECTATOR",
  ).length;
  const isFull = currentPlayers >= room.maxParticipants;
  const isParticipant =
    !!currentUserId && participants.some((p) => p.userId === currentUserId);
  const canJoinAsPlayer = room.status === "WAITING" && !isFull;
  const canWatch =
    room.status === "WAITING" && isFull && room.allowSpectators !== false;
  const enterAs: RoomEnterAs = isParticipant
    ? "return"
    : canJoinAsPlayer
      ? "join"
      : canWatch
        ? "watch"
        : null;
  const occupancy = Math.max(
    0,
    Math.min(100, (currentPlayers / Math.max(room.maxParticipants, 1)) * 100),
  );
  return {
    currentPlayers,
    isFull,
    isParticipant,
    canEnter: enterAs !== null,
    enterAs,
    occupancy,
  };
}

/** 팀 구성 방식 이름 */
export function roomModeLabel(mode: string): string {
  switch (mode) {
    case "AUCTION":
      return "경매";
    case "SNAKE_DRAFT":
      return "스네이크 드래프트";
    case "AUTO_BALANCE":
      return "자동 밸런스";
    case "MANUAL_TEAM":
      return "자유 팀 선택";
    default:
      return mode;
  }
}
