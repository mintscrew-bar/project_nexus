import { Injectable } from "@nestjs/common";
import type { LiveGameView } from "@nexus/types";
import { PrismaService } from "../prisma/prisma.service";
import { RedisService } from "../redis/redis.service";
import { MatchGateway } from "../match/match.gateway";
import { activeRoomIdForUser } from "./broadcast-resolve.util";
import type { DraftTeam } from "./live-draft.util";
import {
  buildLiveGameView,
  riotIdKey,
  type LiveAccount,
} from "./live-game.util";
import type { LiveGameDto } from "../desktop/dto/live.dto";

/** 최신 경기 상태를 두는 시간(초) — 앱은 1초마다 보낸다. 이만큼 끊기면 새로고침 때 복원하지 않는다 */
const LIVE_TTL_SEC = 6;
/** 같은 경기 동안 선수·팀 맞추기 결과를 다시 쓰는 시간 — 1초마다 오는 요청마다 DB 를 치지 않게 */
const MATCHUP_CACHE_MS = 60_000;

const liveKey = (roomId: string) => `broadcast:live:${roomId}`;

interface StoredLive {
  view: LiveGameView;
  receivedAt: number;
}

/**
 * 방송 경기 중 오버레이 (docs/features/2026-12-08-live-match-official-record-design.md 「실시간 경기 오버레이」).
 *
 * 데스크톱 앱이 사설방 게임을 관전 중일 때 보내면 → 열쇠 주인이 송출 중인 방을 찾아 → 넥서스 선수·팀 이름을
 * 붙여 → Redis 에 최신 상태를 두고 → 그 방 오버레이(`bracket:{roomId}`)에 `broadcast-live`.
 */
@Injectable()
export class LiveGameService {
  private readonly matchups = new Map<
    string,
    { at: number; accounts: Map<string, LiveAccount>; teams: DraftTeam[] }
  >();

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly matchGateway: MatchGateway,
  ) {}

  async publish(
    ownerUserId: string,
    dto: LiveGameDto,
    now = Date.now(),
  ): Promise<{ delivered: boolean }> {
    // 방송인이 직접 뛰는 판은 그리지 않는다(설계 결정 — 앱도 보내지 않지만 옛 앱·잘못된 값 대비)
    if (dto.spectating !== true) return { delivered: false };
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

    const riotIds = [...dto.blue.players, ...dto.red.players]
      .filter((p) => p.gameName && p.tagLine)
      .map((p) => ({ gameName: p.gameName!, tagLine: p.tagLine! }));
    const { accounts, teams } = await this.matchup(roomId, riotIds, now);
    const view = buildLiveGameView(dto, accounts, teams);

    const stored: StoredLive = { view, receivedAt: now };
    await this.redis.set(liveKey(roomId), JSON.stringify(stored), LIVE_TTL_SEC);
    this.matchGateway.emitBroadcastLive(roomId, view);
    return { delivered: true };
  }

  /** 오버레이 스냅샷용 — 살아 있는 경기 상태(게임 시각은 지금 기준으로 흘려서) 또는 null */
  async snapshotFor(
    roomId: string,
    now = Date.now(),
  ): Promise<LiveGameView | null> {
    const raw = await this.redis.get(liveKey(roomId)).catch(() => null);
    if (!raw) return null;
    try {
      const { view, receivedAt } = JSON.parse(raw) as StoredLive;
      const elapsedSec = Math.max(0, now - receivedAt) / 1000;
      return { ...view, gameTime: view.gameTime + elapsedSec };
    } catch {
      return null;
    }
  }

  /** 롤 아이디 → 넥서스 유저, 방 팀 목록 — 같은 방·같은 선수 묶음이면 1분 동안 다시 쓴다 */
  private async matchup(
    roomId: string,
    riotIds: { gameName: string; tagLine: string }[],
    now: number,
  ) {
    const cacheKey = `${roomId}|${riotIds
      .map((r) => riotIdKey(r.gameName, r.tagLine))
      .sort()
      .join(",")}`;
    const cached = this.matchups.get(cacheKey);
    if (cached && now - cached.at < MATCHUP_CACHE_MS) return cached;

    const [rows, teamRows] = await Promise.all([
      riotIds.length
        ? this.prisma.riotAccount.findMany({
            where: {
              OR: riotIds.map((r) => ({
                gameName: { equals: r.gameName, mode: "insensitive" as const },
                tagLine: { equals: r.tagLine, mode: "insensitive" as const },
              })),
            },
            select: {
              gameName: true,
              tagLine: true,
              userId: true,
              user: { select: { username: true } },
            },
          })
        : Promise.resolve([]),
      this.prisma.team.findMany({
        where: { roomId },
        select: { name: true, members: { select: { userId: true } } },
      }),
    ]);
    const accounts = new Map<string, LiveAccount>(
      rows.map((r) => [
        riotIdKey(r.gameName, r.tagLine),
        { userId: r.userId, username: r.user?.username ?? "" },
      ]),
    );
    const teams: DraftTeam[] = teamRows.map((t) => ({
      name: t.name,
      memberUserIds: t.members.flatMap((m) => (m.userId ? [m.userId] : [])),
    }));

    for (const [key, value] of this.matchups) {
      if (now - value.at >= MATCHUP_CACHE_MS) this.matchups.delete(key);
    }
    const entry = { at: now, accounts, teams };
    this.matchups.set(cacheKey, entry);
    return entry;
  }
}
