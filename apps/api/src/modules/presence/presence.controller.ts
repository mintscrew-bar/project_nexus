import {
  Controller,
  Get,
  Put,
  Body,
  Param,
  UseGuards,
  HttpCode,
  HttpStatus,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { CurrentUser } from "../auth/decorators/current-user.decorator";
import { PresenceService } from "./presence.service";
import { PresenceGateway } from "./presence.gateway";
import { UserStatus } from "@nexus/database";
import { UpdateMyStatusDto } from "./dto/update-my-status.dto";

@Controller("presence")
export class PresenceController {
  constructor(
    private readonly presenceService: PresenceService,
    private readonly presenceGateway: PresenceGateway,
  ) {}

  @Get("me")
  @Throttle({ default: { limit: 120, ttl: 60000 } })
  @UseGuards(JwtAuthGuard)
  async getMyStatus(@CurrentUser("sub") userId: string) {
    return this.presenceService.getUserStatus(userId);
  }

  @Put("me")
  @Throttle({ default: { limit: 120, ttl: 60000 } })
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async updateMyStatus(
    @CurrentUser("sub") userId: string,
    @Body() body: UpdateMyStatusDto,
  ) {
    const status = body.status === "AWAY" ? UserStatus.AWAY : UserStatus.ONLINE;

    await this.presenceService.updateStatus(userId, status);
    await this.presenceGateway.notifyStatusChange(userId, status);

    return { status };
  }

  @Get("user/:userId")
  @UseGuards(JwtAuthGuard)
  async getUserStatus(@Param("userId") userId: string) {
    return this.presenceService.getUserStatus(userId);
  }

  @Get("friends")
  @Throttle({ default: { limit: 300, ttl: 60000 } })
  @UseGuards(JwtAuthGuard)
  async getFriendsStatuses(@CurrentUser("sub") userId: string) {
    return this.presenceService.getFriendsStatuses(userId);
  }

  /** 클랜원 접속 상태 — 앱 클랜 홈 멤버 칸. 친구창처럼 30초마다 다시 묻는다 */
  @Get("clan/:clanId")
  @Throttle({ default: { limit: 120, ttl: 60000 } })
  @UseGuards(JwtAuthGuard)
  async getClanMemberStatuses(
    @CurrentUser("sub") userId: string,
    @Param("clanId") clanId: string,
  ) {
    return this.presenceService.getClanMemberStatuses(userId, clanId);
  }

  @Get("online")
  @UseGuards(JwtAuthGuard)
  async getOnlineUsers() {
    const onlineUserIds = this.presenceService.getOnlineUserIds();
    return { count: onlineUserIds.length, userIds: onlineUserIds };
  }
}
