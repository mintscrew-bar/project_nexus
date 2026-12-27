import { UserService } from "./user.service";

/**
 * 대기실 카드·드래프트 선수 카드의 전적 줄(판·승률·KDA) 일괄 조회.
 */
describe("UserService.getInhouseSummaries — 내전 전적 한 줄", () => {
  // A 팀이 이긴 경기 / B 팀이 이긴 경기 / 결과 없는 경기
  const wonByA = {
    status: "COMPLETED",
    winnerId: "team-a",
    winnerIdSnapshot: null,
    teamAId: "team-a",
    teamBId: "team-b",
    teamAIdSnapshot: null,
    teamBIdSnapshot: null,
  };
  // 방이 정리돼 팀이 지워진 경기 — 스냅샷으로 승자를 가린다
  const wonByBSnapshot = {
    status: "COMPLETED",
    winnerId: null,
    winnerIdSnapshot: "old-b",
    teamAId: null,
    teamBId: null,
    teamAIdSnapshot: "old-a",
    teamBIdSnapshot: "old-b",
  };
  const noResult = { ...wonByA, winnerId: null };
  const inProgress = { ...wonByA, status: "IN_PROGRESS" };

  const build = (rosters: any[], kdaRows: any[]) => {
    const prisma = {
      matchRosterSnapshot: { findMany: jest.fn().mockResolvedValue(rosters) },
      matchParticipant: { groupBy: jest.fn().mockResolvedValue(kdaRows) },
    };
    const service = new UserService(
      prisma as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );
    return { service, prisma };
  };

  it("사람별로 판 수·승률·KDA 를 묶어 준다", async () => {
    const { service } = build(
      [
        { userId: "u1", teamSlot: "A", match: wonByA },
        { userId: "u1", teamSlot: "A", match: wonByBSnapshot },
        { userId: "u1", teamSlot: "B", match: wonByBSnapshot },
        { userId: "u2", teamSlot: "B", match: wonByA },
      ],
      [
        {
          userId: "u1",
          _avg: { kills: 6, deaths: 4, assists: 8 },
          _count: { id: 3 },
        },
      ],
    );

    const result = await service.getInhouseSummaries(["u1", "u2"]);

    expect(result.u1).toEqual({
      games: 3,
      wins: 2,
      losses: 1,
      winRate: 67,
      kda: 3.5,
    });
    // 상세 전적이 없는 사람은 KDA 가 null
    expect(result.u2).toEqual({
      games: 1,
      wins: 0,
      losses: 1,
      winRate: 0,
      kda: null,
    });
  });

  it("끝나지 않았거나 결과가 없는 경기는 판 수에 넣지 않는다", async () => {
    const { service } = build(
      [
        { userId: "u1", teamSlot: "A", match: noResult },
        { userId: "u1", teamSlot: "A", match: inProgress },
      ],
      [],
    );

    expect(await service.getInhouseSummaries(["u1"])).toEqual({});
  });

  it("평균 데스가 1 미만이면 1 로 나눈다", async () => {
    const { service } = build(
      [{ userId: "u1", teamSlot: "A", match: wonByA }],
      [
        {
          userId: "u1",
          _avg: { kills: 4, deaths: 0.5, assists: 3 },
          _count: { id: 1 },
        },
      ],
    );

    expect((await service.getInhouseSummaries(["u1"])).u1.kda).toBe(7);
  });

  it("빈 값·중복을 버리고, 아무도 없으면 DB 를 읽지 않는다", async () => {
    const { service, prisma } = build([], []);

    expect(await service.getInhouseSummaries(["", ""])).toEqual({});
    expect(prisma.matchRosterSnapshot.findMany).not.toHaveBeenCalled();

    await service.getInhouseSummaries(["u1", "u1", "", "u2"]);
    expect(
      prisma.matchRosterSnapshot.findMany.mock.calls[0][0].where.userId,
    ).toEqual({ in: ["u1", "u2"] });
  });

  it("한 번에 100명까지만 읽는다", async () => {
    const { service, prisma } = build([], []);
    const ids = Array.from({ length: 130 }, (_, i) => `u${i}`);

    await service.getInhouseSummaries(ids);

    expect(
      prisma.matchRosterSnapshot.findMany.mock.calls[0][0].where.userId.in,
    ).toHaveLength(100);
  });
});
