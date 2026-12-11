import type { LiveDraftPlayerView, LiveDraftView } from "@nexus/types";
import type {
  LiveDraftDto,
  LiveDraftPlayerDto,
  LiveDraftSideDto,
} from "../desktop/dto/draft.dto";

/** 롤 계정(puuid)에 맞춰진 넥서스 유저 */
export interface DraftAccount {
  userId: string;
  username: string;
  tier: string | null;
}

/** 방 팀 — 이름과 멤버 */
export interface DraftTeam {
  name: string;
  memberUserIds: string[];
}

const BAN_SLOTS = 5;

/**
 * 진영마다 선수가 가장 많이 속한 방 팀 이름(한 명 이상) — 밴픽·경기 중 오버레이 공용.
 * 두 진영이 같은 팀으로 맞춰지면 더 많이 겹친 쪽만 이름을 갖는다. 못 맞추면 null.
 */
export function sideTeamNames(
  blueUserIds: (string | null)[],
  redUserIds: (string | null)[],
  teams: DraftTeam[],
): { blue: string | null; red: string | null } {
  const best = (userIds: (string | null)[]) => {
    const ids = new Set(userIds.filter((id): id is string => !!id));
    let found: { name: string; count: number } | null = null;
    for (const team of teams) {
      const count = team.memberUserIds.filter((id) => ids.has(id)).length;
      if (count > 0 && (!found || count > found.count)) {
        found = { name: team.name, count };
      }
    }
    return found;
  };
  const blue = best(blueUserIds);
  const red = best(redUserIds);
  if (blue && red && blue.name === red.name) {
    return blue.count > red.count
      ? { blue: blue.name, red: null }
      : red.count > blue.count
        ? { blue: null, red: red.name }
        : { blue: null, red: null };
  }
  return { blue: blue?.name ?? null, red: red?.name ?? null };
}

/**
 * 앱이 보낸 밴픽 상태 → 오버레이 모양(넥서스 닉네임·티어·팀 이름을 붙인다).
 * 넥서스 밖 판이어도 화면은 나오게 — 못 맞춘 칸은 롤 이름(또는 빈칸), 팀 이름은 null.
 */
export function buildLiveDraftView(
  dto: LiveDraftDto,
  accounts: Map<string, DraftAccount>,
  teams: DraftTeam[],
): LiveDraftView {
  const player = (p: LiveDraftPlayerDto): LiveDraftPlayerView => {
    const account = p.puuid ? accounts.get(p.puuid) : undefined;
    return {
      cellId: p.cellId,
      position: p.position ?? null,
      championId: p.championId ?? null,
      intentId: p.intentId ?? null,
      isActing: p.isActing === true,
      gameName: p.gameName ?? null,
      userId: account?.userId ?? null,
      username: account?.username ?? null,
      tier: account?.tier ?? null,
    };
  };
  const side = (s: LiveDraftSideDto) => {
    const bans = s.bans.slice(0, BAN_SLOTS);
    while (bans.length < BAN_SLOTS) bans.push(null);
    return { bans, players: s.players.map(player) };
  };
  const blue = side(dto.blue);
  const red = side(dto.red);

  const names = sideTeamNames(
    blue.players.map((p) => p.userId),
    red.players.map((p) => p.userId),
    teams,
  );

  return {
    phase: dto.phase,
    timeLeftMs: Math.max(0, dto.timeLeftMs),
    actingSide: dto.actingSide ?? null,
    actingType: dto.actingType ?? null,
    blue: { ...blue, teamName: names.blue },
    red: { ...red, teamName: names.red },
  };
}
