import { getGame } from "./games";

/**
 * 로비에서 다음 단계로 넘어갈 때의 경로.
 *
 * 게임별로 갈리는 판단이 모여 있어 따로 뺐다 — 화면 파일 안에 두면
 * 분기를 넣을 때마다 1,400줄짜리 파일을 열어야 하고 테스트도 못 붙인다.
 *
 * 경로는 전부 게임 프리픽스(`/lol`) 아래에 있다. 프리픽스를 빼먹으면
 * 리다이렉트를 한 번 더 탄다.
 */
export type StageRoom = {
  id: string;
  /** DB 에서 온 값. 없거나 모르는 값이면 기본 게임으로 본다. */
  gameTitle?: string | null;
  teamMode: "AUCTION" | "SNAKE_DRAFT" | "AUTO_BALANCE" | "MANUAL_TEAM";
};

/**
 * 팀 편성이 끝난 뒤 어디로 가는가.
 *
 * 포지션이 있는 게임(롤)은 역할 선택 → 대진표. 포지션이 없는 게임은 역할 선택을
 * 건너뛰고 곧바로 대진표로 간다.
 */
export function afterTeamsPath(room: StageRoom, gamePrefix: string): string {
  if (getGame(room.gameTitle).hasPositions) {
    return `${gamePrefix}/role-selection/${room.id}`;
  }
  return `${gamePrefix}/tournaments/${room.id}/bracket`;
}

/** 팀 편성 방식에 따른 다음 화면 */
export function getTeamModeStagePath(
  room: StageRoom,
  gamePrefix: string,
): string {
  if (room.teamMode === "AUCTION") return `${gamePrefix}/auction/${room.id}`;
  if (room.teamMode === "SNAKE_DRAFT") return `${gamePrefix}/draft/${room.id}`;
  // 자동 밸런스·수동 배정은 픽 단계가 없어 곧바로 편성 이후로 간다.
  return afterTeamsPath(room, gamePrefix);
}

/** 경기가 이미 시작된 방으로 돌아왔을 때 보여줄 화면 */
export function getRoomStagePath(
  room: StageRoom & { status?: string },
  gamePrefix: string,
): string | null {
  if (room.status === "IN_PROGRESS") {
    return `${gamePrefix}/tournaments/${room.id}/bracket`;
  }

  // 자동 밸런스는 편성 결과를 로비에서 확인하는 동안 그대로 머무른다.
  // 서버는 방장이 확정하고 대진표를 만든 뒤에야 game-starting 을 보낸다.
  if (room.teamMode === "AUTO_BALANCE") {
    return null;
  }

  if (room.status === "ROLE_SELECTION" || room.status === "DRAFT_COMPLETED") {
    // 자동 밸런스는 편성 직후 대진표로 넘기지 않는다. 팀 점수 차나 비선호 라인이
    // 나올 수 있어서 방장이 로비에서 결과를 확인하고 다시 돌리거나 확정한다.
    return afterTeamsPath(room, gamePrefix);
  }

  if (
    room.status === "DRAFT" ||
    room.status === "TEAM_SELECTION" ||
    !room.status
  ) {
    return getTeamModeStagePath(room, gamePrefix);
  }

  return null;
}
