import type {
  LiveDraftPlayerView,
  LiveDraftSideView,
  LiveDraftView,
} from "@nexus/types";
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

  // 진영마다 선수가 가장 많이 속한 팀(한 명 이상). 두 진영이 같은 팀이면 더 많이 겹친 쪽만.
  const bestTeam = (players: LiveDraftPlayerView[]) => {
    const ids = new Set(players.flatMap((p) => (p.userId ? [p.userId] : [])));
    let best: { name: string; count: number } | null = null;
    for (const team of teams) {
      const count = team.memberUserIds.filter((id) => ids.has(id)).length;
      if (count > 0 && (!best || count > best.count)) {
        best = { name: team.name, count };
      }
    }
    return best;
  };
  const blueTeam = bestTeam(blue.players);
  const redTeam = bestTeam(red.players);
  const clash = blueTeam && redTeam && blueTeam.name === redTeam.name;
  const withName = (
    s: { bans: (number | null)[]; players: LiveDraftPlayerView[] },
    team: { name: string; count: number } | null,
    other: { name: string; count: number } | null,
  ): LiveDraftSideView => ({
    ...s,
    teamName:
      team && (!clash || team.count > (other?.count ?? 0)) ? team.name : null,
  });

  return {
    phase: dto.phase,
    timeLeftMs: Math.max(0, dto.timeLeftMs),
    actingSide: dto.actingSide ?? null,
    actingType: dto.actingType ?? null,
    blue: withName(blue, blueTeam, redTeam),
    red: withName(red, redTeam, blueTeam),
  };
}
