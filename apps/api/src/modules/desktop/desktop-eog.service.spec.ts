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
    provisionalReceivedAt: null,
    blueSideTeamId: "T-B",
    teamAId: "T-A",
    teamBId: "T-B",
    winnerId: "T-A",
    rosterSnapshots: roster,
    ...over,
  });

  // 진행 중 경기 — 스냅샷·roomHostId 없이 현재 방·팀 테이블로만 존재한다(실제 모양)
  const member = (i: number) => ({
    userId: i === 9 ? null : `u${i}`,
    user:
      i === 9
        ? null
        : { username: `닉${i}`, riotAccounts: [{ puuid: `puuid-${i}` }] },
  });
  const live = (over: any = {}) => ({
    id: "m1",
    roomId: "room-1",
    status: "IN_PROGRESS",
    completedAt: null,
    dataCollected: false,
    provisionalResult: null,
    provisionalReceivedAt: null,
    blueSideTeamId: "T-B",
    teamAId: "T-A",
    teamBId: "T-B",
    winnerId: null,
    room: { hostId: "u0" },
    teamA: { id: "T-A", members: [0, 1, 2, 3, 4].map(member) },
    teamB: { id: "T-B", members: [5, 6, 7, 8].map(member) },
    ...over,
  });

  // 데이터 드래곤 — 챔피언 번호 → 아이콘 이름(id)
  let ddragon: any;
  beforeEach(() => {
    ddragon = {
      getChampionData: jest.fn().mockResolvedValue({
        data: {
          MonkeyKing: { id: "MonkeyKing", key: "62", name: "오공" },
          Aatrox: { id: "Aatrox", key: "266", name: "아트록스" },
        },
      }),
    };
  });
  // 방장 결과창 → 공식 전적(경기가 이미 끝났을 때)
  let matchData: { saveFromClient: jest.Mock };
  beforeEach(() => {
    matchData = { saveFromClient: jest.fn().mockResolvedValue(true) };
  });
  let accounts: {
    userId: string;
    puuid: string;
    gameName: string;
    tagLine: string;
  }[];
  beforeEach(() => {
    accounts = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => ({
      userId: `u${i}`,
      puuid: `puuid-${i}`,
      gameName: `p${i}`,
      tagLine: "KR1",
    }));
  });
  const make = (candidates: any[], liveCandidates: any[] = []) => {
    const prisma = {
      match: {
        findMany: jest
          .fn()
          .mockImplementation(({ where }: any) =>
            Promise.resolve(
              where.status === "IN_PROGRESS" ? liveCandidates : candidates,
            ),
          ),
        update: jest.fn().mockResolvedValue({}),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      // 끝난 경기 선수의 롤 계정 전부(부계정 포함) — 기본은 u0..u8 의 Riot API puuid·이름#태그
      riotAccount: {
        findMany: jest
          .fn()
          .mockImplementation(({ where }: any) =>
            Promise.resolve(
              accounts.filter((a) => where.userId.in.includes(a.userId)),
            ),
          ),
      },
    };
    const gateway = {
      emitMatchResult: jest.fn().mockResolvedValue(undefined),
      emitBracketRefresh: jest.fn(),
    };
    const resultFlow = { report: jest.fn().mockResolvedValue({}) };
    return {
      prisma,
      gateway,
      matchData,
      resultFlow,
      service: new DesktopEogService(
        prisma as never,
        gateway as never,
        ddragon as never,
        matchData as never,
        resultFlow as never,
      ),
    };
  };

  describe("방장 결과창이 승패 입력보다 먼저 오면 자동으로 경기를 끝낸다", () => {
    // 공식 전적으로 쓸 수 있는 결과창 — 선수마다 원본 기록(핵심 7개)이 있고 KDA 가 맞는다
    const fullEog = (over: any = {}) => {
      const base = eog();
      return {
        ...base,
        teams: base.teams.map((team) => ({
          ...team,
          players: team.players.map((p) => ({
            ...p,
            stats: {
              CHAMPIONS_KILLED: p.kills,
              NUM_DEATHS: p.deaths,
              ASSISTS: p.assists,
              GOLD_EARNED: p.goldEarned,
              MINIONS_KILLED: p.cs,
              TOTAL_DAMAGE_DEALT_TO_CHAMPIONS: p.damageToChampions,
              LEVEL: 15,
            },
          })),
        })),
        ...over,
      };
    };

    it("결과창 승리 팀(puuid-0..4 = T-A)으로 방장 이름으로 결과를 기록한다", async () => {
      const { service, resultFlow } = make([], [live()]);

      await expect(service.record("u0", fullEog(), NOW)).resolves.toEqual({
        matched: true,
        matchId: "m1",
      });

      expect(resultFlow.report).toHaveBeenCalledWith("u0", "m1", "T-A", {
        auto: "client",
      });
    });

    it("참가자 앱이 보낸 결과창으로는 끝내지 않는다 — 방장 결과창만", async () => {
      const { service, resultFlow } = make([], [live()]);
      await service.record("u3", fullEog(), NOW);
      expect(resultFlow.report).not.toHaveBeenCalled();
    });

    it("10분이 안 된 게임(다시 하려고 나온 판)으로는 끝내지 않는다", async () => {
      const { service, resultFlow } = make([], [live()]);
      await service.record("u0", fullEog({ gameLengthSeconds: 240 }), NOW);
      expect(resultFlow.report).not.toHaveBeenCalled();
    });

    it("원본 기록이 없는 결과창(옛 앱)으로는 끝내지 않는다", async () => {
      const { service, resultFlow } = make([], [live()]);
      await service.record("u0", eog(), NOW);
      expect(resultFlow.report).not.toHaveBeenCalled();
    });

    it("이미 끝난 경기는 다시 끝내지 않는다(대조는 전적 저장 때 한다)", async () => {
      const { service, resultFlow } = make([candidate()]);
      await service.record("u0", fullEog(), NOW);
      expect(resultFlow.report).not.toHaveBeenCalled();
    });

    it("자동 종료가 실패해도 결과창은 받은 것으로 답한다(손 입력으로 끝내면 된다)", async () => {
      const { service, resultFlow } = make([], [live()]);
      resultFlow.report.mockRejectedValue(new Error("이미 입력됨"));
      await expect(service.record("u0", fullEog(), NOW)).resolves.toEqual({
        matched: true,
        matchId: "m1",
      });
    });
  });
  const written = (prisma: any) => prisma.match.updateMany.mock.calls[0]?.[0];

  it("진행 중 경기는 스냅샷 없이 현재 방장·팀으로 맞춰 저장(승패 입력 전 도착)", async () => {
    const { prisma, service } = make([], [live()]);
    await expect(service.record("u3", eog(), NOW)).resolves.toEqual({
      matched: true,
      matchId: "m1",
    });
    const data = written(prisma).data;
    // 블루 진영 T-B — 결과창 2번째 팀, 팀원 이름은 현재 팀 테이블에서
    expect(data.provisionalResult.blue.players[0]).toMatchObject({
      userId: "u5",
      username: "닉5",
    });
    expect(data.provisionalResult.gameId).toBe(7123456789);
    // 진행 중 경기 찾기 — 방장 또는 현재 팀원
    const liveWhere = JSON.stringify(
      prisma.match.findMany.mock.calls.find(
        (c: any) => c[0].where.status === "IN_PROGRESS",
      )[0].where,
    );
    expect(liveWhere).toContain('"hostId":"u3"');
    expect(liveWhere).toContain('"userId":"u3"');
  });

  it("30분 넘은 COMPLETED 는 찾는 범위 밖", async () => {
    const { prisma, service } = make([]);
    await expect(service.record("u0", eog(), NOW)).resolves.toEqual({
      matched: false,
    });
    const where = JSON.stringify(
      prisma.match.findMany.mock.calls.find(
        (c: any) => c[0].where.status === "COMPLETED",
      )[0].where,
    );
    expect(where).toContain(new Date(NOW - 30 * 60_000).toISOString());
  });

  it("로스터 puuid 과반 안 겹치면 무시", async () => {
    // 다른 사람들 — 롤 계정도 결과창 선수와 다르다
    accounts = [];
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
    expect(prisma.match.updateMany).not.toHaveBeenCalled();
  });

  it("dataCollected·이미 임시 결과 있으면 참가자 결과로 덮어쓰지 않음", async () => {
    for (const over of [
      { dataCollected: true },
      { provisionalResult: { provisional: true, gameId: 7123456789 } },
    ]) {
      const { prisma, service } = make([candidate(over)]);
      await expect(service.record("u3", eog(), NOW)).resolves.toEqual({
        matched: true,
        matchId: "m1",
      });
      expect(prisma.match.updateMany).not.toHaveBeenCalled();
    }
  });

  // 첫 판을 버리고 다시 한 판을 하면, 경기 중 관전 API 로 잡아 둔 게임 번호가 버린 판에 남는다.
  // 결과창은 실제로 끝난 판이므로 번호가 다르면 비워 전적 수집이 결과 입력 시각에 가까운 판을 찾게 한다.
  it("결과창 판이 잡아 둔 관전 게임 번호와 다르면 번호를 비운다(다시 한 판)", async () => {
    const { prisma, service } = make(
      [],
      [live({ spectatorGameId: "KR_7000000001" })],
    );
    await service.record("u3", eog(), NOW);
    expect(written(prisma).data.spectatorGameId).toBeNull();
  });

  it("같은 판이면 잡아 둔 관전 게임 번호를 그대로 둔다", async () => {
    const { prisma, service } = make(
      [],
      [live({ spectatorGameId: "KR_7123456789" })],
    );
    await service.record("u3", eog(), NOW);
    expect(written(prisma).data).not.toHaveProperty("spectatorGameId");
  });

  it("블루 진영 팀이 blue 로 — 로스터 팀과 경기 블루 진영으로 맞춘다", async () => {
    const { prisma, service } = make([candidate()]);
    await service.record("u0", eog(), NOW);
    const data = written(prisma).data;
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
    // 결과창 1번 팀(블루 진영 아님)이 이겼으므로 승리 진영은 레드
    expect(data.provisionalResult.winnerSide).toBe("red");
    // 공식 칸은 건드리지 않는다
    expect(Object.keys(data).sort()).toEqual([
      "provisionalReceivedAt",
      "provisionalResult",
    ]);
  });

  it("결과창의 세부 기록(레벨·주문·아이템·받은 피해·시야·와드·멀티킬·라인)을 싣는다", async () => {
    const { prisma, service } = make([candidate()]);
    const e = eog();
    Object.assign(e.teams[1].players[0], {
      championLevel: 17,
      spells: [4, 14],
      items: [3071, 3047, 0, 0, 0, 0, 3364],
      position: "TOP",
      damageTaken: 23000,
      visionScore: 31,
      wardsPlaced: 11,
      wardsKilled: 4,
      largestMultiKill: 3,
      stats: {
        TIME_CCING_OTHERS: 67,
        PHYSICAL_DAMAGE_DEALT_TO_CHAMPIONS: 6873,
      },
    });
    await service.record("u0", e, NOW);
    const r = written(prisma).data.provisionalResult;
    expect(r.blue.players[0]).toMatchObject({
      userId: "u5",
      championLevel: 17,
      spells: [4, 14],
      items: [3071, 3047, 0, 0, 0, 0, 3364],
      position: "TOP",
      damageTaken: 23000,
      visionScore: 31,
      wardsPlaced: 11,
      wardsKilled: 4,
      largestMultiKill: 3,
      stats: {
        TIME_CCING_OTHERS: 67,
        PHYSICAL_DAMAGE_DEALT_TO_CHAMPIONS: 6873,
      },
    });
    // 옛 앱(세부 기록 없음)이 보낸 선수는 0 이 아니라 없음
    expect(r.blue.players[1]).toMatchObject({
      stats: {},
      championLevel: null,
      spells: [],
      damageTaken: null,
      visionScore: null,
      largestMultiKill: null,
      position: null,
    });
    // 결과창엔 팀 오브젝트가 없다 — 0 으로 찍지 않고 없음
    expect(r.blue).toMatchObject({
      towers: null,
      dragons: null,
      barons: null,
      heralds: null,
    });
  });

  it("라인 이름을 공식 기록과 맞추고(MIDDLE→MID 등) 탑→서폿 순으로", async () => {
    const { prisma, service } = make([candidate()]);
    const e = eog();
    const lanes = ["UTILITY", "MIDDLE", "TOP", "BOTTOM", "JUNGLE"];
    e.teams[1].players.forEach((p: any, i) => (p.position = lanes[i]));
    await service.record("u0", e, NOW);
    const blue = written(prisma).data.provisionalResult.blue.players;
    expect(blue.map((p: any) => p.position)).toEqual([
      "TOP",
      "JUNGLE",
      "MID",
      "ADC",
      "SUPPORT",
    ]);
    expect(blue[0].userId).toBe("u7");
  });

  it("챔피언 번호가 있으면 아이콘 이름으로(결과창 이름이 비었거나 한글이어도)", async () => {
    const { prisma, service } = make([candidate()]);
    const e = eog();
    Object.assign(e.teams[1].players[0], { championName: "", championId: 62 });
    Object.assign(e.teams[1].players[1], {
      championName: "아트록스",
      championId: 266,
    });
    await service.record("u0", e, NOW);
    const r = written(prisma).data.provisionalResult;
    expect(r.blue.players[0].championName).toBe("MonkeyKing");
    expect(r.blue.players[1].championName).toBe("Aatrox");
    // 번호가 없으면 결과창 이름 그대로
    expect(r.blue.players[2].championName).toBe("Ahri");
  });

  it("데이터 드래곤이 실패해도 결과창 이름으로 저장", async () => {
    ddragon.getChampionData.mockRejectedValue(new Error("down"));
    const { prisma, service } = make([candidate()]);
    const e = eog();
    Object.assign(e.teams[1].players[0], { championId: 62 });
    await service.record("u0", e, NOW);
    expect(
      written(prisma).data.provisionalResult.blue.players[0].championName,
    ).toBe("Ahri");
  });

  it("MVP·ACE — 이긴 팀 1위·진 팀 1위", async () => {
    const { prisma, service } = make([candidate()]);
    await service.record("u0", eog(), NOW);
    const r = written(prisma).data.provisionalResult;
    expect(r.mvp).toMatchObject({ userId: "u0", kills: 9 });
    expect(r.ace).toMatchObject({ userId: "u5", kills: 7 });
  });

  it("계정 없는 1위는 MVP 비움", async () => {
    const { prisma, service } = make([candidate()]);
    await service.record("u0", eog([1, 1, 1, 1, 1, 1, 1, 1, 1, 20]), NOW);
    const r = written(prisma).data.provisionalResult;
    expect(r.ace).toBeNull();
  });

  it("COMPLETED 경기에 저장하면 오버레이에 알린다, IN_PROGRESS 면 알리지 않는다", async () => {
    const done = make([candidate()]);
    await done.service.record("u0", eog(), NOW);
    expect(done.gateway.emitBracketRefresh).toHaveBeenCalledWith(
      "room-1",
      "m1",
    );
    const running = make([], [live()]);
    await running.service.record("u0", eog(), NOW);
    expect(running.gateway.emitBracketRefresh).not.toHaveBeenCalled();
    expect(running.gateway.emitMatchResult).not.toHaveBeenCalled();
    // 경기 방(match:{id})으로는 보내지 않는다 — 다음 경기 화면이 완료로 바뀌지 않게
    expect(done.gateway.emitMatchResult).not.toHaveBeenCalled();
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
    expect(prisma.match.updateMany).not.toHaveBeenCalled();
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
    expect(prisma.match.updateMany).not.toHaveBeenCalled();
  });

  it("방장 결과는 참가자가 먼저 보낸 임시 결과를 덮어쓴다", async () => {
    const { prisma, service } = make([
      candidate({
        provisionalResult: {
          provisional: true,
          gameId: 7123456789,
          submittedBy: "u3",
          byHost: false,
        },
      }),
    ]);
    await service.record("u0", eog(), NOW);
    const r = written(prisma).data.provisionalResult;
    expect(r).toMatchObject({ submittedBy: "u0", byHost: true });
  });

  it("방장 결과가 이미 있으면 참가자 결과로 덮어쓰지 않는다", async () => {
    const { prisma, service } = make([
      candidate({
        provisionalResult: {
          provisional: true,
          gameId: 7123456789,
          submittedBy: "u0",
          byHost: true,
        },
      }),
    ]);
    await service.record("u3", eog(), NOW);
    expect(prisma.match.updateMany).not.toHaveBeenCalled();
  });

  it("다시 한 판을 하면(나중 gameId) 방장 결과는 방장이 새 판으로 바꾼다", async () => {
    const { prisma, service } = make([
      candidate({
        provisionalResult: {
          provisional: true,
          gameId: 7000000000,
          byHost: true,
        },
      }),
    ]);
    await service.record("u0", eog(), NOW);
    expect(written(prisma).data.provisionalResult.gameId).toBe(7123456789);
  });

  it("참가자가 더 큰 gameId 를 보내도 방장 결과는 못 바꾼다(게임 번호는 보내는 쪽이 정함)", async () => {
    const { prisma, service } = make([
      candidate({
        provisionalResult: {
          provisional: true,
          gameId: 7000000000,
          byHost: true,
        },
      }),
    ]);
    await service.record("u3", eog(), NOW);
    expect(prisma.match.updateMany).not.toHaveBeenCalled();
  });

  it("참가자 결과는 다른 참가자의 나중 판 결과로 바뀐다", async () => {
    const { prisma, service } = make([
      candidate({
        provisionalResult: {
          provisional: true,
          gameId: 7000000000,
          byHost: false,
        },
      }),
    ]);
    await service.record("u3", eog(), NOW);
    expect(written(prisma).data.provisionalResult.gameId).toBe(7123456789);
  });

  it("같은 판(같은 gameId)의 방장 결과는 참가자가 못 바꾼다", async () => {
    const { prisma, service } = make([
      candidate({
        provisionalResult: {
          provisional: true,
          gameId: 7123456789,
          byHost: true,
        },
      }),
    ]);
    await service.record("u3", eog(), NOW);
    expect(prisma.match.updateMany).not.toHaveBeenCalled();
  });

  it("조건부로 쓴다 — 읽은 뒤 누가 먼저 썼으면(갱신 0건) 다시 읽고 판단", async () => {
    const at = new Date(NOW - 1000);
    const { prisma, service } = make([
      candidate({ provisionalReceivedAt: null }),
    ]);
    let completedReads = 0;
    prisma.match.findMany.mockImplementation(({ where }: any) => {
      if (where.status === "IN_PROGRESS") return Promise.resolve([]);
      completedReads++;
      return Promise.resolve(
        completedReads === 1
          ? [candidate({ provisionalReceivedAt: null })]
          : [
              candidate({
                provisionalResult: {
                  provisional: true,
                  gameId: 7123456789,
                  byHost: true,
                },
                provisionalReceivedAt: at,
              }),
            ],
      );
    });
    prisma.match.updateMany.mockResolvedValueOnce({ count: 0 });
    await service.record("u3", eog(), NOW);
    // 첫 쓰기는 「아직 아무도 안 쓴 상태」 조건
    expect(written(prisma).where).toMatchObject({
      id: "m1",
      dataCollected: false,
      provisionalReceivedAt: null,
    });
    // 다시 읽으니 방장 결과가 있음 → 더 쓰지 않음
    expect(prisma.match.updateMany).toHaveBeenCalledTimes(1);
  });

  it("방장 결과창은 원본(기록 79개)을 함께 저장하고, 참가자 결과창은 원본을 두지 않는다", async () => {
    const host = make([candidate()]);
    await host.service.record("u0", eog(), NOW);
    expect(written(host.prisma).data.provisionalResult.raw).toMatchObject({
      gameId: 7123456789,
      teams: expect.any(Array),
    });
    const guest = make([candidate()]);
    await guest.service.record("u1", eog(), NOW);
    expect(written(guest.prisma).data.provisionalResult.raw).toBeUndefined();
  });

  it("이미 끝난 경기에 방장 결과창이 오면 공식 전적을 만든다, 진행 중이면 기다린다", async () => {
    const done = make([candidate()]);
    await done.service.record("u0", eog(), NOW);
    expect(done.matchData.saveFromClient).toHaveBeenCalledWith("m1");
    matchData.saveFromClient.mockClear();

    const liveRun = make([], [live()]);
    await liveRun.service.record("u0", eog(), NOW);
    expect(liveRun.matchData.saveFromClient).not.toHaveBeenCalled();
  });
  // ── 실기: 12-11 내전 7판 결과창이 전부 matched:false 로 버려졌다 ──
  // 롤 클라이언트가 주는 puuid 와 넥서스가 Riot API 로 저장한 puuid 가 다르면 영영 안 겹친다.
  // 결과창에 같이 오는 이름#태그와 부계정까지 보고 선수를 찾는다.
  const lcuEog = (over: (i: number) => object = () => ({})) => {
    const base = eog();
    return {
      ...base,
      teams: base.teams.map((t) => ({
        ...t,
        players: t.players.map((p, idx) => {
          const i = Number(p.puuid.split("-")[1] ?? idx);
          return {
            ...p,
            puuid: `lcu-${i}`,
            gameName: `P${i}`,
            tagLine: "kr1",
            ...over(i),
          };
        }),
      })),
    };
  };

  it("앱 puuid 가 저장된 Riot puuid 와 달라도 이름#태그(대소문자 무시)로 끝난 경기를 찾는다", async () => {
    const { prisma, service } = make([candidate()]);
    await expect(service.record("u3", lcuEog(), NOW)).resolves.toEqual({
      matched: true,
      matchId: "m1",
    });
    const result = written(prisma).data.provisionalResult;
    expect(result.blue.players[0]).toMatchObject({
      userId: "u5",
      username: "닉5",
    });
    // 경기 쪽 puuid 로 바꿔 싣는다(계정 없는 용병은 결과창 값 그대로)
    expect(result.blue.puuids).toEqual([
      "puuid-5",
      "puuid-6",
      "puuid-7",
      "puuid-8",
      "lcu-9",
    ]);
    expect(result.winnerSide).toBe("red");
  });

  it("방장 결과창 원본도 경기 쪽 puuid 로 바꿔 둔다 — 공식 전적이 선수를 찾게", async () => {
    const { prisma, service } = make([candidate()]);
    await service.record("u0", lcuEog(), NOW);
    const raw = written(prisma).data.provisionalResult.raw;
    expect(raw.teams[0].players.map((p: any) => p.puuid)).toEqual([
      "puuid-0",
      "puuid-1",
      "puuid-2",
      "puuid-3",
      "puuid-4",
    ]);
  });

  it("진행 중 경기도 이름#태그로 찾는다(승패 입력 전 도착)", async () => {
    const withNames = (i: number) => ({
      userId: i === 9 ? null : `u${i}`,
      user:
        i === 9
          ? null
          : {
              username: `닉${i}`,
              riotAccounts: [
                { puuid: `puuid-${i}`, gameName: `p${i}`, tagLine: "KR1" },
              ],
            },
    });
    const { prisma, service } = make(
      [],
      [
        live({
          teamA: { id: "T-A", members: [0, 1, 2, 3, 4].map(withNames) },
          teamB: { id: "T-B", members: [5, 6, 7, 8].map(withNames) },
        }),
      ],
    );
    await expect(service.record("u3", lcuEog(), NOW)).resolves.toEqual({
      matched: true,
      matchId: "m1",
    });
    expect(written(prisma).data.provisionalResult.red.players[0].userId).toBe(
      "u0",
    );
  });

  it("부계정으로 뛰어도 그 사람 계정이면 찾는다", async () => {
    // u0..u4 가 대표 계정이 아닌 부계정으로 뛰었다(결과창 puuid = 부계정 Riot puuid)
    accounts.push(
      ...[0, 1, 2, 3, 4].map((i) => ({
        userId: `u${i}`,
        puuid: `alt-${i}`,
        gameName: `부캐${i}`,
        tagLine: "KR2",
      })),
    );
    const { prisma, service } = make([candidate()]);
    const altEog = lcuEog((i) =>
      i < 5
        ? { puuid: `alt-${i}`, gameName: `부캐${i}`, tagLine: "KR2" }
        : { puuid: `puuid-${i}` },
    );
    await expect(service.record("u0", altEog, NOW)).resolves.toMatchObject({
      matched: true,
    });
    expect(written(prisma).data.provisionalResult.red.players[0].userId).toBe(
      "u0",
    );
  });

  it("결과창에 puuid 가 비어 있어도 이름#태그로 찾고, 같은 이름#태그가 겹치면 무시", async () => {
    const { service } = make([candidate()]);
    await expect(
      service.record(
        "u3",
        lcuEog(() => ({ puuid: null })),
        NOW,
      ),
    ).resolves.toMatchObject({ matched: true });

    const dup = make([candidate()]);
    await expect(
      dup.service.record(
        "u3",
        lcuEog(() => ({ puuid: null, gameName: "same", tagLine: "KR1" })),
        NOW,
      ),
    ).resolves.toEqual({ matched: false });
    expect(dup.prisma.match.updateMany).not.toHaveBeenCalled();
  });

  it("못 찾으면 이유를 숫자로만 남긴다(선수 식별값은 남기지 않는다)", async () => {
    const { service } = make([candidate()]);
    const warn = jest
      .spyOn((service as any).logger, "warn")
      .mockImplementation(() => undefined);
    const strangers = lcuEog((i) => ({
      puuid: `nobody-${i}`,
      gameName: `x${i}`,
    }));
    await expect(service.record("u3", strangers, NOW)).resolves.toEqual({
      matched: false,
    });
    const message = String(warn.mock.calls[0]?.[0] ?? "");
    expect(message).toContain("후보 1");
    expect(message).toContain("최대 겹침 0/10");
    expect(message).not.toContain("nobody-");
    expect(message).not.toContain("x1");
  });

  it("결과창 두 선수가 같은 사람으로 잡히면 무시(다른 puuid 에 남의 이름#태그를 붙인 결과)", async () => {
    const { prisma, service } = make([candidate()]);
    // 1번 자리에 모르는 puuid + 0번 선수의 이름#태그 — 둘 다 u0 으로 잡힌다
    const forged = lcuEog((i) =>
      i === 1 ? { puuid: "nobody-1", gameName: "P0", tagLine: "KR1" } : {},
    );
    await expect(service.record("u0", forged, NOW)).resolves.toEqual({
      matched: false,
    });
    expect(prisma.match.updateMany).not.toHaveBeenCalled();
  });

  // 혼자 봇과 하는 시험 판 — 봇은 결과창에 puuid·이름#태그가 비어 온다. 사람만 센다.
  it("봇은 선수 수에서 빼고 사람만으로 경기를 찾는다", async () => {
    const solo = candidate({
      // 넥서스 경기 로스터: 롤 계정이 있는 사람은 u0 한 명
      rosterSnapshots: [
        { ...roster[0] },
        ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => ({
          ...roster[i],
          userId: null,
          puuid: null,
        })),
      ],
    });
    accounts = accounts.filter((a) => a.userId === "u0");
    const { prisma, service } = make([solo]);
    const bot = (i: number) => ({
      ...player(i, 0),
      puuid: null,
      gameName: null,
      tagLine: null,
    });
    const botGame = {
      ...eog(),
      teams: [
        { isWinning: true, players: [player(0, 5), ...[1, 2, 3, 4].map(bot)] },
        { isWinning: false, players: [5, 6, 7, 8, 9].map(bot) },
      ],
    };
    await expect(service.record("u0", botGame, NOW)).resolves.toEqual({
      matched: true,
      matchId: "m1",
    });
    expect(prisma.match.updateMany).toHaveBeenCalled();
  });
});
