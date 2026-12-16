import { Body, Controller, Get, Param, Put, UseGuards } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { IsObject } from "class-validator";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { CurrentUser } from "../auth/decorators/current-user.decorator";
import { HostTierAdjustmentService } from "../common/host-tier-adjustment.service";
import { RoomService } from "./room.service";
import { RoomGateway } from "./room.gateway";

/**
 * 라인별 조정 값. 모양 검사는 서비스(parse)가 한다 — 여기서는 객체인지만 본다.
 * (라인마다 null·빈 값이 섞여 오는 모양이라 중첩 DTO 로 받으면 전역 검증이 값을 지워 버린다)
 */
class SetTierAdjustmentDto {
  @IsObject()
  roleTiers!: Record<string, unknown>;
}

/**
 * 스트리머 방 전용 티어 조정 API (2026-12-16).
 * RoomController 에 넣지 않고 따로 둔다(RoomNudgeController 와 같은 이유 — 생성자를 늘리지 않는다).
 */
@Controller("rooms")
@UseGuards(JwtAuthGuard)
export class RoomTierAdjustController {
  constructor(
    private readonly adjustments: HostTierAdjustmentService,
    private readonly roomService: RoomService,
    private readonly roomGateway: RoomGateway,
  ) {}

  /** GET /api/rooms/:id/tier-adjustments — 방장이 이 방 참가자들에게 정해 둔 조정(userId 별) */
  @Get(":id/tier-adjustments")
  list(@Param("id") roomId: string, @CurrentUser("sub") userId: string) {
    return this.adjustments.listForRoom(userId, roomId);
  }

  /**
   * PUT /api/rooms/:id/tier-adjustments/:userId — 참가자 한 명의 라인별 티어를 정한다(전부 비우면 지움).
   * 저장한 뒤 방 전체에 새 방 정보를 보내 로비의 티어와 점수가 바로 바뀌게 한다.
   */
  @Put(":id/tier-adjustments/:userId")
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async set(
    @Param("id") roomId: string,
    @Param("userId") targetUserId: string,
    @CurrentUser("sub") userId: string,
    @Body() dto: SetTierAdjustmentDto,
  ) {
    const roleTiers = await this.adjustments.setForRoom(
      userId,
      roomId,
      targetUserId,
      dto.roleTiers,
    );
    try {
      const room = await this.roomService.getRoomById(roomId);
      this.roomGateway.server.to(roomId).emit("room-updated", room);
    } catch {
      // 알림 실패는 저장 결과에 영향을 주지 않는다 — 다음 갱신 때 반영된다
    }
    return { roleTiers };
  }
}

/**
 * 스트리머 개인 페이지에서 하는 티어 조정 (2026-12-17) — 방을 열지 않고도 내 방에서 내전을 뛴 사람의
 * 라인별 티어를 정해 둔다. 주소는 streamers 아래지만, 저장한 뒤 열려 있는 내 방 화면을 새로 고쳐야 해서
 * 방 모듈에 둔다(방 정보·방 소켓이 여기 있다).
 */
@Controller("streamers/me/tier-adjustments")
@UseGuards(JwtAuthGuard)
export class StreamerTierAdjustController {
  constructor(
    private readonly adjustments: HostTierAdjustmentService,
    private readonly roomService: RoomService,
    private readonly roomGateway: RoomGateway,
  ) {}

  /** GET /api/streamers/me/tier-adjustments — 내가 정해 둔 조정 전부(userId 별) */
  @Get()
  list(@CurrentUser("sub") userId: string) {
    return this.adjustments.listForHost(userId);
  }

  /**
   * PUT /api/streamers/me/tier-adjustments/:userId — 한 명의 라인별 티어를 정한다(전부 비우면 지움).
   * 그 사람이 지금 내 방에 들어와 있으면 그 방에도 새 방 정보를 보낸다.
   */
  @Put(":userId")
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async set(
    @Param("userId") targetUserId: string,
    @CurrentUser("sub") userId: string,
    @Body() dto: SetTierAdjustmentDto,
  ) {
    const { roleTiers, openRoomIds } = await this.adjustments.setForHost(
      userId,
      targetUserId,
      dto.roleTiers,
    );
    for (const roomId of openRoomIds) {
      try {
        const room = await this.roomService.getRoomById(roomId);
        this.roomGateway.server.to(roomId).emit("room-updated", room);
      } catch {
        // 알림 실패는 저장 결과에 영향을 주지 않는다 — 다음 갱신 때 반영된다
      }
    }
    return { roleTiers };
  }
}
