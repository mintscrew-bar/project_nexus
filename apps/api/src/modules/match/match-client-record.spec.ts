import { MatchDataCollectionService } from "./match-data-collection.service";

/** 방장 앱 결과창 → 공식 전적(코드 없는 사설방도 전적이 채워지게) */
describe("MatchDataCollectionService.saveFromClient", () => {
  const stats = {
    CHAMPIONS_KILLED: 1,
    NUM_DEATHS: 1,
    ASSISTS: 1,
    GOLD_EARNED: 5000,
    MINIONS_KILLED: 100,
    TOTAL_DAMAGE_DEALT_TO_CHAMPIONS: 8000,
    LEVEL: 10,
  };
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
      { source: "client" },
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
  ])("%s이면 만들지 않는다", async (_label, override) => {
    const { service, save } = make(match(override));
    await expect(service.saveFromClient("m1")).resolves.toBe(false);
    expect(save).not.toHaveBeenCalled();
  });

  it("승패 입력과 결과창이 달라도 전적을 만든다 — 승패는 저장 때 결과창 쪽으로 대조해 고친다", async () => {
    // 예전에는 여기서 전적을 버렸다. 잘못 누른 승패 때문에 받아 온 전적이 사라졌다.
    const { service, save } = make(match({ winnerId: "B" }));
    await expect(service.saveFromClient("m1")).resolves.toBe(true);
    expect(save).toHaveBeenCalled();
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

/** 토너먼트 API 가 꺼진 서버(기본) — 경기가 끝나면 참가자 대조 수집으로 간다. 거기서도 결과창 전적을 먼저 만든다 */
describe("참가자 대조 수집 시작 때 결과창 공식 전적", () => {
  const make = () => {
    const service = new MatchDataCollectionService({} as never, {} as never);
    const saveFromClient = jest
      .spyOn(service, "saveFromClient")
      .mockResolvedValue(true);
    const runCrossref = jest
      .spyOn(service as any, "runCrossref")
      .mockResolvedValue(undefined);
    return { service, saveFromClient, runCrossref };
  };

  it("결과창이 승패 입력 전에 왔어도(진행 중), 경기가 끝나 수집이 시작되면 결과창 전적을 먼저 만들고 Riot 기록도 계속 찾는다", async () => {
    const { service, saveFromClient, runCrossref } = make();
    await service.collectMatchDataByPuuidCrossref("m1");
    expect(saveFromClient).toHaveBeenCalledWith("m1");
    expect(runCrossref).toHaveBeenCalled();
    expect(saveFromClient.mock.invocationCallOrder[0]).toBeLessThan(
      runCrossref.mock.invocationCallOrder[0],
    );
  });

  it("캐시만 보는 호출(전적 조회 이벤트)은 결과창 전적을 건드리지 않는다", async () => {
    const { service, saveFromClient } = make();
    await service.collectMatchDataByPuuidCrossref("m1", 1, { cacheOnly: true });
    expect(saveFromClient).not.toHaveBeenCalled();
  });

  it("결과창 전적 만들기가 실패해도 Riot 수집은 이어간다", async () => {
    const { service, saveFromClient, runCrossref } = make();
    saveFromClient.mockRejectedValue(new Error("db"));
    await service.collectMatchDataByPuuidCrossref("m1");
    expect(runCrossref).toHaveBeenCalled();
  });
});
