import { rebuildStoredMatch, slimMatch } from "./summoner-feed.util";

/** Riot match-v5 응답 흉내 — 참가자 한 명에 화면이 안 쓰는 키를 잔뜩 섞는다 */
function rawMatch() {
  const participant = (i: number) => ({
    puuid: `puuid-${i}`,
    participantId: i + 1,
    teamId: i < 5 ? 100 : 200,
    championId: 99,
    championName: "Lux",
    riotIdGameName: `선수${i}`,
    riotIdTagline: "KR1",
    summonerName: "",
    summonerLevel: 120,
    teamPosition: "MIDDLE",
    role: "SOLO",
    kills: 5,
    deaths: 0,
    assists: 13,
    totalMinionsKilled: 180,
    neutralMinionsKilled: 8,
    goldEarned: 12000,
    totalDamageDealtToChampions: 24000,
    totalDamageTaken: 15000,
    totalHeal: 900,
    visionScore: 22,
    wardsPlaced: 9,
    wardsKilled: 2,
    detectorWardsPlaced: 1,
    timeCCingOthers: 14,
    champLevel: 16,
    summoner1Id: 4,
    summoner2Id: 14,
    item0: 3157,
    item1: 3089,
    item2: 3020,
    item3: 0,
    item4: 0,
    item5: 0,
    item6: 3363,
    doubleKills: 1,
    tripleKills: 0,
    quadraKills: 0,
    pentaKills: 0,
    firstBloodKill: false,
    firstTowerKill: true,
    win: i < 5,
    perks: { statPerks: { offense: 5005 }, styles: [] },
    challenges: {
      kda: 18,
      killParticipation: 0.56,
      soloKills: 2,
      dancedWithRiftHerald: 1,
      SWARM_DefeatAatrox: 0,
    },
    // 화면이 안 쓰는 것들
    missions: { playerScore0: 1 },
    PlayerScore0: 3,
    allInPings: 4,
    basicPings: 9,
  });
  return {
    metadata: {
      dataVersion: "2",
      matchId: "KR_1",
      participants: Array.from({ length: 10 }, (_, i) => `puuid-${i}`),
    },
    info: {
      endOfGameResult: "GameComplete",
      gameCreation: 1_700_000_000_000,
      gameDuration: 1602,
      gameEndTimestamp: 1_700_001_700_000,
      gameId: 1,
      gameMode: "CLASSIC",
      gameName: "",
      gameStartTimestamp: 1_700_000_098_000,
      gameType: "MATCHED_GAME",
      gameVersion: "15.24.1",
      mapId: 11,
      platformId: "KR",
      queueId: 420,
      tournamentCode: "",
      participants: Array.from({ length: 10 }, (_, i) => participant(i)),
      teams: [
        {
          teamId: 100,
          win: true,
          bans: [{ championId: 1, pickTurn: 1 }],
          objectives: { champion: { first: true, kills: 32 } },
        },
        {
          teamId: 200,
          win: false,
          bans: [],
          objectives: { champion: { first: false, kills: 18 } },
        },
      ],
    },
  };
}

describe("slimMatch", () => {
  it("화면이 읽는 값은 그대로 두고 안 쓰는 키는 뺀다", () => {
    const slim = slimMatch(rawMatch());
    const p = slim.info.participants[0];

    expect(slim.metadata.matchId).toBe("KR_1");
    expect(slim.info.queueId).toBe(420);
    expect(slim.info.gameDuration).toBe(1602);
    expect(slim.info.gameEndTimestamp).toBe(1_700_001_700_000);
    expect(slim.info.teams[0].objectives.champion.kills).toBe(32);
    expect(p).toMatchObject({
      puuid: "puuid-0",
      participantId: 1,
      teamId: 100,
      championName: "Lux",
      riotIdGameName: "선수0",
      riotIdTagline: "KR1",
      kills: 5,
      deaths: 0,
      assists: 13,
      totalMinionsKilled: 180,
      neutralMinionsKilled: 8,
      item6: 3363,
      firstTowerKill: true,
      win: true,
    });
    expect(p.perks).toEqual({ statPerks: { offense: 5005 }, styles: [] });
    expect(p.challenges).toEqual({
      kda: 18,
      killParticipation: 0.56,
      soloKills: 2,
    });
    expect(p).not.toHaveProperty("missions");
    expect(p).not.toHaveProperty("PlayerScore0");
    expect(p).not.toHaveProperty("allInPings");
  });

  it("원본의 5분의 1 아래로 줄어든다", () => {
    const raw = rawMatch();
    // 실제 응답처럼 참가자마다 안 쓰는 키 130개를 더 붙인다
    for (const p of raw.info.participants as Record<string, unknown>[]) {
      for (let i = 0; i < 130; i++) p[`unusedCounter${i}`] = i;
      const c = p.challenges as Record<string, number>;
      for (let i = 0; i < 125; i++) c[`challengeCounter${i}`] = i * 1.5;
    }
    const before = JSON.stringify(raw).length;
    const after = JSON.stringify(slimMatch(raw)).length;
    expect(after).toBeLessThan(before / 5);
  });

  it("역할 퀘스트 칸(Riot 이름 roleBoundItem)을 item7 로 싣는다 — 원딜 신발이 여기 들어온다", () => {
    // Riot 은 이 칸을 roleBoundItem 으로 준다. 예전에는 item7 이라는 이름만 읽어서
    // 퀘스트를 끝낸 원딜의 신발이 어디에도 안 떴다(운영 원본: 원딜 48줄 중 46줄).
    const raw = rawMatch();
    const p = raw.info.participants[0] as Record<string, unknown>;
    p.roleBoundItem = 3006;

    expect(slimMatch(raw).info.participants[0].item7).toBe(3006);
    // 칸이 빈 참가자(옛 패치·칼바람)는 item7 을 만들지 않는다
    expect(slimMatch(raw).info.participants[1]).not.toHaveProperty("item7");
  });

  it("빠진 숫자·참거짓 값은 0·false 로 채운다(보관본은 0 인 키를 지운다)", () => {
    const raw = rawMatch();
    const p = raw.info.participants[0] as Record<string, unknown>;
    delete p.timeCCingOthers;
    delete p.firstBloodKill;
    delete p.item3;

    const slim = slimMatch(raw).info.participants[0];
    expect(slim.timeCCingOthers).toBe(0);
    expect(slim.firstBloodKill).toBe(false);
    expect(slim.item3).toBe(0);
  });
});

