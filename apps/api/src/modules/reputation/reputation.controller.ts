import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  UseGuards,
  HttpCode,
  HttpStatus,
} from "@nestjs/common";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { CurrentUser } from "../auth/decorators/current-user.decorator";
import { ReputationService } from "./reputation.service";
import { CommendationService } from "./commendation.service";
import { SubmitCommendationsDto, SubmitReportDto } from "./dto";

@Controller("reputation")
export class ReputationController {
  constructor(
    private readonly reputationService: ReputationService,
    private readonly commendationService: CommendationService,
  ) {}

  // ========================================
  // Commendation (경기 뒤 칭찬)
  // ========================================

  /** 아직 칭찬 창을 안 끝낸 가장 최근 경기 (없으면 null) */
  @Get("commendations/pending")
  @UseGuards(JwtAuthGuard)
  async getPendingCommendation(@CurrentUser("sub") userId: string) {
    return this.commendationService.getPending(userId);
  }

  /** 칭찬 제출 — 빈 목록이면 건너뛰기 */
  @Post("commendations")
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.CREATED)
  async submitCommendations(
    @CurrentUser("sub") userId: string,
    @Body() dto: SubmitCommendationsDto,
  ) {
    return this.commendationService.submit(userId, dto);
  }

  // ========================================
  // Rating System
  // ========================================

  @Get("users/:userId/stats")
  async getUserStats(@Param("userId") userId: string) {
    return this.reputationService.getUserReputationStats(userId);
  }

  // ========================================
  // Report System
  // ========================================

  @Post("reports")
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.CREATED)
  async submitReport(
    @CurrentUser("sub") userId: string,
    @Body() dto: SubmitReportDto,
  ) {
    return this.reputationService.submitReport(userId, dto);
  }

  // 신고 처리·정지·신고 통계는 /admin 경로(역할 확인 + 감사 로그)로만 한다.
  // 이 컨트롤러에 있던 옛 관리 경로는 2026-12 보안 점검에서 지웠다(reputation.routes.spec.ts).
}
