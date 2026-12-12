import { BroadcastService } from "./broadcast.service";

/** 데스크톱 앱 결과창(임시 결과) — 결과 장면 폴백과 늦게 온 결과 다시 보여 주기 */
describe("BroadcastService 임시 결과", () => {
  const make = (prisma: any) =>
    new BroadcastService(prisma, {} as any, {} as any, {} as any) as any;

  const provisional = {
    provisional: true,
    source: "client",
    receivedAt: "2026-12-08T00:00:00.000Z",
    riotMatchId: null,
    gameDuration: 1436,
    mvp: {
      userId: "a",
      username: "a",
      championName: "Ahri",
      kills: 9,
      deaths: 1,
      assists: 3,
      damage: 20000,
    },
    ace: null,
    blue: {
      kills: 20,
      gold: 50000,
      towers: 0,
      dragons: 0,
      barons: 0,
      heralds: 0,
      riotTeamId: null,
      puuids: [],
      players: [],
    },
    red: {
      kills: 10,
      gold: 40000,
      towers: 0,
      dragons: 0,
      barons: 0,
      heralds: 0,
      riotTeamId: null,
      puuids: [],
      players: [],
    },
  };

  it("수집 전이고 임시 결과가 있으면 provisional 로 돌려준다", async () => {
    const service = make({
      match: {
        findUnique: jest.fn().mockResolvedValue({
          dataCollected: false,
          provisionalResult: provisional,
          participants: [],
          teamStats: [],
        }),
      },
    });
    const result = await service.riotResult("m1", "blue-team", "red-team");
    expect(result).toMatchObject({ provisional: true, mvp: { userId: "a" } });
    expect(result.blue.kills).toBe(20);
  });

  it("수집된 판이면 임시 결과보다 Riot 기록이 우선", async () => {
    const service = make({
      match: {
        findUnique: jest.fn().mockResolvedValue({
          dataCollected: true,
          provisionalResult: provisional,
          riotMatchId: "KR_1",
          gameDuration: 1500,
          mvpUserId: null,
          aceUserId: null,
          participants: [
            {
              userId: "x",
              puuid: "p",
              riotTeamId: 100,
              teamIdSnapshot: "blue-team",
              championName: "Ahri",
              kills: 1,
              deaths: 1,
              assists: 1,
              goldEarned: 1,
              totalDamageDealtToChampions: 1,
              totalMinionsKilled: 1,
              neutralMinionsKilled: 0,
              position: "MID",
              user: { username: "x" },
              riotIdSnapshot: null,
            },
          ],
          teamStats: [],
        }),
      },
    });
    const result = await service.riotResult("m1", "blue-team", "red-team");
    expect(result.provisional).toBeUndefined();
    expect(result.riotMatchId).toBe("KR_1");
  });

  const sceneService = (latest: any, live: any) =>
    make({
      match: {
        findFirst: jest
          .fn()
          .mockImplementation(({ where }: any) =>
            Promise.resolve(where.status === "IN_PROGRESS" ? live : latest),
          ),
      },
    });

  it("결과 장면이 지난 뒤 임시 결과가 오면 도착 시각부터 결과 장면을 다시", async () => {
    const now = Date.now();
    const service = sceneService(
      {
        id: "m1",
        completedAt: new Date(now - 60_000),
        provisionalReceivedAt: new Date(now - 5_000),
        seriesId: null,
        gameNumber: null,
      },
      null,
    );
    const { scene, nextChangeAt } = await service.resolveControlledScene(
      "auto",
      "room-1",
      { status: "IN_PROGRESS" },
    );
    expect(scene).toBe("result");
    expect(nextChangeAt).toBe(now - 5_000 + 22_000);
  });

  // 12-11 실기: 결과창은 승패 입력 몇 초 뒤에 자주 온다. 그때부터 MVP·스코어보드 순서가 재생되는데
  // 결과 장면은 승패 입력부터 22초라 스코어보드(13.8초째)가 잘렸다 — 도착 시각부터 22초를 다시 준다.
  it("결과 장면 중에 임시 결과가 오면(승패 입력 몇 초 뒤) 도착 시각부터 22초를 다시 준다", async () => {
    const now = Date.now();
    const service = sceneService(
      {
        id: "m1",
        completedAt: new Date(now - 25_000),
        provisionalReceivedAt: new Date(now - 16_000),
        seriesId: null,
        gameNumber: null,
      },
      null,
    );
    const { scene, nextChangeAt } = await service.resolveControlledScene(
      "auto",
      "room-1",
      { status: "IN_PROGRESS" },
    );
    expect(scene).toBe("result");
    expect(nextChangeAt).toBe(now - 16_000 + 22_000);
  });

  it("다음 경기가 이미 시작됐으면 늦은 임시 결과로 결과 장면에 돌아가지 않는다", async () => {
    const now = Date.now();
    const service = sceneService(
      {
        id: "m1",
        completedAt: new Date(now - 120_000),
        provisionalReceivedAt: new Date(now - 5_000),
        seriesId: null,
        gameNumber: null,
      },
      { id: "m2", startedAt: new Date(now - 30_000) },
    );
    service.hasBracket = jest.fn().mockResolvedValue(true);
    const { scene } = await service.resolveControlledScene("auto", "room-1", {
      status: "IN_PROGRESS",
    });
    expect(scene).not.toBe("result");
  });

  it("완료 3분이 넘어 도착한 임시 결과로는 결과 장면에 돌아가지 않는다(오프라인이던 앱)", async () => {
    const now = Date.now();
    const service = sceneService(
      {
        id: "m1",
        completedAt: new Date(now - 10 * 60_000),
        provisionalReceivedAt: new Date(now - 5_000),
        seriesId: null,
        gameNumber: null,
      },
      null,
    );
    service.hasBracket = jest.fn().mockResolvedValue(true);
    const { scene } = await service.resolveControlledScene("auto", "room-1", {
      status: "IN_PROGRESS",
    });
    expect(scene).not.toBe("result");
  });
});
