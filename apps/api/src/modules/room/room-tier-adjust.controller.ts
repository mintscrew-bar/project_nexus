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
