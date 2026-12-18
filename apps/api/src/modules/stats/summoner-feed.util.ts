/**
 * 소환사 전적 목록(피드)에 내려 줄 경기 한 판의 모양을 만든다.
 *
 * Riot match-v5 원본은 한 판에 85KB 안팎이다(참가자 10명 × 키 156개 + challenges 129개).
 * 화면이 실제로 읽는 건 그중 50개 남짓이라, 원본을 그대로 내려 주면 10판에 1MB 가 나갔다
 * (2026-12-18 운영 실측: 10판 1,020,277바이트). 여기서 화면이 쓰는 값만 골라 원본과 같은
 * 자리(metadata / info.participants / info.teams)에 담는다 — 화면 코드는 그대로 둔다.
 *
 * 원본(riot_match_cache)은 14일 뒤 지워지므로, 지워진 판은 정규화해 둔 칼럼
 * (match_participants)과 보관본(riot_match_archives)으로 같은 모양을 되살린다.
 */

import { roleQuestItemOf } from "../riot/role-quest-item.util";

/** 참가자 숫자 값 — 없으면 0 (보관본은 0 인 키를 지워서 저장한다) */
const PARTICIPANT_NUMBERS = [
  "participantId",
  "teamId",
  "championId",
  "summonerLevel",
  "champLevel",
  "summoner1Id",
  "summoner2Id",
  "kills",
  "deaths",
  "assists",
  "totalMinionsKilled",
  "neutralMinionsKilled",
  "goldEarned",
  "goldSpent",
  "totalDamageDealt",
  "totalDamageDealtToChampions",
  "totalDamageTaken",
  "totalHeal",
  "damageSelfMitigated",
  "damageDealtToObjectives",
  "damageDealtToTurrets",
  "visionScore",
  "wardsPlaced",
  "wardsKilled",
  "detectorWardsPlaced",
  "timeCCingOthers",
  "largestMultiKill",
  "turretKills",
  "inhibitorKills",
  "dragonKills",
  "baronKills",
  "doubleKills",
  "tripleKills",
  "quadraKills",
  "pentaKills",
  "item0",
  "item1",
  "item2",
  "item3",
  "item4",
  "item5",
  "item6",
] as const;

/** 참가자 글자 값 — 없으면 빈 글자 */
const PARTICIPANT_STRINGS = [
  "puuid",
  "championName",
  "riotIdGameName",
  "riotIdTagline",
  "summonerName",
  "teamPosition",
  "individualPosition",
  "role",
  "lane",
] as const;

/** 참가자 참거짓 값 — 없으면 false */
const PARTICIPANT_BOOLEANS = [
  "win",
  "firstBloodKill",
  "firstTowerKill",
  "gameEndedInEarlySurrender",
  "teamEarlySurrendered",
] as const;

/** challenges 에서 남기는 값 — Riot 이 서버에서 계산해 주는 것만 */
const CHALLENGE_KEYS = [
  "kda",
  "killParticipation",
  "soloKills",
  "damagePerMinute",
  "goldPerMinute",
  "teamDamagePercentage",
  "visionScorePerMinute",
] as const;

type NumberKey = (typeof PARTICIPANT_NUMBERS)[number];
type StringKey = (typeof PARTICIPANT_STRINGS)[number];
type BooleanKey = (typeof PARTICIPANT_BOOLEANS)[number];

export type SlimParticipant = Record<NumberKey, number> &
  Record<StringKey, string> &
  Record<BooleanKey, boolean> & {
    /** 아이템 일곱째 칸 — Riot 이 줄 때만 */
    item7?: number;
    perks: unknown;
    challenges: Partial<Record<(typeof CHALLENGE_KEYS)[number], number>>;
  };

export interface SlimTeam {
  teamId: number;
  win: boolean;
  bans: unknown[];
  /** 목표물별 { first, kills } — 화면은 champion·tower·dragon·baron 의 kills 를 읽는다 */
  objectives: Record<string, { first?: boolean; kills: number }>;
}

export interface SlimMatch {
  metadata: { matchId: string; participants: string[] };
  info: {
    gameCreation: number;
    gameDuration: number;
    gameEndTimestamp: number;
    gameStartTimestamp: number;
    gameMode: string;
    gameType: string;
    gameName: string;
    gameVersion: string;
    mapId: number;
    queueId: number;
    participants: SlimParticipant[];
    teams: SlimTeam[];
  };
}

const num = (v: unknown): number =>
  typeof v === "number" && Number.isFinite(v) ? v : 0;
