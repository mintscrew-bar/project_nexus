import { randomInt } from "crypto";
import { RedisService } from "../redis/redis.service";
import { guardAction } from "../../common/utils/chat-rate-limit";
import { wsPayload, f } from "../../common/ws/ws-payload.pipe";
import { WsAckExceptionFilter } from "../../common/ws/ws-ack-exception.filter";
import { UseFilters, Optional } from "@nestjs/common";
import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayConnection,
  OnGatewayDisconnect,
  ConnectedSocket,
  MessageBody,
} from "@nestjs/websockets";
import { Server, Socket } from "socket.io";
import { BadRequestException } from "@nestjs/common";
import { AuthService } from "../auth/auth.service";
import { MatchService } from "./match.service";
import {
  MatchSeriesService,
  type SeriesProgress,
} from "./match-series.service";
import { PrismaService } from "../prisma/prisma.service";
import {
  BROADCAST_SOCKET_NAMESPACES,
  broadcastLinkRoom,
  resolveBroadcastSession,
} from "../broadcast/broadcast-resolve.util";

interface AuthenticatedSocket extends Socket {
  userId?: string;
  username?: string;
  // 방송 오버레이(read-only) 연결. 액션 불가, 자기 방 구독만 허용.
  isBroadcast?: boolean;
  broadcastRoomId?: string;
}

// ── 가위바위보 진영 결정 ──
export type RpsHand = "rock" | "paper" | "scissors";
export interface RpsState {
  matchId: string;
  teamAId: string;
  teamBId: string;
  captainAId: string;
  captainBId: string;
  captainAIsBot: boolean;
  captainBIsBot: boolean;
  hostId: string;
  phase: "throw" | "side" | "done";
  submissions: Map<string, RpsHand>; // userId(팀장) -> 낸 손 (현재 라운드)
  // 1세트 가위바위보 승자에게 주어지는 진영 선택권.
  winnerTeamId?: string;
  blueSideTeamId?: string;
  /** 다전제 세트 번호 (단판이면 1) */
  gameNumber: number;
}

/** Redis 에 저장하는 형태. Map 은 JSON 이 안 되어 [userId, 손] 배열로 바꾼다 */
type PersistedRps = Omit<RpsState, "submissions"> & {
  submissions: [string, RpsHand][];
};

const RPS_STATE_KEY = (matchId: string) => `rps:state:${matchId}`;
/** 한 판은 길어야 몇 분이다. 끝나면 지우고, 못 지워도 이 시간 뒤 사라진다 */
const RPS_STATE_TTL_SECONDS = 600;

const RPS_PHASES = ["throw", "side", "done"];
const RPS_HANDS = ["rock", "paper", "scissors"];

export function serializeRps(state: RpsState): string {
  const persisted: PersistedRps = {
    ...state,
    submissions: Array.from(state.submissions.entries()),
  };
  return JSON.stringify(persisted);
}

/** 손상됐거나 모양이 틀린 값은 null — 복원하지 않고 새로 시작하게 둔다 */
export function deserializeRps(raw: string): RpsState | null {
  try {
    const parsed = JSON.parse(raw) as PersistedRps;
    if (
      !parsed ||
      typeof parsed.matchId !== "string" ||
      !RPS_PHASES.includes(parsed.phase) ||
      !Array.isArray(parsed.submissions) ||
      !parsed.submissions.every(
        (entry) =>
          Array.isArray(entry) &&
          typeof entry[0] === "string" &&
          RPS_HANDS.includes(entry[1]),
      )
    ) {
      return null;
    }
    return { ...parsed, submissions: new Map(parsed.submissions) };
  } catch {
    return null;
  }
}

// ── 동전 던지기 진영 결정 (2026-12-29) ──
// 방 설정(coinFlipSide)이 켜진 방은 가위바위보 대신 방장·운영자가 동전을 던진다.
// 동전 결과가 곧 진영이다 — 이긴 쪽이 고르는 단계가 없다.

/** 동전이 도는 연출 시간. 이만큼 지난 뒤에 경기를 시작해 화면이 결과를 보여 줄 틈을 준다 */
export const COIN_FLIP_ANIM_MS = 4000;
/** 던진 결과를 들고 있는 시간 — 그 사이 들어온 사람에게도 같은 결과를 보여 주고, 다시 던지지 못하게 한다 */
const COIN_FLIP_HOLD_MS = 10 * 60_000;

export interface CoinFlipResult {
  matchId: string;
  teamAId: string;
  teamBId: string;
  blueSideTeamId: string;
  redSideTeamId: string;
  /** 연출 길이(ms) — 화면이 서버와 같은 박자로 돌게 */
  durationMs: number;
}

/**
 * 동전 결과 → 블루 진영 팀. `roll` 은 0 또는 1(앞·뒤).
 * 따로 뺀 건 확률 로직을 소켓 없이 확인하려고.
 */
export function coinBlueTeam(
  teamAId: string,
  teamBId: string,
  roll: number,
): string {
  return roll === 0 ? teamAId : teamBId;
}

// 양 팀장 준비 완료 대기 상태
interface RpsReadyEntry {
  captainAId: string;
  captainBId: string;
  hostId: string;
  teamAId: string;
  teamBId: string;
  captainAIsBot: boolean;
  captainBIsBot: boolean;
  readyIds: Set<string>;
}

