import { MatchWinnerCorrectionService } from "./match-winner-correction.service";

/**
 * 기록(Riot·방장 결과창)의 승리 팀과 입력된 승패 대조.
 * 사용자 결정(2026-12-18): 기록이 있으면 기록을 따른다 — 다르면 자동으로 고치고,
 * 대진이 이미 넘어가 못 고치면 「승패 불일치」로 표시만 한다.
 */
describe("MatchWinnerCorrectionService.reconcileWithRecord", () => {
  const baseMatch = {
    id: "m1",
    isInternal: true,
    status: "COMPLETED",
    roomId: "room-1",
    roomName: "테스트 방",
    roomHostId: "host",
    round: 1,
    bracketRound: null,
    seriesId: null,
    riotMatchId: "KR_1",
    completedAt: new Date("2026-12-01T10:00:00Z"),
    teamAId: "team-a",
    teamBId: "team-b",
    teamAIdSnapshot: "team-a",
    teamBIdSnapshot: "team-b",
    teamAName: "A 팀",
    teamBName: "B 팀",
    winnerId: "team-a",
    winnerIdSnapshot: "team-a",
    winnerName: "A 팀",
    resultCheck: null,
    series: null,
  };
  const roster = [
    { userId: "a1", teamSlot: "A" },
    { userId: "b1", teamSlot: "B" },
  ];

  let prisma: any;
  let ranking: any;
  let matchMedals: any;
  let medalService: any;
  let notifications: any;
  let service: MatchWinnerCorrectionService;

  const setup = (match: Record<string, unknown> = {}) => {
    prisma = {
      match: {
        findUnique: jest.fn().mockResolvedValue({ ...baseMatch, ...match }),
        count: jest.fn().mockResolvedValue(0),
        update: jest.fn(),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      matchSeries: { update: jest.fn() },
      matchRosterSnapshot: { findMany: jest.fn().mockResolvedValue(roster) },
      adminAuditLog: { create: jest.fn() },
      medalMatchVoid: { findUnique: jest.fn().mockResolvedValue(null) },
      medalLedger: { findMany: jest.fn().mockResolvedValue([]) },
      $transaction: jest.fn(async (fn: (tx: any) => unknown) => fn(prisma)),
    };
    ranking = { updateRanking: jest.fn() };
    matchMedals = { settleMatch: jest.fn().mockResolvedValue({ granted: 0 }) };
    medalService = {
      record: jest.fn().mockResolvedValue({ duplicated: false }),
    };
    notifications = { create: jest.fn().mockResolvedValue(undefined) };
    service = new MatchWinnerCorrectionService(
      prisma,
      ranking,
      matchMedals,
      medalService,
      notifications,
    );
  };

  it("기록의 승리 팀이 입력과 같으면 아무것도 바꾸지 않는다", async () => {
    setup();

    await expect(
      service.reconcileWithRecord("m1", "team-a", "riot"),
    ).resolves.toBe("same");

    expect(prisma.match.updateMany).not.toHaveBeenCalled();
    expect(ranking.updateRanking).not.toHaveBeenCalled();
    expect(notifications.create).not.toHaveBeenCalled();
  });

  it("다르면 승리 팀을 기록 쪽으로 고치고, 랭킹을 다시 계산하고, 참가자에게 알린다", async () => {
    setup();

    await expect(
      service.reconcileWithRecord("m1", "team-b", "riot"),
    ).resolves.toBe("corrected");

    expect(prisma.match.updateMany).toHaveBeenCalledWith({
      // 읽은 승패 그대로일 때만 바꾼다(동시에 두 번 고치지 않게)
      where: { id: "m1", winnerId: "team-a", winnerIdSnapshot: "team-a" },
      data: expect.objectContaining({
        winnerId: "team-b",
        winnerIdSnapshot: "team-b",
        winnerName: "B 팀",
        resultCheck: expect.objectContaining({
          state: "corrected",
          source: "riot",
          from: "A 팀",
          to: "B 팀",
        }),
      }),
    });
    // 관리자가 한 일이 아니므로 관리자 기록은 남기지 않는다
    expect(prisma.adminAuditLog.create).not.toHaveBeenCalled();
    expect(ranking.updateRanking).toHaveBeenCalledWith("a1");
    expect(ranking.updateRanking).toHaveBeenCalledWith("b1");
    const notified = notifications.create.mock.calls.map(
      ([dto]: [any]) => dto.userId,
    );
    expect(notified.sort()).toEqual(["a1", "b1", "host"]);
    expect(notifications.create.mock.calls[0][0].message).toContain("B 팀");
  });

  it("팀이 지워진 판은 스냅샷으로 맞춰 고친다", async () => {
    setup({ teamAId: null, teamBId: null, winnerId: null });

    await expect(
      service.reconcileWithRecord("m1", "team-b", "client"),
    ).resolves.toBe("corrected");

    expect(prisma.match.updateMany).toHaveBeenCalledWith({
      where: { id: "m1", winnerId: null, winnerIdSnapshot: "team-a" },
      data: expect.objectContaining({
        winnerId: null,
        winnerIdSnapshot: "team-b",
        winnerName: "B 팀",
      }),
    });
  });

  it("그 사이 다른 요청이 승패를 바꿨으면 메달·랭킹을 건드리지 않고 멈춘다", async () => {
    setup();
    prisma.match.updateMany.mockResolvedValue({ count: 0 });

    await expect(
      service.reconcileWithRecord("m1", "team-b", "riot"),
    ).rejects.toThrow("다른 요청이 방금");

    expect(medalService.record).not.toHaveBeenCalled();
    expect(ranking.updateRanking).not.toHaveBeenCalled();
    expect(notifications.create).not.toHaveBeenCalled();
    // 불일치 표시도 남기지 않는다 — 대진 문제로 막힌 것이 아니다
    expect(prisma.match.update).not.toHaveBeenCalled();
  });

  it("승자가 이미 다음 라운드에 올라갔으면 고치지 않고 불일치로 표시하고 방장에게만 알린다", async () => {
    setup();
    prisma.match.count.mockResolvedValue(1);

    await expect(
      service.reconcileWithRecord("m1", "team-b", "riot"),
    ).resolves.toBe("conflict");

    expect(prisma.match.update).toHaveBeenCalledTimes(1);
    expect(prisma.match.update).toHaveBeenCalledWith({
      where: { id: "m1" },
      data: {
        resultCheck: expect.objectContaining({
          state: "conflict",
          source: "riot",
          from: "A 팀",
          to: "B 팀",
        }),
      },
    });
    expect(ranking.updateRanking).not.toHaveBeenCalled();
    expect(
      notifications.create.mock.calls.map(([dto]: [any]) => dto.userId),
    ).toEqual(["host"]);
  });

  it("다전제 세트도 고치지 않고 불일치로 표시한다", async () => {
    setup({ seriesId: "s1", series: { id: "s1", bestOf: 3 } });

    await expect(
      service.reconcileWithRecord("m1", "team-b", "riot"),
    ).resolves.toBe("conflict");
    expect(prisma.matchSeries.update).not.toHaveBeenCalled();
  });

  it("같은 불일치를 다시 만나도 알림을 또 보내지 않는다", async () => {
    setup({
      resultCheck: { state: "conflict", source: "riot", to: "B 팀" },
    });
    prisma.match.count.mockResolvedValue(1);

    await expect(
      service.reconcileWithRecord("m1", "team-b", "riot"),
    ).resolves.toBe("conflict");
    expect(notifications.create).not.toHaveBeenCalled();
  });

  it("끝나지 않은 경기·어느 팀인지 모르는 기록은 건너뛴다", async () => {
    setup({ status: "IN_PROGRESS" });
    await expect(
      service.reconcileWithRecord("m1", "team-b", "riot"),
    ).resolves.toBe("skipped");

    setup();
    await expect(
      service.reconcileWithRecord("m1", "team-x", "riot"),
    ).resolves.toBe("skipped");
    expect(prisma.match.update).not.toHaveBeenCalled();
    expect(prisma.match.updateMany).not.toHaveBeenCalled();
  });
});
