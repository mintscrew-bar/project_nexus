import { Throttle } from "@nestjs/throttler";
import {
  Controller,
  Get,
  Post,
  Param,
  Query,
  UseGuards,
  HttpCode,
  HttpStatus,
} from "@nestjs/common";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { RolesGuard } from "../auth/guards/roles.guard";
import { Roles } from "../auth/decorators/roles.decorator";
import { UserRole } from "@nexus/database";
import { RankingService } from "./ranking.service";
import { RankingQueryDto } from "./dto/ranking-query.dto";

@Controller("ranking")
export class RankingController {
  constructor(private readonly rankingService: RankingService) {}

  /**
   * 글로벌 랭킹 (페이지네이션, 내전 1판 이상). q 를 주면 닉네임·소환사명으로 거르고,
   * role 을 주면 그 라인으로 뛴 경기만 모은 라인별 랭킹을 준다.
   */
  @Get("global")
  async getGlobalRanking(@Query() query: RankingQueryDto) {
    return this.rankingService.getGlobalRanking(
      query.page,
      query.limit,
      query.q,
      query.role,
    );
  }

  /**
   * 클랜 내 랭킹
   */
  @Get("clan/:clanId")
  async getClanRanking(
    @Param("clanId") clanId: string,
    @Query() query: RankingQueryDto,
  ) {
    return this.rankingService.getClanRanking(clanId, query.page, query.limit);
  }

  /**
   * 특정 유저의 글로벌 + 클랜 순위
   */
  @Get("user/:userId")
  async getUserRanking(@Param("userId") userId: string) {
    return this.rankingService.getUserRanking(userId);
  }

  /**
   * 특정 유저의 내전 점수 흐름 — 최근 30판, 판마다 그 판이 끝난 뒤의 점수
   */
  @Get("user/:userId/score-history")
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  async getUserScoreHistory(@Param("userId") userId: string) {
    return this.rankingService.getUserScoreHistory(userId);
  }

  /**
   * 전체 랭킹 재계산 (관리자 전용)
   */
  @Post("recalculate")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @HttpCode(HttpStatus.OK)
  async recalculateAllRankings() {
    return this.rankingService.recalculateAllRankings();
  }
}
