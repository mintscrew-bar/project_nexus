import { Injectable, Logger } from "@nestjs/common";
import { Prisma } from "@nexus/database";
import { PrismaService } from "../prisma/prisma.service";
import { RedisService } from "../redis/redis.service";
import { RiotMatchService } from "../riot/riot-match.service";
import {
  CUSTOM_QUEUE_ID,
  LEGACY_CUSTOM_QUEUE_ID,
  rebuildStoredMatch,
  slimMatch,
  type SlimMatch,
  type StoredMatch,
} from "./summoner-feed.util";

/** 이 시간 안에 동기화했으면 화면을 다시 열어도 Riot 을 부르지 않는다 */
const SYNC_FRESH_MS = 3 * 60 * 1000;
/** 실패했거나 일부를 못 받았으면 이만큼 쉬고 다시 — 화면이 계속 물어도 Riot 을 연달아 두드리지 않게 */
const RETRY_AFTER_FAIL_MS = 30 * 1000;
/** 「새로고침」 연타 방지 */
const FORCE_GAP_MS = 10 * 1000;
/** Riot 경기 목록 한 번에 받는 최대 수(Riot 한도) — 이보다 깊은 판은 저장분만 보여 준다 */
const MAX_SYNC_DEPTH = 100;
/** 요약(20판)과 목록(10판)이 같은 동기화를 타도록 최소 이만큼은 받는다 */
const MIN_SYNC_DEPTH = 20;
/** 동시에 도는 동기화 수 — 주소만 바꿔 가며 불러 Riot 예산을 태우는 것을 막는다 */
const MAX_ACTIVE_SYNCS = 4;
/** 「더 보기」로 한 번에 더 깊이 맞출 수 있는 판 수 — 주소의 count 만 키워 깊이 받게 하는 것을 막는다 */
const SYNC_DEPTH_STEP = 20;
/** 동기화 한 번에 Riot 에서 새로 받는 판 수 상한 — 넘는 판은 다음 동기화가 받는다 */
const MAX_FETCH_PER_SYNC = 30;
/**
 * 전적 동기화 전체가 2분 동안 Riot 에서 받을 수 있는 판 수.
 * 전경 호출 몫(70건/2분)을 전적 조회가 다 쓰면 내전 결과 수집이 밀리므로 그보다 작게 둔다.
 */
const FEED_FETCH_BUDGET = 50;
const FEED_FETCH_WINDOW_MS = 2 * 60 * 1000;
/**
 * 전적 동기화 전체가 2분 동안 Riot 에 물을 수 있는 경기 목록 횟수.
 *
 * 판 받기에는 위 예산이 있었지만 목록 호출에는 없었다. "아는 소환사"는 판을 받을 때마다
 * 그 판의 참가자만큼 늘어나므로, 소환사를 바꿔 가며 부르면 동시 실행 수(4개)만 지키면서
 * 목록 호출을 끝없이 일으켜 전경 몫을 다 쓸 수 있었다(2026-12 전수 점검 M-S3).
 * 판 예산과 더해도 전경 몫(70건/2분)을 넘지 않게 둔다. 화면 하나를 처음 열 때 3~4번 쓴다.
 */
const FEED_LIST_BUDGET = 15;
/** 소환사 조회(RiotService)가 남기는 표시 — 우리가 조회해 준 PUUID 만 동기화한다 */
export const SEEN_PUUID_KEY = (puuid: string) => `riot:puuid-seen:${puuid}`;
/** 가볍게 만든 경기를 메모리에 들고 있는 수(한 판 약 15KB) */
const SLIM_CACHE_MAX = 400;
/** 동기화 상태를 들고 있는 소환사·큐 조합 수 */
const STATE_MAX = 500;

export interface FeedOptions {
  /** 비우면 전체 큐 */
  queueIds?: number[];
  start?: number;
  count?: number;
  /** 「새로고침」 — 3분이 안 지났어도 Riot 목록을 다시 받는다 */
  refresh?: boolean;
}

