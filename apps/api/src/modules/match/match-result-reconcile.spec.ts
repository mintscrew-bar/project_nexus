import { MatchDataCollectionService } from "./match-data-collection.service";

/**
 * 전적을 저장할 때 기록의 승리 팀을 입력된 승패와 대조한다(사용자 결정 2026-12-18).
 * 예전에는 개인 기록의 승패만 기록대로 저장하고 경기의 승리 팀은 입력값 그대로 둬서,
 * 잘못 누른 판은 랭킹·메달(입력)과 챔피언 통계(기록)가 조용히 어긋났다.
 */
describe("전적 저장 때 승패 대조", () => {
  const objectives = {
    tower: { kills: 0, first: false },
    inhibitor: { kills: 0 },
    baron: { kills: 0, first: false },
    dragon: { kills: 0, first: false },
    riftHerald: { kills: 0 },
    champion: { kills: 0, first: false },
  };
  const liveMatch = {
    id: "match-1",
    teamAId: "a",
    teamBId: "b",
    teamA: {
      id: "a",
      members: [
        { userId: "user-a", user: { riotAccounts: [{ puuid: "pa" }] } },
      ],
    },
    teamB: {
      id: "b",
      members: [
        { userId: "user-b", user: { riotAccounts: [{ puuid: "pb" }] } },
      ],
    },
  };

  const run = async (
    wins: [boolean, boolean],
    opts: { client?: { source: "client" }; endOfGameResult?: string } = {},
  ) => {
    const order: string[] = [];
    const tx = {
      matchParticipant: {
        deleteMany: jest.fn(),
        create: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
      },
      matchTeamStats: { deleteMany: jest.fn(), create: jest.fn() },
      match: { update: jest.fn() },
      team: {
        findMany: jest.fn().mockResolvedValue([{ id: "a" }, { id: "b" }]),
      },
    };
    const prisma = {
      riotAccount: { findMany: jest.fn().mockResolvedValue([]) },
      $transaction: jest.fn(async (cb: (t: unknown) => unknown) => cb(tx)),
      statsRecomputeQueue: { upsert: jest.fn() },
    };
    const corrections = {
      reconcileWithRecord: jest.fn(async () => {
        order.push("reconcile");
        return "same";
      }),
    };
    const medals = {
      settleMatchQuietly: jest.fn(() => {
        order.push("settle");
      }),
    };
    const service = new MatchDataCollectionService(
      prisma as never,
      {} as never,
      { updateRanking: jest.fn() } as never,
      medals as never,
      undefined,
      corrections as never,
    );
    // 블루(100) = A 팀의 pa, 레드(200) = B 팀의 pb
    const matchData = {
      info: {
        endOfGameResult: opts.endOfGameResult,
        participants: [
          { puuid: "pa", teamId: 100, win: wins[0] },
          { puuid: "pb", teamId: 200, win: wins[1] },
        ],
        teams: [
          { teamId: 100, win: wins[0], objectives, bans: [] },
          { teamId: 200, win: wins[1], objectives, bans: [] },
        ],
      },
    };
    await (service as any).saveMatchData(
      "match-1",
      liveMatch,
      matchData,
      opts.client ? undefined : "KR_1",
      opts.client,
    );
    return { corrections, order };
  };

  it("Riot 기록의 승리 진영을 넥서스 팀으로 바꿔 대조한다 — 메달 정산보다 먼저", async () => {
    const { corrections, order } = await run([false, true]);

    expect(corrections.reconcileWithRecord).toHaveBeenCalledWith(
      "match-1",
      "b",
      "riot",
    );
    expect(order).toEqual(["reconcile", "settle"]);
  });

  it("방장 결과창으로 만든 전적도 대조한다(출처 client)", async () => {
    const { corrections } = await run([true, false], {
      client: { source: "client" },
    });

    expect(corrections.reconcileWithRecord).toHaveBeenCalledWith(
      "match-1",
      "a",
      "client",
    );
  });

  it.each([
    [
      "두 팀 다 패배로 온 기록",
      [false, false] as [boolean, boolean],
      undefined,
    ],
    ["두 팀 다 승리로 온 기록", [true, true] as [boolean, boolean], undefined],
    ["중단된 게임", [true, false] as [boolean, boolean], "Abort_Unexpected"],
  ])("%s은 승패 근거로 쓰지 않는다", async (_label, wins, endOfGameResult) => {
    const { corrections } = await run(wins, { endOfGameResult });
    expect(corrections.reconcileWithRecord).not.toHaveBeenCalled();
  });

  it("대조가 실패해도 전적 저장은 끝난 것으로 둔다", async () => {
    const tx = {
      matchParticipant: {
        deleteMany: jest.fn(),
        create: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
      },
      matchTeamStats: { deleteMany: jest.fn(), create: jest.fn() },
      match: { update: jest.fn() },
      team: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const service = new MatchDataCollectionService(
      {
        riotAccount: { findMany: jest.fn().mockResolvedValue([]) },
        $transaction: jest.fn(async (cb: (t: unknown) => unknown) => cb(tx)),
        statsRecomputeQueue: { upsert: jest.fn() },
      } as never,
      {} as never,
      undefined,
      undefined,
      undefined,
      {
        reconcileWithRecord: jest.fn().mockRejectedValue(new Error("db")),
      } as never,
    );
    await expect(
      (service as any).saveMatchData(
        "match-1",
        liveMatch,
        {
          info: {
            participants: [
              { puuid: "pa", teamId: 100, win: true },
              { puuid: "pb", teamId: 200, win: false },
            ],
            teams: [
              { teamId: 100, win: true, objectives, bans: [] },
              { teamId: 200, win: false, objectives, bans: [] },
            ],
          },
        },
        "KR_1",
      ),
    ).resolves.toBeUndefined();
  });
});

/** Riot 은 역할 퀘스트 칸을 roleBoundItem 으로 준다 — 내전 전적에도 item7 칼럼으로 저장한다(원딜 신발) */
describe("전적 저장 때 역할 퀘스트 칸", () => {
  it("roleBoundItem 을 item7 로 저장하고, 빈 칸은 저장하지 않는다", async () => {
    const tx = {
      matchParticipant: {
        deleteMany: jest.fn(),
        create: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
      },
      matchTeamStats: { deleteMany: jest.fn(), create: jest.fn() },
      match: { update: jest.fn() },
      team: {
        findMany: jest.fn().mockResolvedValue([{ id: "a" }, { id: "b" }]),
      },
    };
    const service = new MatchDataCollectionService(
      {
        riotAccount: { findMany: jest.fn().mockResolvedValue([]) },
        $transaction: jest.fn(async (cb: (t: unknown) => unknown) => cb(tx)),
        statsRecomputeQueue: { upsert: jest.fn() },
      } as never,
      {} as never,
    );
    const member = (userId: string, puuid: string) => ({
      userId,
      user: { riotAccounts: [{ puuid }] },
    });
    await (service as any).saveMatchData(
      "match-1",
      {
        id: "match-1",
        teamAId: "a",
        teamBId: "b",
        teamA: { id: "a", members: [member("user-a", "pa")] },
        teamB: { id: "b", members: [member("user-b", "pb")] },
      },
      {
        info: {
          participants: [
            { puuid: "pa", teamId: 100, roleBoundItem: 3006 },
            { puuid: "pb", teamId: 200, roleBoundItem: 0 },
          ],
          teams: [],
        },
      },
      "KR_1",
    );

    const saved = tx.matchParticipant.create.mock.calls.map(
      ([arg]: [any]) => arg.data,
    );
    expect(saved[0].item7).toBe(3006);
    expect(saved[1]).not.toHaveProperty("item7");
  });
});
