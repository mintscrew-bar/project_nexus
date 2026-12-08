import { Injectable, Logger } from "@nestjs/common";
import { MatchStatus, type Prisma } from "@nexus/database";
import { PrismaService } from "../prisma/prisma.service";
import { MatchGateway } from "../match/match.gateway";
import { pickMvpAce } from "../match/auto-mvp.util";
import { DataDragonService } from "../riot/data-dragon.service";
import { MatchDataCollectionService } from "../match/match-data-collection.service";
import type { EogDto, EogPlayerDto } from "./dto/eog.dto";
import { isStatMap } from "./dto/eog.dto";

/** 결과창이 이만큼 지난 완료 경기까지 찾는다 */
const MATCH_WINDOW_MS = 30 * 60_000;
/** 동시에 들어온 결과끼리 조건부 쓰기가 엇갈리면 다시 읽어 판단하는 횟수 */
const WRITE_ATTEMPTS = 3;

/** 경기 찾기·임시 결과 만들기에 쓰는 공통 모양 — 진행 중 경기와 끝난 경기를 같은 모양으로 맞춘다 */
interface EogCandidate {
  id: string;
  roomId: string | null;
  hostId: string | null;
  status: MatchStatus;
  completedAt: Date | null;
  dataCollected: boolean;
  provisionalResult: unknown;
  provisionalReceivedAt: Date | null;
  blueSideTeamId: string | null;
  teamAId: string | null;
  winnerId: string | null;
  roster: {
    userId: string | null;
    username: string;
    puuid: string | null;
    teamId: string | null;
  }[];
}

interface StoredProvisional {
  gameId?: number;
  byHost?: boolean;
}

/**
 * 데스크톱 앱 결과창 → 방송용 임시 결과 (docs/features/2026-12-07-instant-result-design.md).
 *
 * Riot 기록은 게임이 끝나고 몇 분 뒤에야 나와서, 승패를 입력해도 결과 장면에 MVP·스코어보드가
 * 없었다. 롤 클라이언트는 끝나는 순간 결과창을 주므로, 앱이 보낸 그것을 결과 장면 모양 그대로
 * `Match.provisionalResult` 에 둔다. **공식 기록(승패·MVP·전적·메달)은 건드리지 않는다** —
 * 위조돼도 방송에 잠깐 잘못 보일 뿐이다. Riot 기록이 들어오면 그쪽이 우선한다.
 */
/** 롤 결과창 라인 이름 → 공식 기록(MatchParticipant.position) 이름 */
const LANE: Record<string, string> = {
  TOP: "TOP",
  JUNGLE: "JUNGLE",
  MIDDLE: "MID",
  MID: "MID",
  BOTTOM: "ADC",
  ADC: "ADC",
  UTILITY: "SUPPORT",
  SUPPORT: "SUPPORT",
};
const LANE_ORDER = ["TOP", "JUNGLE", "MID", "ADC", "SUPPORT"];
const normalizeLane = (position?: string | null) =>
  (position && LANE[position.toUpperCase()]) || null;
const laneOrder = (position: string | null) => {
  const i = LANE_ORDER.indexOf(position ?? "");
  return i === -1 ? 9 : i;
};

@Injectable()
export class DesktopEogService {
  private readonly logger = new Logger(DesktopEogService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly matchGateway: MatchGateway,
    private readonly ddragon: DataDragonService,
    private readonly matchData: MatchDataCollectionService,
  ) {}

  /** 챔피언 번호가 있는 선수는 이름을 아이콘 이름으로 바꾼 사본 — 번호가 하나도 없으면 그대로 */
  private async withChampionKeys(eog: EogDto): Promise<EogDto> {
    const hasId = eog.teams.some((t) => t.players.some((p) => p.championId));
    if (!hasId) return eog;
    const keys = await this.championKeys();
    return {
      ...eog,
      teams: eog.teams.map((t) => ({
        ...t,
        players: t.players.map((p) => ({
          ...p,
          championName:
            (p.championId && keys.get(p.championId)) || p.championName,
        })),
      })),
    };
  }

