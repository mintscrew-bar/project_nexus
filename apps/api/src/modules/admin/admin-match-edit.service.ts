import { Injectable, Logger } from "@nestjs/common";
import { AdminAction } from "@nexus/database";
import { PrismaService } from "../prisma/prisma.service";
import { RankingService } from "../ranking/ranking.service";
import { MatchMedalService } from "../medal/match-medal.service";
import { TasksService } from "../tasks/tasks.service";
import {
  assertMatchNotAdvanced,
  MatchWinnerCorrectionService,
} from "../match-result/match-winner-correction.service";

/**
 * 관리자 내전 기록 정정 — 잘못된 매치 삭제, 승패 수정.
 *
 * 전적·승률·라인 기록·클랜 랭킹은 매치 기록에서 유저별로 다시 계산하는 구조라
 * (ranking.service updateRanking), 고친 뒤 그 판 참가자만 다시 계산하면 맞아진다.
 * 메달은 원장에 이미 들어가 있으므로 회수 줄을 따로 남겨 되돌린다.
 */
@Injectable()
export class AdminMatchEditService {
  private readonly logger = new Logger(AdminMatchEditService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly rankingService: RankingService,
    private readonly matchMedals: MatchMedalService,
    private readonly tasksService: TasksService,
    private readonly corrections: MatchWinnerCorrectionService,
  ) {}

  /**
   * 무효 매치를 통째로 지운다.
   *
   * 1. 그 판으로 지급된 메달을 전부 회수한다(메달 무효 처리 — 이후 정산에서도 빠진다).
   * 2. 매치와 딸린 기록(참가자·로스터·투표·칭찬 등, onDelete: Cascade)을 지운다.
   * 3. 참가자 전적·랭킹·챔피언 통계를 다시 계산한다.
   */
  async deleteMatch(matchId: string, adminId: string, memo: string) {
    const match = await this.corrections.loadMatch(matchId);
    await assertMatchNotAdvanced(this.prisma, match, "삭제");

    // 매치가 지워지면 로스터도 같이 지워지므로, 다시 계산할 사람을 먼저 모아 둔다.
    const userIds = await this.rosterUserIds(matchId);

    // 메달 회수 — 무효 기록(medal_match_voids)은 matchId 문자열로만 남아 매치를 지워도 유지된다.
    const medal = await this.matchMedals.voidMatch(
      matchId,
      adminId,
      `[매치 삭제] ${memo}`,
    );

    await this.prisma.$transaction(async (tx) => {
      // 신고의 매치 연결은 onDelete 지정이 없어 끊어 두고 지운다(신고 자체는 남긴다).
      await tx.userReport.updateMany({
        where: { matchId },
        data: { matchId: null },
      });
      await tx.match.delete({ where: { id: matchId } });

      // 지운 뒤에도 복구 판단을 할 수 있게 핵심 정보를 감사 로그에 남긴다.
      await tx.adminAuditLog.create({
        data: {
          adminId,
          action: AdminAction.MATCH_DELETE,
          targetType: "match",
          targetId: matchId,
          details: {
            memo,
            roomId: match.roomId,
            roomName: match.roomName,
            bracketRound: match.bracketRound,
            teamA: match.teamAName,
            teamB: match.teamBName,
            winner: match.winnerName,
            riotMatchId: match.riotMatchId,
            completedAt: match.completedAt?.toISOString() ?? null,
            participants: userIds,
            medalClawed: medal.clawed,
          },
        },
      });
    });

    await this.recomputeFor(userIds, { championStats: true });
    return {
      ok: true,
      medalClawed: medal.clawed,
      affectedUsers: userIds.length,
    };
  }

  /**
   * 승패를 반대로 고친다. 이긴 팀을 상대 팀으로 바꾼다.
   * 실제 처리(메달 옮기기·랭킹 재계산)는 기록 대조와 같이 쓰는 MatchWinnerCorrectionService 가 한다.
   */
  async changeWinner(
    matchId: string,
    winnerSlot: "A" | "B",
    adminId: string,
    memo: string,
  ) {
    const result = await this.corrections.changeWinner(matchId, winnerSlot, {
      kind: "admin",
      adminId,
      memo,
    });
    return {
      ok: true,
      winnerName: result.winnerName,
      medalClawed: result.medalClawed,
      medalGranted: result.medalGranted,
    };
  }

  // ── 내부 도우미 ─────────────────────────────────────────────────────────────

  private async rosterUserIds(matchId: string): Promise<string[]> {
    const rows = await this.prisma.matchRosterSnapshot.findMany({
      where: { matchId, userId: { not: null } },
      select: { userId: true },
    });
    return [...new Set(rows.map((row) => row.userId!))];
  }

  /**
   * 참가자 전적·랭킹(라인 기록·클랜 랭킹 포함)을 다시 계산한다.
   * 매치를 지운 경우엔 Riot 참가자 기록도 사라졌으니 챔피언 통계도 다시 계산한다.
   * 실패해도 정정 자체는 끝났으므로 경고만 남긴다(관리자 "랭킹 전체 재계산"으로 복구 가능).
   */
  private async recomputeFor(
    userIds: string[],
    opts: { championStats: boolean },
  ) {
    for (const userId of userIds) {
      try {
        await this.rankingService.updateRanking(userId);
        if (opts.championStats) {
          await this.tasksService.runMatchStatsCompute(userId);
        }
      } catch (error) {
        this.logger.warn(`전적 재계산 실패 userId=${userId}: ${error}`);
      }
    }
  }
}
