import { Injectable } from "@nestjs/common";
import type { LiveDraftView } from "@nexus/types";
import { PrismaService } from "../prisma/prisma.service";
import { RedisService } from "../redis/redis.service";
import { MatchGateway } from "../match/match.gateway";
import { activeRoomIdForUser } from "./broadcast-resolve.util";
import {
  buildLiveDraftView,
  type DraftAccount,
  type DraftTeam,
} from "./live-draft.util";
import type { LiveDraftDto } from "../desktop/dto/draft.dto";

/**
 * 최신 밴픽 상태를 두는 시간(초). 앱은 밴픽 동안 5초마다 같은 상태를 다시 보낸다 —
 * 이만큼 소식이 없으면 앱이 끊긴 것으로 보고 오버레이 새로고침 때 밴픽 장면을 복원하지 않는다.
 */
const DRAFT_TTL_SEC = 15;
/** 같은 밴픽 동안 선수·팀 맞추기 결과를 다시 쓰는 시간 — 초당 몇 번씩 오는 요청마다 DB 를 치지 않게 */
const MATCHUP_CACHE_MS = 60_000;
/** 조작 패널 「마지막 밴픽 수신」 표시용 */
const SEEN_TTL_SEC = 24 * 60 * 60;

const draftKey = (roomId: string) => `broadcast:draft:${roomId}`;
const seenKey = (userId: string) => `broadcast:draft-seen:${userId}`;

interface StoredDraft {
  view: LiveDraftView;
  /** 서버가 받은 시각(epoch ms) — 스냅샷이 남은 시간을 그만큼 줄여 준다 */
  receivedAt: number;
}

/**
 * 방송 밴픽 오버레이 (docs/features/2026-12-07-live-draft-overlay-design.md, 인증은 PC 열쇠).
 *
 * 데스크톱 앱이 사설방 챔피언 선택을 보내면 → 열쇠 주인이 송출 중인 방을 찾아 → 넥서스 선수·팀
 * 이름을 붙여 → Redis 에 최신 상태를 두고 → 그 방 오버레이(`bracket:{roomId}`)에 `broadcast-draft`.
 */
@Injectable()
export class LiveDraftService {
  private readonly matchups = new Map<
    string,
    { at: number; accounts: Map<string, DraftAccount>; teams: DraftTeam[] }
  >();

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly matchGateway: MatchGateway,
  ) {}

  /** 앱이 보낸 밴픽 상태를 오버레이로. 송출 중인 방이 없으면 delivered=false(앱은 천천히 다시 보낸다) */
  async publish(
    ownerUserId: string,
    dto: LiveDraftDto,
    now = Date.now(),
  ): Promise<{ delivered: boolean }> {
    await this.redis.set(seenKey(ownerUserId), String(now), SEEN_TTL_SEC);
    const owner = await this.prisma.user.findUnique({
      where: { id: ownerUserId },
      select: { broadcastLiveRoomId: true },
    });
    if (!owner) return { delivered: false };
    const roomId = await activeRoomIdForUser(
      this.prisma,
      ownerUserId,
      owner.broadcastLiveRoomId,
    );
    if (!roomId) return { delivered: false };

    const puuids = [...dto.blue.players, ...dto.red.players].flatMap((p) =>
      p.puuid ? [p.puuid] : [],
    );
    const { accounts, teams } = await this.matchup(roomId, puuids, now);
    const view = buildLiveDraftView(dto, accounts, teams);

    if (view.phase === "ENDED") {
      await this.redis.del(draftKey(roomId));
    } else {
      const stored: StoredDraft = { view, receivedAt: now };
      await this.redis.set(
        draftKey(roomId),
        JSON.stringify(stored),
        DRAFT_TTL_SEC,
      );
    }
    this.matchGateway.emitBroadcastDraft(roomId, view);
    return { delivered: true };
  }

  /** 오버레이 스냅샷용 — 살아 있는 밴픽(남은 시간은 지금 기준으로 줄여서) 또는 null */
  async snapshotFor(
    roomId: string,
    now = Date.now(),
  ): Promise<LiveDraftView | null> {
    const raw = await this.redis.get(draftKey(roomId)).catch(() => null);
    if (!raw) return null;
    try {
      const { view, receivedAt } = JSON.parse(raw) as StoredDraft;
      return {
        ...view,
        timeLeftMs: Math.max(0, view.timeLeftMs - (now - receivedAt)),
      };
    } catch {
      return null;
    }
  }

  /** 이 유저의 앱이 마지막으로 밴픽을 보낸 시각(epoch ms) — 조작 패널 표시용 */
  async lastSeenAt(userId: string): Promise<number | null> {
    const raw = await this.redis.get(seenKey(userId)).catch(() => null);
    const at = raw ? Number(raw) : NaN;
    return Number.isFinite(at) ? at : null;
  }

  /** puuid → 넥서스 유저, 방 팀 목록 — 같은 방·같은 선수 묶음이면 1분 동안 다시 쓴다 */
  private async matchup(roomId: string, puuids: string[], now: number) {
    const cacheKey = `${roomId}|${[...puuids].sort().join(",")}`;
    const cached = this.matchups.get(cacheKey);
    if (cached && now - cached.at < MATCHUP_CACHE_MS) return cached;

    const [rows, teamRows] = await Promise.all([
      puuids.length
        ? this.prisma.riotAccount.findMany({
            where: { puuid: { in: puuids } },
            select: {
              puuid: true,
              userId: true,
              tier: true,
              user: { select: { username: true } },
            },
          })
        : Promise.resolve([]),
      this.prisma.team.findMany({
        where: { roomId },
        select: { name: true, members: { select: { userId: true } } },
      }),
    ]);
    const accounts = new Map<string, DraftAccount>(
      rows.map((r) => [
        r.puuid,
        {
          userId: r.userId,
          username: r.user?.username ?? "",
          tier: r.tier && r.tier !== "UNRANKED" ? r.tier : null,
        },
      ]),
    );
    const teams: DraftTeam[] = teamRows.map((t) => ({
      name: t.name,
      memberUserIds: t.members.flatMap((m) => (m.userId ? [m.userId] : [])),
    }));

    // 오래된 캐시는 지운다(방송 하나에 밴픽 몇 번이라 많이 쌓이지 않지만 끝없이 늘지 않게)
    for (const [key, value] of this.matchups) {
      if (now - value.at >= MATCHUP_CACHE_MS) this.matchups.delete(key);
    }
    const entry = { at: now, accounts, teams };
    this.matchups.set(cacheKey, entry);
    return entry;
  }
}
