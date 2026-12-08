import { BroadcastService } from "./broadcast.service";

/** 결과 화면 기록 요약·선수 배지 */
describe("BroadcastService 결과 요약·선수 배지", () => {
  const make = (prisma: any) =>
    new BroadcastService(prisma, {} as any, {} as any, {} as any) as any;

  it("수집된 판이면 진영별 합계와 MVP·ACE 를 담는다", async () => {
    const p = (userId: string, team: string, kills: number, gold: number) => ({
      userId,
      puuid: `puuid-${userId}`,
      riotTeamId: team === "blue-team" ? 100 : 200,
      teamIdSnapshot: team,
      championName: "Ahri",
      kills,
      deaths: 1,
      assists: 2,
      goldEarned: gold,
      totalDamageDealtToChampions: 10000,
      totalMinionsKilled: 150,
      neutralMinionsKilled: 10,
      position: userId === "a" ? "MID" : "TOP",
      user: { username: userId },
      riotIdSnapshot: null,
      champLevel: 18,
      summoner1Id: 4,
      summoner2Id: 7,
      item0: 3031,
      item1: 3006,
      item2: 0,
      item3: 0,
      item4: 0,
      item5: 0,
      item6: 3363,
      totalDamageTaken: 15000,
      visionScore: 40,
      wardsPlaced: 12,
      wardsKilled: 5,
      largestMultiKill: 2,
      largestKillingSpree: 4,
      totalDamageDealt: 150000,
      totalHeal: 3000,
      damageSelfMitigated: 9000,
      goldSpent: 8000,
      turretKills: 2,
      inhibitorKills: 1,
      detectorWardsPlaced: 3,
      totalTimeSpentDead: 60,
    });
    const service = make({
      match: {
        findUnique: jest.fn().mockResolvedValue({
          dataCollected: true,
          riotMatchId: "KR_1",
          gameDuration: 1500,
          mvpUserId: "a",
          aceUserId: "c",
          participants: [
            p("a", "blue-team", 10, 12000),
            p("b", "blue-team", 2, 9000),
            p("c", "red-team", 5, 10000),
          ],
          teamStats: [
            {
              teamIdSnapshot: "blue-team",
              towerKills: 9,
              dragonKills: 3,
              baronKills: 1,
              riftHeraldKills: 1,
            },
          ],
        }),
      },
    });

    const result = await service.riotResult("m1", "blue-team", "red-team");

    expect(result.blue).toMatchObject({
      kills: 12,
      gold: 21000,
      towers: 9,
      dragons: 3,
      riotTeamId: 100,
    });
    expect(result.red).toMatchObject({
      kills: 5,
      gold: 10000,
      towers: 0,
      riotTeamId: 200,
    });
    expect(result.mvp).toMatchObject({ userId: "a", kills: 10 });
    expect(result.ace).toMatchObject({ userId: "c" });
    expect(result.riotMatchId).toBe("KR_1");
    // 스코어보드 — 라인 순서(탑 먼저), CS 는 미니언+정글
    expect(result.blue.players.map((p: any) => p.userId)).toEqual(["b", "a"]);
    expect(result.blue.players[0]).toMatchObject({ cs: 160, gold: 9000 });
    // 세부 기록 — 앱 결과창 임시 결과와 같은 이름
    expect(result.blue.players[0]).toMatchObject({
      championLevel: 18,
      spells: [4, 7],
      items: [3031, 3006, 0, 0, 0, 0, 3363],
      damageTaken: 15000,
      visionScore: 40,
      wardsPlaced: 12,
      wardsKilled: 5,
      largestMultiKill: 2,
    });
    // 통계 탭 — 롤 결과창과 같은 키 이름
    expect(result.blue.players[0].stats).toMatchObject({
      CHAMPIONS_KILLED: 2,
      LARGEST_KILLING_SPREE: 4,
      TOTAL_DAMAGE_DEALT: 150000,
      TOTAL_HEAL: 3000,
      TOTAL_DAMAGE_SELF_MITIGATED: 9000,
      GOLD_SPENT: 8000,
      MINIONS_KILLED: 150,
      NEUTRAL_MINIONS_KILLED: 10,
      TURRETS_KILLED: 2,
      BARRACKS_KILLED: 1,
      VISION_SCORE: 40,
    });
  });

  it("방장 결과창으로 만든 공식 전적(client)은 팀 오브젝트를 없음으로 — 결과창엔 드래곤·바론이 없다", async () => {
    const service = make({
      match: {
        findUnique: jest.fn().mockResolvedValue({
          dataCollected: true,
          dataSource: "client",
          riotMatchId: null,
          gameDuration: 1500,
          mvpUserId: null,
          aceUserId: null,
          participants: [
            {
              userId: "a",
              puuid: "p-a",
              riotTeamId: 100,
              teamIdSnapshot: "blue-team",
              championName: "Ahri",
              kills: 3,
              deaths: 1,
              assists: 2,
              goldEarned: 9000,
              totalDamageDealtToChampions: 10000,
              totalMinionsKilled: 150,
              neutralMinionsKilled: 0,
              position: "MID",
              user: { username: "a" },
              riotIdSnapshot: null,
            },
          ],
          teamStats: [
            {
              teamIdSnapshot: "blue-team",
              towerKills: 3,
              dragonKills: 0,
              baronKills: 0,
              riftHeraldKills: 0,
            },
          ],
        }),
      },
    });
    const result = await service.riotResult("m1", "blue-team", "red-team");
    expect(result.source).toBe("client");
    expect(result.blue).toMatchObject({
      kills: 3,
      towers: null,
      dragons: null,
      barons: null,
      heralds: null,
    });
  });

  it("수집되지 않은 판은 null", async () => {
    const service = make({
      match: {
        findUnique: jest.fn().mockResolvedValue({
          dataCollected: false,
          participants: [],
          teamStats: [],
        }),
      },
    });
    expect(await service.riotResult("m1", "a", "b")).toBeNull();
  });

  it("임시 결과는 결과창 원본(raw)을 빼고 내보낸다", async () => {
    const service = make({
      match: {
        findUnique: jest.fn().mockResolvedValue({
          dataCollected: false,
          participants: [],
          teamStats: [],
          provisionalResult: {
            provisional: true,
            winnerSide: "blue",
            raw: { gameId: 1, teams: [] },
          },
        }),
      },
    });
    const result: any = await service.riotResult("m1", "a", "b");
    expect(result).toMatchObject({ provisional: true, winnerSide: "blue" });
    expect(result.raw).toBeUndefined();
  });

  it("선수 배지 — 랭킹 순위·점수와 칭찬 수·대표 태그", async () => {
    const service = make({
      nexusRanking: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            { userId: "a", globalRank: 2, score: 61.5, totalGames: 8 },
          ]),
      },
      userCommendation: {
        findMany: jest.fn().mockResolvedValue([
          { targetUserId: "a", tags: ["MANNER"] },
          { targetUserId: "a", tags: ["MANNER", "CARRY"] },
        ]),
      },
    });
    const badges = await service.playerBadges(["a", "b", null, "a"]);
    expect(badges.a).toEqual({
      rank: 2,
      score: 61.5,
      commendations: 2,
      topTag: "MANNER",
    });
    expect(badges.b).toEqual({
      rank: null,
      score: null,
      commendations: 0,
      topTag: null,
    });
  });
});
