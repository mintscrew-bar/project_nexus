import {
  Controller,
  Get,
  Post,
  Put,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  HttpCode,
  HttpStatus,
  Logger,
  Inject,
  forwardRef,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { RoomService } from "./room.service";
import {
  CreateRoomDto,
  ListRoomsQueryDto,
  ChatMessagesQueryDto,
  JoinRoomBodyDto,
  SendRoomMessageDto,
  SetBroadcastFocusDto,
  SetBroadcastLiveDto,
  UpdateRoomDto,
} from "./dto";
import { SnakeDraftService } from "./snake-draft.service";
import { SnakeDraftGateway } from "./snake-draft.gateway";
import { RoomGateway } from "./room.gateway";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { CurrentUser } from "../auth/decorators/current-user.decorator";
import { Public } from "../auth/decorators/public.decorator";
import { AuctionService } from "../auction/auction.service";
import { AuctionGateway } from "../auction/auction.gateway";
import { RoleSelectionService } from "../role-selection/role-selection.service";
import { RoleSelectionGateway } from "../role-selection/role-selection.gateway";
import { MatchGateway } from "../match/match.gateway";
import { roomDisplayName } from "../../common/utils/room-title.util";

@Controller("rooms")
@UseGuards(JwtAuthGuard)
export class RoomController {
  private readonly logger = new Logger(RoomController.name);

  constructor(
    private readonly roomService: RoomService,
    private readonly snakeDraftService: SnakeDraftService,
    private readonly snakeDraftGateway: SnakeDraftGateway,
    private readonly roomGateway: RoomGateway,
    @Inject(forwardRef(() => AuctionService))
    private readonly auctionService: AuctionService,
    @Inject(forwardRef(() => AuctionGateway))
    private readonly auctionGateway: AuctionGateway,
    @Inject(forwardRef(() => RoleSelectionService))
    private readonly roleSelectionService: RoleSelectionService,
    @Inject(forwardRef(() => RoleSelectionGateway))
    private readonly roleSelectionGateway: RoleSelectionGateway,
    private readonly matchGateway: MatchGateway,
  ) {}

  // ========================================
  // Room CRUD
  // ========================================

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async createRoom(
    @CurrentUser("sub") userId: string,
    @Body() dto: CreateRoomDto,
  ) {
    const room = await this.roomService.createRoom(userId, dto);
    // 새 방 생성 → add delta 전송
    this.roomGateway.broadcastRoomDelta("add", room.id);
    return room;
  }

  @Get()
  @Public()
  @Throttle({ default: { limit: 600, ttl: 60000 } })
  async listRooms(@Query() query: ListRoomsQueryDto) {
    try {
      return await this.roomService.listRoomsPage({
        status: query.status,
        gameTitle: query.gameTitle,
        teamMode: query.teamMode,
        includePrivate: query.includePrivate,
        search: query.search,
        sort: query.sort,
        cursor: query.cursor,
        limit: query.limit,
      });
    } catch (error) {
      const err = error as Error;
      this.logger.error(
        `listRooms failed: ${err?.message ?? String(error)}`,
        err?.stack ?? "",
      );
      throw error;
    }
  }

  @Get(":id")
  @Public()
  @Throttle({ default: { limit: 600, ttl: 60000 } })
  async getRoom(@Param("id") id: string) {
    return this.roomService.getRoomById(id);
  }

  // 링크 공유용 경량 요약 — 비로그인 OG 크롤러(디스코드·카카오 등)가 읽어가는 엔드포인트.
  // 민감정보 없이 카드에 필요한 최소 필드만 노출한다.
  @Get(":id/share")
  @Public()
  @Throttle({ default: { limit: 600, ttl: 60000 } })
  async getRoomShareInfo(@Param("id") id: string) {
    const room = await this.roomService.getRoomSummary(id);
    if (!room) return null;
    return {
      id: room.id,
      name: room.name,
      displayName: roomDisplayName(room),
      gameTitle: room.gameTitle,
      teamMode: room.teamMode,
      status: room.status,
      isPrivate: room.isPrivate,
      maxParticipants: room.maxParticipants,
      participantCount: room.participants?.length ?? 0,
      hostName: room.host?.username ?? null,
    };
  }

  @Put(":id")
  async updateRoom(
    @CurrentUser("sub") userId: string,
    @Param("id") id: string,
    @Body() updates: UpdateRoomDto,
  ) {
    const room = await this.roomService.updateRoomSettings(userId, id, updates);
    this.roomGateway.notifyRoomUpdate(id, "room-updated", room);
    this.roomGateway.broadcastRoomDelta("update", id);
    return room;
  }

  // ========================================
  // Broadcast Overlay (방송 오버레이)
  // ========================================

  // 로비 방송 상태 조회(토큰 발급 여부 + 이 방 고정 송출 여부) — 호스트만
  @Get(":id/broadcast-live")
  async getBroadcastLiveState(
    @CurrentUser("sub") userId: string,
    @Param("id") id: string,
  ) {
    return this.roomService.getBroadcastLiveState(userId, id);
  }

  // "이 방 고정 송출" 토글 — 호스트만
  @Patch(":id/broadcast-live")
  @HttpCode(HttpStatus.OK)
  async setBroadcastLiveRoom(
    @CurrentUser("sub") userId: string,
    @Param("id") id: string,
    @Body() body: SetBroadcastLiveDto,
  ) {
    return this.roomService.setBroadcastLiveRoom(userId, id, body.live);
  }

  // 호스트가 중계 중인 경기(focus) 설정/해제 → 방송 소켓에 알림
  @Patch(":id/broadcast-focus")
  @HttpCode(HttpStatus.OK)
  async setBroadcastFocus(
    @CurrentUser("sub") userId: string,
    @Param("id") id: string,
    @Body() body: SetBroadcastFocusDto,
  ) {
    const result = await this.roomService.setBroadcastFocus(
      userId,
      id,
      body?.matchId ?? null,
    );
    this.matchGateway.emitBroadcastFocus(id, result.focusMatchId);
    return result;
  }

  // ========================================
  // Room Actions
  // ========================================

  @Post(":id/join")
  @HttpCode(HttpStatus.OK)
  async joinRoom(
    @CurrentUser("sub") userId: string,
    @CurrentUser("username") username: string,
    @Param("id") roomId: string,
    @Body() body: JoinRoomBodyDto,
  ) {
    const result = await this.roomService.joinRoom(userId, {
      roomId,
      password: body.password,
      asSpectator: body.asSpectator,
    });
    await this.roomGateway.finalizeAtomicRoomSwitch(
      userId,
      username,
      (result as any).switchedFromRoomIds ?? [],
    );
    // 로비에 있는 사람들 목록에 바로 보이게 알린다(소켓 join-room 은 이미 참가자면 알리지 않음)
    this.roomGateway.announceExternalJoin(userId, result);
    return result;
  }

  @Post(":id/toggle-spectator")
  @HttpCode(HttpStatus.OK)
  async toggleSpectator(
    @CurrentUser("sub") userId: string,
    @Param("id") roomId: string,
  ) {
    return this.roomService.toggleSpectator(userId, roomId);
  }

  @Post(":id/leave")
  @HttpCode(HttpStatus.OK)
  async leaveRoom(
    @CurrentUser("sub") userId: string,
    @Param("id") roomId: string,
  ) {
    const result: any = await this.roomService.leaveRoom(userId, roomId);

    if (result?.roomDeleted) {
      if (result.disbanded) {
        // 방장 퇴장 해산 — 남은 참가자에게 알리고 목록에서도 지운다.
        this.roomGateway.notifyRoomDisbanded(roomId, userId);
      } else {
        this.roomGateway.broadcastRoomDelta("remove", roomId);
      }
      return result;
    }

    // 슬롯이 보존되지 않은 경우(실제 퇴장)에만 소켓으로 브로드캐스트.
    // 게임 진행 중 보존(preserved=true)이면 클라에 user-left를 보내지 않는다.
    if (!result?.preserved) {
      // 나간 사람의 소켓을 방에서 먼저 뺀다. 웹의 나가기 버튼은 이 REST 경로를 쓰는데
      // 예전에는 소켓을 빼지 않아, 다른 탭·기기에 열어 둔 로비가 채팅과 갱신을 계속
      // 받았다(2026-12 전수 점검 M-R6).
      this.roomGateway.detachUserFromRoom(roomId, userId);
      this.roomGateway.notifyRoomUpdate(roomId, "user-left", {
        userId,
        username: result?.username ?? "",
      });
      if (result?.newHostId) {
        this.roomGateway.notifyRoomUpdate(roomId, "host-changed", {
          newHostId: result.newHostId,
        });
        try {
          const updatedRoom = await this.roomService.getRoomById(roomId);
          this.roomGateway.notifyRoomUpdate(
            roomId,
            "room-updated",
            updatedRoom,
          );
        } catch {
          // The room may have been deleted between leave handling and refresh.
        }
      }
      this.roomGateway.broadcastRoomDelta("update", roomId);
    }

    return result;
  }

  @Delete(":id")
  @HttpCode(HttpStatus.OK)
  async closeRoom(
    @CurrentUser("sub") userId: string,
    @Param("id") roomId: string,
  ) {
    const result = await this.roomService.closeRoom(userId, roomId);
    // 방 삭제 → remove delta 전송
    this.roomGateway.broadcastRoomDelta("remove", roomId);
    return result;
  }

  // 토너먼트 완료 후 로비 복귀 (COMPLETED -> WAITING 리셋)
  @Post(":id/return-to-lobby")
  @HttpCode(HttpStatus.OK)
  async returnToLobby(
    @CurrentUser("sub") userId: string,
    @Param("id") roomId: string,
  ) {
    const result = await this.roomService.returnToLobby(userId, roomId);

    // 인메모리 상태 정리 (이미 완료된 상태지만 방어적으로)
    this.snakeDraftService.clearDraftState(roomId);
    this.auctionService.clearAuctionState(roomId);
    this.roleSelectionService.clearRoleSelectionState(roomId);

    // 로비 복귀 후 방 상태 변경 → update delta 전송
    this.roomGateway.broadcastRoomDelta("update", roomId);

    // room-updated 이벤트로 로비에 있는 모든 클라이언트에 갱신된 방 데이터 전송
    if (result.room) {
      this.roomGateway.notifyRoomUpdate(roomId, "room-updated", result.room);
    }

    return result;
  }

  @Post(":id/abort-to-lobby")
  @HttpCode(HttpStatus.OK)
  async abortToLobby(
    @CurrentUser("sub") userId: string,
    @Param("id") roomId: string,
  ) {
    await this.roomService.assertHost(userId, roomId);

    // Stop all active timers before deleting teams and picks in the database.
    // Otherwise an auction timeout can resolve against teams removed by abort.
    this.snakeDraftService.clearDraftState(roomId);
    this.auctionService.clearAuctionState(roomId);
    this.roleSelectionService.clearRoleSelectionState(roomId);

    this.snakeDraftGateway.cleanupRoom(roomId);
    this.auctionGateway.cleanupRoom(roomId);
    this.roleSelectionGateway.clearRoomTimer(roomId);

    const result = await this.roomService.abortActiveSession(userId, roomId);

    this.snakeDraftService.clearDraftState(roomId);
    this.auctionService.clearAuctionState(roomId);
    this.roleSelectionService.clearRoleSelectionState(roomId);

    this.snakeDraftGateway.cleanupRoom(roomId);
    this.auctionGateway.cleanupRoom(roomId);
    this.roleSelectionGateway.clearRoomTimer(roomId);

    const payload = {
      roomId,
      message: result.message,
      abortedBy: userId,
      abortedAt: new Date().toISOString(),
    };

    this.auctionGateway.emitSessionAborted(roomId, payload);
    this.snakeDraftGateway.emitSessionAborted(roomId, payload);
    this.roleSelectionGateway.emitSessionAborted(roomId, payload);
    this.matchGateway.emitSessionAborted(roomId, payload);

    // 세션 중단 후 방 상태 변경 → update delta 전송
    this.roomGateway.broadcastRoomDelta("update", roomId);
    return result;
  }

  @Delete(":id/participants/:participantId")
  async kickParticipant(
    @CurrentUser("sub") userId: string,
    @Param("id") roomId: string,
    @Param("participantId") participantId: string,
  ) {
    const { kickedUserId, ...result } = await this.roomService.kickParticipant(
      userId,
      roomId,
      participantId,
    );
    // 강퇴된 사람의 소켓을 방에서 뺀다. 예전에는 DB 의 참가자 행만 지워서, 강퇴된 뒤에도
    // 채팅과 갱신을 계속 받았다(2026-12 전수 점검 M-R6). 당사자에게는 room-kicked 를
    // 보내 웹이 로비에서 내보내게 한다. 남은 사람들에게 가는 participant-kicked 보다
    // 먼저 빼서, 당사자가 그 방송을 받지 않게 한다.
    this.roomGateway.detachUserFromRoom(roomId, kickedUserId, {
      event: "room-kicked",
    });
    // 강퇴 성공 → 방 안 클라이언트들에게 즉시 알림 (UI 갱신용)
    this.roomGateway.notifyRoomUpdate(roomId, "participant-kicked", {
      participantId,
    });
    // 방 목록의 참가자 수도 갱신
    this.roomGateway.broadcastRoomDelta("update", roomId);
    return result;
  }

  @Post(":id/ready")
  @HttpCode(HttpStatus.OK)
  async toggleReady(
    @CurrentUser("sub") userId: string,
    @Param("id") roomId: string,
  ) {
    return this.roomService.toggleReady(userId, roomId);
  }

  // ========================================
  // Chat
  // ========================================

  @Get(":id/messages")
  async getChatMessages(
    @CurrentUser("sub") userId: string,
    @Param("id") roomId: string,
    @Query() query: ChatMessagesQueryDto,
  ) {
    // 방 참여자만 채팅 메시지 조회 가능
    await this.roomService.assertParticipant(userId, roomId);
    return this.roomService.getChatMessages(
      roomId,
      query.limit ?? 50,
      query.offset ?? 0,
    );
  }

  @Post(":id/messages")
  @HttpCode(HttpStatus.CREATED)
  async sendMessage(
    @CurrentUser("sub") userId: string,
    @Param("id") roomId: string,
    @Body() body: SendRoomMessageDto,
  ) {
    return this.roomService.sendChatMessage(userId, roomId, body.content);
  }

  // ========================================
  // Snake Draft
  // ========================================

  // 드래프트를 "바꾸는" REST 경로(start·pick·auto-pick·complete)는 없앴다 — 화면은 소켓만
  // 쓰는데, 이 경로들은 소켓 핸들러가 잡는 락과 방송을 건너뛰었다. 자기 차례 팀장이 pick 을
  // 두 번 동시에 보내면 한 차례에 두 명을 가져갈 수 있었다(2026-12 전수 점검 M-R2).
  // 시작은 `/room` 의 start-game, 픽·자동픽·완료는 `/snake-draft` 소켓이 맡는다.
  // 아래 상태 조회는 소켓이 끊겼을 때 화면이 쓰는 읽기 전용 폴백이라 남긴다.

  @Get(":id/snake-draft/state")
  async getSnakeDraftState(@Param("id") roomId: string) {
    // **클라이언트 모양으로 돌려준다.** 전에는 내부 상태(`getDraftState`)를
    // 그대로 내보내서 소켓이 보내는 것과 모양이 달랐다 — `teams` 가 없고
    // `availablePlayers` 가 객체가 아니라 userId 배열이며 `status` 도 없다.
    // 소켓이 끊겨 이 경로로 떨어지면 드래프트 화면이 빈 팀으로 그려졌다.
    const state = await this.snakeDraftService.getClientDraftState(roomId);
    if (!state) {
      return { error: "Draft not started" };
    }
    return { state };
  }
}