export interface FeedSync {
  /** 뒤에서 새 판을 받는 중 — 화면은 이 동안 주기적으로 다시 읽는다 */
  active: boolean;
  /** 아직 못 받은 판 수 */
  pending: number;
  /** 마지막으로 Riot 과 맞춘 시각 */
  syncedAt: string | null;
  /** 마지막 시도에서 Riot 목록을 못 받았다 — 저장분이 하나도 없을 때만 화면이 알린다 */
  failed: boolean;
}

export interface SummonerFeed {
  matches: SlimMatch[];
  hasMore: boolean;
  sync: FeedSync;
}

interface SyncState {
  active: boolean;
  pending: number;
  syncedAt: number | null;
  attemptedAt: number;
  failed: boolean;
  /** 판 상세 일부를 못 받았다 — 곧 다시 시도한다 */
  incomplete: boolean;
  /** 마지막으로 맞춘 깊이(최근 몇 판까지) */
  depth: number;
  /** Riot 에 그보다 오래된 판이 더 없다 */
  exhausted: boolean;
}

/**
 * 소환사 전적 목록 — 저장된 판을 먼저 주고, 새 판은 뒤에서 받는다.
 *
 * 예전에는 요청 하나가 Riot 에서 10~20판을 한 판씩 다 받을 때까지 응답을 붙잡았다
 * (2026-12-18 운영 실측: 10판 14.8초). 그동안 화면은 빈 채로 돌았고, 중간에 실패한 판은
 * 말없이 빠졌으며, Riot 이 막히면 저장해 둔 판이 있어도 「전적 없음」이었다.
 *
 * 지금은:
 *  1. 요청이 오면 저장된 판(match_participants → matches)을 곧바로 돌려준다. Riot 호출 없음.
 *  2. 동시에 뒤에서 Riot 경기 목록 한 번을 받아, 저장 안 된 판만 한 판씩 받는다.
 *     받은 판은 기존 경로(riot_match_cache → 정규화)로 저장되어 다음 응답에 들어간다.
 *  3. 화면은 sync.active 인 동안 같은 주소를 다시 읽어 새 판을 채운다.
 *
 * Riot 이 느리거나 막혀도 1번은 늘 된다. 못 받은 판은 다음 동기화가 다시 받는다.
 */
@Injectable()
export class SummonerFeedService {
  private readonly logger = new Logger(SummonerFeedService.name);
  private readonly states = new Map<string, SyncState>();
  private readonly slimCache = new Map<string, SlimMatch>();
  private activeSyncs = 0;
  /** 동기화해도 되는 것으로 확인한 PUUID */
  private readonly knownPuuids = new Set<string>();
  /** 최근 2분 동안 전적 동기화가 Riot 에서 판을 받은 시각들 */
  private fetchedAt: number[] = [];
  /** 최근 2분 동안 전적 동기화가 Riot 에 경기 목록을 물은 시각들 */
  private listedAt: number[] = [];
  /** 받은 판이 정규화 테이블에 들어갔는지 확인하는 간격(ms) — 테스트에서 줄인다 */
  private ingestPollMs = 150;

  constructor(
    private readonly prisma: PrismaService,
    private readonly riotMatch: RiotMatchService,
    private readonly redis: RedisService,
  ) {}

  async getFeed(puuid: string, options: FeedOptions): Promise<SummonerFeed> {
    const queueIds = this.normalizeQueueIds(options.queueIds);
    const start = Math.max(0, options.start ?? 0);
    const count = Math.max(1, options.count ?? 10);

    // 뒤에서 도는 동기화 — 기다리지 않는다.
    // 우리가 아는 소환사일 때만 시작한다(아무 글자나 넣어 Riot 예산을 태우지 못하게).
    const state = this.ensureSync(
      puuid,
      queueIds,
      start + count,
      options.refresh === true,
      await this.isKnownPuuid(puuid),
    );

    const ids = await this.listStoredIds(puuid, queueIds, start, count + 1);
    const matches = await this.loadMatches(ids.slice(0, count));

    // 저장분이 더 있거나, Riot 에 더 오래된 판이 남아 있을 수 있으면 「더 보기」
    const riotMayHaveMore =
      !state.failed &&
      (state.active || state.syncedAt != null) &&
      !state.exhausted &&
      start + count < MAX_SYNC_DEPTH;

    return {
      matches,
      hasMore: ids.length > count || riotMayHaveMore,
      sync: {
        active: state.active,
        pending: state.pending,
        syncedAt: state.syncedAt
          ? new Date(state.syncedAt).toISOString()
          : null,
        failed: state.failed,
      },
    };
  }

