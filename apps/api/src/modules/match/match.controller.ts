import {
  Controller,
  Get,
  Post,
  Param,
  Body,
  Query,
  UseGuards,
  HttpCode,
  HttpStatus,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { CurrentUser } from "../auth/decorators/current-user.decorator";
import { MatchService } from "./match.service";
import { MatchResultFlowService } from "./match-result-flow.service";
import { MatchGateway } from "./match.gateway";
import {
  UserMatchesQueryDto,
  MatchHistoryQueryDto,
} from "./dto/match-query.dto";
import { ReportMatchResultDto } from "./dto/match-actions.dto";

@Controller("matches")
@UseGuards(JwtAuthGuard)
export class MatchController {
  constructor(
    private readonly matchService: MatchService,
    private readonly matchGateway: MatchGateway,
    private readonly resultFlow: MatchResultFlowService,
  ) {}

  // ========================================
  // User Matches
  // ========================================

  @Get("my")
  async getUserMatches(
    @CurrentUser("sub") userId: string,
    @Query() query: UserMatchesQueryDto,
  ) {
    return this.matchService.getUserMatches(userId, {
      status: query.status,
      limit: query.limit,
      offset: query.offset,
    });
  }

  // ========================================
  // Bracket Management
  // ========================================

  @Post("bracket/:roomId")
  @HttpCode(HttpStatus.CREATED)
  async generateBracket(
    @CurrentUser("sub") userId: string,
    @Param("roomId") roomId: string,
  ) {
    const bracket = await this.matchService.generateBracket(userId, roomId);

    // Emit bracket generation to all clients watching the room
    this.matchGateway.emitBracketGenerated(roomId, { bracket });

    return bracket;
  }

  @Get("bracket/:roomId")
  @Throttle({ default: { limit: 600, ttl: 60000 } })
  async getRoomMatches(@Param("roomId") roomId: string) {
    return this.matchService.getRoomMatches(roomId);
  }

  // ========================================
  // Match Management
  // ========================================

  @Get(":id")
  @Throttle({ default: { limit: 600, ttl: 60000 } })
  async findOne(@Param("id") id: string) {
    return this.matchService.findById(id);
  }

  @Post(":id/tournament-code")
  @HttpCode(HttpStatus.OK)
  async generateTournamentCode(
    @CurrentUser("sub") userId: string,
    @Param("id") matchId: string,
  ) {
    const code = await this.matchService.generateTournamentCode(
      userId,
      matchId,
    );

    // Emit tournament code to all clients watching the match
    this.matchGateway.emitTournamentCodeGenerated(matchId, { code });

    return { tournamentCode: code };
  }

  @Post(":id/start")
  @HttpCode(HttpStatus.OK)
  async startMatch(
    @CurrentUser("sub") userId: string,
    @Param("id") matchId: string,
  ) {
    const result = await this.matchService.startMatch(userId, matchId);

    // Emit match start to all clients watching the match and the bracket room
    await this.matchGateway.emitMatchStarted(matchId, {
      tournamentCode: result.tournamentCode ?? undefined,
    });
    if (result.roomId) {
      this.matchGateway.emitBroadcastFocus(result.roomId, matchId);
      this.matchGateway.emitBroadcastControl(result.roomId, {
        focusMatchId: matchId,
      });
    }

    return result;
  }

  @Post(":id/result")
  @HttpCode(HttpStatus.OK)
  async reportResult(
    @CurrentUser("sub") userId: string,
    @Param("id") matchId: string,
    @Body() body: ReportMatchResultDto,
  ) {
    // 기록 뒤 알림(경기 화면·대진표·방송·대회 종료)까지 한곳에서 — 결과창 자동 종료와 같이 쓴다
    return this.resultFlow.report(userId, matchId, body.winnerId);
  }

  // MVP·ACE 투표 API(`POST :id/vote`, `GET :id/votes`)는 없앴다 — 화면이 없어 아무도 쓰지
  // 않는데, 자기 투표 금지도 기간 제한도 없어 1표로 자동 판정(auto-mvp.util)을 덮어쓸 수
  // 있었다(2026-12 전수 점검 M-M2). MVP·ACE 는 경기 지표로 자동 판정한다.

  // ========================================
  // Match Details & Stats
  // ========================================

  @Get(":id/details")
  async getMatchDetails(@Param("id") matchId: string) {
    return this.matchService.getMatchDetails(matchId);
  }

  @Get(":id/participants")
  async getMatchParticipants(@Param("id") matchId: string) {
    return this.matchService.getMatchParticipants(matchId);
  }

  // ========================================
  // User Match History
  // ========================================

  @Get("user/:userId/history")
  async getUserMatchHistory(
    @Param("userId") userId: string,
    @Query() query: MatchHistoryQueryDto,
  ) {
    const limit = query.limit ?? 20;
    const offset = query.offset ?? 0;
    // 프로필 목록은 Riot 전적이 수집되지 않은(결과만 있는) 판까지 함께 받는다
    if (query.includeUncollected === "true") {
      return this.matchService.getUserMatchHistoryWithResults(
        userId,
        limit,
        offset,
      );
    }
    return this.matchService.getUserMatchHistory(userId, limit, offset);
  }

  /** Riot 전적 목록에서 Nexus 내전을 식별하기 위한 riotMatchId 전체 목록 */
  @Get("user/:userId/riot-match-ids")
  async getUserRiotMatchIds(@Param("userId") userId: string) {
    return this.matchService.getUserRiotMatchIds(userId);
  }

  /** Riot 전적 목록의 내전 판을 펼칠 때 쓰는 riotMatchId ↔ 넥서스 경기 ID 쌍 */
  @Get("user/:userId/internal-riot-matches")
  async getUserInternalRiotMatches(@Param("userId") userId: string) {
    return this.matchService.getUserInternalRiotMatches(userId);
  }
}