const str = (v: unknown): string => (typeof v === "string" ? v : "");

function slimParticipant(p: Record<string, unknown>): SlimParticipant {
  const out: Record<string, unknown> = {};
  for (const key of PARTICIPANT_NUMBERS) out[key] = num(p[key]);
  for (const key of PARTICIPANT_STRINGS) out[key] = str(p[key]);
  for (const key of PARTICIPANT_BOOLEANS) out[key] = p[key] === true;
  // 역할 퀘스트 칸 — Riot 은 roleBoundItem 으로 준다(원딜 신발). 화면은 item7 로 읽는다.
  const questItem = roleQuestItemOf(p);
  if (questItem !== null) out.item7 = questItem;
  out.perks = p.perks ?? null;

  const source = (p.challenges ?? {}) as Record<string, unknown>;
  const challenges: Record<string, number> = {};
  for (const key of CHALLENGE_KEYS) {
    const value = source[key];
    if (typeof value === "number" && Number.isFinite(value)) {
      challenges[key] = value;
    }
  }
  out.challenges = challenges;
  return out as SlimParticipant;
}

/** Riot 원본(또는 rebuildStoredMatch 가 되살린 것)에서 화면이 쓰는 값만 남긴다 */
export function slimMatch(raw: unknown): SlimMatch {
  const match = (raw ?? {}) as {
    metadata?: { matchId?: unknown };
    info?: Record<string, unknown>;
  };
  const info = match.info ?? {};
  const participants = (
    Array.isArray(info.participants) ? info.participants : []
  ).map((p) => slimParticipant((p ?? {}) as Record<string, unknown>));
  const teams = (Array.isArray(info.teams) ? info.teams : []).map((t) => {
    const team = (t ?? {}) as Record<string, unknown>;
    return {
      teamId: num(team.teamId),
      win: team.win === true,
      bans: Array.isArray(team.bans) ? team.bans : [],
      objectives: (team.objectives ?? {}) as SlimTeam["objectives"],
    };
  });

  return {
    metadata: {
      matchId: str(match.metadata?.matchId),
      participants: participants.map((p) => p.puuid),
    },
    info: {
      gameCreation: num(info.gameCreation),
      gameDuration: num(info.gameDuration),
      gameEndTimestamp: num(info.gameEndTimestamp),
      gameStartTimestamp: num(info.gameStartTimestamp),
      gameMode: str(info.gameMode),
      gameType: str(info.gameType),
      gameName: str(info.gameName),
      gameVersion: str(info.gameVersion),
      mapId: num(info.mapId),
      queueId: num(info.queueId),
      participants,
      teams,
    },
  };
}

// ─── 원본이 지워진 판 되살리기 ────────────────────────────────

/** Riot 은 사용자 설정 게임을 큐 3130 으로 준다(예전 값은 0) */
export const CUSTOM_QUEUE_ID = 3130;
export const LEGACY_CUSTOM_QUEUE_ID = 0;

/** 저장할 때 줄여 둔 포지션 이름 → Riot teamPosition */
const POSITION_TO_RIOT: Record<string, string> = {
  TOP: "TOP",
  JUNGLE: "JUNGLE",
  MID: "MIDDLE",
  ADC: "BOTTOM",
  SUPPORT: "UTILITY",
};

/** 칼럼 이름이 Riot 키와 같은 것들 — 그대로 옮긴다 */
const SAME_NAME_COLUMNS = [
  "puuid",
  "championId",
  "championName",
  "summoner1Id",
  "summoner2Id",
  "kills",
  "deaths",
  "assists",
  "totalMinionsKilled",
  "neutralMinionsKilled",
  "goldEarned",
  "goldSpent",
  "totalDamageDealt",
  "totalDamageDealtToChampions",
  "totalDamageTaken",
  "totalHeal",
  "damageSelfMitigated",
  "damageDealtToObjectives",
  "damageDealtToTurrets",
  "visionScore",
  "wardsPlaced",
  "wardsKilled",
  "detectorWardsPlaced",
  "item0",
  "item1",
  "item2",
  "item3",
  "item4",
  "item5",
  "item6",
  "perks",
  "champLevel",
  "largestMultiKill",
  "turretKills",
  "inhibitorKills",
  "dragonKills",
  "baronKills",
  "doubleKills",
  "tripleKills",
  "quadraKills",
  "pentaKills",
  "firstBloodKill",
  "firstTowerKill",
  "win",
] as const;

