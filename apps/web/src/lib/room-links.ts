import { getGame } from "@nexus/types";

/**
 * 방으로 가는 링크는 **그 방의 게임**을 따라간다.
 *
 * 보고 있는 화면의 게임이 아니라 방의 게임으로 경로를 만든다. 옛 방 데이터에는
 * 게임이 없거나 지금 받지 않는 값일 수 있어, 그때는 기본 게임으로 떨어뜨린다.
 */
export function roomPath(
  room: { id: string; gameTitle?: string | null },
  suffix = "/lobby",
): string {
  return `/${getGame(room.gameTitle).slug}/tournaments/${room.id}${suffix}`;
}
