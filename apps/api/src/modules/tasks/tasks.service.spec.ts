import { TasksService } from "./tasks.service";

describe("TasksService pending custom match collection lock", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it("작업 중 락 TTL을 갱신하고 종료 시 heartbeat를 해제한다", async () => {
    jest.useFakeTimers();
    let finishCollection!: () => void;
    const collectionDone = new Promise<void>((resolve) => {
      finishCollection = resolve;
    });
    const redis = {
      acquireLock: jest.fn().mockResolvedValue("lock-token"),
      extendLock: jest.fn().mockResolvedValue(true),
      releaseLock: jest.fn().mockResolvedValue(undefined),
    };
    const matchDataCollectionService = {
      collectPendingMatches: jest.fn().mockReturnValue(collectionDone),
    };
    const service = Object.create(TasksService.prototype) as TasksService;
    Object.assign(service as object, {
      redis,
      matchDataCollectionService,
      logger: { warn: jest.fn(), error: jest.fn() },
    });

    const run = service.handlePendingCustomMatchCollection();
    await Promise.resolve();
    await jest.advanceTimersByTimeAsync(5 * 60 * 1000);

    expect(redis.extendLock).toHaveBeenCalledWith(
      "tasks:pending-custom-match-collection",
      "lock-token",
      30 * 60 * 1000,
    );

    finishCollection();
    await run;
    expect(redis.releaseLock).toHaveBeenCalledWith(
      "tasks:pending-custom-match-collection",
      "lock-token",
    );

    redis.extendLock.mockClear();
    await jest.advanceTimersByTimeAsync(5 * 60 * 1000);
    expect(redis.extendLock).not.toHaveBeenCalled();
  });
});

describe("TasksService 챔피언 시즌 스캔", () => {
  const makeService = (statsService: any, redis: any, onlineCount = 0) =>
    new TasksService(
      { get: jest.fn() } as any,
      {} as any,
      {} as any,
      {} as any,
      redis as any,
      statsService as any,
      {} as any,
      {} as any,
      { getOnlineUserCount: () => onlineCount } as any,
    );

  const makeStatsService = () => ({
    processChampionScanQueue: jest.fn().mockResolvedValue(2),
    enqueueChampionScanBackfill: jest.fn().mockResolvedValue(0),
  });

  it("큐를 비우고 락을 반납한다", async () => {
    // 이 크론이 사라져 있던 동안 큐가 계속 쌓이기만 했다.
    const redis = {
      acquireLock: jest.fn().mockResolvedValue("token"),
      releaseLock: jest.fn().mockResolvedValue(undefined),
    };
    const statsService = makeStatsService();

    await makeService(statsService, redis).handleChampionSeasonScan();

    expect(statsService.processChampionScanQueue).toHaveBeenCalledWith(
      2,
      undefined,
    );
    expect(redis.releaseLock).toHaveBeenCalledWith(
      "tasks:champion-season-scan",
      "token",
    );
  });

  it("접속자가 적으면 아직 수집 안 된 계정을 백필 큐에 채운다", async () => {
    // 수집이 "누가 전적을 열어봤을 때"만 돌던 탓에 대부분의 계정이 비어 있었다.
    const redis = {
      acquireLock: jest.fn().mockResolvedValue("token"),
      releaseLock: jest.fn().mockResolvedValue(undefined),
    };
    const statsService = makeStatsService();
    statsService.enqueueChampionScanBackfill.mockResolvedValue(3);

    await makeService(statsService, redis, 0).handleChampionSeasonScan();

    expect(statsService.enqueueChampionScanBackfill).toHaveBeenCalledWith(4);
    // 한가할 때는 백필 작업(음수 우선순위)도 처리 대상이다.
    expect(statsService.processChampionScanQueue).toHaveBeenCalledWith(
      2,
      undefined,
    );
  });

  it("접속자가 많으면 백필을 걸지도, 집지도 않는다", async () => {
    // Riot 예산은 하나뿐이라, 사람이 붙어 있으면 전적 검색이 먼저 써야 한다.
    const redis = {
      acquireLock: jest.fn().mockResolvedValue("token"),
      releaseLock: jest.fn().mockResolvedValue(undefined),
    };
    const statsService = makeStatsService();

    await makeService(statsService, redis, 20).handleChampionSeasonScan();

    expect(statsService.enqueueChampionScanBackfill).not.toHaveBeenCalled();
    expect(statsService.processChampionScanQueue).toHaveBeenCalledWith(2, 0);
  });

  it("락을 못 잡으면 큐를 건드리지 않는다", async () => {
    const redis = {
      acquireLock: jest.fn().mockResolvedValue(null),
      releaseLock: jest.fn(),
    };
    const statsService = { processChampionScanQueue: jest.fn() };

    await makeService(statsService, redis).handleChampionSeasonScan();

    expect(statsService.processChampionScanQueue).not.toHaveBeenCalled();
  });

  it("스캔이 실패해도 락은 반납한다", async () => {
    const redis = {
      acquireLock: jest.fn().mockResolvedValue("token"),
      releaseLock: jest.fn().mockResolvedValue(undefined),
    };
    const statsService = {
      processChampionScanQueue: jest.fn().mockRejectedValue(new Error("riot")),
    };

    await expect(
      makeService(statsService, redis).handleChampionSeasonScan(),
    ).resolves.toBeUndefined();
    expect(redis.releaseLock).toHaveBeenCalled();
  });
});

