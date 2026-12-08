import { MatchDataCollectionService } from "./match-data-collection.service";

/** 방장 앱 결과창 → 공식 전적(코드 없는 사설방도 전적이 채워지게) */
describe("MatchDataCollectionService.saveFromClient", () => {
  const stats = { CHAMPIONS_KILLED: 1, LEVEL: 10 };
  const player = (i: number) => ({
    puuid: `puuid-${i}`,
    gameName: `p${i}`,
    championName: "Ahri",
    championId: 103,
    kills: 1,
    deaths: 1,
    assists: 1,
    items: [],
    stats,
  });
  const raw = (firstWins = true) => ({
    gameId: 777,
    gameLengthSeconds: 1500,
    teams: [
      { isWinning: firstWins, players: [0, 1].map(player) },
      { isWinning: !firstWins, players: [2, 3].map(player) },
    ],
  });
  const match = (o: any = {}) => ({
    id: "m1",
    status: "COMPLETED",
    dataCollected: false,
    teamAId: "A",
    teamBId: "B",
    blueSideTeamId: "A",
    winnerId: "A",
    provisionalResult: {
      provisional: true,
      byHost: true,
      gameId: 777,
      winnerSide: "blue",
      raw: raw(),
    },
    ...o,
  });
  const make = (m: any) => {
    const prisma = { match: { findUnique: jest.fn().mockResolvedValue(m) } };
    const service = new MatchDataCollectionService(
      prisma as never,
      {} as never,
    );
    const save = jest
      .spyOn(service as any, "saveMatchData")
      .mockResolvedValue(undefined);
    return { service, save };
  };

  it("방장 결과창(기록 79개)이면 Riot 모양으로 바꿔 출처 client 로 저장", async () => {
    const m = match();
    const { service, save } = make(m);
    await expect(service.saveFromClient("m1")).resolves.toBe(true);
    expect(save).toHaveBeenCalledWith(
      "m1",
      m,
      expect.objectContaining({
        metadata: expect.objectContaining({ matchId: "KR_777" }),
        info: expect.objectContaining({ gameDuration: 1500 }),
      }),
      undefined,
      { source: "client", spectatorGameId: "KR_777" },
    );
  });

  it.each([
    [
      "참가자 결과창",
      { provisionalResult: { ...match().provisionalResult, byHost: false } },
    ],
    [
      "원본 없음(옛 서버)",
      { provisionalResult: { ...match().provisionalResult, raw: undefined } },
    ],
    ["이미 공식 전적 있음", { dataCollected: true }],
    ["경기가 안 끝남", { status: "IN_PROGRESS" }],
    ["승패 입력과 결과창이 다름", { winnerId: "B" }],
  ])("%s이면 만들지 않는다", async (_label, override) => {
    const { service, save } = make(match(override));
    await expect(service.saveFromClient("m1")).resolves.toBe(false);
    expect(save).not.toHaveBeenCalled();
  });

  it("옛 앱(기록 79개 없음) 결과창은 임시로만", async () => {
    const r = raw();
    delete (r.teams[0].players[0] as any).stats;
    const { service, save } = make(
      match({ provisionalResult: { ...match().provisionalResult, raw: r } }),
    );
    await expect(service.saveFromClient("m1")).resolves.toBe(false);
    expect(save).not.toHaveBeenCalled();
  });

  it("블루 진영이 B 팀이면 승패 비교도 그에 맞춘다", async () => {
    // 결과창 승리 = 레드 진영 = A 팀(블루가 B)
    const m = match({
      blueSideTeamId: "B",
      winnerId: "A",
      provisionalResult: { ...match().provisionalResult, winnerSide: "red" },
    });
    const { service, save } = make(m);
    await expect(service.saveFromClient("m1")).resolves.toBe(true);
    expect(save).toHaveBeenCalled();
  });
});
