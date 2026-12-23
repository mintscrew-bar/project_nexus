import {
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Prisma } from "@nexus/database";
import { NO_TEST_BOT_MATCH_WHERE } from "../common/test-bot.util";
import { PrismaService } from "../prisma/prisma.service";
import { RedisService } from "../redis/redis.service";
import { MatchDto, RiotMatchService } from "../riot/riot-match.service";
import { RiotService } from "../riot/riot.service";
import { getChampionKoreanName } from "@nexus/types";
import {
  aggregateCustomMatchStats,
  CustomMatchAggregateRow,
} from "./utils/custom-match-aggregator";

export type QueueGroup = "ranked" | "normal" | "aram" | "custom" | "all";

export interface ChampionStats {
  championId: number;
  championName: string;
  /** 챔피언 한글명 (예: "아리") — 프론트 한글 표시용 */
  championNameKorean: string;
  games: number;
  wins: number;
  losses: number;
  kills: number;
  deaths: number;
  assists: number;
  totalMinionsKilled: number;
  neutralMinionsKilled: number;
  goldEarned: number;
  totalDamageDealtToChampions: number;
  /**
   * 분당 CS 계산용. 경기 시간이 기록된 판만 더한다(시간 없는 판의 CS 까지 나누면
   * 분당 CS 가 부풀거나 줄어든다). 분당 CS = timedCs / (timedSeconds / 60).
   */
  timedCs: number;
  timedSeconds: number;
}

export interface RankedChampStat {
  championId: number;
  championName: string;
  /** 챔피언 한글명 (예: "아리") — 프론트 한글 표시용 */
  championNameKorean: string;
  games: number;
  wins: number;
  losses: number;
  kills: number;
  deaths: number;
  assists: number;
}

export interface ChampionStatsCacheResponse {
  queueGroup: QueueGroup;
  matchCount: number;
  isPartial: boolean;
  computedAt: string;
  stats: RankedChampStat[];
}

export interface RecentGamesSnapshot {
  last20: {
    wins: number;
    games: number;
    avgKda: number;
    avgDamageShare: number;
  };
  lastPlayedAt: string | null;
}

interface AggregatedParticipantRow {
  championId: number;
  championName: string;
  kills: number;
  deaths: number;
  assists: number;
  win: boolean;
}

interface CacheParticipantRow extends AggregatedParticipantRow {
  playedAt: Date;
  damageShare: number;
}

export interface PositionStats {
  position: string;
  games: number;
  wins: number;
  losses: number;
  kills: number;
  deaths: number;
  assists: number;
}

export interface AuctionTitle {
  key: string;
  label: string;
  description: string;
}

export interface AuctionStats {
  captainCount: number;
  totalAuctions: number;
  totalSold: number;
  yuchalCount: number;
  avgSoldPrice: number;
  maxSoldPrice: number;
  titles: AuctionTitle[];
}

/**
 * 배경 백필 작업의 우선순위.
 * 사람이 기다리는 조회(0 이상)보다 항상 뒤로 밀리도록 음수를 쓴다.
 */
export const SCAN_BACKFILL_PRIORITY = -10;
/** 전적 화면을 연 사람이 기다리는 스캔(등록되지 않은 소환사) */
const VIEWER_SCAN_PRIORITY = 0;
/** 넥서스에 등록된 계정의 스캔 — 지나가다 검색된 소환사보다 먼저 */
const REGISTERED_SCAN_PRIORITY = 5;
/** 등록되지 않은 소환사의 스캔이 큐에서 기다릴 수 있는 최대 건수 */
const MAX_PENDING_VIEWER_SCANS = 20;

/**
 * 동시에 진행할 수 있는 스캔 수.
 *
 * 1 이어야 한다. 백그라운드 매치 요청의 8초 간격은 프로세스 전체가 공유하는
 * 단일 값이라, 여러 건을 같이 돌리면 그 간격을 나눠 갖는다. 총 처리량은
 * 그대로인데 건당 소요만 배로 늘어 전부 stall 판정에 걸린다.
 * (실측: 4건 동시 → 건당 32초 간격 → 한 건에 54분)
 */
const MAX_CONCURRENT_SCANS = 1;

/**
 * Riot PUUID 길이(고정 78자).
 *
 * 시드·테스트로 만들어진 계정이 `concbot_puuid_013` 같은 짧은 문자열을 puuid
 * 자리에 갖고 있다. 실측으로 343계정 중 150건(44%)이 이런 값이었고, 배경 수집이
 * 이들에게 6시간마다 매치 조회를 걸어 400 을 받고 있었다 — 스캔 실패 149건 중
 * 147건이 여기서 나왔다. 되지 않을 요청에 Riot 예산을 쓰지 않도록 걸러낸다.
 */
const RIOT_PUUID_LENGTH = 78;

/** Riot 에 물어볼 수 있는 puuid 인지 */
function isQueryablePuuid(puuid: string | null | undefined): boolean {
  return !!puuid && puuid.length === RIOT_PUUID_LENGTH;
}

@Injectable()
export class StatsService {
  private readonly logger = new Logger(StatsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly riotMatchService: RiotMatchService,
    private readonly riotService: RiotService,
    private readonly configService: ConfigService,
  ) {}

  private readonly queueGroupToQueueIds: Record<
    Exclude<QueueGroup, "custom" | "all">,
    number[]
  > = {
    ranked: [420, 440],
    normal: [400, 430],
    aram: [450],
  };

  // 시즌 라벨 — 캐시/집계 키로 사용. env 미설정 시 현재 연도(기존 동작 유지).
  // 예: RIOT_SEASON_LABEL="2026-S1"
  private getCurrentSeason(): string {
    const label = this.configService.get<string>("RIOT_SEASON_LABEL");
    if (label && label.trim()) return label.trim();
    return String(new Date().getUTCFullYear());
  }

  // 시즌(스플릿) 시작일 — 이 시점 이후 매치만 집계. env로 실제 스플릿 시작일 지정.
  // 미설정 시 현재 연도 1월 1일(기존 동작 유지). 예: RIOT_SEASON_START="2026-01-08"
  private getSeasonStartDate(): Date {
    const raw = this.configService.get<string>("RIOT_SEASON_START");
    if (raw && raw.trim()) {
      const parsed = new Date(raw.trim());
      if (!Number.isNaN(parsed.getTime())) return parsed;
      this.logger.warn(
        `Invalid RIOT_SEASON_START=${raw}, falling back to Jan 1`,
      );
    }
    return new Date(Date.UTC(new Date().getUTCFullYear(), 0, 1, 0, 0, 0, 0));
  }

  private getChampionStatsCacheKey(
    userId: string,
    queueGroup: QueueGroup,
  ): string {
    return `stats:champ:${queueGroup}:${userId}`;
  }

  private async invalidateChampionStatsCaches(
    userId: string,
    queueGroup: QueueGroup,
  ): Promise<void> {
    const targetQueueGroups: QueueGroup[] =
      queueGroup === "all"
        ? ["ranked", "normal", "aram", "custom", "all"]
        : [queueGroup];

    await Promise.all(
      targetQueueGroups.map(async (targetQueueGroup) => {
        await this.redis.del(
          this.getChampionStatsCacheKey(userId, targetQueueGroup),
        );
        await this.prisma.matchStatsCache
          .delete({
            where: {
              userId_queueGroup_season: {
                userId,
                queueGroup: targetQueueGroup,
                season: this.getCurrentSeason(),
              },
            },
          })
          .catch(() => undefined);
      }),
    );
  }

  private async bumpKnownPuuidPriority(
    userId: string,
    queueGroup: QueueGroup,
  ): Promise<void> {
    if (queueGroup === "custom") {
      return;
    }

    const linkedAccounts = await this.getLinkedAccounts(userId);
    const puuids = linkedAccounts.map((account) => account.puuid);

    if (puuids.length === 0) {
      return;
    }

    await this.prisma.knownPuuid.updateMany({
      where: {
        puuid: { in: puuids },
        priority: { lt: 20 },
      },
      data: {
        priority: 20,
      },
    });
  }

  private toRankedChampStatArray(stats: unknown): RankedChampStat[] {
    if (!Array.isArray(stats)) return [];
    return stats as RankedChampStat[];
  }

  private aggregateParticipantRows(
    rows: AggregatedParticipantRow[],
  ): RankedChampStat[] {
    const statsMap = new Map<number, RankedChampStat>();

    for (const row of rows) {
      const existing = statsMap.get(row.championId);
      if (existing) {
        existing.games++;
        if (row.win) existing.wins++;
        else existing.losses++;
        existing.kills += row.kills;
        existing.deaths += row.deaths;
        existing.assists += row.assists;
        continue;
      }

      statsMap.set(row.championId, {
        championId: row.championId,
        championName: row.championName,
        championNameKorean: getChampionKoreanName(row.championName),
        games: 1,
        wins: row.win ? 1 : 0,
        losses: row.win ? 0 : 1,
        kills: row.kills,
        deaths: row.deaths,
        assists: row.assists,
      });
    }

    return Array.from(statsMap.values()).sort((a, b) => b.games - a.games);
  }