  /** 챔피언 번호 → 아이콘 이름(Data Dragon id, 예: 62 → MonkeyKing). 실패하면 빈 표 — 결과창 이름을 쓴다 */
  private async championKeys(): Promise<Map<number, string>> {
    try {
      const { data } = await this.ddragon.getChampionData("en_US");
      return new Map(
        Object.values(data).map((c) => [Number(c.key), c.id] as const),
      );
    } catch (error) {
      this.logger.warn(
        `챔피언 표를 못 받아 결과창 이름을 씁니다: ${String(error)}`,
      );
      return new Map();
    }
  }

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
    eog = await this.withChampionKeys(eog);

    for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt++) {
      const match = this.pickMatch(
        await this.candidates(ownerUserId, now),
        eogPuuids,
      );
      if (!match) return { matched: false };

      const byHost = match.hostId === ownerUserId;
      if (!this.shouldWrite(match, eog.gameId, byHost)) {
        return { matched: true, matchId: match.id };
      }

      const receivedAt = new Date(now);
      // 조건부 쓰기 — 읽은 뒤 다른 앱이 먼저 썼으면(provisionalReceivedAt 이 바뀜) 0건 → 다시 읽어 판단
      const written = await this.prisma.match.updateMany({
        where: {
          id: match.id,
          dataCollected: false,
          provisionalReceivedAt: match.provisionalReceivedAt,
        },
        data: {
          provisionalResult: this.buildResult(
            match,
            eog,
            ownerUserId,
            byHost,
            receivedAt,
            // 원본 결과창(DTO 클래스)이 들어 있어 JSON 값으로 한 번 풀어 넘긴다
          ) as unknown as Prisma.InputJsonValue,
          provisionalReceivedAt: receivedAt,
        },
      });
      if (written.count === 0) continue;

      this.warnIfWinnerDiffers(match, eog);
      // 이미 끝난 경기에 방장 결과창이 왔으면 공식 전적을 만든다(코드 없는 사설방도 전적이 채워지게).
      // 진행 중이면 승패 입력 때 수집 흐름이 만든다.
      if (byHost && match.status === MatchStatus.COMPLETED) {
        await this.matchData.saveFromClient(match.id).catch(() => false);
      }
      // 이미 끝난 경기면 오버레이가 결과를 새로 읽게 한다 — 대진표 방에만(경기 방엔 보내지 않는다:
      // 그 경기 화면을 떠나지 않은 사람의 다음 경기가 완료로 바뀌지 않게)
      if (match.status === MatchStatus.COMPLETED && match.roomId) {
        this.matchGateway.emitBracketRefresh(match.roomId, match.id);
      }
      return { matched: true, matchId: match.id };
    }
    return { matched: false };
  }

  /**
   * 보낸 사람이 방장이거나 뛴 경기.
   * - 진행 중: 로스터 스냅샷·방장 칸은 경기가 끝날 때 기록되므로 현재 방·팀 테이블로 맞춘다
   *   (결과창은 보통 승패 입력보다 먼저 온다)
   * - 30분 안에 끝난 경기: 스냅샷으로 맞춘다
   */
  private async candidates(
    ownerUserId: string,
    now: number,
  ): Promise<EogCandidate[]> {
    const memberWithPuuid = {
      select: {
        userId: true,
        user: {
          select: {
            username: true,
            riotAccounts: {
              where: { isPrimary: true },
              take: 1,
              select: { puuid: true },
            },
          },
        },
      },
    };
    const common = {
      id: true,
      roomId: true,
      status: true,
      completedAt: true,
      dataCollected: true,
      provisionalResult: true,
      provisionalReceivedAt: true,
      blueSideTeamId: true,
      teamAId: true,
      winnerId: true,
    } as const;

    const [live, done] = await Promise.all([
      this.prisma.match.findMany({
        where: {
          status: MatchStatus.IN_PROGRESS,
          roomId: { not: null },
          OR: [
            { room: { hostId: ownerUserId } },
            { teamA: { members: { some: { userId: ownerUserId } } } },
            { teamB: { members: { some: { userId: ownerUserId } } } },
          ],
        },
        select: {
          ...common,
          room: { select: { hostId: true } },
          teamA: { select: { id: true, members: memberWithPuuid } },
          teamB: { select: { id: true, members: memberWithPuuid } },
        },
      }),
      this.prisma.match.findMany({
        where: {
          isInternal: true,
          status: MatchStatus.COMPLETED,
          completedAt: { gte: new Date(now - MATCH_WINDOW_MS) },
          OR: [
            { roomHostId: ownerUserId },
            { rosterSnapshots: { some: { userId: ownerUserId } } },
          ],
        },
        orderBy: { completedAt: "desc" },
        select: {
          ...common,
          roomHostId: true,
          rosterSnapshots: {
            select: {
              userId: true,
              username: true,
              puuid: true,
              teamIdSnapshot: true,
            },
          },
        },
      }),
    ]);

    const liveRoster = (team: any) =>
      (team?.members ?? []).map((m: any) => ({
        userId: m.userId ?? null,
        username: m.user?.username ?? "",
        puuid: m.user?.riotAccounts?.[0]?.puuid ?? null,
        teamId: team.id as string,
      }));
    return [
      ...live.map((m: any) => ({
        ...m,
        hostId: m.room?.hostId ?? null,
        roster: [...liveRoster(m.teamA), ...liveRoster(m.teamB)],
      })),
      ...done.map((m: any) => ({
        ...m,
        hostId: m.roomHostId ?? null,
        roster: (m.rosterSnapshots ?? []).map((r: any) => ({
          userId: r.userId,
          username: r.username,
          puuid: r.puuid,
          teamId: r.teamIdSnapshot,
        })),
      })),
    ];
  }

  /**
   * 결과창이 그 경기 로스터의 과반을 덮고, 결과창 선수의 과반도 로스터에 있어야 한다.
   * (보낸 목록 기준만 보면 참가자 한 명이 자기 puuid 하나만 넣은 가짜 결과로 자리를 차지할 수 있었다)
   */
  private pickMatch(candidates: EogCandidate[], eogPuuids: string[]) {
    return candidates.find((m) => {
      const roster = new Set(
        m.roster.flatMap((r) => (r.puuid ? [r.puuid] : [])),
      );
      const overlap = eogPuuids.filter((p) => roster.has(p)).length;
      return overlap * 2 > roster.size && overlap * 2 > eogPuuids.length;
    });
  }

  /**
   * 쓸지 — Riot 기록이 있으면 필요 없다. 방장 결과는 방장만 바꾼다. 그 안에서 다시 한 판을
   * 했으면(나중 gameId) 새 판으로 바꾸고, 같은 판이면 먼저 온 것을 쓰되 방장 결과가 참가자 결과를 덮어쓴다.
   */
  private shouldWrite(
    match: EogCandidate,
    gameId: number,
    byHost: boolean,
  ): boolean {
    if (match.dataCollected) return false;
    const existing = match.provisionalResult as StoredProvisional | null;
    if (!existing) return true;
    // 방장 결과는 방장만 바꾼다 — 게임 번호는 보내는 쪽이 정하므로, 참가자가 큰 번호를 넣어
    // 방장 결과를 덮어쓰지 못하게 한다(다시 한 판을 한 경우도 방장 앱이 보내야 바뀐다)
    if (existing.byHost && !byHost) return false;
    const existingGame = existing.gameId ?? 0;
    if (gameId > existingGame) return true;
    if (gameId < existingGame) return false;
    return byHost && !existing.byHost;
  }

  private buildResult(
    match: EogCandidate,
    eog: EogDto,
    ownerUserId: string,
    byHost: boolean,
    receivedAt: Date,
  ) {
    const rosterByPuuid = new Map(
      match.roster.flatMap((r) => (r.puuid ? [[r.puuid, r] as const] : [])),
    );
    // 결과창 팀 → 로스터 팀(과반) → 경기 블루 진영
    const blueTeamId = match.blueSideTeamId ?? match.teamAId;
    const [first, second] = eog.teams;
    const firstIsBlue =
      this.teamOf(first.players, rosterByPuuid) === blueTeamId;
    const blueTeam = firstIsBlue ? first : second;
    const redTeam = firstIsBlue ? second : first;

    const line = (p: EogPlayerDto) => {
      const r = p.puuid ? rosterByPuuid.get(p.puuid) : undefined;
      return {
        userId: r?.userId ?? null,
        username: r?.username || p.gameName || null,
        gameName: p.gameName ?? null,
        championName: p.championName,
        kills: p.kills,
        deaths: p.deaths,
        assists: p.assists,
        damage: p.damageToChampions,
        gold: p.goldEarned,
        cs: p.cs,
        // 세부 기록 — 옛 앱·결과창에 없는 값은 null(화면이 0 을 찍지 않게)
        championLevel: p.championLevel ?? null,
        spells: p.spells ?? [],
        items: p.items,
        position: normalizeLane(p.position),
        damageTaken: p.damageTaken ?? null,
        visionScore: p.visionScore ?? null,
        wardsPlaced: p.wardsPlaced ?? null,
        wardsKilled: p.wardsKilled ?? null,
        largestMultiKill: p.largestMultiKill ?? null,
        // 통계 탭 기록 전부(검증된 값만) — 옛 앱은 빈 객체
        stats: p.stats && isStatMap(p.stats) ? p.stats : {},
      };
    };
    const side = (team: EogDto["teams"][number]) => {
      // 라인을 알면 공식 기록처럼 탑→서폿 순(모르면 결과창 순서 그대로)
      const players = team.players
        .map(line)
        .sort((a, b) => laneOrder(a.position) - laneOrder(b.position));
      return {
        kills: players.reduce((sum, p) => sum + p.kills, 0),
        gold: players.reduce((sum, p) => sum + p.gold, 0),
        // 결과창엔 팀 오브젝트가 없다 — 0 이 아니라 없음(Riot 기록이 들어오면 채워진다)
        towers: null,
        dragons: null,
        barons: null,
        heralds: null,
        riotTeamId: null,
        puuids: team.players.flatMap((p) => (p.puuid ? [p.puuid] : [])),
        players,
      };
    };

    // MVP·ACE — 공식 기록과 같은 계산식(이긴 팀 1위·진 팀 1위, 계정 없는 1위면 비움)
    const allLines = eog.teams.flatMap((t) =>
      t.players.map((p) => ({ win: t.isWinning, line: line(p) })),
    );
    const { mvpUserId, aceUserId } = pickMvpAce(
      allLines.map(({ win, line: l }) => ({
        userId: l.userId,
        win,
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

    return {
      provisional: true,
      source: "client",
      // 방장 결과창은 원본(기록 79개)을 둔다 — 공식 전적으로 바꿀 때 쓴다(참가자 결과창은 임시로만)
      ...(byHost ? { raw: eog } : {}),
      gameId: eog.gameId,
      submittedBy: ownerUserId,
      byHost,
      receivedAt: receivedAt.toISOString(),
      riotMatchId: null,
      gameDuration: eog.gameLengthSeconds,
      // 승패 입력 전에도 결과 화면이 승리 진영을 알 수 있게
      winnerSide: blueTeam.isWinning ? "blue" : "red",
      mvp: pick(mvpUserId),
      ace: pick(aceUserId),
      blue: side(blueTeam),
      red: side(redTeam),
    };
  }

  private teamOf(
    players: EogPlayerDto[],
    rosterByPuuid: Map<string, { teamId: string | null }>,
  ): string | null {
    const counts = new Map<string, number>();
    for (const p of players) {
      const team = p.puuid ? rosterByPuuid.get(p.puuid)?.teamId : null;
      if (team) counts.set(team, (counts.get(team) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  }

  /** 승패는 방장 입력이 기준 — 결과창과 다르면 기록만 남긴다 */
  private warnIfWinnerDiffers(match: EogCandidate, eog: EogDto) {
    if (!match.winnerId) return;
    const rosterByPuuid = new Map(
      match.roster.flatMap((r) => (r.puuid ? [[r.puuid, r] as const] : [])),
    );
    const eogWinner = this.teamOf(
      eog.teams.find((t) => t.isWinning)?.players ?? [],
      rosterByPuuid,
    );
    if (eogWinner && eogWinner !== match.winnerId) {
      this.logger.warn(
        `[eog] 결과창 승리 팀과 입력된 승패가 다름 match=${match.id} eog=${eogWinner} reported=${match.winnerId}`,
      );
    }
  }
}
