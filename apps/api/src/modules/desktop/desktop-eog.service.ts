import { Injectable, Logger } from "@nestjs/common";
import { MatchStatus } from "@nexus/database";
import { PrismaService } from "../prisma/prisma.service";
import { MatchGateway } from "../match/match.gateway";
import { pickMvpAce } from "../match/auto-mvp.util";
import type { EogDto, EogPlayerDto } from "./dto/eog.dto";

/** 결과창이 이만큼 지난 완료 경기까지 찾는다 */
const MATCH_WINDOW_MS = 30 * 60_000;

/**
 * 데스크톱 앱 결과창 → 방송용 임시 결과 (docs/features/2026-12-07-instant-result-design.md).
 *
 * Riot 기록은 게임이 끝나고 몇 분 뒤에야 나와서, 승패를 입력해도 결과 장면에 MVP·스코어보드가
 * 없었다. 롤 클라이언트는 끝나는 순간 결과창을 주므로, 앱이 보낸 그것을 결과 장면 모양 그대로
 * `Match.provisionalResult` 에 둔다. **공식 기록(승패·MVP·전적·메달)은 건드리지 않는다** —
 * 위조돼도 방송에 잠깐 잘못 보일 뿐이다. Riot 기록이 들어오면 그쪽이 우선한다.
 */
@Injectable()
export class DesktopEogService {
  private readonly logger = new Logger(DesktopEogService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly matchGateway: MatchGateway,
  ) {}