  private roundMetric(value: number, digits = 4): number {
    return Number(value.toFixed(digits));
  }

  private toRankedStatsFromCustomAggregate(
    rows: CustomMatchAggregateRow[],
  ): RankedChampStat[] {
    return rows.map((row) => ({
      championId: row.championId,
      championName: row.championName ?? String(row.championId),
      championNameKorean: getChampionKoreanName(
        row.championName ?? String(row.championId),
      ),
      games: row.games,
      wins: row.wins,
      losses: row.games - row.wins,
      kills: row.kills,
      deaths: row.deaths,
      assists: row.assists,
    }));
  }

  private buildRecentGamesSnapshot(
    rows: CacheParticipantRow[],
  ): RecentGamesSnapshot {
    const recentRows = [...rows]
      .sort((a, b) => b.playedAt.getTime() - a.playedAt.getTime())
      .slice(0, 20);

    if (recentRows.length === 0) {
      return {
        last20: {
          wins: 0,
          games: 0,
          avgKda: 0,
          avgDamageShare: 0,
        },
        lastPlayedAt: null,
      };
    }

    const wins = recentRows.filter((row) => row.win).length;
    const avgKda =
      recentRows.reduce(
        (sum, row) => sum + (row.kills + row.assists) / Math.max(row.deaths, 1),
        0,
      ) / recentRows.length;
    const avgDamageShare =
      recentRows.reduce((sum, row) => sum + row.damageShare, 0) /
      recentRows.length;

    return {
      last20: {
        wins,
        games: recentRows.length,
        avgKda: this.roundMetric(avgKda, 2),
        avgDamageShare: this.roundMetric(avgDamageShare, 4),
      },
      lastPlayedAt: recentRows[0].playedAt.toISOString(),
    };
  }

  private async persistChampionStatsCache(
    userId: string,
    queueGroup: QueueGroup,
    season: string,
    payload: {
      stats: RankedChampStat[];
      matchCount: number;
      isPartial: boolean;
      recentGames: RecentGamesSnapshot;
    },
  ): Promise<void> {
    const computedAt = new Date();

    await this.prisma.matchStatsCache.upsert({
      where: {
        userId_queueGroup_season: {
          userId,
          queueGroup,
          season,
        },
      },
      create: {
        userId,
        queueGroup,
        season,
        stats: payload.stats as unknown as Prisma.JsonArray,
        recentGames: payload.recentGames as unknown as Prisma.JsonObject,
        matchCount: payload.matchCount,
        isPartial: payload.isPartial,
      },
      update: {
        stats: payload.stats as unknown as Prisma.JsonArray,
        recentGames: payload.recentGames as unknown as Prisma.JsonObject,
        matchCount: payload.matchCount,
        isPartial: payload.isPartial,
        computedAt,
      },
    });

    await this.redis.set(
      this.getChampionStatsCacheKey(userId, queueGroup),
      JSON.stringify({
        queueGroup,
        matchCount: payload.matchCount,
        isPartial: payload.isPartial,
        computedAt: computedAt.toISOString(),
        stats: payload.stats,
      } satisfies ChampionStatsCacheResponse),
      3600,
    );
  }

  /**
   * 외부 ranked-cache에서 정규화된 MatchParticipant 행을 통계 행으로 변환.
   * — 내부 매치는 normalizeCustomParticipantRows 사용. 외부는 teamId가 NULL이므로
   *   riotTeamId(100/200)로 같은 팀 데미지를 계산한다.
   */
  private normalizeRankedParticipantRows(
    rows: Array<{
      championId: number;
      championName: string;
      kills: number;
      deaths: number;
      assists: number;
      win: boolean;
      riotTeamId: number | null;
      totalDamageDealtToChampions: number;
      match: {
        completedAt: Date | null;
        createdAt: Date;
        participants: Array<{
          riotTeamId: number | null;
          totalDamageDealtToChampions: number;
        }>;
      };
    }>,
  ): CacheParticipantRow[] {
    return rows.map((row) => {
      const teamDamage = row.match.participants
        .filter((p) => p.riotTeamId === row.riotTeamId)
        .reduce(
          (sum, participant) => sum + participant.totalDamageDealtToChampions,
          0,
        );

      return {
        championId: row.championId,
        championName: row.championName,
        kills: row.kills,
        deaths: row.deaths,
        assists: row.assists,
        win: row.win,
        // 외부 매치는 completedAt(=gameEnd)이 항상 설정됨. 안전을 위해 createdAt 폴백.
        playedAt: row.match.completedAt ?? row.match.createdAt,
        damageShare:
          teamDamage > 0
            ? this.roundMetric(row.totalDamageDealtToChampions / teamDamage)
            : 0,
      };
    });
  }

  private normalizeCustomParticipantRows(
    rows: Array<{
      championId: number;
      championName: string;
      kills: number;
      deaths: number;
      assists: number;
      win: boolean;
      teamId: string | null;
      teamIdSnapshot: string | null;
      totalDamageDealtToChampions: number;
      match: {
        createdAt: Date;
        participants: Array<{
          teamId: string | null;
          teamIdSnapshot: string | null;
          totalDamageDealtToChampions: number;
        }>;
      };
    }>,
  ): CacheParticipantRow[] {
    return rows.map((row) => {
      const teamId = row.teamId ?? row.teamIdSnapshot;
      const teamDamage = row.match.participants
        .filter(
          (participant) =>
            (participant.teamId ?? participant.teamIdSnapshot) === teamId,
        )
        .reduce(
          (sum, participant) => sum + participant.totalDamageDealtToChampions,
          0,
        );

      return {
        championId: row.championId,
        championName: row.championName,
        kills: row.kills,
        deaths: row.deaths,
        assists: row.assists,
        win: row.win,
        playedAt: row.match.createdAt,
        damageShare:
          teamDamage > 0
            ? this.roundMetric(row.totalDamageDealtToChampions / teamDamage)
            : 0,
      };
    });
  }

  private async getLinkedAccounts(userId: string) {
    return this.prisma.riotAccount.findMany({
      where: { userId },
      select: {
        puuid: true,
      },
    });
  }

