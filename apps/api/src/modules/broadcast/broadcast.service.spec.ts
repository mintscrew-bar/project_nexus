import { BroadcastService } from "./broadcast.service";

/**
 * auto 장면 전환에서 "방금 끝난 경기의 결과"가 제 시간을 채우는지 본다.
 *
 * 실제로 방송에서 결과 화면이 뜨자마자 사라졌다. 다전제는 한 세트가 끝나도
 * 시리즈 슬롯이 IN_PROGRESS로 남아 있어 진행 중 경기가 계속 잡히는데,
 * 포커스 분기가 결과 분기보다 앞에 있어서 곧장 대진표·경기 소개로 넘어갔다.
 */
describe("BroadcastService auto 장면", () => {
  let prisma: any;
  let service: BroadcastService;

  const roomId = "room-1";
  const now = Date.now();

  /** match.findFirst 를 where 조건으로 갈라 응답한다 (진행 중 / 최근 완료). */
  const mockMatches = (opts: {
    live?: { id: string; startedAt: Date | null } | null;
    completed?: { id: string; completedAt: Date } | null;
  }) => {
    prisma.match.findFirst.mockImplementation((args: any) => {
      if (args?.where?.status === "IN_PROGRESS") {
        return Promise.resolve(opts.live ?? null);
      }
      if (args?.where?.status === "COMPLETED") {
        return Promise.resolve(opts.completed ?? null);
      }
      return Promise.resolve(null);
    });
  };

  const resolve = (room: any) =>
    (service as any).resolveControlledScene("auto", roomId, room);

  let matchSeries: any;

  beforeEach(() => {
    prisma = {
      match: {
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
      },
    };
    matchSeries = { getRoomSeriesScores: jest.fn().mockResolvedValue([]) };
    service = new BroadcastService(prisma, {} as any, matchSeries, {} as any);
  });

  describe("다전제 세트 스코어", () => {
    it("시리즈 승수를 진영 기준으로 옮겨 담는다", () => {
      // 시리즈는 A/B 기준이라, 블루가 teamB 면 스코어도 뒤집어야 한다.
      const detail = (service as any).matchDetail(
        {
          id: "set-3",
          status: "COMPLETED",
          teamAId: "team-a",
          teamBId: "team-b",
          blueSideTeamId: "team-b",
          winnerId: "team-a",
        },
        new Map([
          ["team-a", { id: "team-a", name: "A팀", members: [] }],
          ["team-b", { id: "team-b", name: "B팀", members: [] }],
        ]),
        {
          seriesId: "series-1",
          bestOf: 3,
          teamAId: "team-a",
          teamBId: "team-b",
          teamAWins: 2,
          teamBWins: 1,
          winsNeeded: 2,
          status: "COMPLETED",
          winnerId: "team-a",
          currentGameNumber: 3,
        },
      );

      expect(detail.blue.name).toBe("B팀");
      expect(detail.blueScore).toBe(1);
      expect(detail.redScore).toBe(2);
      expect(detail.bestOf).toBe(3);
    });

    it("시리즈가 없는 단판이면 스코어 필드를 붙이지 않는다", () => {
      // 이 값이 비어 있으면 오버레이가 승패로 0/1 을 만든다(종전 동작).
      const detail = (service as any).matchDetail(
        {
          id: "match-1",
          status: "COMPLETED",
          teamAId: "team-a",
          teamBId: "team-b",
          winnerId: "team-a",
        },
        new Map(),
        null,
      );

      expect(detail.blueScore).toBeUndefined();
      expect(detail.bestOf).toBeUndefined();
    });
  });

  it("경기가 끝나면 다음 경기가 진행 중이어도 결과를 먼저 보여준다", async () => {
    const completedAt = new Date(now - 2_000);
    mockMatches({
      live: { id: "set-2", startedAt: new Date(now - 1_000) },
      completed: { id: "set-1", completedAt },
    });

    const result = await resolve({
      // 방장이 경기 시작 전에 중계 대상을 골라둔 상태
      broadcastFocusChangedAt: new Date(now - 60_000),
    });

    expect(result.scene).toBe("result");
    // 결과 재생(약 14초)과 스코어보드를 다 보여 준 뒤 전환하도록 전환 시각을 함께 준다.
    expect(result.nextChangeAt).toBe(completedAt.getTime() + 22_000);
  });

  it("결과 시간이 지나면 진행 중 경기로 넘어간다", async () => {
    mockMatches({
      live: { id: "set-2", startedAt: new Date(now - 300_000) },
      completed: { id: "set-1", completedAt: new Date(now - 30_000) },
    });

    const result = await resolve({ broadcastFocusChangedAt: null });

    expect(result.scene).toBe("match");
  });

  it("결과 재생 뒤 다음 세트가 있으면 4초간 진영 교대를 안내한다", async () => {
    const clock = jest.spyOn(Date, "now").mockReturnValue(now);
    const completedAt = new Date(now - 23_000);
    mockMatches({ completed: { id: "set-1", completedAt } });
    jest
      .spyOn(service as any, "nextSeriesMatch")
      .mockResolvedValue({ id: "set-2" });
    try {
      expect(await resolve({})).toEqual({
        scene: "side-swap",
        nextChangeAt: completedAt.getTime() + 26_000,
      });
    } finally {
      clock.mockRestore();
    }
  });

  it("시리즈가 완료된 방에는 진영 교대 안내를 내보내지 않는다", async () => {
    mockMatches({
      completed: { id: "set-3", completedAt: new Date(now - 23_000) },
    });
    const next = jest.spyOn(service as any, "nextSeriesMatch");
    expect((await resolve({ status: "COMPLETED" })).scene).toBe("summary");
    expect(next).not.toHaveBeenCalled();
  });

  it("마지막 경기로 방이 끝나도 결과를 먼저 보여 주고 최종 결과로 넘어간다", async () => {
    // 단판 내전·결승 — 결과가 들어오는 순간 방이 COMPLETED 가 된다.
    // 끝난 방도 10분간 송출 대상으로 남으므로(broadcast-resolve.util) 여기까지 온다.
    const completedAt = new Date(now - 2_000);
    mockMatches({ completed: { id: "final", completedAt } });

    const result = await resolve({ status: "COMPLETED" });

    expect(result.scene).toBe("result");
    expect(result.nextChangeAt).toBe(completedAt.getTime() + 22_000);
  });

  it("단판처럼 다음 세트가 없으면 교대 장면을 건너뛴다", async () => {
    mockMatches({
      completed: { id: "single", completedAt: new Date(now - 23_000) },
    });
    expect((await resolve({})).scene).toBe("bracket");
  });

  it("방장이 결과를 본 뒤 다음 경기를 고르면 그 선택을 따른다", async () => {
    mockMatches({
      live: { id: "match-2", startedAt: new Date(now - 1_000) },
      completed: { id: "match-1", completedAt: new Date(now - 5_000) },
    });

    // 경기 종료보다 나중에 포커스를 바꿨다 = 결과를 보고 넘긴 것
    const result = await resolve({
      broadcastFocusChangedAt: new Date(now - 2_000),
    });

    expect(result.scene).not.toBe("result");
  });

  it("중계 중인 경기는 속보로 다시 띄우지 않는다", async () => {
    // 지금 보고 있는 경기가 끝난 건 결과 화면이 맡는다. 속보는 "다른" 경기다.
    prisma.match.findFirst.mockResolvedValue(null);

    const result = await (service as any).recentOtherResult(
      roomId,
      "match-1",
      new Map(),
    );

    expect(result).toBeNull();
    const where = prisma.match.findFirst.mock.calls[0][0].where;
    expect(where.id).toEqual({ not: "match-1" });
    expect(where.status).toBe("COMPLETED");
    // 방금 끝난 것만 — 오래된 결과가 뒤늦게 튀어나오면 안 된다.
    expect(where.completedAt.gte).toBeInstanceOf(Date);
  });

  it("다른 경기가 방금 끝났으면 걷을 시각과 함께 내보낸다", async () => {
    const completedAt = new Date(now - 1_000);
    prisma.match.findFirst.mockResolvedValue({
      id: "match-2",
      status: "COMPLETED",
      matchNumber: 3,
      round: 1,
      bracketRound: null,
      winnerId: "team-a",
      blueSideTeamId: null,
      bracketType: null,
      teamAId: "team-a",
      teamBId: "team-b",
      completedAt,
    });

    const result = await (service as any).recentOtherResult(
      roomId,
      "match-1",
      new Map([
        ["team-a", { id: "team-a", name: "A팀", members: [] }],
        ["team-b", { id: "team-b", name: "B팀", members: [] }],
      ]),
    );

    expect(result.id).toBe("match-2");
    expect(result.winnerId).toBe("team-a");
    expect(result.hideAt).toBe(completedAt.getTime() + 8_000);
  });

  it("대진표는 다전제 시리즈를 한 장으로 묶는다", () => {
    // 세트를 그대로 그리면 BO3 한 대진이 카드 세 장이 된다.
    const series = {
      seriesId: "series-1",
      bestOf: 3,
      teamAId: "team-a",
      teamBId: "team-b",
      teamAWins: 2,
      teamBWins: 1,
      winsNeeded: 2,
      status: "COMPLETED",
      winnerId: "team-a",
      currentGameNumber: 3,
    };
    const sets = ["set-1", "set-2", "set-3"].map((id) => ({
      id,
      // 세트별 승자는 갈리지만 대진 승자는 시리즈 것이어야 한다
      status: "COMPLETED",
      winnerId: id === "set-2" ? "team-b" : "team-a",
      round: 1,
      matchNumber: 1,
      teamAId: "team-a",
      teamBId: "team-b",
    }));
    const seriesByMatchId = new Map(sets.map((set) => [set.id, series]));

    const result = (service as any).collapseSeries(
      sets,
      seriesByMatchId,
      new Map([
        ["team-a", { id: "team-a", name: "A팀", members: [] }],
        ["team-b", { id: "team-b", name: "B팀", members: [] }],
      ]),
    );

    expect(result).toHaveLength(1);
    // 마지막 세트를 진 팀이 대진 승자로 보이면 안 된다
    expect(result[0].winnerId).toBe("team-a");
    expect(result[0].blueScore).toBe(2);
    expect(result[0].redScore).toBe(1);
  });

  it("단판 방은 매치를 그대로 통과시킨다", () => {
    const matches = [
      { id: "m1", status: "COMPLETED", teamAId: "a", teamBId: "b" },
      { id: "m2", status: "PENDING", teamAId: "a", teamBId: "b" },
    ];

    const result = (service as any).collapseSeries(
      matches,
      new Map(),
      new Map(),
    );

    expect(result).toHaveLength(2);
  });

  it("고정 장면은 그대로 내보낸다", async () => {
    const result = await (service as any).resolveControlledScene(
      "result",
      roomId,
      {},
    );

    expect(result).toEqual({ scene: "result", nextChangeAt: null });
  });
});