  async record(
    ownerUserId: string,
    eog: EogDto,
    now = Date.now(),
  ): Promise<{ matched: boolean; matchId?: string }> {
    const eogPuuids = eog.teams.flatMap((t) =>
      t.players.flatMap((p) => (p.puuid ? [p.puuid] : [])),
    );
    // 비었거나 같은 선수가 겹친 결과창은 받지 않는다
    if (
      eogPuuids.length === 0 ||
      new Set(eogPuuids).size !== eogPuuids.length
    ) {
      return { matched: false };
    }

    // 보낸 사람이 방장이거나 뛴 경기 — 진행 중이거나 30분 안에 끝난 것
    const candidates = await this.prisma.match.findMany({
      where: {
        isInternal: true,
        OR: [
          { status: MatchStatus.IN_PROGRESS },
          {
            status: MatchStatus.COMPLETED,
            completedAt: { gte: new Date(now - MATCH_WINDOW_MS) },
          },
        ],
        AND: [
          {
            OR: [
              { roomHostId: ownerUserId },
              { rosterSnapshots: { some: { userId: ownerUserId } } },
            ],
          },
        ],
      },
      orderBy: { startedAt: "desc" },
      select: {
        id: true,
        roomId: true,
        roomHostId: true,
        status: true,
        completedAt: true,
        dataCollected: true,
        provisionalResult: true,
        blueSideTeamId: true,
        teamAId: true,
        teamBId: true,
        winnerId: true,
        rosterSnapshots: {
          select: {
            userId: true,
            username: true,
            puuid: true,
            teamIdSnapshot: true,
          },
        },
      },
    });

    // 결과창이 그 경기 로스터의 과반을 덮고, 결과창 선수의 과반도 로스터에 있어야 한다.
    // (보낸 목록 기준만 보면 참가자 한 명이 자기 puuid 하나만 넣은 가짜 결과로 자리를 차지할 수 있었다)
    const match = candidates.find((m) => {
      const roster = new Set(
        m.rosterSnapshots.flatMap((r) => (r.puuid ? [r.puuid] : [])),
      );
      const overlap = eogPuuids.filter((p) => roster.has(p)).length;
      return overlap * 2 > roster.size && overlap * 2 > eogPuuids.length;
    });
    if (!match) return { matched: false };

    // Riot 기록이 있으면 필요 없다. 이미 임시 결과가 있으면 먼저 온 것을 쓰되,
    // 방장이 보낸 결과는 참가자가 먼저 보낸 결과를 덮어쓴다(방장 결과는 덮어쓰지 않는다).
    const byHost = match.roomHostId === ownerUserId;
    const existing = match.provisionalResult as { byHost?: boolean } | null;
    if (match.dataCollected || (existing && (existing.byHost || !byHost))) {
      return { matched: true, matchId: match.id };
    }

    const rosterByPuuid = new Map(
      match.rosterSnapshots.flatMap((r) => (r.puuid ? [[r.puuid, r]] : [])),
    );
    // 결과창 팀 → 로스터 팀(과반) → 경기 블루 진영
    const blueTeamId = match.blueSideTeamId ?? match.teamAId;
    const teamOf = (players: EogPlayerDto[]) => {
      const counts = new Map<string, number>();
      for (const p of players) {
        const team = p.puuid
          ? rosterByPuuid.get(p.puuid)?.teamIdSnapshot
          : null;
        if (team) counts.set(team, (counts.get(team) ?? 0) + 1);
      }
      return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    };
    const [first, second] = eog.teams;
    const firstIsBlue = teamOf(first.players) === blueTeamId;
    const blueTeam = firstIsBlue ? first : second;
    const redTeam = firstIsBlue ? second : first;

    const line = (p: EogPlayerDto) => {
      const r = p.puuid ? rosterByPuuid.get(p.puuid) : undefined;
      return {
        userId: r?.userId ?? null,
        username: r?.username ?? p.gameName ?? null,
        gameName: p.gameName ?? null,
        championName: p.championName,
        position: null,
        kills: p.kills,
        deaths: p.deaths,
        assists: p.assists,
        damage: p.damageToChampions,
        gold: p.goldEarned,
        cs: p.cs,
      };
    };
    const side = (team: typeof first) => {
      const players = team.players.map(line);
      return {
        kills: players.reduce((sum, p) => sum + p.kills, 0),
        gold: players.reduce((sum, p) => sum + p.gold, 0),
        towers: 0,
        dragons: 0,
        barons: 0,
        heralds: 0,
        riotTeamId: null,
        puuids: team.players.flatMap((p) => (p.puuid ? [p.puuid] : [])),
        players,
      };
    };

    // MVP·ACE — 공식 기록과 같은 계산식(이긴 팀 1위·진 팀 1위, 계정 없는 1위면 비움)
    const allLines = eog.teams.flatMap((t) =>
      t.players.map((p) => ({ team: t, p, line: line(p) })),
    );
    const { mvpUserId, aceUserId } = pickMvpAce(
      allLines.map(({ team, line: l }) => ({
        userId: l.userId,
        win: team.isWinning,
        kills: l.kills,
        assists: l.assists,
        totalDamageDealtToChampions: l.damage,
      })),
    );
    const pick = (userId: string | null) => {
      const l = userId
        ? allLines.find((x) => x.line.userId === userId)?.line
        : null;
      if (!l) return null;
      return {
        userId: l.userId,
        username: l.username,
        championName: l.championName,
        kills: l.kills,
        deaths: l.deaths,
        assists: l.assists,
        damage: l.damage,
      };
    };

    const receivedAt = new Date(now);
    await this.prisma.match.update({
      where: { id: match.id },
      data: {
        provisionalResult: {
          provisional: true,
          source: "client",
          submittedBy: ownerUserId,
          byHost,
          receivedAt: receivedAt.toISOString(),
          riotMatchId: null,
          gameDuration: eog.gameLengthSeconds,
          mvp: pick(mvpUserId),
          ace: pick(aceUserId),
          blue: side(blueTeam),
          red: side(redTeam),
        },
        provisionalReceivedAt: receivedAt,
      },
    });

    // 승패는 방장 입력이 기준 — 결과창과 다르면 기록만 남긴다
    const eogWinner = teamOf(eog.teams.find((t) => t.isWinning)?.players ?? []);
    if (match.winnerId && eogWinner && eogWinner !== match.winnerId) {
      this.logger.warn(
        `[eog] 결과창 승리 팀과 입력된 승패가 다름 match=${match.id} eog=${eogWinner} reported=${match.winnerId}`,
      );
    }

    // 이미 끝난 경기면 오버레이가 결과를 새로 읽게 한다(늦게 왔으면 서버 장면 계산이 결과 장면을 다시 잡는다)
    if (match.status === MatchStatus.COMPLETED && match.winnerId) {
      await this.matchGateway
        .emitMatchResult(match.id, { winnerId: match.winnerId })
        .catch(() => {});
    }
    return { matched: true, matchId: match.id };
  }
}
