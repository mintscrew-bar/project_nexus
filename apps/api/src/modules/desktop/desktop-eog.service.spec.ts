import { DesktopEogService } from "./desktop-eog.service";

/** 데스크톱 앱 결과창 → 방송용 임시 결과 */
describe("DesktopEogService", () => {
  const NOW = new Date("2026-12-08T12:00:00Z").getTime();

  // 결과창 선수 — puuid-0..9, 앞 5명 블루(100팀) 승리
  const player = (i: number, kills: number, damage = 10000) => ({
    puuid: `puuid-${i}`,
    gameName: `p${i}`,
    tagLine: "KR1",
    championName: "Ahri",
    kills,
    deaths: 2,
    assists: 3,
    damageToChampions: damage,
    goldEarned: 10000 + i,
    cs: 150,
    items: [],
  });
  const eog = (kills: number[] = [9, 1, 1, 1, 1, 7, 1, 1, 1, 1]) => ({
    gameId: 7123456789,
    gameLengthSeconds: 1436,
    teams: [
      {
        isWinning: true,
        players: [0, 1, 2, 3, 4].map((i) => player(i, kills[i])),
      },
      {
        isWinning: false,
        players: [5, 6, 7, 8, 9].map((i) => player(i, kills[i])),
      },
    ],
  });

  // 로스터 — 0..4 는 팀 T-A, 5..9 는 T-B. u9 는 계정 없음(용병)
  const roster = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => ({
    userId: i === 9 ? null : `u${i}`,
    username: `닉${i}`,
    puuid: `puuid-${i}`,
    teamIdSnapshot: i < 5 ? "T-A" : "T-B",
  }));
  const candidate = (over: any = {}) => ({
    id: "m1",
    roomId: "room-1",
    roomHostId: "u0",
    status: "COMPLETED",
    completedAt: new Date(NOW - 10_000),
    dataCollected: false,
    provisionalResult: null,
    blueSideTeamId: "T-B",
    teamAId: "T-A",
    teamBId: "T-B",
    winnerId: "T-A",
    rosterSnapshots: roster,
    ...over,
  });

  const make = (candidates: any[]) => {
    const prisma = {
      match: {
        findMany: jest.fn().mockResolvedValue(candidates),
        update: jest.fn().mockResolvedValue({}),
      },
    };
    const gateway = { emitMatchResult: jest.fn().mockResolvedValue(undefined) };
    return {
      prisma,
      gateway,
      service: new DesktopEogService(prisma as never, gateway as never),
    };
  };

  it("방장·참가자의 IN_PROGRESS 경기에도 저장", async () => {
    const { prisma, service } = make([
      candidate({ status: "IN_PROGRESS", completedAt: null, winnerId: null }),
    ]);
    await expect(service.record("u0", eog(), NOW)).resolves.toEqual({
      matched: true,
      matchId: "m1",
    });
    expect(prisma.match.update).toHaveBeenCalled();
    const where = prisma.match.findMany.mock.calls[0][0].where;
    expect(JSON.stringify(where)).toContain('"roomHostId":"u0"');
    expect(JSON.stringify(where)).toContain('"userId":"u0"');
  });

  it("30분 넘은 COMPLETED 는 찾는 범위 밖", async () => {
    const { prisma, service } = make([]);
    await expect(service.record("u0", eog(), NOW)).resolves.toEqual({
      matched: false,
    });
    const where = JSON.stringify(prisma.match.findMany.mock.calls[0][0].where);
    expect(where).toContain(new Date(NOW - 30 * 60_000).toISOString());
  });

  it("로스터 puuid 과반 안 겹치면 무시", async () => {
    const strangers = roster.map((r, i) =>
      i < 5 ? { ...r, puuid: `other-${i}` } : { ...r, puuid: `other2-${i}` },
    );
    const { prisma, service } = make([
      candidate({
        rosterSnapshots: strangers.map((r, i) =>
          i < 4 ? { ...r, puuid: `puuid-${i}` } : r,
        ),
      }),
    ]);
    await expect(service.record("u0", eog(), NOW)).resolves.toEqual({
      matched: false,
    });
    expect(prisma.match.update).not.toHaveBeenCalled();
  });

  it("dataCollected·이미 임시 결과 있으면 참가자 결과로 덮어쓰지 않음", async () => {
    for (const over of [
      { dataCollected: true },
      { provisionalResult: { provisional: true } },
    ]) {
      const { prisma, service } = make([candidate(over)]);
      await expect(service.record("u3", eog(), NOW)).resolves.toEqual({
        matched: true,
        matchId: "m1",
      });
      expect(prisma.match.update).not.toHaveBeenCalled();
    }
  });

  it("블루 진영 팀이 blue 로 — 로스터 팀과 경기 블루 진영으로 맞춘다", async () => {
    const { prisma, service } = make([candidate()]);
    await service.record("u0", eog(), NOW);
    const data = prisma.match.update.mock.calls[0][0].data;
    // 블루 진영은 T-B(결과창 2번째 팀, 패배)
    expect(data.provisionalResult.blue.puuids).toEqual([
      "puuid-5",
      "puuid-6",
      "puuid-7",
      "puuid-8",
      "puuid-9",
    ]);
    expect(data.provisionalResult.red.kills).toBe(13);
    expect(data.provisionalResult.blue.players[0]).toMatchObject({
      userId: "u5",
      username: "닉5",
      kills: 7,
      cs: 150,
    });
    expect(data.provisionalResult).toMatchObject({
      provisional: true,
      source: "client",
      riotMatchId: null,
      gameDuration: 1436,
    });
    expect(data.provisionalReceivedAt).toEqual(new Date(NOW));
    // 공식 칸은 건드리지 않는다
    expect(Object.keys(data).sort()).toEqual([
      "provisionalReceivedAt",
      "provisionalResult",
    ]);
  });

  it("MVP·ACE — 이긴 팀 1위·진 팀 1위", async () => {
    const { prisma, service } = make([candidate()]);
    await service.record("u0", eog(), NOW);
    const r = prisma.match.update.mock.calls[0][0].data.provisionalResult;
    expect(r.mvp).toMatchObject({ userId: "u0", kills: 9 });
    expect(r.ace).toMatchObject({ userId: "u5", kills: 7 });
  });

  it("계정 없는 1위는 MVP 비움", async () => {
    const { prisma, service } = make([candidate()]);
    await service.record("u0", eog([1, 1, 1, 1, 1, 1, 1, 1, 1, 20]), NOW);
    const r = prisma.match.update.mock.calls[0][0].data.provisionalResult;
    expect(r.ace).toBeNull();
  });

  it("COMPLETED 경기에 저장하면 오버레이에 알린다, IN_PROGRESS 면 알리지 않는다", async () => {
    const done = make([candidate()]);
    await done.service.record("u0", eog(), NOW);
    expect(done.gateway.emitMatchResult).toHaveBeenCalledWith("m1", {
      winnerId: "T-A",
    });
    const live = make([
      candidate({ status: "IN_PROGRESS", completedAt: null, winnerId: null }),
    ]);
    await live.service.record("u0", eog(), NOW);
    expect(live.gateway.emitMatchResult).not.toHaveBeenCalled();
  });

  it("결과창 선수가 로스터 과반을 덮지 못하면 무시(한 명만 넣은 가짜 결과)", async () => {
    const { prisma, service } = make([candidate()]);
    const fake = {
      ...eog(),
      teams: [
        { isWinning: true, players: [player(3, 30)] },
        { isWinning: false, players: [] },
      ],
    };
    await expect(service.record("u3", fake, NOW)).resolves.toEqual({
      matched: false,
    });
    expect(prisma.match.update).not.toHaveBeenCalled();
  });

  it("같은 puuid 가 겹친 결과창은 무시", async () => {
    const { prisma, service } = make([candidate()]);
    const dup = {
      ...eog(),
      teams: [
        { isWinning: true, players: [0, 0, 0, 0, 0].map((i) => player(i, 1)) },
        { isWinning: false, players: [0, 0, 0, 0, 0].map((i) => player(i, 1)) },
      ],
    };
    await expect(service.record("u0", dup, NOW)).resolves.toEqual({
      matched: false,
    });
    expect(prisma.match.update).not.toHaveBeenCalled();
  });

  it("방장 결과는 참가자가 먼저 보낸 임시 결과를 덮어쓴다", async () => {
    const { prisma, service } = make([
      candidate({
        provisionalResult: {
          provisional: true,
          submittedBy: "u3",
          byHost: false,
        },
      }),
    ]);
    await service.record("u0", eog(), NOW);
    const r = prisma.match.update.mock.calls[0][0].data.provisionalResult;
    expect(r).toMatchObject({ submittedBy: "u0", byHost: true });
  });

  it("방장 결과가 이미 있으면 참가자 결과로 덮어쓰지 않는다", async () => {
    const { prisma, service } = make([
      candidate({
        provisionalResult: {
          provisional: true,
          submittedBy: "u0",
          byHost: true,
        },
      }),
    ]);
    await service.record("u3", eog(), NOW);
    expect(prisma.match.update).not.toHaveBeenCalled();
  });
});