  private async computeQueueGroupStats(
    userId: string,
    queueGroup: QueueGroup,
  ): Promise<{
    stats: RankedChampStat[];
    matchCount: number;
    isPartial: boolean;
    recentGames: RecentGamesSnapshot;
  }> {
    const season = this.getCurrentSeason();
    const seasonStart = this.getSeasonStartDate();
    let result: {
      stats: RankedChampStat[];
      matchCount: number;
      isPartial: boolean;
      recentGames: RecentGamesSnapshot;
    };

    if (queueGroup === "custom") {
      const aggregatedRows = await aggregateCustomMatchStats(this.prisma, {
        userId,
        fromDate: seasonStart,
        groupBy: "champion",
        dateField: "createdAt",
        source: "custom",
      });
      const rows = await this.prisma.matchParticipant.findMany({
        where: {
          userId,
          match: {
            isInternal: true,
            ...NO_TEST_BOT_MATCH_WHERE,
            createdAt: {
              gte: seasonStart,
            },
          },
        },
        select: {
          championId: true,
          championName: true,
          kills: true,
          deaths: true,
          assists: true,
          teamId: true,
          teamIdSnapshot: true,
          totalDamageDealtToChampions: true,
          win: true,
          match: {
            select: {
              createdAt: true,
              participants: {
                select: {
                  teamId: true,
                  teamIdSnapshot: true,
                  totalDamageDealtToChampions: true,
                },
              },
            },
          },
        },
        orderBy: {
          match: {
            createdAt: "desc",
          },
        },
      });
      const participantRows = this.normalizeCustomParticipantRows(rows);

      result = {
        stats: this.toRankedStatsFromCustomAggregate(aggregatedRows),
        matchCount: participantRows.length,
        isPartial: false,
        recentGames: this.buildRecentGamesSnapshot(participantRows),
      };
    } else if (queueGroup === "all") {
      // 'all' = 내부 토너먼트 + 외부 ranked/normal/aram 합산.
      // 두 경로 모두 MatchParticipant 정형 테이블에서 직접 조회 (raw cache 풀스캔 제거).
      const linkedAccounts = await this.getLinkedAccounts(userId);
      const puuidSet = new Set(linkedAccounts.map((account) => account.puuid));

      const customRows = await this.prisma.matchParticipant.findMany({
        where: {
          userId,
          match: {
            isInternal: true,
            ...NO_TEST_BOT_MATCH_WHERE,
            createdAt: {
              gte: seasonStart,
            },
          },
        },
        select: {
          championId: true,
          championName: true,
          kills: true,
          deaths: true,
          assists: true,
          teamId: true,
          teamIdSnapshot: true,
          totalDamageDealtToChampions: true,
          win: true,
          match: {
            select: {
              createdAt: true,
              participants: {
                select: {
                  teamId: true,
                  teamIdSnapshot: true,
                  totalDamageDealtToChampions: true,
                },
              },
            },
          },
        },
        orderBy: {
          match: {
            createdAt: "desc",
          },
        },
      });

      // 외부 매치 — Match.queueId가 5개 큐 중 하나인 행. userId 인덱스로 즉시 조회됨.
      const rankedRows = puuidSet.size
        ? await this.prisma.matchParticipant.findMany({
            where: {
              userId,
              match: {
                isInternal: false,
                queueId: { in: [420, 440, 400, 430, 450] },
                completedAt: { gte: seasonStart },
              },
            },
            select: {
              championId: true,
              championName: true,
              kills: true,
              deaths: true,
              assists: true,
              riotTeamId: true,
              totalDamageDealtToChampions: true,
              win: true,
              match: {
                select: {
                  completedAt: true,
                  createdAt: true,
                  participants: {
                    select: {
                      riotTeamId: true,
                      totalDamageDealtToChampions: true,
                    },
                  },
                },
              },
            },
            orderBy: {
              match: {
                completedAt: "desc",
              },
            },
          })
        : [];

      const customParticipantRows =
        this.normalizeCustomParticipantRows(customRows);
      const rankedParticipantRows =
        this.normalizeRankedParticipantRows(rankedRows);
      const mergedRows = [...rankedParticipantRows, ...customParticipantRows];

      const knownPuuidRows = puuidSet.size
        ? await this.prisma.knownPuuid.findMany({
            where: {
              puuid: { in: Array.from(puuidSet) },
            },
            select: {
              rankedFetchedAt: true,
              normalFetchedAt: true,
              aramFetchedAt: true,
            },
          })
        : [];

      result = {
        stats: this.aggregateParticipantRows(mergedRows),
        matchCount: mergedRows.length,
        isPartial: knownPuuidRows.some(
          (row) =>
            row.rankedFetchedAt == null ||
            row.normalFetchedAt == null ||
            row.aramFetchedAt == null,
        ),
        recentGames: this.buildRecentGamesSnapshot(mergedRows),
      };
    } else {
      // ranked / normal / aram — 외부 인제스트 매치만 대상.
      const linkedAccounts = await this.getLinkedAccounts(userId);
      const puuidSet = new Set(linkedAccounts.map((account) => account.puuid));

      if (puuidSet.size === 0) {
        result = {
          stats: [],
          matchCount: 0,
          isPartial: false,
          recentGames: this.buildRecentGamesSnapshot([]),
        };
      } else {
        const queueIds = this.queueGroupToQueueIds[queueGroup];

        // 정형 테이블 직접 조회. (userId, match.queueId, completedAt) 모두 인덱스 적용.
        const rows = await this.prisma.matchParticipant.findMany({
          where: {
            userId,
            match: {
              isInternal: false,
              queueId: { in: queueIds },
              completedAt: { gte: seasonStart },
            },
          },
          select: {
            championId: true,
            championName: true,
            kills: true,
            deaths: true,
            assists: true,
            riotTeamId: true,
            totalDamageDealtToChampions: true,
            win: true,
            match: {
              select: {
                completedAt: true,
                createdAt: true,
                participants: {
                  select: {
                    riotTeamId: true,
                    totalDamageDealtToChampions: true,
                  },
                },
              },
            },
          },
          orderBy: {
            match: {
              completedAt: "desc",
            },
          },
        });

        const participantRows = this.normalizeRankedParticipantRows(rows);

        const knownPuuidRows = await this.prisma.knownPuuid.findMany({
          where: {
            puuid: { in: Array.from(puuidSet) },
          },
          select: {
            rankedFetchedAt: true,
            normalFetchedAt: true,
            aramFetchedAt: true,
          },
        });

        const fetchedField =
          queueGroup === "ranked"
            ? "rankedFetchedAt"
            : queueGroup === "normal"
              ? "normalFetchedAt"
              : "aramFetchedAt";

        result = {
          stats: this.aggregateParticipantRows(participantRows),
          matchCount: participantRows.length,
          isPartial: knownPuuidRows.some((row) => row[fetchedField] == null),
          recentGames: this.buildRecentGamesSnapshot(participantRows),
        };
      }
    }

    await this.persistChampionStatsCache(userId, queueGroup, season, result);

    return result;
  }

  async recomputeChampionStatsForUser(userId: string): Promise<void> {
    const queueGroups: QueueGroup[] = [
      "ranked",
      "normal",
      "aram",
      "custom",
      "all",
    ];
    for (const queueGroup of queueGroups) {
      await this.computeQueueGroupStats(userId, queueGroup);
    }

    await this.prisma.statsRecomputeQueue
      .delete({
        where: { userId },
      })
      .catch(() => undefined);
  }

  async getChampionStatsCacheByUserId(
    userId: string,
    queueGroup: QueueGroup = "ranked",
  ): Promise<ChampionStatsCacheResponse> {
    const cacheKey = this.getChampionStatsCacheKey(userId, queueGroup);
    const redisCached = await this.redis.get(cacheKey);
    if (redisCached) {
      return JSON.parse(redisCached);
    }

    const dbCached = await this.prisma.matchStatsCache.findUnique({
      where: {
        userId_queueGroup_season: {
          userId,
          queueGroup,
          season: this.getCurrentSeason(),
        },
      },
    });

    if (dbCached) {
      const response: ChampionStatsCacheResponse = {
        queueGroup: queueGroup,
        matchCount: dbCached.matchCount,
        isPartial: dbCached.isPartial,
        computedAt: dbCached.computedAt.toISOString(),
        stats: this.toRankedChampStatArray(dbCached.stats),
      };
      await this.redis.set(cacheKey, JSON.stringify(response), 3600);
      return response;
    }

    const computed = await this.computeQueueGroupStats(userId, queueGroup);
    return {
      queueGroup,
      matchCount: computed.matchCount,
      isPartial: computed.isPartial,
      computedAt: new Date().toISOString(),
      stats: computed.stats,
    };
  }

  async getChampionStatsCacheByRiotId(
    gameName: string,
    tagLine: string,
    queueGroup: QueueGroup = "ranked",
  ): Promise<ChampionStatsCacheResponse> {
    const found = await this.findUserByRiotAccount(gameName, tagLine);
    if (!found) {
      throw new NotFoundException("Summoner not found");
    }

    return this.getChampionStatsCacheByUserId(found.userId, queueGroup);
  }

