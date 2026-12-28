import { wsPayload, f } from "../../common/ws/ws-payload.pipe";
import { WsAckExceptionFilter } from "../../common/ws/ws-ack-exception.filter";
import { UseFilters } from "@nestjs/common";
import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayConnection,
  OnGatewayDisconnect,
  ConnectedSocket,
  MessageBody,
} from "@nestjs/websockets";
import { Inject, forwardRef, Optional, OnModuleDestroy } from "@nestjs/common";
import { Server, Socket } from "socket.io";
import { AuthService } from "../auth/auth.service";
import { PrismaService } from "../prisma/prisma.service";
import { SnakeDraftService } from "./snake-draft.service";
import { RoleSelectionService } from "../role-selection/role-selection.service";
import { RoleSelectionGateway } from "../role-selection/role-selection.gateway";
import { RedisService } from "../redis/redis.service";
import { resolveBroadcastSession } from "../broadcast/broadcast-resolve.util";

interface AuthenticatedSocket extends Socket {
  userId?: string;
  username?: string;
  // 방송 오버레이(read-only) 연결. 액션 불가(userId 없음), 자기 방 구독만.
  isBroadcast?: boolean;
  broadcastRoomId?: string;
}

@WebSocketGateway({
  namespace: "/snake-draft",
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
export class SnakeDraftGateway
  implements OnGatewayConnection, OnGatewayDisconnect, OnModuleDestroy
{
  @WebSocketServer()
  server: Server;

  private connectedUsers = new Map<
    string,
    { userId: string; roomId: string }
  >();
  // Pick timer per room: auto-picks when captain doesn't pick in time
  private pickTimers = new Map<string, ReturnType<typeof setTimeout>>();
  // Guard against concurrent autoPick calls
  private autoPickingRooms = new Set<string>();
  // Guard against concurrent manual pick calls
  private manualPickingRooms = new Set<string>();
  // Guard against double completeDraft (manual + autoPick can both detect isComplete simultaneously)
  private completingDrafts = new Set<string>();

  constructor(
    private readonly authService: AuthService,
    private readonly prisma: PrismaService,
    private readonly snakeDraftService: SnakeDraftService,
    @Inject(forwardRef(() => RoleSelectionService))
    private readonly roleSelectionService: RoleSelectionService,
    @Inject(forwardRef(() => RoleSelectionGateway))
    private readonly roleSelectionGateway: RoleSelectionGateway,
    @Optional() private readonly redisService?: RedisService,
  ) {}

  onModuleDestroy() {
    for (const timer of this.pickTimers.values()) {
      clearTimeout(timer);
    }
    this.pickTimers.clear();
    this.autoPickingRooms.clear();
    this.manualPickingRooms.clear();
    this.completingDrafts.clear();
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

      // JWT가 아니면 방송 토큰(read-only) 경로 — 자기 방 라이브 구독만 허용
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

  async handleDisconnect(client: AuthenticatedSocket) {
    const trackedUser = this.connectedUsers.get(client.id);
    this.connectedUsers.delete(client.id);

    if (trackedUser) {
      const { userId, roomId } = trackedUser;
      // 경매 게이트웨이와 같은 이유로 유예를 둔다 — 새로고침한 방장이
      // 돌아오기 전에 방이 지워지면 안 된다. 그 사이 다시 붙었으면 그대로 둔다.
      const timer = setTimeout(async () => {
        for (const tracked of this.connectedUsers.values()) {
          if (tracked.userId === userId && tracked.roomId === roomId) return;
        }
        try {
          await this.snakeDraftService.cleanupBotOnlyRoomOnHostDisconnect(
            userId,
            roomId,
          );
        } catch {
          // Best-effort cleanup only
        }
      }, 30_000);
      timer.unref?.();
    }
  }

  @SubscribeMessage("join-draft-room")
  async handleJoinDraftRoom(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody(wsPayload({ roomId: f.id() })) data: { roomId: string },
  ) {
    try {
      // 방송(read-only) 연결은 자기 방만 구독 가능
      if (client.isBroadcast && data.roomId !== client.broadcastRoomId) {
        return { success: false, error: "Forbidden" };
      }

      // 방 참여자 검증
      if (client.userId) {
        const participant = await this.prisma.roomParticipant.findFirst({
          where: { userId: client.userId, roomId: data.roomId },
          select: { id: true },
        });
        if (!participant) {
          return { success: false, error: "방 참여자만 입장할 수 있습니다." };
        }
      }

      client.join(`draft:${data.roomId}`);

      if (client.userId) {
        this.connectedUsers.set(client.id, {
          userId: client.userId,
          roomId: data.roomId,
        });
      }

      // Use getClientDraftState for rich state with team/player details
      const state = await this.snakeDraftService.getClientDraftState(
        data.roomId,
      );

      // 재시작으로 복원된 드래프트면 픽 타이머가 없다 — 첫 재접속이 다시 건다(H2).
      // 방송(read-only) 연결은 부작용을 일으키면 안 된다.
      if (!client.isBroadcast) {
        this._ensurePickTimer(data.roomId);
      }

      return {
        success: true,
        state,
      };
    } catch (error: any) {
      return {
        success: false,
        error: error?.message || "Failed to join draft room",
      };
    }
  }

  @SubscribeMessage("leave-draft-room")
  handleLeaveDraftRoom(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody(wsPayload({ roomId: f.id() })) data: { roomId: string },
  ) {
    client.leave(`draft:${data.roomId}`);
    this.connectedUsers.delete(client.id);
  }

  @SubscribeMessage("make-pick")
  async handleMakePick(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody(wsPayload({ roomId: f.id(), targetPlayerId: f.id() }))
    data: {
      roomId: string;
      targetPlayerId: string;
    },
  ) {
    if (!client.userId) {
      return { error: "Unauthorized" };
    }

    // Payload validation
    if (!data.roomId || !data.targetPlayerId) {
      return { error: "Invalid pick data" };
    }

    // Rate limiting: max 3 picks per 2 seconds per user
    if (this.redisService) {
      try {
        const rateLimit = await this.redisService.checkRateLimit(
          `draft:pick:${client.userId}`,
          3,
          2,
        );
        if (!rateLimit.allowed) {
          return {
            error: `Too many picks. Try again in ${rateLimit.resetIn}s`,
          };
        }
      } catch {
        // Redis unavailable — allow pick to proceed
      }
    }

    // 권한 확인을 부수 효과(픽 타이머 취소·처리 중 표시)보다 먼저 한다.
    // 예전에는 타이머를 끈 뒤에 차례 팀장인지 확인했고, 아니면 타이머를 되살리지 않고
    // 돌아갔다. 아무 회원이 남의 방에 make-pick 을 반복해 보내면 자동 픽이 계속 죽어
    // 드래프트가 멈췄다(2026-12 전수 점검 M-R1).
    const turnTeamId = this.snakeDraftService.getCurrentPickingTeam(
      data.roomId,
    );
    if (!turnTeamId) {
      return { error: "드래프트 상태를 찾을 수 없습니다." };
    }
    let isTurnCaptain = false;
    try {
      isTurnCaptain = await this.snakeDraftService.isTeamCaptain(
        turnTeamId,
        client.userId,
      );
    } catch {
      return { error: "픽 권한을 확인하지 못했습니다. 다시 시도해주세요." };
    }
    if (!isTurnCaptain) {
      return { error: "현재 당신의 픽 차례가 아닙니다." };
    }

    // Race condition guard: reject if auto-pick or another manual pick is in progress
    if (
      this.autoPickingRooms.has(data.roomId) ||
      this.manualPickingRooms.has(data.roomId)
    ) {
      return { error: "A pick is already in progress, please wait" };
    }

    this.manualPickingRooms.add(data.roomId);

    // 픽 검증 전에 현재 상태의 timerEnd를 저장 (실패 시 타이머 복구용)
    const prePickState = this.snakeDraftService.getDraftState(data.roomId);
    const savedTimerEnd = prePickState?.timerEnd;

    // Cancel timer BEFORE making pick to prevent race condition
    this._cancelPickTimer(data.roomId);

    try {
      // 위 권한 확인(비동기)을 기다리는 사이 자동 픽이 나가 차례가 넘어갔을 수 있다.
      // 지금 차례 팀을 다시 읽는다. 차례가 바뀌어 더는 이 사람의 차례가 아니면 서비스의
      // makePick 이 거절하고, 아래 catch 가 타이머를 되살린다.
      // 여기서는 `return` 하지 않고 던진다 — 타이머를 이미 껐으므로 catch 를 거쳐야 한다.
      const pickingTeamId = this.snakeDraftService.getCurrentPickingTeam(
        data.roomId,
      );
      if (!pickingTeamId) {
        throw new Error("드래프트 상태를 찾을 수 없습니다.");
      }

      const state = await this.snakeDraftService.makePick(
        client.userId,
        data.roomId,
        data.targetPlayerId,
      );

      // Get enriched state for player details
      const clientState = await this.snakeDraftService.getClientDraftState(
        data.roomId,
      );
      const pickingTeam = clientState?.teams?.find(
        (t: any) => t.id === pickingTeamId,
      );
      const pickedPlayer = pickingTeam?.members?.find(
        (m: any) => m.id === data.targetPlayerId,
      );
      const nextTeamId = state.pickOrder[state.currentTeamIndex] ?? null;

      // Broadcast with frontend-expected shape
      this.server.to(`draft:${data.roomId}`).emit("pick-made", {
        teamId: pickingTeamId,
        player: pickedPlayer ?? {
          id: data.targetPlayerId,
          username: client.username,
        },
        nextTeamId,
        timerEnd: state.timerEnd,
        serverNow: Date.now(),
      });

      // Check if draft is complete
      const isComplete = await this.snakeDraftService.checkDraftComplete(
        data.roomId,
      );

      if (isComplete) {
        // Guard against double completeDraft (race between manual pick and auto-pick timer)
        if (this.completingDrafts.has(data.roomId)) return { success: true };
        this.completingDrafts.add(data.roomId);
        try {
          // Get final teams BEFORE completeDraft (which deletes in-memory state)
          const finalState = await this.snakeDraftService.getClientDraftState(
            data.roomId,
          );
          await this.snakeDraftService.completeDraft(data.roomId);
          this.server.to(`draft:${data.roomId}`).emit("draft-complete", {
            teams: finalState?.teams ?? [],
          });

          // 다음 단계 — 역할 선택이 있는 게임은 역할 선택으로, 없으면 곧바로 경기로.
          await this.roleSelectionGateway.advanceAfterTeams(data.roomId);
        } finally {
          this.completingDrafts.delete(data.roomId);
        }
      } else {
        // Schedule auto-pick timer for next turn
        this._schedulePickTimer(data.roomId, state.timerEnd);

        // Emit next pick turn
        this.server.to(`draft:${data.roomId}`).emit("next-pick", {
          currentTeamId: nextTeamId,
          currentPickIndex: state.currentTeamIndex,
          timerEnd: state.timerEnd,
          serverNow: Date.now(),
        });
      }

      return { success: true, state: clientState };
    } catch (error: any) {
      // 픽 실패 시 취소했던 타이머를 복구 (autoPick이 계속 동작하도록).
      // 마감이 이미 지났어도 건다 — 지연 0 으로 걸려 곧바로 자동 픽이 나간다. 예전에는
      // 마감이 지난 뒤 실패하면 타이머가 영영 없어져 누가 다시 들어올 때까지 멈췄다.
      if (savedTimerEnd && this.snakeDraftService.getDraftState(data.roomId)) {
        this._schedulePickTimer(data.roomId, savedTimerEnd);
      }
      return { error: error.message };
    } finally {
      this.manualPickingRooms.delete(data.roomId);
    }
  }

  @SubscribeMessage("get-draft-state")
  async handleGetDraftState(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody(wsPayload({ roomId: f.id() })) data: { roomId: string },
  ) {
    // 입장(join-draft-room)과 같은 확인을 거친다. 예전에는 확인 없이 아무 방의
    // 드래프트 상태를 돌려줘서, 방 id 만 알면 비공개 방의 진행 상황도 읽을 수 있었다.
    // 방송(read-only) 연결은 자기 방만, 로그인 연결은 그 방 참가자만.
    if (client.isBroadcast) {
      if (data.roomId !== client.broadcastRoomId) {
        return { success: false, error: "Forbidden" };
      }
    } else {
      if (!client.userId) {
        return { success: false, error: "Not authenticated" };
      }
      const participant = await this.prisma.roomParticipant.findFirst({
        where: { userId: client.userId, roomId: data.roomId },
        select: { id: true },
      });
      if (!participant) {
        return { success: false, error: "방 참여자만 볼 수 있습니다." };
      }
    }

    const state = await this.snakeDraftService.getClientDraftState(data.roomId);

    if (!state) {
      return { error: "Draft not found" };
    }

    return { success: true, state };
  }

  // Emit draft state updates (called from service or controller)
  emitDraftUpdate(roomId: string, event: string, data: any) {
    this.server.to(`draft:${roomId}`).emit(event, data);
  }

  emitDraftStarted(roomId: string, data: any) {
    this.server.to(`draft:${roomId}`).emit("draft-started", data);

    // Start auto-pick timer for the first pick
    const timerEnd = data?.timerEnd ?? data?.draftState?.timerEnd;
    if (timerEnd) {
      this._schedulePickTimer(roomId, timerEnd);
    }
  }

  emitTimerExpired(roomId: string) {
    this.server.to(`draft:${roomId}`).emit("timer-expired");
  }

  emitAutoPickMade(
    roomId: string,
    data: { teamId: string; playerId: string; username: string },
  ) {
    this.server.to(`draft:${roomId}`).emit("auto-pick-made", data);
  }

  cleanupRoom(roomId: string): void {
    this._cancelPickTimer(roomId);
    this.autoPickingRooms.delete(roomId);
    this.manualPickingRooms.delete(roomId);
    this.completingDrafts.delete(roomId);
  }

  emitSessionAborted(roomId: string, data: any) {
    this.cleanupRoom(roomId);
    this.server.to(`draft:${roomId}`).emit("session-aborted", data);
  }

  /**
   * 진행 중인 드래프트에 픽 타이머가 없으면 `timerEnd` 로 다시 건다.
   *
   * 서비스는 재시작 때 상태를 복원하지만 setTimeout 은 복원할 수 없다. 마감이 이미
   * 지났으면 `_schedulePickTimer` 가 지연 0 으로 걸어 곧바로 자동 픽이 나간다
   * (복원 때 서비스가 최소 남은 시간을 보장해 둔다). 이미 걸려 있거나 픽을
   * 처리 중이면 건드리지 않는다 — 합류가 정상 진행 중인 타이머를 갈아엎으면 안 된다.
   */
  private _ensurePickTimer(roomId: string) {
    if (this.pickTimers.has(roomId)) return;
    if (
      this.autoPickingRooms.has(roomId) ||
      this.manualPickingRooms.has(roomId) ||
      this.completingDrafts.has(roomId)
    )
      return;

    const state = this.snakeDraftService.getDraftState(roomId);
    if (!state) return;

    // 마지막 픽 직후 완료 처리 전에 죽은 경우: 고를 선수가 없다.
    if (state.availablePlayers.length === 0) {
      void this._completeRecoveredDraft(roomId);
      return;
    }
    this._schedulePickTimer(roomId, state.timerEnd);
  }

  /** 복원된 상태가 이미 모든 픽을 마쳤을 때 완료 처리를 이어서 한다 */
  private async _completeRecoveredDraft(roomId: string) {
    if (this.completingDrafts.has(roomId)) return;
    this.completingDrafts.add(roomId);
    try {
      const finalState =
        await this.snakeDraftService.getClientDraftState(roomId);
      await this.snakeDraftService.completeDraft(roomId);
      this.server.to(`draft:${roomId}`).emit("draft-complete", {
        teams: finalState?.teams ?? [],
      });
      await this.roleSelectionGateway.advanceAfterTeams(roomId);
    } catch (error) {
      console.error(
        "[SnakeDraft] Recovered draft completion error for room %s:",
        roomId,
        error,
      );
    } finally {
      this.completingDrafts.delete(roomId);
    }
  }

  private _cancelPickTimer(roomId: string) {
    const timer = this.pickTimers.get(roomId);
    if (timer) {
      clearTimeout(timer);
      this.pickTimers.delete(roomId);
    }
  }

  private _schedulePickTimer(roomId: string, timerEnd: number) {
    this._cancelPickTimer(roomId);

    const delay = Math.max(0, timerEnd - Date.now());
    const timer = setTimeout(async () => {
      this.pickTimers.delete(roomId);

      // 중복 autoPick 방지 + 수동 픽 진행 중이면 스킵 (race condition 방지)
      if (
        this.autoPickingRooms.has(roomId) ||
        this.manualPickingRooms.has(roomId)
      )
        return;
      this.autoPickingRooms.add(roomId);

      try {
        // 수동 픽이 진행 중이면 auto-pick 스킵 (이벤트 루프 지연으로 인한 race)
        if (this.manualPickingRooms.has(roomId)) return;

        // autoPick 전 현재 팀 정보 저장
        const preState = this.snakeDraftService.getDraftState(roomId);
        if (!preState) return;
        const pickingTeamId = preState.pickOrder[preState.currentTeamIndex];

        const state = await this.snakeDraftService.autoPick(roomId);

        this.emitTimerExpired(roomId);

        // Get enriched state for player details
        const clientState =
          await this.snakeDraftService.getClientDraftState(roomId);
        const pickingTeam = clientState?.teams?.find(
          (t: any) => t.id === pickingTeamId,
        );
        const lastMember =
          pickingTeam?.members?.[pickingTeam.members.length - 1];
        const nextTeamId = state.pickOrder[state.currentTeamIndex] ?? null;

        // Emit pick-made with same shape as manual pick
        this.server.to(`draft:${roomId}`).emit("pick-made", {
          teamId: pickingTeamId,
          player: lastMember ?? { id: "unknown", username: "Auto-pick" },
          nextTeamId,
          timerEnd: state.timerEnd,
          serverNow: Date.now(),
        });

        // Also emit auto-pick-made for UI notification
        this.emitAutoPickMade(roomId, {
          teamId: pickingTeamId,
          playerId: lastMember?.id ?? "unknown",
          username: lastMember?.username ?? "Auto-pick",
        });

        const isComplete =
          await this.snakeDraftService.checkDraftComplete(roomId);
        if (isComplete) {
          // Guard against double completeDraft (race between auto-pick and manual pick)
          if (this.completingDrafts.has(roomId)) return;
          this.completingDrafts.add(roomId);
          try {
            // Get final teams BEFORE completeDraft (which deletes in-memory state)
            const finalState =
              await this.snakeDraftService.getClientDraftState(roomId);
            await this.snakeDraftService.completeDraft(roomId);
            this.server.to(`draft:${roomId}`).emit("draft-complete", {
              teams: finalState?.teams ?? [],
            });

            await this.roleSelectionGateway.advanceAfterTeams(roomId);
          } finally {
            this.completingDrafts.delete(roomId);
          }
        } else {
          if (state?.timerEnd) {
            this._schedulePickTimer(roomId, state.timerEnd);
          }
          this.server.to(`draft:${roomId}`).emit("next-pick", {
            currentTeamId: nextTeamId,
            currentPickIndex: state.currentTeamIndex,
            timerEnd: state.timerEnd,
            serverNow: Date.now(),
          });
        }
      } catch (error) {
        console.error(
          "[SnakeDraft] Auto-pick error for room %s:",
          roomId,
          error,
        );
      } finally {
        this.autoPickingRooms.delete(roomId);
      }
    }, delay);

    this.pickTimers.set(roomId, timer);
  }
}
