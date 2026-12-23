import { SummonerFeedService } from "./summoner-feed.service";

const PUUID = "p".repeat(78);

/** Riot 원본 흉내 — 목록에 필요한 최소한만 */
const raw = (matchId: string, queueId = 420) => ({
  metadata: { matchId },
  info: {
    queueId,
    gameDuration: 1500,
    gameEndTimestamp: 1_700_000_000_000,
    participants: [{ puuid: PUUID, teamId: 100, kills: 3, win: true }],
    teams: [{ teamId: 100, win: true, objectives: {} }],
  },
});

/** 약속을 바깥에서 풀 수 있게 */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** 뒤에서 도는 동기화가 끝날 때까지 기다린다 */
async function settle(service: SummonerFeedService, queueIds?: number[]) {
  for (let i = 0; i < 200; i++) {
    const feed = await service.getFeed(PUUID, { queueIds });
    if (!feed.sync.active) return feed;
    await new Promise((r) => setTimeout(r, 2));
  }
  throw new Error("동기화가 끝나지 않았다");
}

describe("SummonerFeedService", () => {
  let service: SummonerFeedService;
  let prisma: any;
  let riot: any;
  let redis: any;
  /** 저장된 판(정규화 테이블에 있는 것) — 최신이 앞 */
  let storedIds: string[];
  /** 원본 JSON 이 남아 있는 판 */
  let rawIds: Set<string>;

  beforeEach(() => {
    storedIds = ["KR_3", "KR_2", "KR_1"];
    rawIds = new Set(storedIds);

    prisma = {
      // 저장된 판 목록 — LIMIT·OFFSET 은 SQL 에 들어 있으므로 흉내만 낸다
      $queryRaw: jest.fn(async () => storedIds.map((id) => ({ id }))),
      riotMatchCache: {
        findMany: jest.fn(async ({ where }: any) =>
          (where.matchId.in as string[])
            .filter((id) => rawIds.has(id))
            .map((matchId) => ({ matchId, data: raw(matchId) })),
        ),
      },
      match: {
        findMany: jest.fn(async ({ where }: any) =>
          (where.riotMatchId.in as string[])
            .filter((id) => storedIds.includes(id))
            .map((riotMatchId) => ({
              riotMatchId,
              queueId: 420,
              isInternal: false,
              gameDuration: 1500,
              completedAt: new Date(1_700_000_000_000),
              participants: [
                { puuid: PUUID, riotTeamId: 100, kills: 7, win: true },
              ],
            })),
        ),
        findFirst: jest.fn(async ({ where }: any) =>
          storedIds.includes(where.riotMatchId) ? { id: "m" } : null,
        ),
      },
      riotMatchArchive: { findMany: jest.fn(async () => []) },
      knownPuuid: { updateMany: jest.fn(async () => ({ count: 1 })) },
      riotAccount: { findFirst: jest.fn(async () => null) },
      matchParticipant: {
        findFirst: jest.fn(async () =>
          storedIds.length > 0 ? { id: "p" } : null,
        ),
      },
    };
    // 소환사 조회가 남기는 표시 — 기본은 없음(저장된 판이 있어 아는 소환사)
    redis = { exists: jest.fn(async () => false) };

    riot = {
      getMatchIdsByPuuid: jest.fn(async () => [...storedIds]),
      // 받아 오면 곧 저장(정규화)까지 된다고 본다
      getMatchById: jest.fn(async (id: string) => {
        storedIds = [id, ...storedIds.filter((x) => x !== id)];
        rawIds.add(id);
        return raw(id);
      }),
    };

    service = new SummonerFeedService(prisma, riot, redis);
    (service as any).ingestPollMs = 1;
  });

  it("Riot 응답을 기다리지 않고 저장된 판을 바로 돌려준다", async () => {
    const ids = deferred<string[]>();
    riot.getMatchIdsByPuuid.mockReturnValue(ids.promise);

    const feed = await service.getFeed(PUUID, { count: 10 });

    expect(feed.matches.map((m) => m.metadata.matchId)).toEqual([
      "KR_3",
      "KR_2",
      "KR_1",
    ]);
    expect(feed.sync.active).toBe(true);
    expect(riot.getMatchById).not.toHaveBeenCalled();

    ids.resolve([...storedIds]);
    const done = await settle(service);
    expect(done.sync).toMatchObject({ active: false, failed: false });
    expect(done.sync.syncedAt).not.toBeNull();
  });

  it("저장 안 된 새 판만 뒤에서 받아 목록에 채운다", async () => {
    riot.getMatchIdsByPuuid.mockResolvedValue(["KR_5", "KR_4", "KR_3", "KR_2"]);

    await service.getFeed(PUUID, {});
    const done = await settle(service);

    expect(riot.getMatchById.mock.calls.map((c: any[]) => c[0])).toEqual([
      "KR_5",
      "KR_4",
    ]);
    expect(done.matches.map((m) => m.metadata.matchId).slice(0, 2)).toEqual([
      "KR_4",
      "KR_5",
    ]);
    expect(done.sync.pending).toBe(0);
  });

  it("받는 동안 남은 판 수를 알려 준다", async () => {
    riot.getMatchIdsByPuuid.mockResolvedValue(["KR_5", "KR_4", "KR_3"]);
    const first = deferred<unknown>();
    riot.getMatchById.mockReturnValueOnce(first.promise);

    await service.getFeed(PUUID, {});
    // 목록 조회가 끝나고 첫 판을 기다리는 중
    await new Promise((r) => setTimeout(r, 5));
    const during = await service.getFeed(PUUID, {});
    expect(during.sync).toMatchObject({ active: true, pending: 2 });

    first.resolve(null);
    await settle(service);
  });

  it("3분 안에 다시 열면 Riot 을 다시 부르지 않는다", async () => {
    await service.getFeed(PUUID, {});
    await settle(service);
    await service.getFeed(PUUID, {});
    await settle(service);

    expect(riot.getMatchIdsByPuuid).toHaveBeenCalledTimes(1);
  });

  it("같은 소환사를 동시에 여러 곳에서 불러도 동기화는 한 번만 돈다", async () => {
    await Promise.all([
      service.getFeed(PUUID, { count: 10 }),
      service.getFeed(PUUID, { count: 20 }),
      service.getFeed(PUUID, { count: 10 }),
    ]);
    await settle(service);

    expect(riot.getMatchIdsByPuuid).toHaveBeenCalledTimes(1);
  });

  it("Riot 이 실패해도 저장된 판은 그대로 주고, 곧바로 다시 두드리지 않는다", async () => {
    riot.getMatchIdsByPuuid.mockRejectedValue(new Error("429"));

    await service.getFeed(PUUID, {});
    const done = await settle(service);

    expect(done.matches).toHaveLength(3);
    expect(done.sync).toMatchObject({ active: false, failed: true });
    expect(done.sync.syncedAt).toBeNull();

    // 화면이 다시 물어도 30초 안에는 재시도하지 않는다
    await service.getFeed(PUUID, {});
    await settle(service);
    expect(riot.getMatchIdsByPuuid).toHaveBeenCalledTimes(1);
  });

  it("새로고침을 누르면 3분이 안 지났어도 최신 목록을 다시 받는다", async () => {
    await service.getFeed(PUUID, {});
    await settle(service);
    // 방금 동기화했으므로 새로고침 간격(10초)을 지난 것처럼 되돌린다
    for (const state of (service as any).states.values()) {
      state.attemptedAt -= 60_000;
    }

    await service.getFeed(PUUID, { refresh: true });
    await settle(service);

    expect(riot.getMatchIdsByPuuid).toHaveBeenCalledTimes(2);
    // 새로고침은 3분짜리 목록 캐시를 건너뛴다
    expect(riot.getMatchIdsByPuuid.mock.calls[1][9]).toMatchObject({
      fresh: true,
    });
  });

  it("원본이 지워진 판은 저장된 칼럼으로 되살려 준다", async () => {
    rawIds.delete("KR_1");

    const feed = await service.getFeed(PUUID, {});
    await settle(service);

    const old = feed.matches.find((m) => m.metadata.matchId === "KR_1");
    expect(old?.info.participants[0]).toMatchObject({ puuid: PUUID, kills: 7 });
    // 원본이 없다고 Riot 에서 다시 받지 않는다
    expect(riot.getMatchById).not.toHaveBeenCalled();
  });

  it("큐를 여러 개 고르면(일반 = 400·430) 큐마다 목록을 받는다", async () => {
    await service.getFeed(PUUID, { queueIds: [430, 400] });
    await settle(service, [400, 430]);

    expect(riot.getMatchIdsByPuuid.mock.calls.map((c: any[]) => c[3])).toEqual([
      400, 430,
    ]);
  });

  it("다 받았으면 그 큐 묶음을 받아 왔다고 적는다(「부분 집계」 표시가 꺼진다)", async () => {
    await service.getFeed(PUUID, { queueIds: [420] });
    await settle(service, [420]);

    expect(prisma.knownPuuid.updateMany).toHaveBeenCalledWith({
      where: { puuid: PUUID },
      data: { rankedFetchedAt: expect.any(Date) },
    });

    // 전체 큐를 받았으면 네 묶음 모두
    await service.getFeed(PUUID, {});
    await settle(service);
    expect(
      Object.keys(prisma.knownPuuid.updateMany.mock.calls[1][0].data),
    ).toEqual([
      "rankedFetchedAt",
      "normalFetchedAt",
      "aramFetchedAt",
      "customFetchedAt",
    ]);
  });

  it("못 받은 판이 있으면 받아 왔다고 적지 않는다", async () => {
    riot.getMatchIdsByPuuid.mockResolvedValue(["KR_9", "KR_3"]);
    riot.getMatchById.mockResolvedValue(null);

    await service.getFeed(PUUID, {});
    await settle(service);

    expect(prisma.knownPuuid.updateMany).not.toHaveBeenCalled();
  });

  it("비공개 방 내전을 빼는 조건이 목록 조회에 들어 있다", async () => {
    await service.getFeed(PUUID, {});
    await settle(service);

    const sql = prisma.$queryRaw.mock.calls[0][0].strings.join("?");
    expect(sql).toContain('pm."isInternal" = true');
    expect(sql).toContain('COALESCE(pm."roomIsPrivate", r."isPrivate", true)');
  });

  it("모르는 소환사(등록 계정도, 저장된 판도, 조회한 적도 없음)는 Riot 을 부르지 않는다", async () => {
    storedIds = [];

    const feed = await service.getFeed(PUUID, {});
    await new Promise((r) => setTimeout(r, 5));

    expect(feed).toMatchObject({
      matches: [],
      sync: { active: false, failed: false },
    });
    expect(riot.getMatchIdsByPuuid).not.toHaveBeenCalled();
  });

  it("방금 우리가 조회해 준 소환사는 저장된 판이 없어도 받아 온다", async () => {
    storedIds = [];
    redis.exists.mockResolvedValue(true);
    riot.getMatchIdsByPuuid.mockResolvedValue(["KR_7"]);

    await service.getFeed(PUUID, {});
    const done = await settle(service);

    expect(redis.exists).toHaveBeenCalledWith(`riot:puuid-seen:${PUUID}`);
    expect(done.matches.map((m) => m.metadata.matchId)).toEqual(["KR_7"]);
  });

  it("한 번에 받는 판 수를 묶고, 남은 판은 다음 동기화로 넘긴다", async () => {
    const many = Array.from({ length: 45 }, (_, i) => `KR_${1000 - i}`);
    riot.getMatchIdsByPuuid.mockResolvedValue(many);

    await service.getFeed(PUUID, { count: 100 });
    await settle(service);

    expect(riot.getMatchById).toHaveBeenCalledTimes(30);
    // 다 못 받았으니 받아 왔다고 적지 않는다
    expect(prisma.knownPuuid.updateMany).not.toHaveBeenCalled();
  });

  // 2026-12 전수 점검 M-S3: 판 받기에는 예산이 있었지만 목록 호출에는 없었다
  describe("경기 목록 호출 예산", () => {
    /** 서로 다른 소환사 — 저장된 판이 있어 모두 "아는 소환사"로 통과한다 */
    const other = (i: number) =>
      `${PUUID.slice(0, -3)}${String(i).padStart(3, "0")}`;

    /** 돌고 있는 동기화가 모두 끝날 때까지 기다린다(settle 과 달리 새 조회를 일으키지 않는다) */
    const idle = async () => {
      for (let i = 0; i < 200; i++) {
        if ((service as any).activeSyncs === 0) return;
        await new Promise((r) => setTimeout(r, 2));
      }
      throw new Error("동기화가 끝나지 않았다");
    };

    it("소환사를 바꿔 가며 불러도 2분에 15번까지만 Riot 에 목록을 묻는다", async () => {
      for (let i = 0; i < 25; i++) {
        await service.getFeed(other(i), {});
        await idle();
      }

      expect(riot.getMatchIdsByPuuid).toHaveBeenCalledTimes(15);
    });

    it("예산이 없어도 저장된 판은 그대로 준다", async () => {
      for (let i = 0; i < 15; i++) {
        await service.getFeed(other(i), {});
        await idle();
      }

      const feed = await service.getFeed(other(99), {});

      expect(feed.matches).toHaveLength(3);
      expect(feed.sync.active).toBe(false);
      expect(feed.sync.failed).toBe(false);
    });

    it("2분이 지나면 다시 묻는다", async () => {
      const now = jest.spyOn(Date, "now");
      now.mockReturnValue(1_800_000_000_000);
      for (let i = 0; i < 15; i++) {
        await service.getFeed(other(i), {});
        await idle();
      }
      await service.getFeed(other(50), {});
      await idle();
      expect(riot.getMatchIdsByPuuid).toHaveBeenCalledTimes(15);

      now.mockReturnValue(1_800_000_000_000 + 2 * 60 * 1000 + 1);
      await service.getFeed(other(50), {});
      await idle();

      expect(riot.getMatchIdsByPuuid).toHaveBeenCalledTimes(16);
      now.mockRestore();
    });

    it("큐 두 개짜리 묶음은 예산을 두 번 쓰고, 모자라면 시작하지 않는다", async () => {
      for (let i = 0; i < 14; i++) {
        await service.getFeed(other(i), {});
        await idle();
      }

      // 남은 예산 1 — 일반(400·430)은 두 번 물어야 해서 시작하지 못한다
      await service.getFeed(other(60), { queueIds: [400, 430] });
      await idle();
      expect(riot.getMatchIdsByPuuid).toHaveBeenCalledTimes(14);

      // 한 번짜리는 남은 예산으로 돈다
      await service.getFeed(other(61), { queueIds: [420] });
      await idle();
      expect(riot.getMatchIdsByPuuid).toHaveBeenCalledTimes(15);
    });
  });

  it("주소의 개수만 키워도 한 번에 20판씩만 더 깊이 받는다", async () => {
    await service.getFeed(PUUID, { count: 100 });
    await settle(service);

    // 첫 동기화는 20판, 그다음 요청에서 40판
    expect(riot.getMatchIdsByPuuid.mock.calls[0][2]).toBe(20);
  });

  it("더 가져올 판이 있는지 알려 준다", async () => {
    // 저장분이 요청 수보다 많다
    const more = await service.getFeed(PUUID, { count: 2 });
    expect(more.hasMore).toBe(true);
    expect(more.matches).toHaveLength(2);

    // Riot 이 준 목록이 요청한 깊이보다 짧으면 끝
    const end = await settle(service);
    expect(end.hasMore).toBe(false);
  });
});