/** matches 한 줄 + 참가자 줄들 (필요한 칼럼만) */
export interface StoredMatch {
  riotMatchId: string;
  queueId: number | null;
  isInternal: boolean;
  gameDuration: number | null;
  completedAt: Date | null;
  participants: Array<Record<string, unknown>>;
}

/** riot_match_archives.payload — buildMatchArchivePayload 가 만든 모양 */
interface ArchivePayload {
  p?: Array<{
    id?: string | null;
    c?: Record<string, unknown>;
    x?: Record<string, unknown>;
  }>;
  t?: unknown;
}

/**
 * 원본 JSON 이 지워진 판을 저장된 칼럼과 보관본으로 Riot 원본과 같은 자리에 되살린다.
 * 결과는 slimMatch 에 그대로 넣는다.
 *
 * - 참가자 순서: 보관본 순서(= Riot 참가자 순서)를 따른다. 보관본이 없으면 팀(100 → 200) 순.
 * - 이름: 보관본의 riotIdGameName·riotIdTagline, 없으면 저장해 둔 「이름#태그」.
 * - 팀 킬: 보관본의 teams, 없으면 참가자 킬 합.
 * - 내전 판은 큐 번호를 저장하지 않으므로 사용자 설정 게임(3130)으로 본다.
 */
export function rebuildStoredMatch(
  stored: StoredMatch,
  archive: unknown,
): unknown {
  const payload = (archive ?? {}) as ArchivePayload;
  const archived = new Map(
    (payload.p ?? [])
      .filter((entry) => typeof entry?.id === "string")
      .map((entry, index) => [entry.id as string, { entry, index }]),
  );

  const ordered = [...stored.participants].sort((a, b) => {
    const ai = archived.get(str(a.puuid))?.index;
    const bi = archived.get(str(b.puuid))?.index;
    if (ai != null && bi != null) return ai - bi;
    return num(a.riotTeamId) - num(b.riotTeamId);
  });

  const participants = ordered.map((row, index) => {
    const found = archived.get(str(row.puuid))?.entry;
    const [snapshotName, snapshotTag] = str(row.riotIdSnapshot).split("#");
    const out: Record<string, unknown> = {
      riotIdGameName: snapshotName ?? "",
      riotIdTagline: snapshotTag ?? "",
      // 보관본에 남겨 둔 나머지 값(이름·레벨 등) — 0·false·빈 글자는 빠져 있다
      ...(found?.x ?? {}),
      participantId: index + 1,
      teamId: num(row.riotTeamId),
      teamPosition: POSITION_TO_RIOT[str(row.position)] ?? "",
    };
    for (const key of SAME_NAME_COLUMNS) out[key] = row[key];
    // 칼럼에 있으면 그 값, 없으면 위에서 펼친 보관본의 roleBoundItem 을 slimMatch 가 읽는다
    if (typeof row.item7 === "number" && row.item7 > 0) out.item7 = row.item7;
    // challenges — 칼럼으로 뽑아 둔 값이 먼저, 보관본 값으로 메운다
    const challenges: Record<string, unknown> = { ...(found?.c ?? {}) };
    for (const key of CHALLENGE_KEYS) {
      if (typeof row[key] === "number") challenges[key] = row[key];
    }
    out.challenges = challenges;
    return out;
  });

  const teams = Array.isArray(payload.t)
    ? payload.t
    : [100, 200].map((teamId) => {
        const members = participants.filter((p) => p.teamId === teamId);
        return {
          teamId,
          win: members.some((p) => p.win === true),
          bans: [],
          objectives: {
            champion: {
              first: false,
              kills: members.reduce((sum, p) => sum + num(p.kills), 0),
            },
          },
        };
      });

  const queueId = stored.queueId ?? (stored.isInternal ? CUSTOM_QUEUE_ID : 0);
  const custom =
    stored.isInternal ||
    queueId === CUSTOM_QUEUE_ID ||
    queueId === LEGACY_CUSTOM_QUEUE_ID;
  const duration = stored.gameDuration ?? 0;
  const endedAt = stored.completedAt?.getTime() ?? 0;
  const startedAt = endedAt ? endedAt - duration * 1000 : 0;

  return {
    metadata: { matchId: stored.riotMatchId },
    info: {
      gameCreation: startedAt,
      gameStartTimestamp: startedAt,
      gameEndTimestamp: endedAt,
      gameDuration: duration,
      gameType: custom ? "CUSTOM_GAME" : "MATCHED_GAME",
      queueId,
      participants,
      teams,
    },
  };
}