  /** 중복을 빼고 순서를 맞춘다 — 같은 큐 조합이 같은 동기화를 타게 */
  private normalizeQueueIds(queueIds?: number[]): number[] {
    return [...new Set(queueIds ?? [])].sort((a, b) => a - b);
  }

  // ─── 저장분 읽기 ────────────────────────────────

  /**
   * 이 소환사가 뛴 저장된 판의 Riot 경기 ID — 최신부터.
   * 큐 번호는 정규화할 때 적어 둔 값을 쓰고, 내전 판은 큐를 적지 않으므로 원본의 값으로 본다.
   */
  private async listStoredIds(
    puuid: string,
    queueIds: number[],
    start: number,
    limit: number,
  ): Promise<string[]> {
    // 내전(사용자 설정) 탭은 예전 큐 번호 0 과, 큐를 적지 않은 내전 판도 함께 본다
    const wantsCustom = queueIds.includes(CUSTOM_QUEUE_ID);
    const queues = wantsCustom
      ? [...queueIds, LEGACY_CUSTOM_QUEUE_ID]
      : queueIds;
    const queueFilter =
      queues.length === 0
        ? Prisma.empty
        : Prisma.sql`AND (
            COALESCE(m."queueId", c."queueId") = ANY(${queues}::int[])
            OR (${wantsCustom} AND m."isInternal" = true)
          )`;

    // 비공개 방에서 치른 내전은 공개 전적에 넣지 않는다(경기 상세 공개 규칙과 같다:
    // 방이 공개였다고 확인되는 판만). 같은 Riot 경기가 외부 경기 줄로도 저장돼 있을 수
    // 있어, 줄 단위가 아니라 Riot 경기 ID 단위로 뺀다.
    const privateFilter = Prisma.sql`AND NOT EXISTS (
        SELECT 1
        FROM matches pm
        LEFT JOIN rooms r ON r.id = pm."roomId"
        WHERE pm."riotMatchId" = m."riotMatchId"
          AND pm."isInternal" = true
          AND COALESCE(pm."roomIsPrivate", r."isPrivate", true) = true
      )`;

    // 같은 Riot 경기가 두 줄(외부 경기 + 내전 경기)로 저장된 경우가 있어 ID 로 묶는다
    const rows = await this.prisma.$queryRaw<{ id: string }[]>(Prisma.sql`
      SELECT m."riotMatchId" AS id,
             MAX(COALESCE(m."completedAt", c."gameEnd")) AS played
      FROM match_participants p
      JOIN matches m ON m.id = p."matchId"
      LEFT JOIN riot_match_cache c ON c."matchId" = m."riotMatchId"
      WHERE p.puuid = ${puuid}
        AND m."riotMatchId" IS NOT NULL
        ${queueFilter}
        ${privateFilter}
      GROUP BY m."riotMatchId"
      ORDER BY played DESC NULLS LAST
      LIMIT ${limit} OFFSET ${start}
    `);
    return rows.map((row) => row.id);
  }

