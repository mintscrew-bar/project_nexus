import {
  afterTeamsPath,
  getRoomStagePath,
  getTeamModeStagePath,
  type StageRoom,
} from "@nexus/types";

const lolRoom = (over: Partial<StageRoom> = {}): StageRoom => ({
  id: "r1",
  gameTitle: "LOL",
  teamMode: "AUCTION",
  ...over,
});

describe("팀 편성 이후 경로", () => {
  it("롤은 역할 선택으로", () => {
    expect(afterTeamsPath(lolRoom(), "/lol")).toBe("/lol/role-selection/r1");
  });

  it("모든 경로가 게임 프리픽스 아래에 있다", () => {
    // 프리픽스를 빼먹으면 리다이렉트를 한 번 더 탄다.
    const room = lolRoom();
    expect(afterTeamsPath(room, "/lol").startsWith("/lol/")).toBe(true);
    expect(getTeamModeStagePath(room, "/lol").startsWith("/lol/")).toBe(true);
  });
});

describe("팀 편성 방식별 경로", () => {
  it("경매·스네이크는 각자의 픽 화면으로", () => {
    expect(getTeamModeStagePath(lolRoom({ teamMode: "AUCTION" }), "/lol")).toBe(
      "/lol/auction/r1",
    );
    expect(
      getTeamModeStagePath(lolRoom({ teamMode: "SNAKE_DRAFT" }), "/lol"),
    ).toBe("/lol/draft/r1");
  });

  it("수동 배정·자동 밸런스는 픽 단계가 없어 편성 이후로 바로 간다", () => {
    expect(
      getTeamModeStagePath(lolRoom({ teamMode: "MANUAL_TEAM" }), "/lol"),
    ).toBe("/lol/role-selection/r1");
  });
});

describe("진행 중인 방으로 돌아왔을 때", () => {
  it("자동 밸런스는 로비에 머무른다", () => {
    // 방장이 편성 결과를 확인하고 다시 돌릴 수 있어야 한다.
    expect(
      getRoomStagePath(
        { ...lolRoom({ teamMode: "AUTO_BALANCE" }), status: "DRAFT_COMPLETED" },
        "/lol",
      ),
    ).toBeNull();
  });

  it("진행 중인 롤 경기는 대진표로", () => {
    expect(
      getRoomStagePath({ ...lolRoom(), status: "IN_PROGRESS" }, "/lol"),
    ).toBe("/lol/tournaments/r1/bracket");
  });

  it("완료 상태는 이동시키지 않는다", () => {
    // COMPLETED 에서 옮기면 returnToLobby 직후 무한 루프가 된다.
    expect(
      getRoomStagePath({ ...lolRoom(), status: "COMPLETED" }, "/lol"),
    ).toBeNull();
  });
});
