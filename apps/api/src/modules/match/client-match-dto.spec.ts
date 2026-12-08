import { eogToMatchDto, hasFullClientStats } from "./client-match-dto";

/** 방장 앱 결과창 → Riot 경기 기록 모양(공식 전적 저장 흐름에 그대로 넣는다) */
describe("eogToMatchDto", () => {
  const stats = (o: Record<string, number> = {}) => ({
    CHAMPIONS_KILLED: 5,
    NUM_DEATHS: 2,
    ASSISTS: 7,
    MINIONS_KILLED: 180,
    NEUTRAL_MINIONS_KILLED: 12,
    GOLD_EARNED: 11000,
    TOTAL_DAMAGE_DEALT: 150000,
    TOTAL_DAMAGE_DEALT_TO_CHAMPIONS: 15000,
    TOTAL_DAMAGE_TAKEN: 21000,
    TOTAL_HEAL: 3000,
    TOTAL_DAMAGE_SELF_MITIGATED: 9000,
    VISION_SCORE: 25,
    WARD_PLACED: 9,
    WARD_KILLED: 3,
    LEVEL: 16,
    LARGEST_KILLING_SPREE: 4,
    LARGEST_MULTI_KILL: 2,
    TOTAL_TIME_SPENT_DEAD: 60,
    TURRETS_KILLED: 2,
    BARRACKS_KILLED: 1,
    ...o,
  });
  const player = (i: number, o: any = {}) => ({
    puuid: `puuid-${i}`,
    gameName: `p${i}`,
    tagLine: "KR1",
    championName: "Aatrox",
    championId: 266,
    kills: 5,
    deaths: 2,
    assists: 7,
    damageToChampions: 15000,
    goldEarned: 11000,
    cs: 192,
    items: [3071, 3047, 0, 0, 0, 0, 3364],
    championLevel: 16,
    spells: [4, 12],
    position: "MIDDLE",
    stats: stats(),
    ...o,
  });
  const eog = () => ({
    gameId: 7123456789,
    gameLengthSeconds: 1436,
    teams: [
      { isWinning: true, players: [0, 1, 2, 3, 4].map((i) => player(i)) },
      { isWinning: false, players: [5, 6, 7, 8, 9].map((i) => player(i)) },
    ],
  });

  it("참가자 10명 — 결과창 기록을 Riot 칸 이름으로", () => {
    const dto = eogToMatchDto(eog() as any);
    expect(dto.info.gameDuration).toBe(1436);
    expect(dto.info.participants).toHaveLength(10);
    const p = dto.info.participants[0];
    expect(p).toMatchObject({
      puuid: "puuid-0",
      riotIdGameName: "p0",
      riotIdTagline: "KR1",
      teamId: 100,
      championId: 266,
      championName: "Aatrox",
      teamPosition: "MIDDLE",
      summoner1Id: 4,
      summoner2Id: 12,
      kills: 5,
      deaths: 2,
      assists: 7,
      totalMinionsKilled: 180,
      neutralMinionsKilled: 12,
      goldEarned: 11000,
      totalDamageDealt: 150000,
      totalDamageDealtToChampions: 15000,
      totalDamageTaken: 21000,
      totalHeal: 3000,
      damageSelfMitigated: 9000,
      visionScore: 25,
      wardsPlaced: 9,
      wardsKilled: 3,
      champLevel: 16,
      largestKillingSpree: 4,
      largestMultiKill: 2,
      totalTimeSpentDead: 60,
      turretKills: 2,
      inhibitorKills: 1,
      item0: 3071,
      item1: 3047,
      item6: 3364,
      win: true,
    });
    // 결과창에 없는 값은 0/false
    expect(p).toMatchObject({
      goldSpent: 0,
      detectorWardsPlaced: 0,
      doubleKills: 0,
      pentaKills: 0,
      firstBloodKill: false,
      firstTowerKill: false,
      dragonKills: 0,
      baronKills: 0,
    });
    expect(dto.info.participants[5]).toMatchObject({ teamId: 200, win: false });
  });

  it("팀 통계 — 포탑·억제기는 선수 합, 드래곤·바론·전령은 결과창에 없어 0", () => {
    const dto = eogToMatchDto(eog() as any);
    expect(dto.info.teams).toHaveLength(2);
    expect(dto.info.teams[0]).toMatchObject({
      teamId: 100,
      win: true,
      objectives: {
        tower: { kills: 10, first: false },
        inhibitor: { kills: 5 },
        dragon: { kills: 0 },
        baron: { kills: 0 },
        riftHerald: { kills: 0 },
      },
    });
    expect(dto.info.teams[1]).toMatchObject({ teamId: 200, win: false });
  });

  it("결과창 기록 79개가 모두 있어야 공식 전적(옛 앱 결과창은 임시로만)", () => {
    expect(hasFullClientStats(eog() as any)).toBe(true);
    const old = eog();
    delete (old.teams[0].players[2] as any).stats;
    expect(hasFullClientStats(old as any)).toBe(false);
    const empty = eog();
    (empty.teams[1].players[0] as any).stats = {};
    expect(hasFullClientStats(empty as any)).toBe(false);
  });

  it("핵심 기록이 빠졌거나 KDA 가 기록과 다르면 공식 전적으로 쓰지 않는다(엉터리 결과창)", () => {
    const missing = eog();
    (missing.teams[0].players[0] as any).stats = { X: 1 };
    expect(hasFullClientStats(missing as any)).toBe(false);

    const kda = eog();
    (kda.teams[1].players[2] as any).kills = 30; // stats.CHAMPIONS_KILLED 는 5
    expect(hasFullClientStats(kda as any)).toBe(false);
  });

  it("승리 팀이 정확히 하나여야", () => {
    const none = eog();
    none.teams[0].isWinning = false;
    expect(hasFullClientStats(none as any)).toBe(false);
    const both = eog();
    both.teams[1].isWinning = true;
    expect(hasFullClientStats(both as any)).toBe(false);
  });

  it("사용 골드·제어 와드 설치는 결과창 기록에 있으면 그 값으로(없으면 0)", () => {
    const e = eog();
    Object.assign(e.teams[0].players[0].stats as any, {
      GOLD_SPENT: 8700,
      DETECTOR_WARDS_PLACED: 3,
    });
    const p = eogToMatchDto(e as any).info.participants[0];
    expect(p.goldSpent).toBe(8700);
    expect(p.detectorWardsPlaced).toBe(3);
    expect(eogToMatchDto(e as any).info.participants[1].goldSpent).toBe(0);
  });
});