  /** 경기 ID 들을 화면용 모양으로 — 원본이 있으면 원본에서, 지워졌으면 저장된 칼럼에서 */
  private async loadMatches(ids: string[]): Promise<SlimMatch[]> {
    const need = ids.filter((id) => !this.slimCache.has(id));

    if (need.length > 0) {
      const raws = await this.prisma.riotMatchCache.findMany({
        where: { matchId: { in: need } },
        select: { matchId: true, data: true },
      });
      for (const row of raws) this.remember(row.matchId, slimMatch(row.data));

      const gone = need.filter((id) => !this.slimCache.has(id));
      if (gone.length > 0) await this.rebuildMissing(gone);
    }

    return ids
      .map((id) => this.slimCache.get(id))
      .filter((match): match is SlimMatch => match != null);
  }

  /** 원본(riot_match_cache)이 지워진 판을 정규화 칼럼과 보관본으로 되살린다 */
  private async rebuildMissing(ids: string[]): Promise<void> {
    const [stored, archives] = await Promise.all([
      this.prisma.match.findMany({
        where: { riotMatchId: { in: ids } },
        select: {
          riotMatchId: true,
          queueId: true,
          isInternal: true,
          gameDuration: true,
          completedAt: true,
          participants: true,
        },
      }),
      this.prisma.riotMatchArchive.findMany({
        where: { matchId: { in: ids } },
      }),
    ]);
    const archiveById = new Map(
      archives.map((archive) => [archive.matchId, archive.payload]),
    );

    for (const match of stored) {
      const id = match.riotMatchId;
      if (!id || this.slimCache.has(id)) continue;
      this.remember(
        id,
        slimMatch(
          rebuildStoredMatch(
            match as unknown as StoredMatch,
            archiveById.get(id) ?? null,
          ),
        ),
      );
    }
  }

  /** 가볍게 만든 경기를 기억한다 — 끝난 경기는 바뀌지 않으므로 다시 만들 필요가 없다 */
  private remember(id: string, match: SlimMatch): void {
    this.slimCache.set(id, match);
    if (this.slimCache.size > SLIM_CACHE_MAX) {
      const oldest = this.slimCache.keys().next().value;
      if (oldest !== undefined) this.slimCache.delete(oldest);
    }
  }

  // ─── 뒤에서 도는 동기화 ────────────────────────────────

  /** 필요하면 동기화를 시작한다(기다리지 않음). 이 소환사·큐 조합의 상태를 돌려준다 */
  private ensureSync(
    puuid: string,
    queueIds: number[],
    wantedDepth: number,
    force: boolean,
    allowed: boolean,
  ): SyncState {
    const key = `${puuid}|${queueIds.join(",") || "all"}`;
    let state = this.states.get(key);
    if (!state) {
      state = {
        active: false,
        pending: 0,
        syncedAt: null,
        attemptedAt: 0,
        failed: false,
        incomplete: false,
        depth: 0,
        exhausted: false,
      };
      this.states.set(key, state);
      this.pruneStates();
    }
    if (state.active || !allowed) return state;

    // 한 번에 깊어지는 폭을 묶는다 — 20판씩 내려간다
    const depth = Math.min(
      MAX_SYNC_DEPTH,
      Math.max(MIN_SYNC_DEPTH, wantedDepth),
      Math.max(MIN_SYNC_DEPTH, state.depth + SYNC_DEPTH_STEP),
    );
    const sinceAttempt = Date.now() - state.attemptedAt;
    const troubled = state.failed || state.incomplete;
    // 「더 보기」 — 이미 맞춘 것보다 깊이 보려 한다
    const deeper = !troubled && depth > state.depth && !state.exhausted;
    const due =
      state.attemptedAt === 0 ||
      (force && sinceAttempt >= FORCE_GAP_MS) ||
      sinceAttempt >= (troubled ? RETRY_AFTER_FAIL_MS : SYNC_FRESH_MS) ||
      deeper;
    if (!due || this.activeSyncs >= MAX_ACTIVE_SYNCS) return state;
    // 목록은 큐마다 한 번 묻는다(큐를 안 골랐으면 한 번). 예산이 모자라면 시작하지 않는다 —
    // 시도한 것으로 적지 않으므로 다음 요청에서 예산이 돌아와 있으면 그때 시작한다.
    if (!this.takeListBudget(Math.max(1, queueIds.length))) return state;

    state.active = true;
    state.pending = 0;
    state.attemptedAt = Date.now();
    this.activeSyncs++;
    const running = state;
    void this.runSync(puuid, queueIds, depth, running, force).finally(() => {
      running.active = false;
      running.pending = 0;
      this.activeSyncs--;
    });
    return state;
  }