describe("rebuildStoredMatch", () => {
  /** match_participants 한 줄 흉내 — 칼럼 이름은 Riot 키와 거의 같다 */
  const row = (i: number) => ({
    puuid: `puuid-${i}`,
    riotTeamId: i < 5 ? 100 : 200,
    riotIdSnapshot: `스냅샷${i}#KR1`,
    championId: 99,
    championName: "Lux",
    position: "MID",
    summoner1Id: 4,
    summoner2Id: 14,
    kills: 5,
    deaths: 4,
    assists: 13,
    totalMinionsKilled: 180,
    neutralMinionsKilled: 8,
    goldEarned: 12000,
    totalDamageDealtToChampions: 24000,
    totalDamageTaken: 15000,
    totalHeal: 900,
    visionScore: 22,
    wardsPlaced: 9,
    wardsKilled: 2,
    detectorWardsPlaced: 1,
    item0: 3157,
    item1: 0,
    item2: 0,
    item3: 0,
    item4: 0,
    item5: 0,
    item6: 3363,
    item7: null,
    perks: { styles: [] },
    champLevel: 16,
    doubleKills: 0,
    tripleKills: 0,
    quadraKills: 0,
    pentaKills: 0,
    firstBloodKill: false,
    firstTowerKill: false,
    win: i < 5,
    kda: 4.5,
    killParticipation: 0.56,
    soloKills: 2,
  });

  const stored = () => ({
    riotMatchId: "KR_9",
    queueId: 400,
    isInternal: false,
    gameDuration: 1500,
    completedAt: new Date(1_700_001_500_000),
    // 저장 순서가 뒤섞여 있어도 보관본 순서(= Riot 참가자 순서)로 되돌린다
    participants: Array.from({ length: 10 }, (_, i) => row(9 - i)),
  });

  const archive = () => ({
    p: Array.from({ length: 10 }, (_, i) => ({
      id: `puuid-${i}`,
      c: { kda: 4.5, soloKills: 2 },
      x: {
        riotIdGameName: `선수${i}`,
        riotIdTagline: "KR1",
        summonerLevel: 77,
      },
    })),
    t: [
      { teamId: 100, win: true, objectives: { champion: { kills: 30 } } },
      { teamId: 200, win: false, objectives: { champion: { kills: 20 } } },
    ],
  });

  it("원본이 지워진 판을 저장된 칼럼과 보관본으로 같은 모양으로 되살린다", () => {
    const slim = slimMatch(rebuildStoredMatch(stored(), archive()));

    expect(slim.metadata.matchId).toBe("KR_9");
    expect(slim.info.queueId).toBe(400);
    expect(slim.info.gameDuration).toBe(1500);
    expect(slim.info.gameEndTimestamp).toBe(1_700_001_500_000);
    expect(slim.info.gameStartTimestamp).toBe(1_700_000_000_000);
    expect(slim.info.gameType).toBe("MATCHED_GAME");
    expect(slim.info.participants.map((p) => p.puuid)).toEqual(
      Array.from({ length: 10 }, (_, i) => `puuid-${i}`),
    );
    const p = slim.info.participants[3];
    expect(p).toMatchObject({
      participantId: 4,
      teamId: 100,
      riotIdGameName: "선수3",
      riotIdTagline: "KR1",
      summonerLevel: 77,
      teamPosition: "MIDDLE",
      kills: 5,
      item6: 3363,
      win: true,
    });
    expect(p.challenges).toEqual({
      kda: 4.5,
      killParticipation: 0.56,
      soloKills: 2,
    });
    expect(slim.info.teams[1].objectives.champion.kills).toBe(20);
  });

  it("저장 칼럼에 퀘스트 칸이 없는 옛 줄은 보관본의 roleBoundItem 으로 메운다", () => {
    const a = archive();
    (a.p[3].x as Record<string, unknown>).roleBoundItem = 3158;
    const slim = slimMatch(rebuildStoredMatch(stored(), a));

    expect(slim.info.participants[3].item7).toBe(3158);
  });

  it("보관본이 없으면(내전 판) 이름은 저장해 둔 라이엇 아이디에서, 팀 킬은 참가자 합으로", () => {
    const slim = slimMatch(
      rebuildStoredMatch(
        { ...stored(), queueId: null, isInternal: true },
        null,
      ),
    );

    expect(slim.info.gameType).toBe("CUSTOM_GAME");
    expect(slim.info.queueId).toBe(3130);
    const blue = slim.info.participants.filter((p) => p.teamId === 100);
    expect(blue).toHaveLength(5);
    expect(blue[0].riotIdGameName).toMatch(/^스냅샷\d$/);
    expect(blue[0].riotIdTagline).toBe("KR1");
    expect(slim.info.teams.find((t) => t.teamId === 100)).toMatchObject({
      win: true,
      objectives: { champion: { kills: 25 } },
    });
  });
});
