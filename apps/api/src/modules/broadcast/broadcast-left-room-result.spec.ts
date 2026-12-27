import { BroadcastService } from "./broadcast.service";

/** 방을 떠난 뒤에도 결과 장면을 끝까지 — 방 종료·대기실 복귀로 경기가 송출 방에서 빠진 경우 */
describe("BroadcastService 떠난 방의 결과 장면", () => {
  const NOW = Date.parse("2026-12-27T05:00:00.000Z");
  const ago = (ms: number) => new Date(NOW - ms);

  const roster = (userId: string, team: string) => ({
    userId,
    username: userId,
    teamIdSnapshot: team,
    assignedRole: "MID",
    user: { avatar: null, riotAccounts: [] },
  });

  /** 대기실로 돌아가 방에서 떨어진 경기 — 팀 칸은 비고 스냅샷만 남는다 */
  const detached = (over: Record<string, unknown> = {}) => ({
    id: "m1",
    status: "COMPLETED",
    round: 1,
    bracketRound: null,
    matchNumber: 1,
    bracketType: null,
    blueSideTeamId: "team-b",
    roomId: null,
    roomName: "금요 내전",
    roomTeamMode: "AUCTION",
    roomHostName: "host",
    teamAId: null,
    teamAIdSnapshot: "team-a",
    teamAName: "A팀",
    teamBId: null,
    teamBIdSnapshot: "team-b",
    teamBName: "B팀",
    winnerId: null,
    winnerIdSnapshot: "team-b",
    completedAt: ago(5_000),
    provisionalReceivedAt: null,
    rosterSnapshots: [roster("a1", "team-a"), roster("b1", "team-b")],
    ...over,
  });

  const make = (
    match: unknown,
    opts: { roomStatus?: string; teams?: unknown[] } = {},
  ) => {
    const prisma = {
      match: { findFirst: jest.fn().mockResolvedValue(match) },
      room: {
        findUnique: jest
          .fn()
          .mockResolvedValue(
            opts.roomStatus ? { status: opts.roomStatus } : null,
          ),
      },
      team: { findMany: jest.fn().mockResolvedValue(opts.teams ?? []) },
    };
    const service = new BroadcastService(
      prisma as any,
      // 라인 점수 캐시 — 결과 장면은 쓰지 않는다
      { readCached: () => null } as any,
      {} as any,
      {} as any,
    ) as any;
    service.playerBadges = jest.fn().mockResolvedValue({});
    service.riotResult = jest.fn().mockResolvedValue({ provisional: true });
    service.seriesScoreByMatchId = jest.fn().mockResolvedValue(new Map());
    return { service, prisma };
  };

  it("대기실로 돌아가 팀이 지워져도 스냅샷으로 결과 장면을 만든다", async () => {
    const { service } = make(detached(), { roomStatus: "WAITING" });

    const held = await service.leftRoomResult("host-id", "room-1", NOW);

    expect(held.scene).toBe("result");
    // 결과 장면이 끝나는 시각 = 완료 + 22초
    expect(held.sceneNextChangeAt).toBe(NOW - 5_000 + 22_000);
    // 블루 진영은 blueSideTeamId, 승리 팀은 스냅샷에서
    expect(held.match.blue.id).toBe("team-b");
    expect(held.match.blue.name).toBe("B팀");
    expect(held.match.red.name).toBe("A팀");
    expect(held.match.winnerId).toBe("team-b");
    expect(held.match.blue.members.map((m: any) => m.userId)).toEqual(["b1"]);
    expect(held.match.riot).toEqual({ provisional: true });
    // 지금 방(대기 중)이 아니라 끝난 판 기준 — 오버레이가 방 장면을 고르지 않는다
    expect(held.room).toMatchObject({
      id: "room-1",
      name: "금요 내전",
      status: "COMPLETED",
    });
    expect(service.riotResult).toHaveBeenCalledWith("m1", "team-b", "team-a");
  });

  it("방이 종료돼 송출할 방이 없어도 결과 장면을 낸다 — 남은 팀 색을 살린다", async () => {
    const { service } = make(
      detached({
        roomId: "room-1",
        teamAId: "team-a",
        teamBId: "team-b",
        winnerId: "team-b",
      }),
      {
        teams: [
          { id: "team-a", color: "#111111", captainId: "a1" },
          { id: "team-b", color: "#222222", captainId: "b1" },
        ],
      },
    );

    const held = await service.leftRoomResult("host-id", null, NOW);

    expect(held.scene).toBe("result");
    expect(held.room.id).toBeNull();
    expect(held.match.blue.color).toBe("#222222");
    expect(held.match.blue.captainName).toBe("b1");
  });

  it("결과 장면 시간이 지났으면 원래 흐름으로 돌려보낸다", async () => {
    const { service } = make(detached({ completedAt: ago(23_000) }), {
      roomStatus: "WAITING",
    });

    expect(await service.leftRoomResult("host-id", "room-1", NOW)).toBeNull();
  });

  it("결과창이 승패 입력 뒤에 왔으면 도착 시각부터 다시 22초", async () => {
    const { service } = make(
      detached({
        completedAt: ago(60_000),
        provisionalReceivedAt: ago(10_000),
      }),
      { roomStatus: "WAITING" },
    );

    const held = await service.leftRoomResult("host-id", "room-1", NOW);

    expect(held.sceneNextChangeAt).toBe(NOW - 10_000 + 22_000);
  });

  it("끝난 경기가 송출 중인 방에 그대로 있으면 평소 흐름에 맡긴다", async () => {
    const { service } = make(detached({ roomId: "room-1" }), {
      roomStatus: "IN_PROGRESS",
    });

    expect(await service.leftRoomResult("host-id", "room-1", NOW)).toBeNull();
  });

  it("방장이 벌써 다음 내전을 진행 중이면 지난 판으로 돌아가지 않는다", async () => {
    const { service } = make(detached(), { roomStatus: "DRAFT" });

    expect(await service.leftRoomResult("host-id", "room-1", NOW)).toBeNull();
  });

  it("방금 끝난 경기가 없으면 null", async () => {
    const { service } = make(null);

    expect(await service.leftRoomResult("host-id", null, NOW)).toBeNull();
  });
});