@WebSocketGateway({
  namespace: "/match",
  cors: {
    origin: process.env.APP_URL || "http://localhost:3000",
    credentials: true,
  },
  pingInterval: 25000,
  pingTimeout: 20000,
  maxHttpBufferSize: 1e4,
  transports: ["websocket", "polling"],
})
@UseFilters(new WsAckExceptionFilter())
export class MatchGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server: Server;

  // 가위바위보 진행 상태 (인메모리 — 단일 인스턴스 가정). 최종 진영만 DB 저장.
  private readonly rpsStates = new Map<string, RpsState>();
  /** 가위바위보 중계용 — 매치 → 방 id 캐시 (방송 오버레이는 bracket:방 을 구독한다) */
  private readonly rpsRoomIds = new Map<string, Promise<string | null>>();
  private readonly rpsTimers = new Map<string, NodeJS.Timeout>();
  private readonly RPS_THROW_TIMEOUT = 30000; // 팀장 미제출 시 자동 랜덤
  private readonly RPS_SIDE_TIMEOUT = 30000; // 진영 미선택 시 자동 랜덤
  private readonly startingMatches = new Set<string>();
  // 동전 던지기 결과(인메모리). 진영 자체는 DB 에 저장되고, 이건 연출·재입장·다시 던지기 방지용이다.
  private readonly coinFlips = new Map<
    string,
    CoinFlipResult & { at: number }
  >();
  // 양 팀장 준비 완료 대기 (RPS 시작 전). 저장하지 않는다 — 준비는 다시 누르면 되고 봇은 자동 준비된다.
  private readonly rpsReadyStates = new Map<string, RpsReadyEntry>();
  // 같은 매치를 동시에 복원하지 않게 진행 중인 복원을 공유한다
  private readonly rpsRestores = new Map<
    string,
    Promise<RpsState | undefined>
  >();

  constructor(
    private readonly authService: AuthService,
    private readonly matchService: MatchService,
    private readonly matchSeriesService: MatchSeriesService,
    private readonly prisma: PrismaService,
    @Optional() private readonly redisService?: RedisService,
  ) {}

  /**
   * 방송 링크(OBS 토큰)로 붙어 있는 이 사람의 오버레이 소켓을 모두 끊는다.
   *
   * 링크를 다시 만들거나 지웠을 때 부른다. 끊지 않으면 옛 링크로 열어 둔 화면이
   * 소켓을 다시 붙기 전까지 그 방의 실시간 이벤트를 계속 받는다. 오버레이 소켓은
   * 네 네임스페이스에 따로 붙으므로 루트 서버에서 네 곳을 모두 돈다.
   * 끊긴 쪽이 다시 붙으려 해도 옛 토큰은 인증에서 떨어진다.
   */
  disconnectBroadcastLinkSockets(userId: string): void {
    // 네임스페이스 게이트웨이의 server 는 실제로는 Namespace 라 `.server` 가 루트 서버다
    const root = (this.server as unknown as { server?: Server })?.server;
    if (!root) return;
    const room = broadcastLinkRoom(userId);
    for (const namespace of BROADCAST_SOCKET_NAMESPACES) {
      try {
        root.of(namespace).in(room).disconnectSockets(true);
      } catch {
        // 끊기에 실패해도 링크 재발급·삭제는 이미 끝났다 — 옛 토큰은 다시 붙을 때 인증에서 떨어진다
      }
    }
  }

  async handleConnection(client: AuthenticatedSocket) {
    try {
      const token =
        client.handshake.auth?.token ||
        client.handshake.headers?.authorization?.replace("Bearer ", "");

      if (!token) {
        client.disconnect();
        return;
      }

      const payload = await this.authService
        .validateToken(token)
        .catch(() => null);

      if (payload) {
        client.userId = payload.sub;
        client.username = payload.username;
        return;
      }

      // JWT가 아니면 방송 토큰(read-only) 경로를 시도한다.
      const broadcast = await resolveBroadcastSession(this.prisma, token);
      if (broadcast) {
        client.isBroadcast = true;
        client.broadcastRoomId = broadcast.roomId;
        // 링크를 다시 만들거나 지우면 이 소켓을 끊을 수 있게 주인별 룸에 넣는다
        if (broadcast.linkRoom) void client.join(broadcast.linkRoom);
        return;
      }

      client.disconnect();
    } catch (_error) {
      client.disconnect();
    }
  }

  handleDisconnect(_client: AuthenticatedSocket) {
    // no-op
  }

  @SubscribeMessage("join-match")
  async handleJoinMatch(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody(wsPayload({ matchId: f.id() })) data: { matchId: string },
  ) {
    try {
      const match = await this.matchService.findById(data.matchId);

      // 방송 연결은 자기 방 경기만 구독 가능
      if (client.isBroadcast && match?.roomId !== client.broadcastRoomId) {
        return { success: false, error: "Forbidden" };
      }

      client.join(`match:${data.matchId}`);

      // 진행 중인 가위바위보가 있으면 현재 상태를 이 클라이언트에 전달
      // 재시작·재연결 뒤라면 Redis 에서 복원한다. 이미 시작된 매치는 복원하지 않는다.
      const rps =
        this.rpsStates.get(data.matchId) ??
        (match.status === "PENDING"
          ? await this.restoreRps(data.matchId)
          : undefined);
      if (rps) {
        client.emit("rps:state", this.rpsStatePayload(rps));
      }

      // 방금 던진 동전이 있으면 이 클라이언트에도 같은 결과를(이미 지난 시간만큼 연출을 건너뛰게)
      const coin = this.coinFlips.get(data.matchId);
      if (coin) {
        const { at, ...result } = coin;
        client.emit("coin:result", { ...result, elapsedMs: Date.now() - at });
      }

      // 방송(read-only) 연결은 RPS 준비/시작 같은 부작용을 트리거하지 않는다.
      if (!client.isBroadcast && match.status === "PENDING" && !rps) {
        const ctx = await this.matchService.getRpsContext(data.matchId);
        if (ctx.coinFlipSide) {
          // 동전 방 — 팀장 준비 절차가 없다. 화면이 「동전 던지기」 버튼을 띄우게 방식만 알린다.
          client.emit("coin:mode", {
            matchId: data.matchId,
            hostId: ctx.hostId,
            // 다전제 2세트부터는 동전 없이 직전 세트와 진영을 바꿔 바로 시작한다
            autoSideSwap: ctx.autoSideSwap,
          });
        } else if (
          ctx.captainAId &&
          ctx.captainBId &&
          ctx.teamAId &&
          ctx.teamBId
        ) {
          const entry = this.ensureRpsReadyEntry(data.matchId, ctx);
          this.emitRpsReadyState(data.matchId, entry);

          if (
            entry.readyIds.has(entry.captainAId) &&
            entry.readyIds.has(entry.captainBId)
          ) {
            this.rpsReadyStates.delete(data.matchId);
            if (!this.rpsStates.has(data.matchId)) {
              await this.doRpsStart(data.matchId, ctx);
            }
          }
        }
      }

      return {
        success: true,
        match,
      };
    } catch (error: any) {
      return {
        success: false,
        error: error?.message || "Failed to join match",
      };
    }
  }

  @SubscribeMessage("leave-match")
  handleLeaveMatch(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody(wsPayload({ matchId: f.id() })) data: { matchId: string },
  ) {
    client.leave(`match:${data.matchId}`);
  }

  @SubscribeMessage("join-bracket")
  async handleJoinBracket(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody(wsPayload({ roomId: f.id() })) data: { roomId: string },
  ) {
    try {
      // 방송 연결은 자기 방만 구독 가능
      if (client.isBroadcast && client.broadcastRoomId !== data.roomId) {
        return { success: false, error: "Forbidden" };
      }
      client.join(`bracket:${data.roomId}`);

      const matches = await this.matchService.getRoomMatches(data.roomId);

      return {
        success: true,
        matches,
      };
    } catch (error: any) {
      return {
        success: false,
        error: error?.message || "Failed to join bracket",
      };
    }
  }

  @SubscribeMessage("leave-bracket")
  handleLeaveBracket(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody(wsPayload({ roomId: f.id() })) data: { roomId: string },
  ) {
    client.leave(`bracket:${data.roomId}`);
  }

  // ========================================
  // 가위바위보 진영 결정
  // ========================================

  private rpsStatePayload(state: RpsState) {
    return {
      matchId: state.matchId,
      phase: state.phase,
      teamAId: state.teamAId,
      teamBId: state.teamBId,
      captainAId: state.captainAId,
      captainBId: state.captainBId,
      captainAIsBot: state.captainAIsBot,
      captainBIsBot: state.captainBIsBot,
      submitted: Array.from(state.submissions.keys()), // 누가 냈는지만 (손 내용은 공개 전 비공개)
      winnerTeamId: state.winnerTeamId ?? null,
      blueSideTeamId: state.blueSideTeamId ?? null,
      gameNumber: state.gameNumber,
      // 이전 클라이언트 호환 필드. 새 다전제는 2세트부터 RPS 상태를 만들지 않는다.
      sidePickOnly: state.gameNumber > 1,
    };
  }

  private broadcastRpsState(state: RpsState) {
    // 상태가 바뀔 때마다 이 함수가 불리므로 여기서 저장하면 변경 지점을 빠뜨리지 않는다.
    this.persistRps(state);
    const payload = this.rpsStatePayload(state);
    this.server.to(`match:${state.matchId}`).emit("rps:state", payload);
    this.relayRpsToBroadcast(state.matchId, "state", payload);
  }

  /**
   * 가위바위보 진행을 방송 오버레이에도 흘린다.
   *
   * 오버레이는 match:매치 가 아니라 bracket:방 만 구독해서(방송 토큰은 자기 방만 허용),
   * 가위바위보가 도는 동안 방송 화면엔 아무것도 안 보였다. 같은 내용을 bracket 방에
   * "broadcast-rps" 한 이벤트로 보낸다. 손은 공개(reveal) 뒤에만 실리므로 미리 새지 않는다.
   */
  private relayRpsToBroadcast(
    matchId: string,
    kind: "state" | "reveal" | "done",
    payload: Record<string, unknown>,
  ) {
    // 연달아 오는 이벤트(상태 → 공개)가 방 조회를 두 번 하지 않게 조회 중인 약속을 캐시한다
    let lookup = this.rpsRoomIds.get(matchId);
    if (!lookup) {
      lookup = this.matchService
        .findById(matchId)
        .then((match: any) => match?.roomId ?? null)
        .catch(() => null);
      this.rpsRoomIds.set(matchId, lookup);
    }
    void lookup.then((roomId) => {
      if (!roomId) {
        this.rpsRoomIds.delete(matchId);
        return;
      }
      this.server
        .to(`bracket:${roomId}`)
        .emit("broadcast-rps", { kind, ...payload });
      // 끝난 판은 캐시를 비운다
      if (kind === "done") this.rpsRoomIds.delete(matchId);
    });
  }

  // ── 재시작 복구 (소켓 점검 M4) ──
  // 상태가 인메모리 Map 뿐이라 배포(재시작)하면 진행 중이던 판이 사라지고 모달이 멈췄다.
  // 진영이 확정되면 DB 가 사실이므로, 끝난(done) 상태는 저장하지 않고 지운다.

  /** 상태를 Redis 에 저장한다(끝났으면 지운다). 실패해도 진행은 막지 않는다 */
  private persistRps(state: RpsState) {
    if (!this.redisService) return;
    const key = RPS_STATE_KEY(state.matchId);
    const op =
      state.phase === "done"
        ? this.redisService.del(key)
        : this.redisService.set(
            key,
            serializeRps(state),
            RPS_STATE_TTL_SECONDS,
          );
    op.catch((error: unknown) =>
      console.warn(
        `[Match] RPS 상태 저장 실패 (${state.matchId}): ${
          error instanceof Error ? error.message : String(error)
        }`,
      ),
    );
  }

  /**
   * 메모리에 없는 판을 Redis 에서 복원한다. 있으면 그대로 돌려준다.
   * 타이머는 저장하지 못하므로 복원하면서 새로 건다(제출 30초 / 진영 선택 30초).
   */
  private restoreRps(matchId: string): Promise<RpsState | undefined> {
    const live = this.rpsStates.get(matchId);
    if (live) return Promise.resolve(live);
    if (!this.redisService) return Promise.resolve(undefined);

    const pending = this.rpsRestores.get(matchId);
    if (pending) return pending;

    const task = (async () => {
      try {
        const raw = await this.redisService!.get(RPS_STATE_KEY(matchId));
        if (!raw) return undefined;
        const state = deserializeRps(raw);
        if (!state || state.matchId !== matchId || state.phase === "done") {
          return undefined;
        }
        // 읽는 사이 다른 경로가 만들었다면 그쪽이 최신이다.
        const existing = this.rpsStates.get(matchId);
        if (existing) return existing;

        this.rpsStates.set(matchId, state);
        this.rearmRps(state);
        return state;
      } catch (error) {
        console.warn(
          `[Match] RPS 상태 복원 실패 (${matchId}): ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
        return undefined;
      } finally {
        this.rpsRestores.delete(matchId);
      }
    })();
    this.rpsRestores.set(matchId, task);
    return task;
  }

  /** 복원한 판의 타이머와 봇 진행을 다시 시작한다 */
  private rearmRps(state: RpsState) {
    if (state.phase === "throw") {
      this.armRpsThrowTimeout(state.matchId);
      void this.autoAdvanceBotRpsThrow(state.matchId);
    } else if (state.phase === "side") {
      void this.beginSidePhase(state.matchId);
    }
  }

  private clearRpsTimer(matchId: string) {
    const t = this.rpsTimers.get(matchId);
    if (t) {
      clearTimeout(t);
      this.rpsTimers.delete(matchId);
    }
  }

  private armRpsTimer(matchId: string, ms: number, fn: () => void) {
    this.clearRpsTimer(matchId);
    this.rpsTimers.set(matchId, setTimeout(fn, ms));
  }

  private rpsRandomHand(): RpsHand {
    return (["rock", "paper", "scissors"] as RpsHand[])[
      Math.floor(Math.random() * 3)
    ];
  }

  private ensureRpsReadyEntry(
    matchId: string,
    ctx: {
      hostId: string | null;
      teamAId: string | null;
      teamBId: string | null;
      captainAId: string | null;
      captainBId: string | null;
      captainAIsBot?: boolean;
      captainBIsBot?: boolean;
    },
  ) {
    let entry = this.rpsReadyStates.get(matchId);
    if (!entry) {
      entry = {
        captainAId: ctx.captainAId ?? "",
        captainBId: ctx.captainBId ?? "",
        hostId: ctx.hostId ?? "",
        teamAId: ctx.teamAId ?? "",
        teamBId: ctx.teamBId ?? "",
        captainAIsBot: !!ctx.captainAIsBot,
        captainBIsBot: !!ctx.captainBIsBot,
        readyIds: new Set(),
      };
      this.rpsReadyStates.set(matchId, entry);
    } else {
      entry.captainAId = ctx.captainAId ?? entry.captainAId;
      entry.captainBId = ctx.captainBId ?? entry.captainBId;
      entry.hostId = ctx.hostId ?? entry.hostId;
      entry.teamAId = ctx.teamAId ?? entry.teamAId;
      entry.teamBId = ctx.teamBId ?? entry.teamBId;
      entry.captainAIsBot = !!ctx.captainAIsBot;
      entry.captainBIsBot = !!ctx.captainBIsBot;
    }

    if (entry.captainAIsBot && entry.captainAId) {
      entry.readyIds.add(entry.captainAId);
    }
    if (entry.captainBIsBot && entry.captainBId) {
      entry.readyIds.add(entry.captainBId);
    }

    return entry;
  }

  private emitRpsReadyState(matchId: string, entry: RpsReadyEntry) {
    this.server.to(`match:${matchId}`).emit("rps:ready-state", {
      matchId,
      captainAId: entry.captainAId,
      captainBId: entry.captainBId,
      readyIds: Array.from(entry.readyIds),
      captainAIsBot: entry.captainAIsBot,
      captainBIsBot: entry.captainBIsBot,
    });
  }

  private async autoAdvanceBotRpsThrow(matchId: string) {
    const state = this.rpsStates.get(matchId);
    if (!state || state.phase !== "throw") return;

    let changed = false;
    if (!state.submissions.has(state.captainAId) && state.captainAIsBot) {
      state.submissions.set(state.captainAId, this.rpsRandomHand());
      changed = true;
    }
    if (!state.submissions.has(state.captainBId) && state.captainBIsBot) {
      state.submissions.set(state.captainBId, this.rpsRandomHand());
      changed = true;
    }

    if (changed) {
      this.broadcastRpsState(state);
    }

    if (
      state.submissions.has(state.captainAId) &&
      state.submissions.has(state.captainBId)
    ) {
      this.resolveRpsRound(matchId);
      return;
    }

    this.armRpsThrowTimeout(matchId);
  }

  private async autoChooseBotSide(matchId: string) {
    const state = this.rpsStates.get(matchId);
    if (!state || state.phase !== "side" || !state.winnerTeamId) return;

    const winnerIsBot =
      state.winnerTeamId === state.teamAId
        ? state.captainAIsBot
        : state.captainBIsBot;
    if (!winnerIsBot) return;

    await this.finalizeRpsSide(matchId, Math.random() < 0.5 ? "blue" : "red");
  }

  // a가 b를 이기면 1, 지면 -1, 비기면 0
  private rpsJudge(a: RpsHand, b: RpsHand): number {
    if (a === b) return 0;
    const beats: Record<RpsHand, RpsHand> = {
      rock: "scissors",
      scissors: "paper",
      paper: "rock",
    };
    return beats[a] === b ? 1 : -1;
  }

  // 팀장 미제출 시 자동 랜덤 제출 후 판정
  private armRpsThrowTimeout(matchId: string) {
    this.armRpsTimer(matchId, this.RPS_THROW_TIMEOUT, () => {
      const state = this.rpsStates.get(matchId);
      if (!state || state.phase !== "throw") return;
      if (!state.submissions.has(state.captainAId)) {
        state.submissions.set(state.captainAId, this.rpsRandomHand());
      }
      if (!state.submissions.has(state.captainBId)) {
        state.submissions.set(state.captainBId, this.rpsRandomHand());
      }
      this.resolveRpsRound(matchId);
    });
  }

  private resolveRpsRound(matchId: string) {
    const state = this.rpsStates.get(matchId);
    if (!state || state.phase !== "throw") return;
    this.clearRpsTimer(matchId);

    const handA = state.submissions.get(state.captainAId);
    const handB = state.submissions.get(state.captainBId);
    if (!handA || !handB) return;

    const r = this.rpsJudge(handA, handB);
    if (r === 0) {
      // 무승부 — 공개 후 재경기
      const tieReveal = {
        matchId,
        handA,
        handB,
        tie: true,
        winnerTeamId: null,
      };
      this.server.to(`match:${matchId}`).emit("rps:reveal", tieReveal);
      this.relayRpsToBroadcast(matchId, "reveal", tieReveal);
      state.submissions = new Map();
      this.broadcastRpsState(state);
      this.armRpsThrowTimeout(matchId);
      setTimeout(() => {
        void this.autoAdvanceBotRpsThrow(matchId);
      }, 900);
      return;
    }

    state.winnerTeamId = r === 1 ? state.teamAId : state.teamBId;
    state.phase = "side";
    const reveal = {
      matchId,
      handA,
      handB,
      tie: false,
      winnerTeamId: state.winnerTeamId,
    };
    this.server.to(`match:${matchId}`).emit("rps:reveal", reveal);
    this.relayRpsToBroadcast(matchId, "reveal", reveal);
    this.broadcastRpsState(state);

    void this.beginSidePhase(matchId);
  }

  private async finalizeRpsSide(matchId: string, side: "blue" | "red") {
    const state = this.rpsStates.get(matchId);
    // side 단계에서만 확정 (done/throw에서 중복 호출 방지)
    if (!state || state.phase !== "side" || !state.winnerTeamId) return;
    this.clearRpsTimer(matchId);

    const winner = state.winnerTeamId;
    const loser = winner === state.teamAId ? state.teamBId : state.teamAId;
    const blueSideTeamId = side === "blue" ? winner : loser;

    // await 전에 즉시 phase를 잠금 — 광클 시 중복 실행 방지
    state.phase = "done";
    state.blueSideTeamId = blueSideTeamId;

    // 진영 저장 먼저 — 실패하면 phase를 side로 복원 후 재선택 허용
    try {
      await this.matchService.setBlueSide(matchId, blueSideTeamId);
    } catch {
      // 저장 실패 시 phase 복원
      state.phase = "side";
      state.blueSideTeamId = undefined;
      this.server.to(`match:${matchId}`).emit("rps:error", {
        matchId,
        error: "진영 저장에 실패했습니다. 다시 선택해주세요.",
      });
      // 타임아웃 재무장
      this.armRpsTimer(matchId, this.RPS_SIDE_TIMEOUT, () => {
        const s = this.rpsStates.get(matchId);
        if (!s || s.phase !== "side") return;
        void this.finalizeRpsSide(
          matchId,
          Math.random() < 0.5 ? "blue" : "red",
        );
      });
      return;
    }

    const done = {
      matchId,
      blueSideTeamId,
      redSideTeamId:
        blueSideTeamId === state.teamAId ? state.teamBId : state.teamAId,
    };
    this.server.to(`match:${matchId}`).emit("rps:done", done);
    this.relayRpsToBroadcast(matchId, "done", done);
    this.broadcastRpsState(state);

    // 진영 확정·저장 완료 → 매치 시작(IN_PROGRESS + 토너먼트 코드). 서버가 호스트 권한으로 실행.
    // 주: setBlueSide와 startMatch는 외부 호출(Riot/Discord)을 포함해 단일 트랜잭션이 어려움.
    // 진영은 이미 저장됐으므로 startMatch 실패 시 호스트가 재시작해도 진영은 유지된다.
    try {
      const result = await this.matchService.startMatch(state.hostId, matchId);
      await this.emitMatchStarted(matchId, {
        tournamentCode: result?.tournamentCode ?? undefined,
      });
    } catch {
      // 이미 시작됐거나 실패 — best-effort (진영은 저장됨)
    }

    // 상태 정리(지연)
    setTimeout(() => this.rpsStates.delete(matchId), 60000);
  }

  // RPS 실제 시작 (내부 공통 로직)
  private async doRpsStart(
    matchId: string,
    ctx: {
      hostId: string | null;
      teamAId: string | null;
      teamBId: string | null;
      captainAId: string | null;
      captainBId: string | null;
      captainAIsBot?: boolean;
      captainBIsBot?: boolean;
      gameNumber?: number;
      blueSideTeamId?: string | null;
      autoSideSwap?: boolean;
    },
  ) {
    // 다전제 2세트부터는 직전 세트와 진영을 자동 교대하고 곧바로 시작한다.
    // RPS 상태를 만들지 않으므로 클라이언트에 가위바위보 UI가 다시 뜨지 않는다.
    if (ctx.autoSideSwap) {
      if (this.startingMatches.has(matchId)) return;
      if (
        !ctx.blueSideTeamId ||
        (ctx.blueSideTeamId !== ctx.teamAId &&
          ctx.blueSideTeamId !== ctx.teamBId)
      ) {
        throw new BadRequestException("다음 세트 진영을 확정할 수 없습니다.");
      }

      this.startingMatches.add(matchId);
      try {
        const result = await this.matchService.startMatch(
          ctx.hostId ?? "",
          matchId,
        );
        await this.emitMatchStarted(matchId, {
          tournamentCode: result?.tournamentCode ?? undefined,
        });
      } finally {
        this.startingMatches.delete(matchId);
      }
      return;
    }

    const state: RpsState = {
      matchId,
      teamAId: ctx.teamAId ?? "",
      teamBId: ctx.teamBId ?? "",
      captainAId: ctx.captainAId ?? "",
      captainBId: ctx.captainBId ?? "",
      captainAIsBot: !!ctx.captainAIsBot,
      captainBIsBot: !!ctx.captainBIsBot,
      hostId: ctx.hostId ?? "",
      phase: "throw",
      submissions: new Map(),
      gameNumber: ctx.gameNumber ?? 1,
    };
    this.rpsStates.set(matchId, state);
    this.broadcastRpsState(state);

    // 모든 참가자에게 모달 오픈 유도
    const match = await this.matchService.findById(matchId).catch(() => null);
    if (match?.roomId) {
      this.server.to(`bracket:${match.roomId}`).emit("rps:invite", { matchId });
    }

    await this.autoAdvanceBotRpsThrow(matchId);
  }

  /**
   * 진영 선택 단계 진입 공통 처리.
   * 선택권을 가진 팀장이 봇이면 즉시 랜덤, 아니면 타임아웃을 건다.
   */
  private async beginSidePhase(matchId: string) {
    const state = this.rpsStates.get(matchId);
    if (!state || state.phase !== "side" || !state.winnerTeamId) return;

    const pickerIsBot =
      state.winnerTeamId === state.teamAId
        ? state.captainAIsBot
        : state.captainBIsBot;
    if (pickerIsBot) {
      await this.autoChooseBotSide(matchId);
      return;
    }

    // 진영 미선택 시 자동 랜덤
    this.armRpsTimer(matchId, this.RPS_SIDE_TIMEOUT, () => {
      const s = this.rpsStates.get(matchId);
      if (!s || s.phase !== "side") return;
      void this.finalizeRpsSide(matchId, Math.random() < 0.5 ? "blue" : "red");
    });
  }

  // 양 팀장이 준비 완료하면 RPS 자동 시작 (기존 호스트 버튼 대체)
  @SubscribeMessage("rps:captain-ready")
  async handleRpsCaptainReady(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody(wsPayload({ matchId: f.id() })) data: { matchId: string },
  ) {
    const limited = await guardAction(
      this.redisService,
      "rps",
      client.userId ?? client.id,
    );
    if (limited) return { success: false, error: limited };

    try {
      // 이미 RPS 진행 중이면 중복 처리 방지
      const existing = this.rpsStates.get(data.matchId);
      if (existing && existing.phase !== "done") {
        return { success: false, error: "이미 가위바위보가 진행 중입니다." };
      }

      const ctx = await this.matchService.getRpsContext(data.matchId);
      if (ctx.status !== "PENDING") {
        return { success: false, error: "이미 시작된 매치입니다." };
      }
      if (ctx.coinFlipSide) {
        return {
          success: false,
          error: "이 방은 방장이 동전을 던져 진영을 정합니다.",
        };
      }
      if (!ctx.captainAId || !ctx.captainBId || !ctx.teamAId || !ctx.teamBId) {
        return { success: false, error: "양 팀 팀장이 확정돼야 합니다." };
      }
      if (
        !client.userId ||
        (client.userId !== ctx.captainAId && client.userId !== ctx.captainBId)
      ) {
        return { success: false, error: "팀장만 준비할 수 있습니다." };
      }

      // 준비 상태 토글
      const entry = this.ensureRpsReadyEntry(data.matchId, ctx);

      if (entry.readyIds.has(client.userId)) {
        entry.readyIds.delete(client.userId);
      } else {
        entry.readyIds.add(client.userId);
      }

      // 준비 상태 브로드캐스트
      this.emitRpsReadyState(data.matchId, entry);

      // 양쪽 모두 준비 완료 → 자동 시작
      if (
        entry.readyIds.has(entry.captainAId) &&
        entry.readyIds.has(entry.captainBId)
      ) {
        this.rpsReadyStates.delete(data.matchId);
        await this.doRpsStart(data.matchId, ctx);
      }

      return { success: true };
    } catch (error: any) {
      return { success: false, error: error?.message || "준비 처리 실패" };
    }
  }

  // (폴백) 호스트가 매치 시작 → 가위바위보 단계 개시
  @SubscribeMessage("rps:start")
  async handleRpsStart(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody(wsPayload({ matchId: f.id() })) data: { matchId: string },
  ) {
    const limited = await guardAction(
      this.redisService,
      "rps",
      client.userId ?? client.id,
    );
    if (limited) return { success: false, error: limited };

    try {
      // 이미 진행 중이면 새로 만들지 않고 현재 상태만 다시 알림
      // (재시작으로 메모리에서 사라졌어도 Redis 에 있으면 이어간다)
      const existing = await this.restoreRps(data.matchId);
      if (existing && existing.phase !== "done") {
        this.broadcastRpsState(existing);
        return { success: true, alreadyRunning: true };
      }

      const ctx = await this.matchService.getRpsContext(data.matchId);
      if (!client.userId || client.userId !== ctx.hostId) {
        return { success: false, error: "호스트만 시작할 수 있습니다." };
      }
      if (ctx.status !== "PENDING") {
        return { success: false, error: "이미 시작된 매치입니다." };
      }
      if (ctx.coinFlipSide) {
        return {
          success: false,
          error: "이 방은 동전 던지기로 진영을 정합니다.",
        };
      }
      if (!ctx.teamAId || !ctx.teamBId || !ctx.captainAId || !ctx.captainBId) {
        return { success: false, error: "양 팀과 팀장이 확정돼야 합니다." };
      }

      this.rpsReadyStates.delete(data.matchId);
      await this.doRpsStart(data.matchId, ctx);
      return { success: true };
    } catch (error: any) {
      return {
        success: false,
        error: error?.message || "가위바위보 시작 실패",
      };
    }
  }

  // ========================================
  // 동전 던지기 진영 결정
  // ========================================

  /** 방송 오버레이(bracket:방)에도 동전 결과를 보낸다 — 오버레이는 match:매치 를 구독하지 않는다 */
  private async relayCoinToBroadcast(result: CoinFlipResult) {
    const match = await this.matchService
      .findById(result.matchId)
      .catch(() => null);
    if (!match?.roomId) return;
    const room = this.server.to(`bracket:${match.roomId}`);
    room.emit("broadcast-coin", result);
    // 참가자 화면은 경기 창을 열어 동전을 보게 한다(가위바위보 소집과 같은 신호)
    room.emit("rps:invite", { matchId: result.matchId });
  }

  /** 동전 연출이 끝난 뒤 경기를 시작한다. 실패하면 결과는 그대로 두고 다시 시작할 수 있게 알린다 */
  private async startAfterCoin(
    matchId: string,
    hostId: string,
    waitMs: number,
  ) {
    try {
      if (waitMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, waitMs));
      }
      const result = await this.matchService.startMatch(hostId, matchId);
      await this.emitMatchStarted(matchId, {
        tournamentCode: result?.tournamentCode ?? undefined,
      });
    } catch (error: any) {
      // 진영은 이미 저장됐다 — 버튼을 다시 누르면 같은 진영으로 시작만 다시 시도한다
      this.server.to(`match:${matchId}`).emit("coin:error", {
        matchId,
        error:
          error?.message ||
          "경기를 시작하지 못했습니다. 버튼을 다시 눌러 주세요.",
      });
    } finally {
      this.startingMatches.delete(matchId);
    }
  }

  /**
   * 방장·운영자가 동전을 던진다 → 블루·레드가 곧바로 정해지고, 연출 뒤 경기가 시작된다.
   * 다전제 2세트부터는 동전 없이 직전 세트와 진영을 바꿔 바로 시작한다(가위바위보 방과 같은 규칙).
   */
  @SubscribeMessage("coin:flip")
  async handleCoinFlip(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody(wsPayload({ matchId: f.id() })) data: { matchId: string },
  ) {
    const limited = await guardAction(
      this.redisService,
      "rps",
      client.userId ?? client.id,
    );
    if (limited) return { success: false, error: limited };

    try {
      if (!client.userId || client.isBroadcast) {
        return { success: false, error: "로그인이 필요합니다." };
      }
      const ctx = await this.matchService.getRpsContext(data.matchId);
      if (!ctx.coinFlipSide) {
        return {
          success: false,
          error: "이 방은 가위바위보로 진영을 정합니다.",
        };
      }
      if (ctx.status !== "PENDING") {
        return { success: false, error: "이미 시작된 매치입니다." };
      }
      if (!ctx.teamAId || !ctx.teamBId) {
        return { success: false, error: "양 팀이 확정돼야 합니다." };
      }
      if (!ctx.hostId) {
        return { success: false, error: "방장을 찾을 수 없습니다." };
      }
      const allowed =
        client.userId === ctx.hostId ||
        (await this.matchService.isStaffUser(client.userId));
      if (!allowed) {
        return {
          success: false,
          error: "방장이나 운영자만 동전을 던질 수 있습니다.",
        };
      }
      // 연출·시작 처리 중에 또 누른 경우
      if (this.startingMatches.has(data.matchId)) {
        return { success: false, error: "이미 동전을 던졌습니다." };
      }

      // 다전제 2세트 이후 — 동전 없이 진영 교대 후 바로 시작(doRpsStart 가 처리)
      if (ctx.autoSideSwap) {
        await this.doRpsStart(data.matchId, ctx);
        return { success: true, swapped: true };
      }

      // 이미 던진 판(시작만 실패했던 경우) — 다시 던지지 않고 같은 진영으로 시작만 다시 한다
      const held = this.coinFlips.get(data.matchId);
      if (held && Date.now() - held.at < COIN_FLIP_HOLD_MS) {
        this.startingMatches.add(data.matchId);
        void this.startAfterCoin(data.matchId, ctx.hostId, 0);
        return { success: true, retried: true };
      }

      this.startingMatches.add(data.matchId);
      let result: CoinFlipResult;
      try {
        const blueSideTeamId = coinBlueTeam(
          ctx.teamAId,
          ctx.teamBId,
          randomInt(2),
        );
        await this.matchService.setBlueSide(data.matchId, blueSideTeamId);
        result = {
          matchId: data.matchId,
          teamAId: ctx.teamAId,
          teamBId: ctx.teamBId,
          blueSideTeamId,
          redSideTeamId:
            blueSideTeamId === ctx.teamAId ? ctx.teamBId : ctx.teamAId,
          durationMs: COIN_FLIP_ANIM_MS,
        };
      } catch (error) {
        this.startingMatches.delete(data.matchId);
        throw error;
      }

      this.coinFlips.set(data.matchId, { ...result, at: Date.now() });
      // 오래 들고 있지 않는다(끝없이 쌓이지 않게)
      setTimeout(
        () => this.coinFlips.delete(data.matchId),
        COIN_FLIP_HOLD_MS,
      ).unref?.();

      this.server
        .to(`match:${data.matchId}`)
        .emit("coin:result", { ...result, elapsedMs: 0 });
      void this.relayCoinToBroadcast(result);
      // 응답은 바로 돌려주고(버튼이 4초 동안 멈춰 보이지 않게) 시작은 연출 뒤에 한다
      void this.startAfterCoin(data.matchId, ctx.hostId, COIN_FLIP_ANIM_MS);
      return { success: true };
    } catch (error: any) {
      return {
        success: false,
        error: error?.message || "동전 던지기에 실패했습니다.",
      };
    }
  }

  // 팀장이 손을 냄
  @SubscribeMessage("rps:submit")
  async handleRpsSubmit(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody(
      wsPayload({
        matchId: f.id(),
        hand: f.oneOf(["rock", "paper", "scissors"]),
      }),
    )
    data: { matchId: string; hand: RpsHand },
  ) {
    const limited = await guardAction(
      this.redisService,
      "rps",
      client.userId ?? client.id,
    );
    if (limited) return { success: false, error: limited };

    const state = await this.restoreRps(data.matchId);
    if (!state || state.phase !== "throw") {
      return { success: false, error: "제출 단계가 아닙니다." };
    }
    if (
      !client.userId ||
      (client.userId !== state.captainAId && client.userId !== state.captainBId)
    ) {
      return { success: false, error: "팀장만 낼 수 있습니다." };
    }
    if (!["rock", "paper", "scissors"].includes(data.hand)) {
      return { success: false, error: "잘못된 입력입니다." };
    }
    // 이미 제출한 팀장의 중복 제출 방지 (광클)
    if (state.submissions.has(client.userId)) {
      return { success: false, error: "이미 제출하셨습니다." };
    }

    state.submissions.set(client.userId, data.hand);
    this.broadcastRpsState(state);

    if (
      state.submissions.has(state.captainAId) &&
      state.submissions.has(state.captainBId)
    ) {
      this.resolveRpsRound(data.matchId);
    }
    return { success: true };
  }

  // 이긴 팀 팀장이 진영 선택
  @SubscribeMessage("rps:choose-side")
  async handleRpsChooseSide(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody(wsPayload({ matchId: f.id(), side: f.oneOf(["blue", "red"]) }))
    data: { matchId: string; side: "blue" | "red" },
  ) {
    const limited = await guardAction(
      this.redisService,
      "rps",
      client.userId ?? client.id,
    );
    if (limited) return { success: false, error: limited };

    const state = await this.restoreRps(data.matchId);
    if (!state || state.phase !== "side" || !state.winnerTeamId) {
      return { success: false, error: "진영 선택 단계가 아닙니다." };
    }
    const pickerCaptain =
      state.winnerTeamId === state.teamAId
        ? state.captainAId
        : state.captainBId;
    if (!client.userId || client.userId !== pickerCaptain) {
      return {
        success: false,
        // 1세트는 가위바위보 승자, 2세트부터는 직전 세트 패자가 고른다.
        error:
          state.gameNumber > 1
            ? "직전 세트에서 진 팀 팀장만 선택할 수 있습니다."
            : "이긴 팀 팀장만 선택할 수 있습니다.",
      };
    }
    if (data.side !== "blue" && data.side !== "red") {
      return { success: false, error: "잘못된 진영입니다." };
    }
    await this.finalizeRpsSide(data.matchId, data.side);
    return { success: true };
  }

  // ========================================
  // Emit Events (called from service or controller)
  // ========================================

  async emitMatchStarted(matchId: string, data: { tournamentCode?: string }) {
    // 매치 개별 방에 알림
    this.server.to(`match:${matchId}`).emit("match-started", data);

    // 대진표 방에도 알림 — bracket 뷰 상태를 IN_PROGRESS로 갱신
    try {
      const match = await this.matchService.findById(matchId);
      if (match?.roomId) {
        this.server.to(`bracket:${match.roomId}`).emit("match-started", {
          matchId,
          tournamentCode: data.tournamentCode,
        });
      }
    } catch {
      // Best-effort: bracket view can fallback to REST polling
    }
  }

  /** @param data.auto 방장 결과창으로 자동 종료된 경기면 "client" */
  async emitMatchResult(
    matchId: string,
    data: { winnerId: string; auto?: "client" },
  ) {
    // Emit to individual match room
    this.server.to(`match:${matchId}`).emit("match-result", data);

    // Also emit to bracket room so bracket view gets real-time updates
    try {
      const match = await this.matchService.findById(matchId);
      if (match?.roomId) {
        this.server.to(`bracket:${match.roomId}`).emit("match-result", {
          matchId,
          winnerId: data.winnerId,
          ...(data.auto ? { auto: data.auto } : {}),
        });
      }
    } catch {
      // Best-effort: bracket view can fallback to REST polling
    }
  }

  emitBracketGenerated(roomId: string, data: { bracket: any }) {
    this.server.to(`bracket:${roomId}`).emit("bracket-generated", data);
  }

  /** 방송 오버레이: 호스트가 중계 중인 경기(focus) 변경 알림. */
  emitBroadcastFocus(roomId: string, matchId: string | null) {
    this.server
      .to(`bracket:${roomId}`)
      .emit("broadcast-focus-updated", { matchId });
  }

  /** 방송 오버레이: 조작 패널/외부 장비에서 출력 상태 변경. */
  emitBroadcastControl(roomId: string | null, data: Record<string, unknown>) {
    if (!roomId) return;
    this.server.to(`bracket:${roomId}`).emit("broadcast-control-updated", data);
  }

  /** 조작 패널의 즉석 연출 신호(결과 다시 보기·선수 카드)를 방송 오버레이로 보낸다 */
  /**
   * 대진표·방송 오버레이만 다시 읽게 한다(경기 방 match:{id} 에는 보내지 않음).
   * 데스크톱 앱 결과창(임시 결과)이 끝난 경기에 붙었을 때 쓴다 — 경기 방에 match-result 를 다시
   * 보내면 그 방을 떠나지 않은 사람의 다음 경기 화면이 완료로 바뀔 수 있다.
   */
  emitBracketRefresh(roomId: string, matchId: string) {
    this.server.to(`bracket:${roomId}`).emit("match-result", { matchId });
  }

  /** 롤 밴픽 라이브(데스크톱 앱 → 서버) — 오버레이가 밴픽 장면을 그린다 */
  emitBroadcastDraft(roomId: string, draft: unknown) {
    this.server.to(`bracket:${roomId}`).emit("broadcast-draft", draft);
  }

  /** 롤 경기 중 실시간(데스크톱 앱 관전 → 서버, 1초마다) — 오버레이가 경기 중 화면을 그린다 */
  emitBroadcastLive(roomId: string, game: unknown) {
    this.server.to(`bracket:${roomId}`).emit("broadcast-live", game);
  }

  emitBroadcastCue(roomId: string, cue: Record<string, unknown>) {
    this.server.to(`bracket:${roomId}`).emit("broadcast-cue", cue);
  }

  emitBracketUpdate(roomId: string, data: { matches: any[] }) {
    this.server.to(`bracket:${roomId}`).emit("bracket-updated", data);
  }

  /**
   * 다전제 진행 상황. 시리즈 스코어 갱신과 다음 세트 안내에 쓴다.
   * clinched=false면 아직 시리즈가 안 끝났다는 뜻이다.
   */
  emitSeriesUpdate(roomId: string, data: SeriesProgress) {
    this.server.to(`bracket:${roomId}`).emit("series-updated", data);
  }

  emitBracketComplete(roomId: string) {
    this.server.to(`bracket:${roomId}`).emit("bracket-complete");
  }

  emitTournamentCodeGenerated(matchId: string, data: { code: string }) {
    this.server.to(`match:${matchId}`).emit("tournament-code-generated", data);
  }

  emitSessionAborted(roomId: string, data: any) {
    this.server.to(`bracket:${roomId}`).emit("session-aborted", data);
  }

  async emitTournamentCompleted(roomId: string) {
    try {
      // Get final standings
      const matches = await this.matchService.getRoomMatches(roomId);

      // 다전제에서는 대진 하나가 여러 게임이므로 게임 승수로 순위를 매기면
      // 2-1로 이긴 팀이 "2승 1패"로 잡혀 순위가 뒤섞인다.
      // 시리즈 방이면 시리즈(대진) 승패로 집계하고, 시리즈가 없는 레거시 방만
      // 기존처럼 매치 단위로 센다.
      const seriesScores =
        await this.matchSeriesService.getRoomSeriesScores(roomId);
      const useSeries = seriesScores.length > 0;

      // 팀 이름은 매치 쪽 relation에서만 오므로 먼저 모아둔다.
      const teamNames = new Map<string, string>();
      for (const match of matches) {
        const withTeams = match as typeof match & {
          teamA: { id: string; name: string } | null;
          teamB: { id: string; name: string } | null;
        };
        if (withTeams.teamA)
          teamNames.set(withTeams.teamA.id, withTeams.teamA.name);
        if (withTeams.teamB)
          teamNames.set(withTeams.teamB.id, withTeams.teamB.name);
      }

      // Calculate final standings (teams ranked by wins)
      const teamStats = new Map<
        string,
        { teamId: string; teamName: string; wins: number; losses: number }
      >();

      const ensure = (teamId: string) => {
        if (!teamStats.has(teamId)) {
          teamStats.set(teamId, {
            teamId,
            teamName: teamNames.get(teamId) ?? teamId,
            wins: 0,
            losses: 0,
          });
        }
        return teamStats.get(teamId)!;
      };

      if (useSeries) {
        for (const series of seriesScores) {
          if (!series.teamAId || !series.teamBId) continue; // TBD 슬롯
          ensure(series.teamAId);
          ensure(series.teamBId);
          if (series.winnerId === series.teamAId) {
            ensure(series.teamAId).wins++;
            ensure(series.teamBId).losses++;
          } else if (series.winnerId === series.teamBId) {
            ensure(series.teamBId).wins++;
            ensure(series.teamAId).losses++;
          }
        }
      } else {
        for (const match of matches) {
          // Type assertion: getRoomMatches includes teamA and teamB relations
          const matchWithTeams = match as typeof match & {
            teamA: { id: string; name: string } | null;
            teamB: { id: string; name: string } | null;
          };

          if (!matchWithTeams.teamA || !matchWithTeams.teamB) continue; // Skip TBD matches
          const teamAId = matchWithTeams.teamA.id;
          const teamBId = matchWithTeams.teamB.id;
          ensure(teamAId);
          ensure(teamBId);

          if (match.winnerId === teamAId) {
            ensure(teamAId).wins++;
            ensure(teamBId).losses++;
          } else if (match.winnerId === teamBId) {
            ensure(teamBId).wins++;
            ensure(teamAId).losses++;
          }
        }
      }

      // Sort by wins (descending)
      const standings = Array.from(teamStats.values()).sort(
        (a, b) => b.wins - a.wins,
      );

      // Emit to all clients watching the bracket
      this.server.to(`bracket:${roomId}`).emit("tournament-completed", {
        standings,
        completedAt: new Date(),
      });
    } catch (error) {
      console.error(
        `[Match] Failed to emit tournament-completed for room ${roomId}:`,
        error,
      );
      this.server.to(`bracket:${roomId}`).emit("tournament-completed-error", {
        error: "Failed to calculate tournament standings",
        roomId,
      });
    }
  }
}
