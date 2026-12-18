import type { MatchDetails } from "./internal-match/InternalMatchView";
import type { FeedMatch } from "./summoner-feed";

/** Riot 진영 — 상세 화면에서는 팀 id 로 쓴다 */
const BLUE = "riot-blue";
const RED = "riot-red";

const POSITION: Record<string, string> = {
  TOP: "TOP",
  JUNGLE: "JUNGLE",
  MIDDLE: "MID",
  BOTTOM: "ADC",
  UTILITY: "SUPPORT",
};

/**
 * 일반·랭크 경기(Riot 모양)를 내전 상세 화면이 읽는 모양으로 바꾼다.
 *
 * 상세 화면을 하나로 합치려고 넣었다(사용자 결정 2026-12-18). 예전에는 일반·랭크와 내전이 따로
 * 그린 화면이라 한쪽에만 있는 탭이 있었다(빌드·타임라인은 일반·랭크만, 팀 분석·지표는 내전만).
 * 참가자 칸 이름은 저장 칼럼이 Riot 키를 그대로 따와서 거의 같다 — 팀·이름·라인만 맞춘다.
 */
export function riotMatchToDetails(
  match: FeedMatch,
  /** 전적을 보고 있는 소환사 — 그 사람 줄을 강조한다 */
  viewerPuuid?: string,
): MatchDetails {
  const info = match.info ?? {};
  const teamIdOf = (riotTeamId: number) => (riotTeamId === 100 ? BLUE : RED);
  const teams: any[] = info.teams ?? [];
  const winner = teams.find((team) => team.win)?.teamId ?? 100;
  const ended = new Date(
    info.gameEndTimestamp ??
      (info.gameCreation ?? 0) + (info.gameDuration ?? 0) * 1000,
  ).toISOString();
  const teamOf = (id: string, name: string) => ({ id, name, color: "" });
  const teamA = teamOf(BLUE, "블루 팀");
  const teamB = teamOf(RED, "레드 팀");

  return {
    id: match.metadata?.matchId ?? "",
    teamAId: BLUE,
    teamBId: RED,
    winnerId: teamIdOf(winner),
    status: "COMPLETED",
    startedAt: new Date(
      info.gameStartTimestamp ?? info.gameCreation ?? 0,
    ).toISOString(),
    completedAt: ended,
    gameDuration: info.gameDuration ?? null,
    dataCollected: true,
    bracketRound: null,
    matchNumber: null,
    riotMatchId: match.metadata?.matchId ?? null,
    tournamentCode: null,
    teamA,
    teamB,
    participants: (info.participants ?? []).map((p: any) => ({
      ...p,
      id: p.puuid || String(p.participantId),
      userId: null,
      user: null,
      external: true,
      isFocus: !!viewerPuuid && p.puuid === viewerPuuid,
      teamId: teamIdOf(p.teamId),
      riotTeamId: p.teamId,
      position: POSITION[p.teamPosition] ?? "",
      riotIdSnapshot: p.riotIdGameName
        ? `${p.riotIdGameName}#${p.riotIdTagline ?? ""}`
        : (p.summonerName ?? null),
      // 줄인 자료에 없는 값은 0 으로(지표 표가 숫자를 기대한다)
      goldSpent: p.goldSpent ?? 0,
      totalDamageDealt: p.totalDamageDealt ?? 0,
      damageSelfMitigated: p.damageSelfMitigated ?? 0,
      turretKills: p.turretKills ?? 0,
      inhibitorKills: p.inhibitorKills ?? 0,
      dragonKills: p.dragonKills ?? 0,
      baronKills: p.baronKills ?? 0,
      largestKillingSpree: p.largestKillingSpree ?? 0,
      largestMultiKill: p.largestMultiKill ?? 0,
      longestTimeSpentLiving: p.longestTimeSpentLiving ?? 0,
      totalTimeSpentDead: p.totalTimeSpentDead ?? 0,
    })),
    teamStats: teams.map((team) => {
      const objectives = team.objectives ?? {};
      const id = teamIdOf(team.teamId);
      return {
        id,
        teamId: id,
        win: !!team.win,
        baronKills: objectives.baron?.kills ?? 0,
        dragonKills: objectives.dragon?.kills ?? 0,
        towerKills: objectives.tower?.kills ?? 0,
        inhibitorKills: objectives.inhibitor?.kills ?? 0,
        riftHeraldKills: objectives.riftHerald?.kills ?? 0,
        firstBlood: !!objectives.champion?.first,
        firstTower: !!objectives.tower?.first,
        firstBaron: !!objectives.baron?.first,
        firstDragon: !!objectives.dragon?.first,
        bans: team.bans ?? [],
        team: id === BLUE ? teamA : teamB,
      };
    }),
  };
}