  async enqueueStatsRefresh(
    userId: string,
    queueGroup: QueueGroup = "ranked",
  ): Promise<void> {
    const existingQueue = await this.prisma.statsRecomputeQueue.findUnique({
      where: { userId },
      select: {
        queuedAt: true,
      },
    });

    if (
      existingQueue?.queuedAt &&
      Date.now() - existingQueue.queuedAt.getTime() < 30 * 60 * 1000
    ) {
      throw new HttpException(
        "Stats refresh can only be requested once every 30 minutes",
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    await this.bumpKnownPuuidPriority(userId, queueGroup);
    await this.invalidateChampionStatsCaches(userId, queueGroup);

    await this.prisma.statsRecomputeQueue.upsert({
      where: { userId },
      create: {
        userId,
        reason: `manual-refresh:${queueGroup}`,
        queuedAt: new Date(),
      },
      update: {
        reason: `manual-refresh:${queueGroup}`,
        queuedAt: new Date(),
      },
    });
  }

  async getFetchStatus(userId: string) {
    const [user, knownPuuids, caches, queued] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          riotAccounts: {
            select: {
              puuid: true,
              gameName: true,
              tagLine: true,
              isPrimary: true,
            },
            orderBy: [{ isPrimary: "desc" }, { createdAt: "desc" }],
          },
        },
      }),
      this.prisma.user
        .findUnique({
          where: { id: userId },
          select: {
            riotAccounts: {
              select: { puuid: true },
            },
          },
        })
        .then(async (user) => {
          const puuids =
            user?.riotAccounts.map((account) => account.puuid) ?? [];
          if (puuids.length === 0) return [];
          return this.prisma.knownPuuid.findMany({
            where: { puuid: { in: puuids } },
          });
        }),
      this.prisma.matchStatsCache.findMany({
        where: {
          userId,
          season: this.getCurrentSeason(),
        },
        select: {
          queueGroup: true,
          matchCount: true,
          isPartial: true,
          computedAt: true,
        },
      }),
      this.prisma.statsRecomputeQueue.findUnique({
        where: { userId },
      }),
    ]);

    if (!user) throw new NotFoundException("User not found");

    const latestFetchedAt = {
      ranked: knownPuuids.reduce<Date | null>(
        (acc, row) =>
          !acc || (row.rankedFetchedAt && row.rankedFetchedAt > acc)
            ? row.rankedFetchedAt
            : acc,
        null,
      ),
      normal: knownPuuids.reduce<Date | null>(
        (acc, row) =>
          !acc || (row.normalFetchedAt && row.normalFetchedAt > acc)
            ? row.normalFetchedAt
            : acc,
        null,
      ),
      aram: knownPuuids.reduce<Date | null>(
        (acc, row) =>
          !acc || (row.aramFetchedAt && row.aramFetchedAt > acc)
            ? row.aramFetchedAt
            : acc,
        null,
      ),
      custom: knownPuuids.reduce<Date | null>(
        (acc, row) =>
          !acc || (row.customFetchedAt && row.customFetchedAt > acc)
            ? row.customFetchedAt
            : acc,
        null,
      ),
    };

    return {
      userId,
      queuedAt: queued?.queuedAt?.toISOString() ?? null,
      accounts: user.riotAccounts,
      queueGroups: ["ranked", "normal", "aram", "custom", "all"].map(
        (queueGroup) => {
          const cache = caches.find((entry) => entry.queueGroup === queueGroup);
          return {
            queueGroup,
            fetchedAt:
              queueGroup === "all"
                ? null
                : (latestFetchedAt[
                    queueGroup as Exclude<QueueGroup, "all">
                  ]?.toISOString() ?? null),
            matchCount: cache?.matchCount ?? 0,
            isPartial: cache?.isPartial ?? false,
            computedAt: cache?.computedAt.toISOString() ?? null,
          };
        },
      ),
    };
  }

  /**
   * 유저와 프라이버시 설정을 한 번에 조회 — checkPrivacy + user.findUnique 통합
   * 기존: checkPrivacy(DB) + user.findUnique(DB) = 2회
   * 개선: user include settings = 1회
   */
  private async getUserWithSettings(userId: string) {
    return this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        settings: {
          select: {
            showChampionStats: true,
            showRiotAccounts: true,
          },
        },
      },
    });
  }

  private isPrivacyAllowed(
    settings: {
      showChampionStats?: boolean;
      showRiotAccounts?: boolean;
    } | null,
    requesterId: string,
    userId: string,
    setting: "showChampionStats" | "showRiotAccounts",
  ): boolean {
    if (requesterId === userId) return true;
    return !settings || settings[setting] !== false;
  }

  /**
   * Get auction statistics for a user (captain count, sold prices, titles)
   */
  async getUserAuctionStats(
    userId: string,
    _requesterId?: string,
  ): Promise<AuctionStats> {
    const user = await this.getUserWithSettings(userId);
    if (!user) throw new NotFoundException("User not found");

    // 팀장 횟수
    const captainCount = await this.prisma.team.count({
      where: { captainId: userId },
    });

    // 경매 낙찰 기록 (soldPrice != null → 경매 대상으로 올라온 적 있음)
    const soldRecords = await this.prisma.teamMember.findMany({
      where: { userId, soldPrice: { not: null } },
      select: { soldPrice: true },
    });

    const totalAuctions = soldRecords.length;
    const soldPrices = soldRecords
      .map((r: (typeof soldRecords)[number]) => r.soldPrice!)
      .filter((p: number) => p > 0);
    const totalSold = soldPrices.length;
    const yuchalCount = totalAuctions - totalSold;
    const avgSoldPrice =
      totalSold > 0
        ? Math.round(
            soldPrices.reduce((s: number, p: number) => s + p, 0) / totalSold,
          )
        : 0;
    const maxSoldPrice = totalSold > 0 ? Math.max(...soldPrices) : 0;

    // 칭호 계산
    const titles: AuctionTitle[] = [];

    // 팀장 칭호
    if (captainCount >= 20) {
      titles.push({
        key: "born_leader",
        label: "타고난 리더",
        description: "20회 이상 팀장을 맡은 진정한 리더",
      });
    } else if (captainCount >= 10) {
      titles.push({
        key: "captain_master",
        label: "팀장 장인",
        description: "10회 이상 팀장을 역임한 베테랑",
      });
    } else if (captainCount >= 5) {
      titles.push({
        key: "regular_captain",
        label: "단골 팀장",
        description: "5회 이상 팀장을 맡은 경험자",
      });
    }

    // 평균 낙찰가 칭호
    if (avgSoldPrice >= 600) {
      titles.push({
        key: "superstar",
        label: "슈퍼스타",
        description: "평균 낙찰가 600 이상의 최고 몸값",
      });
    } else if (avgSoldPrice >= 400) {
      titles.push({
        key: "blue_chip",
        label: "블루칩",
        description: "평균 낙찰가 400 이상의 고가 선수",
      });
    } else if (avgSoldPrice >= 200) {
      titles.push({
        key: "high_value",
        label: "고가 용병",
        description: "평균 낙찰가 200 이상의 인기 선수",
      });
    }

    // 최고 낙찰가 칭호
    if (maxSoldPrice >= 800) {
      titles.push({
        key: "ace",
        label: "팀의 에이스",
        description: "최고 800 이상에 낙찰된 전설",
      });
    }

    // 경험 칭호
    if (totalAuctions >= 20) {
      titles.push({
        key: "veteran",
        label: "베테랑",
        description: "20회 이상 경매에 오른 고참 선수",
      });
    }

    return {
      captainCount,
      totalAuctions,
      totalSold,
      yuchalCount,
      avgSoldPrice,
      maxSoldPrice,
      titles,
    };
  }

  /**
   * Get champion statistics for a user
   */
  async getUserChampionStats(
    userId: string,
    requesterId?: string,
  ): Promise<ChampionStats[]> {
    const user = await this.getUserWithSettings(userId);
    if (!user) throw new NotFoundException("User not found");
    if (
      requesterId &&
      !this.isPrivacyAllowed(
        user.settings,
        requesterId,
        userId,
        "showChampionStats",
      )
    )
      return [];

    // Nexus 내전 통계만 집계한다. 외부 Riot 인제스트 매치는 같은 테이블에
    // userId가 매핑될 수 있으므로 반드시 roomId로 분리해야 한다.
    const participants = await this.prisma.matchParticipant.findMany({
      where: {
        userId,
        match: {
          isInternal: true,
          // 봇을 채워 시험한 판은 전적에서 뺀다(test-bot.util 참고)
          ...NO_TEST_BOT_MATCH_WHERE,
        },
      },
      select: {
        championId: true,
        championName: true,
        kills: true,
        deaths: true,
        assists: true,
        totalMinionsKilled: true,
        neutralMinionsKilled: true,
        goldEarned: true,
        totalDamageDealtToChampions: true,
        win: true,
        match: { select: { gameDuration: true } },
      },
    });

    // Aggregate stats by champion
    const statsMap = new Map<number, ChampionStats>();

    participants.forEach((p: (typeof participants)[number]) => {
      const existing = statsMap.get(p.championId);
      // 경기 시간(초)이 있는 판만 분당 CS 에 넣는다
      const seconds = p.match?.gameDuration ?? 0;
      const timedCs =
        seconds > 0 ? p.totalMinionsKilled + p.neutralMinionsKilled : 0;
      if (existing) {
        existing.timedCs += timedCs;
        existing.timedSeconds += seconds > 0 ? seconds : 0;
        existing.games++;
        if (p.win) existing.wins++;
        else existing.losses++;
        existing.kills += p.kills;
        existing.deaths += p.deaths;
        existing.assists += p.assists;
        existing.totalMinionsKilled += p.totalMinionsKilled;
        existing.neutralMinionsKilled += p.neutralMinionsKilled;
        existing.goldEarned += p.goldEarned;
        existing.totalDamageDealtToChampions += p.totalDamageDealtToChampions;
      } else {
        statsMap.set(p.championId, {
          championId: p.championId,
          championName: p.championName,
          // 영문 챔피언명을 한글로 변환하여 추가 (기존 영문 필드는 유지)
          championNameKorean: getChampionKoreanName(p.championName),
          games: 1,
          wins: p.win ? 1 : 0,
          losses: p.win ? 0 : 1,
          kills: p.kills,
          deaths: p.deaths,
          assists: p.assists,
          totalMinionsKilled: p.totalMinionsKilled,
          neutralMinionsKilled: p.neutralMinionsKilled,
          goldEarned: p.goldEarned,
          totalDamageDealtToChampions: p.totalDamageDealtToChampions,
          timedCs,
          timedSeconds: seconds > 0 ? seconds : 0,
        });
      }
    });

    // Convert to array and sort by games played
    return Array.from(statsMap.values()).sort((a, b) => b.games - a.games);
  }

  /**
   * Get position statistics for a user
   */
  async getUserPositionStats(
    userId: string,
    _requesterId?: string,
  ): Promise<PositionStats[]> {
    const user = await this.getUserWithSettings(userId);
    if (!user) throw new NotFoundException("User not found");

    // Nexus 내전 통계만 집계한다. 외부 Riot 인제스트 매치는 같은 테이블에
    // userId가 매핑될 수 있으므로 반드시 roomId로 분리해야 한다.
    const participants = await this.prisma.matchParticipant.findMany({
      where: {
        userId,
        match: {
          isInternal: true,
          // 봇을 채워 시험한 판은 전적에서 뺀다(test-bot.util 참고)
          ...NO_TEST_BOT_MATCH_WHERE,
        },
      },
      select: {
        position: true,
        kills: true,
        deaths: true,
        assists: true,
        win: true,
      },
    });

    // Aggregate stats by position
    const statsMap = new Map<string, PositionStats>();

    participants.forEach((p: (typeof participants)[number]) => {
      const position = p.position || "UNKNOWN";
      const existing = statsMap.get(position);
      if (existing) {
        existing.games++;
        if (p.win) existing.wins++;
        else existing.losses++;
        existing.kills += p.kills;
        existing.deaths += p.deaths;
        existing.assists += p.assists;
      } else {
        statsMap.set(position, {
          position,
          games: 1,
          wins: p.win ? 1 : 0,
          losses: p.win ? 0 : 1,
          kills: p.kills,
          deaths: p.deaths,
          assists: p.assists,
        });
      }
    });

    // Convert to array and sort by games played
    return Array.from(statsMap.values()).sort((a, b) => b.games - a.games);
  }

  /**
   * Find user by Riot account (gameName + tagLine)
   */
  async findUserByRiotAccount(
    gameName: string,
    tagLine: string,
  ): Promise<{ userId: string; riotAccount: any } | null> {
    const riotAccount = await this.prisma.riotAccount.findFirst({
      where: {
        gameName: {
          equals: gameName,
          mode: "insensitive",
        },
        tagLine: {
          equals: tagLine,
          mode: "insensitive",
        },
      },
      include: {
        user: {
          select: {
            id: true,
            username: true,
            avatar: true,
          },
        },
      },
    });

    if (!riotAccount) {
      return null;
    }

    return {
      userId: riotAccount.userId,
      riotAccount: {
        id: riotAccount.id,
        gameName: riotAccount.gameName,
        tagLine: riotAccount.tagLine,
        puuid: riotAccount.puuid,
        tier: riotAccount.tier,
        rank: riotAccount.rank,
        lp: riotAccount.lp, // Changed from leaguePoints
        isPrimary: riotAccount.isPrimary,
        user: riotAccount.user,
      },
    };
  }

  /**
   * Get user's Riot accounts
   */
  async getUserRiotAccounts(userId: string, requesterId?: string) {
    // settings 포함 조회 후 프라이버시 체크 (기존 checkPrivacy + user.findUnique 2회 → 1회)
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        settings: { select: { showRiotAccounts: true } },
        riotAccounts: {
          select: {
            id: true,
            gameName: true,
            tagLine: true,
            tier: true,
            rank: true,
            lp: true,
            isPrimary: true,
            mainRole: true,
          },
          orderBy: [{ isPrimary: "desc" }, { createdAt: "desc" }],
        },
      },
    });

    if (!user) throw new NotFoundException("User not found");
    if (
      requesterId &&
      !this.isPrivacyAllowed(
        user.settings,
        requesterId,
        userId,
        "showRiotAccounts",
      )
    )
      return [];

    return user.riotAccounts;
  }

  /**
   * Search users by username
   */
  async searchUsers(query: string, limit: number = 10) {
    if (!query || query.trim().length < 2) {
      return [];
    }

    const users = await this.prisma.user.findMany({
      where: {
        username: {
          contains: query.trim(),
          mode: "insensitive",
        },
      },
      select: {
        id: true,
        username: true,
        avatar: true,
        createdAt: true,
        riotAccounts: {
          where: { isPrimary: true },
          select: {
            gameName: true,
            tagLine: true,
            tier: true,
            rank: true,
          },
          take: 1,
        },
      },
      take: limit,
      orderBy: {
        username: "asc",
      },
    });

    return users.map((user: (typeof users)[number]) => ({
      id: user.id,
      username: user.username,
      avatar: user.avatar,
      createdAt: user.createdAt,
      primaryRiotAccount: user.riotAccounts[0] || null,
    }));
  }

  /**
   * 넥서스에 등록된 롤 계정 자동 완성(앱 전적 검색창, 2026-12-10).
   * 「이름」 또는 「이름#태」 — 이름은 일부 일치, 태그는 앞부분 일치. Riot API 는 부르지 않는다
   * (앱 전체가 100req/2분을 나눠 쓴다). 결과는 소환사 전적 주소에 필요한 것(이름·태그)과 티어만.
   *
   * 개인정보: 롤 계정을 숨긴 사람(showRiotAccounts=false)과 정지된 사람의 계정은 나오지 않는다.
   */
  async searchRiotAccounts(query: string, limit = 8) {
    const [rawName = "", rawTag = ""] = query.split("#");
    const name = rawName.trim();
    const tag = rawTag.trim();
    if (name.length < 2) return [];

    const accounts = await this.prisma.riotAccount.findMany({
      where: {
        gameName: { contains: name, mode: "insensitive" },
        ...(tag ? { tagLine: { startsWith: tag, mode: "insensitive" } } : {}),
        // 설정 행이 없으면 기본값(공개)
        user: {
          isBanned: false,
          NOT: { settings: { is: { showRiotAccounts: false } } },
        },
      },
      select: { gameName: true, tagLine: true, tier: true, rank: true },
      // 앞부분 일치를 위로 올리려고 넉넉히 받아 여기서 줄 세운다
      take: 30,
    });

    // 이름이 검색어로 시작하는 계정 먼저, 같으면 짧은 이름(더 가까운 일치) 먼저
    const lower = name.toLowerCase();
    const starts = (a: { gameName: string }) =>
      a.gameName.toLowerCase().startsWith(lower) ? 0 : 1;
    return accounts
      .sort(
        (a, b) =>
          starts(a) - starts(b) || a.gameName.length - b.gameName.length,
      )
      .slice(0, limit);
  }

  /**
   * Get match timeline (item purchases, gold/CS/XP per minute)
   */
  async getMatchTimeline(matchId: string) {
    // 로그인 없이 열린 경로다. 우리 DB 가 아는 판(내전에 연결된 판, 전적으로 받아 둔 판)만
    // Riot 에 묻는다. 예전에는 형식만 맞으면 아무 매치 ID 나 Riot 호출로 이어져, 익명
    // 요청이 ID 를 바꿔 가며 전경 예산을 쓸 수 있었다(2026-12 전수 점검 H16).
    if (!(await this.isKnownRiotMatch(matchId))) {
      return null;
    }
    const timeline = await this.riotMatchService.getMatchTimeline(matchId);
    await this.persistMatchTimelineSummary(matchId, timeline);
    return timeline;
  }

  /** 이 매치 ID 가 우리 DB 에 있는 판인가 — 내전에 연결됐거나 전적 캐시에 받아 둔 판 */
  private async isKnownRiotMatch(matchId: string): Promise<boolean> {
    // 형식이 틀린 값은 DB 도 조회하지 않는다
    if (!/^[A-Z0-9]{2,10}_\d+$/.test(matchId)) return false;
    // 기본 키로 찾는 전적 캐시를 먼저 본다 — 대부분 여기서 끝난다
    const cached = await this.prisma.riotMatchCache.findUnique({
      where: { matchId },
      select: { matchId: true },
    });
    if (cached) return true;
    const linked = await this.prisma.match.findFirst({
      where: { riotMatchId: matchId },
      select: { id: true },
    });
    return Boolean(linked);
  }

  private extractTimelineParticipantSummaries(timeline: any): Map<
    string,
    {
      itemPurchaseOrder: Array<{
        itemId: number;
        minute: number;
        timestamp: number;
      }>;
      skillOrder: Array<{
        skillSlot: number;
        levelUpType?: string;
        minute: number;
        timestamp: number;
      }>;
    }
  > {
    const participantPuuids: unknown = timeline?.metadata?.participants;
    if (!Array.isArray(participantPuuids)) return new Map();

    const byParticipantId = new Map<
      number,
      {
        puuid: string;
        itemPurchaseOrder: Array<{
          itemId: number;
          minute: number;
          timestamp: number;
        }>;
        skillOrder: Array<{
          skillSlot: number;
          levelUpType?: string;
          minute: number;
          timestamp: number;
        }>;
      }
    >();

    participantPuuids.forEach((puuid, index) => {
      if (typeof puuid === "string" && puuid.length > 0) {
        byParticipantId.set(index + 1, {
          puuid,
          itemPurchaseOrder: [],
          skillOrder: [],
        });
      }
    });

    const frames: unknown = timeline?.info?.frames;
    if (!Array.isArray(frames)) return new Map();

    for (const frame of frames) {
      const events: unknown = frame?.events;
      if (!Array.isArray(events)) continue;

      for (const event of events) {
        const participantId = Number(event?.participantId);
        const summary = byParticipantId.get(participantId);
        if (!summary) continue;

        const timestamp = Number(event?.timestamp ?? 0);
        const minute = Math.max(0, Math.floor(timestamp / 60000));

        if (event?.type === "ITEM_PURCHASED") {
          const itemId = Number(event?.itemId);
          if (Number.isInteger(itemId) && itemId > 0) {
            summary.itemPurchaseOrder.push({ itemId, minute, timestamp });
          }
        }

        if (event?.type === "SKILL_LEVEL_UP") {
          const skillSlot = Number(event?.skillSlot);
          if (Number.isInteger(skillSlot) && skillSlot > 0) {
            summary.skillOrder.push({
              skillSlot,
              levelUpType:
                typeof event?.levelUpType === "string"
                  ? event.levelUpType
                  : undefined,
              minute,
              timestamp,
            });
          }
        }
      }
    }

    return new Map(
      Array.from(byParticipantId.values()).map((summary) => [
        summary.puuid,
        {
          itemPurchaseOrder: summary.itemPurchaseOrder,
          skillOrder: summary.skillOrder,
        },
      ]),
    );
  }

  private async persistMatchTimelineSummary(
    requestedMatchId: string,
    timeline: any,
  ): Promise<void> {
    if (!timeline) return;

    const riotMatchId =
      typeof timeline?.metadata?.matchId === "string"
        ? timeline.metadata.matchId
        : requestedMatchId;
    const summaries = this.extractTimelineParticipantSummaries(timeline);
    if (summaries.size === 0) return;

    const match = await this.prisma.match.findFirst({
      where: { riotMatchId },
      select: {
        id: true,
        participants: {
          select: {
            id: true,
            puuid: true,
          },
        },
      },
    });

    if (!match) return;

    const extractedAt = new Date();
    const updates = match.participants
      .map((participant) => {
        if (!participant.puuid) return null;
        const summary = summaries.get(participant.puuid);
        if (!summary) return null;

        return this.prisma.matchParticipant.update({
          where: { id: participant.id },
          data: {
            itemPurchaseOrder:
              summary.itemPurchaseOrder as unknown as Prisma.JsonArray,
            skillOrder: summary.skillOrder as unknown as Prisma.JsonArray,
            timelineExtractedAt: extractedAt,
          },
        });
      })
      .filter(
        (update): update is NonNullable<typeof update> => update !== null,
      );

    if (updates.length === 0) return;

    try {
      await this.prisma.$transaction(updates);
    } catch (error) {
      this.logger.warn(
        `Failed to persist timeline summary for ${riotMatchId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  /**
   * 랭크 게임 챔피언별 시즌 전체 통계
   * - Redis 캐시 (10분) → 즉시 반환
   * - 솔로(420) + 자유(440) 랭크 매치 ID를 100개씩 전부 페이징
   * - 각 매치는 DB 캐시 우선 조회 → 없으면 Riot API 호출 후 DB에 저장
   * - 매치 상세는 5개씩 배치 순차 처리 (rate limit 보호)
   */
  async getRankedChampionStats(gameName: string, tagLine: string) {
    const response = await this.getChampionStatsCacheByRiotId(
      gameName,
      tagLine,
      "ranked",
    );
    return response.stats;
  }

  private computeChampionStatsFromMatches(
    matches: MatchDto[],
    puuid: string,
  ): Array<{
    championId: number;
    championName: string;
    games: number;
    wins: number;
    losses: number;
    kills: number;
    deaths: number;
    assists: number;
  }> {
    const map = new Map<
      number,
      {
        championId: number;
        championName: string;
        games: number;
        wins: number;
        losses: number;
        kills: number;
        deaths: number;
        assists: number;
      }
    >();

    for (const match of matches) {
      const p = match.info.participants.find((x) => x.puuid === puuid);
      if (!p) continue;

      const existing = map.get(p.championId);
      if (existing) {
        existing.games++;
        if (p.win) existing.wins++;
        else existing.losses++;
        existing.kills += p.kills;
        existing.deaths += p.deaths;
        existing.assists += p.assists;
      } else {
        map.set(p.championId, {
          championId: p.championId,
          championName: p.championName,
          games: 1,
          wins: p.win ? 1 : 0,
          losses: p.win ? 0 : 1,
          kills: p.kills,
          deaths: p.deaths,
          assists: p.assists,
        });
      }
    }

    return Array.from(map.values()).sort((a, b) => b.games - a.games);
  }

  // ========================================
  // 챔피언 시즌 통계 — 증분 누적 (match-v5 스캔)
  // ========================================

  /**
   * 한 사이클에 훑는 매치 수 (Riot 매치 ID 조회의 요청당 최대치).
   *
   * 예전에는 이 값이 곧 "puuid당 최대 스캔 깊이"라, 100판을 넘게 한 사람은
   * 최근 100판만 남고 나머지 시즌 전체가 통째로 빠졌다. 지금은 배치 크기이고,
   * scannedCount 를 커서 삼아 시즌 끝에 닿을 때까지 이어받는다.
   * (실측: 계정당 평균 279판, 최대 1851판)
   */
  private readonly SEASON_SCAN_BATCH = 100;
  private readonly SEASON_RESCAN_THROTTLE_MS = 30 * 60 * 1000; // 재스캔 최소 간격
  /**
   * 이보다 오래 "scanning" 이면 워커가 죽은 것으로 보고 큐에 되돌린다.
   *
   * 한 건이 실제로 얼마나 걸리는지로 잡아야 한다. 백그라운드 매치 요청은
   * 8초 간격(RIOT_MATCH_BACKGROUND_REQUEST_DELAY_MS)이라 매치 100건이면
   * 캐시가 비어 있을 때 13분 넘게 걸린다. 15분으로 두면 처음 수집하는 계정이
   * 완주 직전에 회수돼 처음부터 다시 시작하고, 그게 무한히 반복된다.
   * (실측: scannedCount 가 0 인 채로 2분마다 새 작업만 쌓였다)
   */
  private readonly SCAN_STALL_TIMEOUT_MS = 30 * 60 * 1000;

  // 누적된 챔피언 시즌 통계를 반환하고, 오래됐으면 background 스캔을 큐에 넣는다.
  // 현재 ranked 그룹만 지원(type="ranked" = 솔로+자유).
  async getChampionSeasonStats(
    gameName: string,
    tagLine: string,
    queueGroup: "ranked" = "ranked",
    options?: { priority?: number },
  ) {
    // 수집 중에는 화면이 5초마다 다시 읽는다 — PUUID 만 필요하므로 기억해 둔 값을 쓴다
    const puuid = await this.riotService.resolvePuuid(gameName, tagLine);
    const season = this.getCurrentSeason();

    const [rows, state] = await Promise.all([
      this.prisma.championSeasonStat.findMany({
        where: { puuid, season, queueGroup },
        orderBy: { games: "desc" },
      }),
      this.prisma.championScanState.findUnique({
        where: {
          puuid_season_queueGroup: { puuid, season, queueGroup },
        },
      }),
    ]);

    const now = Date.now();
    const isIdleStatus =
      !state ||
      state.status === "idle" ||
      state.status === "done" ||
      state.status === "error";
    const throttleElapsed =
      !state?.lastScanAt ||
      now - state.lastScanAt.getTime() > this.SEASON_RESCAN_THROTTLE_MS;
    let shouldEnqueue = isIdleStatus && throttleElapsed;
    let priority = options?.priority ?? VIEWER_SCAN_PRIORITY;

    if (shouldEnqueue && options?.priority === undefined) {
      // 이 경로는 로그인 없이 열려 있고, 스캔 한 건은 시즌 전체(Riot 수백 콜)다.
      // 예전에는 아무 소환사나 우선순위 0 으로 한도 없이 큐에 들어갔다
      // (2026-12 전수 점검 M-S4).
      const registered = await this.prisma.riotAccount.findFirst({
        where: { puuid },
        select: { id: true },
      });
      if (registered) {
        // 넥서스에 등록된 계정은 지나가다 검색된 소환사보다 먼저 처리한다
        priority = REGISTERED_SCAN_PRIORITY;
      } else {
        // 등록되지 않은 소환사의 대기 건수에는 상한을 둔다. 넘으면 이번 요청은
        // 큐에 넣지 않고 저장된 통계만 돌려준다 — 대기가 줄면 다음 조회 때 들어간다.
        const pending = await this.prisma.championScanState.count({
          where: { status: "queued", priority: VIEWER_SCAN_PRIORITY },
        });
        if (pending >= MAX_PENDING_VIEWER_SCANS) shouldEnqueue = false;
      }
    }

    if (shouldEnqueue) {
      await this.enqueueChampionScan(
        puuid,
        season,
        queueGroup,
        priority,
        // 다 훑은 계정만 처음부터 다시. 중단된 스캔은 이어받는다.
        !state || state.status === "done",
      );
    }

    const stats = rows.map((r) => ({
      championId: r.championId,
      championName: r.championName,
      championNameKorean: getChampionKoreanName(r.championName),
      games: r.games,
      wins: r.wins,
      losses: r.games - r.wins,
      kills: r.kills,
      deaths: r.deaths,
      assists: r.assists,
    }));

    return {
      queueGroup,
      season,
      stats,
      // 큐에 넣었으면 즉시 queued로 보고(프론트 "수집 중" 표시)
      // 상한에 걸려 넣지 못했고 기록도 없으면 idle — "queued" 라고 답하면 화면이
      // 들어가지도 않은 스캔을 5초마다 기다린다.
      status: shouldEnqueue
        ? "queued"
        : (state?.status ??
          (isIdleStatus && throttleElapsed ? "idle" : "queued")),
      scannedCount: state?.scannedCount ?? 0,
      lastScanAt: state?.lastScanAt ?? null,
    };
  }

  /**
   * 여러 puuid 를 한 번에 스캔 큐에 넣는다 (방 입장 등에서 미리 채워두는 용도).
   *
   * 이미 진행 중이거나 최근에 스캔한 건은 건드리지 않는다 — 방을 드나들 때마다
   * 같은 사람을 다시 큐에 넣으면 배경 예산을 그 사람에게만 쓰게 된다.
   *
   * @returns 실제로 큐에 넣은 수
   */
  async enqueueChampionScanForPuuids(
    puuids: string[],
    priority = 0,
  ): Promise<number> {
    const unique = [...new Set(puuids.filter(isQueryablePuuid))];
    if (unique.length === 0) return 0;

    const season = this.getCurrentSeason();
    const queueGroup = "ranked";
    const existing = await this.prisma.championScanState.findMany({
      where: { puuid: { in: unique }, season, queueGroup },
      select: { puuid: true, status: true, lastScanAt: true },
    });
    const stateByPuuid = new Map(existing.map((row) => [row.puuid, row]));

    const now = Date.now();
    let enqueued = 0;
    for (const puuid of unique) {
      const state = stateByPuuid.get(puuid);
      if (state) {
        const busy = state.status === "queued" || state.status === "scanning";
        const recentlyScanned =
          !!state.lastScanAt &&
          now - state.lastScanAt.getTime() <= this.SEASON_RESCAN_THROTTLE_MS;
        if (busy || recentlyScanned) continue;
      }

      try {
        await this.enqueueChampionScan(
          puuid,
          season,
          queueGroup,
          priority,
          !state || state.status === "done",
        );
        enqueued++;
      } catch (error) {
        this.logger.warn(`스캔 큐잉 실패 (${puuid}): ${error}`);
      }
    }
    return enqueued;
  }

  /**
   * 아직 한 번도 스캔된 적 없는 우리 유저 계정을 배경 백필 큐에 넣는다.
   *
   * 매치 수집은 지금까지 "누군가 그 사람의 전적 화면을 열었을 때"만 일어나서,
   * 라이엇 연동 계정 대부분이 라인별 전적 없이 남아 있었다. 서버가 한가할 때만
   * 조금씩 채운다.
   *
   * @returns 실제로 큐에 넣은 수
   */
  async enqueueChampionScanBackfill(limit = 4): Promise<number> {
    const season = this.getCurrentSeason();
    const queueGroup = "ranked";

    // 큐가 이미 밀려 있으면 더 쌓지 않는다 — 워커는 틱당 몇 건만 소화한다.
    const pending = await this.prisma.championScanState.count({
      where: { season, queueGroup, status: { in: ["queued", "scanning"] } },
    });
    if (pending >= limit) return 0;

    const rows = await this.prisma.$queryRaw<{ puuid: string }[]>`
      SELECT r.puuid
      FROM riot_accounts r
      WHERE r.puuid IS NOT NULL
        AND LENGTH(r.puuid) = ${RIOT_PUUID_LENGTH}
        AND NOT EXISTS (
          SELECT 1 FROM champion_scan_states c
          WHERE c.puuid = r.puuid
            AND c.season = ${season}
            AND c."queueGroup" = ${queueGroup}
            -- 실패로 끝난 계정은 한동안 쉬었다가 다시 시도한다. 이 조건이
            -- 없으면 한 번 실패한 계정은 상태 행이 남아 영영 백필에서 빠진다.
            AND (
              c.status <> 'error'
              OR c."lastScanAt" IS NULL
              OR c."lastScanAt" > NOW() - INTERVAL '6 hours'
            )
        )
      ORDER BY r."isPrimary" DESC, r."createdAt" ASC
      LIMIT ${limit - pending}
    `;
    if (rows.length === 0) return 0;

    // 사람이 기다리는 요청(priority >= 0)보다 항상 뒤로 밀리게 둔다.
    return this.enqueueChampionScanForPuuids(
      rows.map((row) => row.puuid),
      SCAN_BACKFILL_PRIORITY,
    );
  }

  /**
   * @param resetCursor 처음부터 다시 훑을지. 이어받는 중인 계정(queued/error 이고
   *   scannedCount > 0)에 이걸 켜면 앞서 받은 배치를 버리고 되돌아간다. 새 스캔
   *   (상태가 없거나 done)일 때만 켜야 한다.
   */
  private async enqueueChampionScan(
    puuid: string,
    season: string,
    queueGroup: string,
    priority: number,
    resetCursor: boolean,
  ): Promise<void> {
    await this.prisma.championScanState.upsert({
      where: { puuid_season_queueGroup: { puuid, season, queueGroup } },
      create: {
        puuid,
        season,
        queueGroup,
        status: "queued",
        priority,
        requestedAt: new Date(),
      },
      update: {
        status: "queued",
        // 더 높은 우선순위 요청이 오면 승격
        priority: { set: priority },
        requestedAt: new Date(),
        // 이어받는 중이면 커서를 유지한다. 여기서 0으로 밀면 큰 계정은
        // 누가 전적을 열어볼 때마다 처음으로 돌아가 끝내 완주하지 못한다.
        ...(resetCursor ? { scannedCount: 0 } : {}),
      },
    });
  }

  /**
   * 워커가 스캔 도중 죽으면 그 항목은 status="scanning" 으로 남는다.
   * 큐 처리는 "queued" 만 집고, 재큐잉 조건(idle/done/error)에도 "scanning" 은
   * 없어서 한번 이렇게 되면 영원히 복구되지 않는다. 실제로 운영에서 4건이
   * 이 상태로 묶여 있었다. 오래 묵은 항목을 큐로 되돌린다.
   */
  async requeueStalledChampionScans(): Promise<number> {
    const stalledBefore = new Date(Date.now() - this.SCAN_STALL_TIMEOUT_MS);
    const { count } = await this.prisma.championScanState.updateMany({
      where: {
        status: "scanning",
        // requestedAt 은 큐에 넣을 때 항상 갱신되므로 이 값이 오래됐다는 건
        // 집어간 뒤로 끝내지 못했다는 뜻이다.
        requestedAt: { lt: stalledBefore },
      },
      data: { status: "queued" },
    });

    if (count > 0) {
      this.logger.warn(
        `중단된 챔피언 시즌 스캔 ${count}건을 큐로 되돌렸습니다.`,
      );
    }
    return count;
  }

  // background 워커가 호출: 큐에 쌓인 스캔을 우선순위/요청순으로 처리.
  async processChampionScanQueue(
    limit = 2,
    minPriority?: number,
  ): Promise<number> {
    // 죽은 작업을 먼저 회수해야 큐가 막히지 않는다.
    await this.requeueStalledChampionScans();

    // 한 건이 매치 100개라 Riot 예산(95/2분) 안에 못 끝난다. 진행 중인 게
    // 남아 있는데 새로 집으면 서로 예산을 뺏어 전부 느려지고, 사람이 기다리는
    // 전적 검색까지 밀린다.
    const running = await this.prisma.championScanState.count({
      where: { status: "scanning" },
    });
    if (running >= MAX_CONCURRENT_SCANS) return 0;

    const queued = await this.prisma.championScanState.findMany({
      where: {
        status: "queued",
        // 서버가 붐빌 때는 배경 백필(낮은 우선순위)을 건너뛰고 사람이
        // 기다리는 요청만 처리한다. Riot 예산이 하나뿐이라 둘이 경쟁한다.
        ...(minPriority !== undefined
          ? { priority: { gte: minPriority } }
          : {}),
      },
      orderBy: [{ priority: "desc" }, { requestedAt: "asc" }],
      take: Math.max(0, Math.min(limit, MAX_CONCURRENT_SCANS - running)),
    });

    let processed = 0;
    for (const job of queued) {
      try {
        await this.prisma.championScanState.update({
          where: { id: job.id },
          // 큐에서 오래 기다린 정상 작업을 stalled 작업으로 오인하지 않도록
          // 실제 스캔 시작 시각을 다시 기록한다.
          data: { status: "scanning", requestedAt: new Date() },
        });
        await this.scanChampionSeasonForPuuid(
          job.puuid,
          job.season,
          job.queueGroup,
          job.scannedCount,
        );
        processed++;
      } catch (error) {
        this.logger.warn(
          `챔피언 시즌 스캔 실패 (${job.puuid}/${job.queueGroup}): ${error}`,
        );
        await this.prisma.championScanState
          .update({
            where: { id: job.id },
            data: { status: "error", lastScanAt: new Date() },
          })
          .catch(() => undefined);
      }
    }
    return processed;
  }

  /**
   * 이 puuid 가 뛴 판 가운데 이미 정규화해 저장된 것(match_participants)을 Riot 매치 ID 로 찾는다.
   * 같은 Riot 판을 가리키는 줄이 둘이어도(내전 줄 + 외부 줄) 한 번만 담는다.
   */
  private async loadStoredSeasonRows(
    puuid: string,
    matchIds: string[],
  ): Promise<
    Map<
      string,
      {
        queueId: number | null;
        championId: number;
        championName: string;
        win: boolean;
        kills: number;
        deaths: number;
        assists: number;
      }
    >
  > {
    const byMatch = new Map<
      string,
      {
        queueId: number | null;
        championId: number;
        championName: string;
        win: boolean;
        kills: number;
        deaths: number;
        assists: number;
      }
    >();
    if (matchIds.length === 0) return byMatch;

    const rows = await this.prisma.matchParticipant.findMany({
      where: { puuid, match: { riotMatchId: { in: matchIds } } },
      select: {
        championId: true,
        championName: true,
        win: true,
        kills: true,
        deaths: true,
        assists: true,
        match: { select: { riotMatchId: true, queueId: true } },
      },
    });
    for (const row of rows ?? []) {
      const id = row.match?.riotMatchId;
      if (!id || byMatch.has(id)) continue;
      byMatch.set(id, {
        queueId: row.match.queueId ?? null,
        championId: row.championId,
        championName: row.championName,
        win: row.win,
        kills: row.kills,
        deaths: row.deaths,
        assists: row.assists,
      });
    }
    return byMatch;
  }

  /**
   * 한 puuid의 ranked 시즌 매치를 한 배치(100건)만 훑어 챔피언 통계에 누적한다.
   *
   * 시즌 전체를 한 번에 받으면 1851판짜리 계정이 1.5시간 동안 큐를 잡고,
   * 그사이 컨테이너가 교체되면 처음부터 다시 받게 된다. 그래서 배치로 끊고
   * scannedCount 를 커서로 남겨 다음 사이클에 이어받는다.
   *
   * @param startOffset 이어받을 지점 (지금까지 훑은 매치 수)
   * @returns fetched 이번에 훑은 수, reachedEnd 시즌 끝에 닿았는지
   */
  private async scanChampionSeasonForPuuid(
    puuid: string,
    season: string,
    queueGroup: string,
    startOffset: number,
  ): Promise<{ fetched: number; reachedEnd: boolean }> {
    const seasonStartSec = Math.floor(
      this.getSeasonStartDate().getTime() / 1000,
    );

    // ranked = 솔로+자유 (type="ranked"). 시즌 시작 이후 최신 매치 ID.
    const matchIds = await this.riotMatchService.getMatchIdsByPuuid(
      puuid,
      startOffset,
      this.SEASON_SCAN_BATCH,
      undefined,
      "ranked",
      3,
      seasonStartSec,
      undefined,
      "background",
      { throwOnFailure: true },
    );

    const agg = new Map<
      number,
      {
        championId: number;
        championName: string;
        games: number;
        wins: number;
        kills: number;
        deaths: number;
        assists: number;
      }
    >();

    const add = (p: {
      championId: number;
      championName: string;
      win: boolean;
      kills: number;
      deaths: number;
      assists: number;
    }) => {
      const cur = agg.get(p.championId) ?? {
        championId: p.championId,
        championName: p.championName,
        games: 0,
        wins: 0,
        kills: 0,
        deaths: 0,
        assists: 0,
      };
      cur.games++;
      if (p.win) cur.wins++;
      cur.kills += p.kills;
      cur.deaths += p.deaths;
      cur.assists += p.assists;
      agg.set(p.championId, cur);
    };

    // 이미 저장해 둔 판은 저장된 값으로 센다. 원본(riot_match_cache)은 14일 뒤 지워지는데
    // getMatchById 는 원본이 없으면 Riot 에서 다시 받는다 — 시즌을 처음부터 다시 훑을 때마다
    // (전적 화면을 열거나 방에 들어올 때, 30분 간격) 14일 지난 판 전부를 다시 받고 있었다.
    const stored = await this.loadStoredSeasonRows(puuid, matchIds);

    for (const matchId of matchIds) {
      const saved = stored.get(matchId);
      if (saved) {
        // 큐가 비어 있는 옛 줄은 Riot 목록(type=ranked)이 이미 걸러 준 것으로 본다
        if (saved.queueId === null || [420, 440].includes(saved.queueId)) {
          add(saved);
        }
        continue;
      }

      const match = await this.riotMatchService.getMatchById(
        matchId,
        3,
        "background",
      );
      // 한 경기라도 빠진 채로 누적하면 이 배치가 통계를 영구히 어긋나게 한다
      // (커서가 넘어가 다시 훑지 않는다). 배치 전체를 실패 처리해 되돌린다.
      if (!match) {
        throw new Error(
          `Incomplete champion scan: match ${matchId} unavailable`,
        );
      }
      // 방어적 큐 필터 (솔로 420 / 자유 440)
      if (![420, 440].includes(match.info?.queueId ?? 0)) continue;

      const p = match.info.participants.find((x) => x.puuid === puuid);
      if (!p) continue;
      add(p);
    }

    const rows = Array.from(agg.values());
    // 받아온 게 요청한 배치보다 적으면 시즌 시작까지 다 훑은 것이다.
    const reachedEnd = matchIds.length < this.SEASON_SCAN_BATCH;

    await this.prisma.$transaction([
      // 첫 배치는 이전 시즌 스캔의 잔재를 지우고 새로 쌓기 시작한다.
      // 이어받는 배치(startOffset > 0)는 지우면 안 된다 — 앞 배치들이 거기 있다.
      ...(startOffset === 0
        ? [
            this.prisma.championSeasonStat.deleteMany({
              where: { puuid, season, queueGroup },
            }),
          ]
        : []),
      ...rows.map((r) =>
        this.prisma.championSeasonStat.upsert({
          where: {
            puuid_season_queueGroup_championId: {
              puuid,
              season,
              queueGroup,
              championId: r.championId,
            },
          },
          create: {
            puuid,
            season,
            queueGroup,
            championId: r.championId,
            championName: r.championName,
            games: r.games,
            wins: r.wins,
            kills: r.kills,
            deaths: r.deaths,
            assists: r.assists,
          },
          update: {
            championName: r.championName,
            games: { increment: r.games },
            wins: { increment: r.wins },
            kills: { increment: r.kills },
            deaths: { increment: r.deaths },
            assists: { increment: r.assists },
          },
        }),
      ),
      this.prisma.championScanState.update({
        where: { puuid_season_queueGroup: { puuid, season, queueGroup } },
        data: {
          // 아직 남았으면 큐로 되돌려 다음 사이클에 이어받는다. requestedAt 을
          // 갱신해 큐 뒤로 보내므로, 판수가 많은 계정이 큐를 독점하지 않는다.
          status: reachedEnd ? "done" : "queued",
          scannedCount: startOffset + matchIds.length,
          lastScanAt: new Date(),
          requestedAt: new Date(),
        },
      }),
    ]);

    return { fetched: matchIds.length, reachedEnd };
  }
}