describe("TasksService 밸런스 점수 복구", () => {
  it("12시간 작업에서 전체 점수를 갱신하고 락을 반납한다", async () => {
    const redis = {
      acquireLock: jest.fn().mockResolvedValue("balance-token"),
      releaseLock: jest.fn().mockResolvedValue(undefined),
    };
    const balanceScores = {
      refreshAllAccounts: jest
        .fn()
        .mockResolvedValue({ updated: 12, failed: 1 }),
    };
    const service = Object.create(TasksService.prototype) as TasksService;
    Object.assign(service as object, {
      redis,
      balanceScores,
      logger: { log: jest.fn(), error: jest.fn() },
    });

    await service.handleBalanceScoreRefresh();

    expect(balanceScores.refreshAllAccounts).toHaveBeenCalledTimes(1);
    expect(redis.releaseLock).toHaveBeenCalledWith(
      "tasks:balance-score-refresh",
      "balance-token",
    );
  });
});

describe("TasksService 시간별 티어 동기화", () => {
  const account = (id: string, over: Record<string, unknown> = {}) => ({
    id,
    puuid: `puuid-${id}`,
    gameName: id,
    tagLine: "KR1",
    tier: "GOLD",
    rank: "II",
    soloWins: 10,
    soloLosses: 8,
    peakTier: "GOLD",
    peakRank: "II",
    ...over,
  });
  const ranked = (over: Record<string, unknown> = {}) => ({
    tier: "GOLD",
    rank: "II",
    lp: 40,
    wins: 10,
    losses: 8,
    flex: { tier: "SILVER", rank: "I", lp: 12, wins: 3, losses: 4 },
    ...over,
  });

  const makeService = (accounts: any[], riotService: any) => {
    const prisma = {
      riotAccount: {
        findMany: jest.fn().mockResolvedValue(accounts),
        update: jest.fn().mockResolvedValue({}),
      },
    };
    const balanceScores = { refreshAccount: jest.fn().mockResolvedValue(null) };
    const service = Object.create(TasksService.prototype) as TasksService;
    Object.assign(service as object, {
      prisma,
      riotService,
      balanceScores,
      tierSyncGapMs: 0,
      logger: { log: jest.fn(), warn: jest.fn(), error: jest.fn() },
    });
    return { service, prisma, balanceScores };
  };

  afterEach(() => jest.restoreAllMocks());

  it("Riot 을 직접 부르지 않고 전역 예산을 거치는 조회로 받는다", async () => {
    const direct = jest.spyOn(global, "fetch");
    const riotService = {
      getRankedInfoByPuuid: jest.fn().mockResolvedValue(ranked()),
    };
    const { service } = makeService([account("a"), account("b")], riotService);

    await service.handleTierSync();

    expect(direct).not.toHaveBeenCalled();
    expect(riotService.getRankedInfoByPuuid.mock.calls).toEqual([
      ["puuid-a"],
      ["puuid-b"],
    ]);
  });

  it("솔로 티어뿐 아니라 승패와 자유 랭크도 같이 저장한다", async () => {
    const riotService = {
      getRankedInfoByPuuid: jest
        .fn()
        .mockResolvedValue(ranked({ tier: "PLATINUM", rank: "IV", wins: 14 })),
    };
    const { service, prisma, balanceScores } = makeService(
      [account("a")],
      riotService,
    );

    await service.handleTierSync();

    expect(prisma.riotAccount.update.mock.calls[0][0]).toMatchObject({
      where: { id: "a" },
      data: {
        tier: "PLATINUM",
        rank: "IV",
        lp: 40,
        soloWins: 14,
        soloLosses: 8,
        flexTier: "SILVER",
        flexRank: "I",
        flexLp: 12,
        flexWins: 3,
        flexLosses: 4,
        peakTier: "PLATINUM",
      },
    });
    // 티어·전적이 바뀌었으니 밸런스 점수도 다시 계산한다
    expect(balanceScores.refreshAccount).toHaveBeenCalledWith("a");
  });

  it("바뀐 게 없으면 밸런스 점수를 다시 계산하지 않는다", async () => {
    const riotService = {
      getRankedInfoByPuuid: jest.fn().mockResolvedValue(ranked()),
    };
    const { service, balanceScores } = makeService([account("a")], riotService);

    await service.handleTierSync();

    expect(balanceScores.refreshAccount).not.toHaveBeenCalled();
  });

  it("Riot 예산이 바닥나면(429) 남은 계정은 다음 시간으로 미룬다", async () => {
    const tooMany = Object.assign(new Error("Rate limit exceeded"), {
      getStatus: () => 429,
    });
    const riotService = {
      getRankedInfoByPuuid: jest
        .fn()
        .mockResolvedValueOnce(ranked())
        .mockRejectedValueOnce(tooMany),
    };
    const { service, prisma } = makeService(
      [account("a"), account("b"), account("c")],
      riotService,
    );

    await service.handleTierSync();

    expect(riotService.getRankedInfoByPuuid).toHaveBeenCalledTimes(2);
    expect(prisma.riotAccount.update).toHaveBeenCalledTimes(1);
  });

  it("한 계정이 실패해도(없는 계정 등) 나머지는 계속한다", async () => {
    const riotService = {
      getRankedInfoByPuuid: jest
        .fn()
        .mockRejectedValueOnce(
          Object.assign(new Error("not found"), { getStatus: () => 404 }),
        )
        .mockResolvedValueOnce(ranked()),
    };
    const { service, prisma } = makeService(
      [account("a"), account("b")],
      riotService,
    );

    await service.handleTierSync();

    expect(prisma.riotAccount.update).toHaveBeenCalledTimes(1);
    expect(prisma.riotAccount.update.mock.calls[0][0].where).toEqual({
      id: "b",
    });
  });
});