  /** Riot 경기 목록을 받아 저장 안 된 판만 한 판씩 받는다 */
  private async runSync(
    puuid: string,
    queueIds: number[],
    depth: number,
    state: SyncState,
    force: boolean,
  ): Promise<void> {
    try {
      let exhausted = true;
      let unfetched = 0;
      let fetched = 0;
      // 큐를 고르지 않았으면 전체 목록 한 번, 골랐으면 큐마다 한 번
      const targets: (number | undefined)[] =
        queueIds.length > 0 ? queueIds : [undefined];

      for (const queueId of targets) {
        const ids = await this.riotMatch.getMatchIdsByPuuid(
          puuid,
          0,
          depth,
          queueId,
          undefined,
          3,
          undefined,
          undefined,
          "foreground",
          // 실패를 빈 목록과 구분한다. 새로고침이면 3분짜리 목록 캐시도 건너뛴다.
          { throwOnFailure: true, fresh: force },
        );
        if (ids.length >= depth) exhausted = false;

        const unstored = await this.findUnstored(ids);
        // 한 번에 받는 판 수를 묶는다. 남은 판은 못 받은 것으로 치고 다음 동기화가 받는다.
        const missing = unstored.slice(0, MAX_FETCH_PER_SYNC - fetched);
        unfetched += unstored.length - missing.length;
        state.pending += missing.length;
        for (const id of missing) {
          if (!this.takeFetchBudget()) {
            // 전적 조회 몫을 다 썼다 — 내전 결과 수집이 쓸 예산을 남긴다
            unfetched += state.pending;
            state.pending = 0;
            break;
          }
          fetched++;
          const match = await this.riotMatch.getMatchById(id, 3, "foreground");
          // 받았으면 정규화까지 끝나 목록에 잡힐 때를 기다린다(화면에 한 줄씩 채워진다)
          if (!match || !(await this.waitUntilStored(id))) unfetched++;
          state.pending = Math.max(0, state.pending - 1);
        }
      }

      state.failed = false;
      state.incomplete = unfetched > 0;
      state.syncedAt = Date.now();
      state.depth = depth;
      state.exhausted = exhausted;
      if (unfetched === 0) await this.markFetched(puuid, queueIds);
      if (unfetched > 0) {
        this.logger.warn(
          `전적 동기화: ${unfetched}판을 못 받았다 — 다음 동기화에서 다시 받는다 (puuid=${puuid.slice(0, 8)}…)`,
        );
      }
    } catch (error) {
      state.failed = true;
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `전적 동기화 실패 — 저장분만 보여 준다 (puuid=${puuid.slice(0, 8)}…): ${message}`,
      );
    }
  }

  /**
   * 동기화해도 되는 소환사인가 — 등록 계정이거나, 저장된 판이 있거나, 방금 우리 소환사 조회로
   * 찾은 PUUID 일 때만. 주소에 아무 글자나 넣으면 그때마다 Riot 호출이 한 번씩 나가
   * 모두가 나눠 쓰는 예산(100건/2분)을 태울 수 있어서다.
   */
  private async isKnownPuuid(puuid: string): Promise<boolean> {
    if (this.knownPuuids.has(puuid)) return true;
    const known =
      (await this.redis.exists(SEEN_PUUID_KEY(puuid))) ||
      (await this.prisma.riotAccount.findFirst({
        where: { puuid },
        select: { id: true },
      })) != null ||
      (await this.prisma.matchParticipant.findFirst({
        where: { puuid },
        select: { id: true },
      })) != null;
    if (known) {
      this.knownPuuids.add(puuid);
      if (this.knownPuuids.size > STATE_MAX * 4) this.knownPuuids.clear();
    }
    return known;
  }

  /** 전적 동기화 몫에서 경기 목록을 calls 번 물을 예산을 집는다. 모자라면 하나도 집지 않는다 */
  private takeListBudget(calls: number): boolean {
    const now = Date.now();
    this.listedAt = this.listedAt.filter(
      (at) => now - at < FEED_FETCH_WINDOW_MS,
    );
    if (this.listedAt.length + calls > FEED_LIST_BUDGET) return false;
    for (let i = 0; i < calls; i++) this.listedAt.push(now);
    return true;
  }

  /** 전적 동기화 몫에서 판 하나를 받을 예산을 집는다 */
  private takeFetchBudget(): boolean {
    const now = Date.now();
    this.fetchedAt = this.fetchedAt.filter(
      (at) => now - at < FEED_FETCH_WINDOW_MS,
    );
    if (this.fetchedAt.length >= FEED_FETCH_BUDGET) return false;
    this.fetchedAt.push(now);
    return true;
  }

  /**
   * 이 소환사의 큐 묶음을 "받아 왔다"고 적는다(known_puuids.*FetchedAt).
   *
   * 챔피언 통계의 「부분 집계」 표시가 이 값을 보는데, 예전 수집기가 없어진 뒤로 이 값을
   * 쓰는 곳이 하나도 없어 등록 계정의 통계가 늘 「수집 중」으로 나왔다.
   * 수집 대상에 없는 소환사는 줄이 없으므로 아무 일도 없다.
   */
  private async markFetched(puuid: string, queueIds: number[]): Promise<void> {
    const now = new Date();
    const all = queueIds.length === 0;
    const has = (...ids: number[]) =>
      all || ids.some((id) => queueIds.includes(id));
    const data = {
      ...(has(420, 440) ? { rankedFetchedAt: now } : {}),
      ...(has(400, 430) ? { normalFetchedAt: now } : {}),
      ...(has(450) ? { aramFetchedAt: now } : {}),
      ...(has(CUSTOM_QUEUE_ID) ? { customFetchedAt: now } : {}),
    };
    if (Object.keys(data).length === 0) return;
    try {
      await this.prisma.knownPuuid.updateMany({ where: { puuid }, data });
    } catch (error) {
      // 표시용 값이라 실패해도 동기화 결과는 그대로 둔다
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`수집 시각 기록 실패: ${message}`);
    }
  }

  /** 아직 저장(정규화)되지 않은 경기 ID — Riot 이 준 순서(최신부터) 그대로 */
  private async findUnstored(ids: string[]): Promise<string[]> {
    if (ids.length === 0) return [];
    const stored = await this.prisma.match.findMany({
      where: { riotMatchId: { in: ids } },
      select: { riotMatchId: true },
    });
    const have = new Set(stored.map((row) => row.riotMatchId));
    return ids.filter((id) => !have.has(id));
  }

  /**
   * 받은 판이 정규화 테이블에 들어갈 때까지 잠깐 기다린다.
   * 원본 저장과 정규화는 받아 온 뒤 비동기로 이어지므로(riot.match.cached 이벤트) 보통 수십 ms 다.
   */
  private async waitUntilStored(riotMatchId: string): Promise<boolean> {
    for (let attempt = 0; attempt < 20; attempt++) {
      const found = await this.prisma.match.findFirst({
        where: { riotMatchId },
        select: { id: true },
      });
      if (found) return true;
      await new Promise((resolve) => setTimeout(resolve, this.ingestPollMs));
    }
    return false;
  }

  /** 오래 안 쓴 상태를 버린다 — 돌고 있는 것은 두고 오래된 것부터 */
  private pruneStates(): void {
    if (this.states.size <= STATE_MAX) return;
    for (const [key, state] of this.states) {
      if (this.states.size <= STATE_MAX) break;
      if (!state.active) this.states.delete(key);
    }
  }
}
