import type { LiveGamePlayerView, LiveGameView } from "@nexus/types";
import type {
  LiveGameDto,
  LiveGamePlayerDto,
  LiveGameTeamDto,
} from "../desktop/dto/live.dto";
import { sideTeamNames, type DraftTeam } from "./live-draft.util";

/** 롤 아이디(이름#태그) → 넥서스 유저 */
export interface LiveAccount {
  userId: string;
  username: string;
}

/** 롤 아이디 맞추기 키 — 대소문자·앞뒤 공백 무시 */
export const riotIdKey = (gameName?: string | null, tagLine?: string | null) =>
  `${(gameName ?? "").trim().toLowerCase()}#${(tagLine ?? "").trim().toLowerCase()}`;

/**
 * 앱이 보낸 경기 상태 → 오버레이 모양(넥서스 닉네임·팀 이름을 붙인다).
 * 실시간 데이터엔 puuid 가 없어 롤 아이디(이름#태그)로 맞춘다. 못 맞추면 롤 이름만.
 */
export function buildLiveGameView(
  dto: LiveGameDto,
  accounts: Map<string, LiveAccount>,
  teams: DraftTeam[],
): LiveGameView {
  const player = (p: LiveGamePlayerDto): LiveGamePlayerView => {
    const account = accounts.get(riotIdKey(p.gameName, p.tagLine));
    return {
      gameName: p.gameName ?? null,
      userId: account?.userId ?? null,
      username: account?.username ?? null,
      champion: p.champion,
      position: p.position ?? null,
      level: p.level,
      kills: p.kills,
      deaths: p.deaths,
      assists: p.assists,
      cs: p.cs,
      items: p.items,
      spells: p.spells,
      isDead: p.isDead === true,
      respawnTimer: p.respawnTimer,
    };
  };
  const team = (t: LiveGameTeamDto) => ({
    kills: t.kills,
    towers: t.towers,
    dragons: t.dragons,
    barons: t.barons,
    heralds: t.heralds,
    players: t.players.map(player),
  });
  const blue = team(dto.blue);
  const red = team(dto.red);
  const names = sideTeamNames(
    blue.players.map((p) => p.userId),
    red.players.map((p) => p.userId),
    teams,
  );
  return {
    gameTime: dto.gameTime,
    blue: { ...blue, teamName: names.blue },
    red: { ...red, teamName: names.red },
    buffs: dto.buffs.map((b) => ({ ...b })),
  };
}
