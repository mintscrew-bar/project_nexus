import type {
  MatchDto,
  ParticipantDto,
  TeamDto,
} from "../riot/riot-match.service";

/**
 * 방장 앱이 보낸 롤 결과창(eog-stats-block) — 데스크톱 앱 0.1.3+ 모양.
 * stats 는 결과창 「통계」 탭 숫자 기록 전부(대문자 키).
 */
export interface ClientEogPlayer {
  puuid?: string | null;
  gameName?: string | null;
  tagLine?: string | null;
  championName: string;
  championId?: number | null;
  kills: number;
  deaths: number;
  assists: number;
  items: number[];
  spells?: number[];
  position?: string | null;
  stats?: Record<string, number>;
}
export interface ClientEog {
  gameId: number;
  gameLengthSeconds: number;
  teams: { isWinning: boolean; players: ClientEogPlayer[] }[];
}

/** 공식 전적에 꼭 필요한 결과창 기록 — 하나라도 없으면 엉터리·옛 앱 결과창으로 본다 */
const REQUIRED_STATS = [
  "CHAMPIONS_KILLED",
  "NUM_DEATHS",
  "ASSISTS",
  "GOLD_EARNED",
  "MINIONS_KILLED",
  "TOTAL_DAMAGE_DEALT_TO_CHAMPIONS",
  "LEVEL",
] as const;

/**
 * 공식 전적으로 써도 되는 결과창인지 — 옛 앱(0.1.2 이하)·엉터리 결과창은 임시 결과로만 쓴다.
 * - 두 팀, 승리 팀은 정확히 하나
 * - 모든 선수: puuid, 핵심 기록 전부, 선수 줄 KDA = 기록 속 KDA
 */
export function hasFullClientStats(eog: ClientEog): boolean {
  if (eog.teams.length !== 2) return false;
  if (eog.teams.filter((t) => t.isWinning).length !== 1) return false;
  return eog.teams.every(
    (team) =>
      team.players.length > 0 &&
      team.players.every((p) => {
        const s = p.stats;
        if (!p.puuid || !s) return false;
        if (!REQUIRED_STATS.every((k) => typeof s[k] === "number"))
          return false;
        return (
          s.CHAMPIONS_KILLED === p.kills &&
          s.NUM_DEATHS === p.deaths &&
          s.ASSISTS === p.assists
        );
      }),
  );
}

/**
 * 결과창 → Riot 경기 기록 모양. 공식 전적 저장 흐름(saveMatchData)에 그대로 넣는다.
 * 결과창에 없는 값(멀티킬 횟수·퍼블·첫 포탑·드래곤·바론·전령·룬)은 0/false/빈 값.
 * 진영은 결과창 팀 순서(첫 팀 100 = 블루) — 저장 흐름이 참가자 puuid 로 넥서스 팀을 다시 맞춘다.
 */
export function eogToMatchDto(eog: ClientEog): MatchDto {
  const participants: ParticipantDto[] = [];
  const teams: TeamDto[] = eog.teams.map((team, index) => {
    const teamId = index === 0 ? 100 : 200;
    let towers = 0;
    let inhibitors = 0;
    for (const p of team.players) {
      const s = p.stats ?? {};
      const n = (key: string) => (typeof s[key] === "number" ? s[key] : 0);
      towers += n("TURRETS_KILLED");
      inhibitors += n("BARRACKS_KILLED");
      const item = (i: number) => p.items[i] ?? 0;
      participants.push({
        puuid: p.puuid ?? "",
        riotIdGameName: p.gameName ?? undefined,
        riotIdTagline: p.tagLine ?? undefined,
        participantId: participants.length + 1,
        teamId,
        championId: p.championId ?? 0,
        championName: p.championName,
        teamPosition: p.position ?? "",
        summoner1Id: p.spells?.[0] ?? 0,
        summoner2Id: p.spells?.[1] ?? 0,
        kills: p.kills,
        deaths: p.deaths,
        assists: p.assists,
        totalMinionsKilled: n("MINIONS_KILLED"),
        neutralMinionsKilled: n("NEUTRAL_MINIONS_KILLED"),
        goldEarned: n("GOLD_EARNED"),
        goldSpent: n("GOLD_SPENT"),
        totalDamageDealt: n("TOTAL_DAMAGE_DEALT"),
        totalDamageDealtToChampions: n("TOTAL_DAMAGE_DEALT_TO_CHAMPIONS"),
        totalDamageTaken: n("TOTAL_DAMAGE_TAKEN"),
        totalHeal: n("TOTAL_HEAL"),
        damageSelfMitigated: n("TOTAL_DAMAGE_SELF_MITIGATED"),
        visionScore: n("VISION_SCORE"),
        wardsPlaced: n("WARD_PLACED"),
        wardsKilled: n("WARD_KILLED"),
        detectorWardsPlaced: n("DETECTOR_WARDS_PLACED"),
        item0: item(0),
        item1: item(1),
        item2: item(2),
        item3: item(3),
        item4: item(4),
        item5: item(5),
        item6: item(6),
        perks: { statPerks: { defense: 0, flex: 0, offense: 0 }, styles: [] },
        champLevel: n("LEVEL"),
        largestKillingSpree: n("LARGEST_KILLING_SPREE"),
        largestMultiKill: n("LARGEST_MULTI_KILL"),
        longestTimeSpentLiving: 0,
        totalTimeSpentDead: n("TOTAL_TIME_SPENT_DEAD"),
        turretKills: n("TURRETS_KILLED"),
        inhibitorKills: n("BARRACKS_KILLED"),
        dragonKills: 0,
        baronKills: 0,
        doubleKills: 0,
        tripleKills: 0,
        quadraKills: 0,
        pentaKills: 0,
        firstBloodKill: false,
        firstTowerKill: false,
        win: team.isWinning,
        magicDamageDealtToChampions: n("MAGIC_DAMAGE_DEALT_TO_CHAMPIONS"),
        physicalDamageDealtToChampions: n("PHYSICAL_DAMAGE_DEALT_TO_CHAMPIONS"),
        trueDamageDealtToChampions: n("TRUE_DAMAGE_DEALT_TO_CHAMPIONS"),
        damageDealtToObjectives: n("TOTAL_DAMAGE_DEALT_TO_OBJECTIVES"),
        damageDealtToTurrets: n("TOTAL_DAMAGE_DEALT_TO_TURRETS"),
        timePlayed: eog.gameLengthSeconds,
      });
    }
    const zero = { first: false, kills: 0 };
    return {
      teamId,
      win: team.isWinning,
      bans: [],
      objectives: {
        baron: zero,
        champion: zero,
        dragon: zero,
        inhibitor: { first: false, kills: inhibitors },
        riftHerald: zero,
        tower: { first: false, kills: towers },
      },
    };
  });

  return {
    metadata: {
      matchId: `KR_${eog.gameId}`,
      participants: participants.map((p) => p.puuid),
    },
    info: {
      gameCreation: 0,
      gameDuration: eog.gameLengthSeconds,
      gameEndTimestamp: 0,
      gameId: eog.gameId,
      gameMode: "CLASSIC",
      gameName: "",
      gameStartTimestamp: 0,
      gameType: "CUSTOM_GAME",
      gameVersion: "",
      mapId: 11,
      platformId: "KR",
      queueId: 0,
      participants,
      teams,
    },
  };
}
