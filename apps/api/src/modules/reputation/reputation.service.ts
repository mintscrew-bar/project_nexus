import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  ConflictException,
} from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { ReportReason, ReportStatus } from "../community/community.types";
import { DiscordAdminAlertService } from "../discord/discord-admin-alert.service";
import { MatchStatus, UserRole } from "@nexus/database";
import { resolveMatchMembers } from "../match/match-roster.util";
import { summarizeCommendations } from "./commendation.service";

export interface SubmitRatingDto {
  targetUserId: string;
  matchId: string;
  skillRating: number; // 1-5
  attitudeRating: number; // 1-5
  communicationRating: number; // 1-5
  comment?: string;
}

export interface SubmitReportDto {
  targetUserId: string;
  matchId?: string;
  /** 클랜 채팅 메시지 신고 시 첨부 (DB에 저장해 관리자가 맥락 확인 가능) */
  clanChatMessageId?: string;
  reason: ReportReason;
  description: string;
}

/** 자동 임시 제한에 필요한, 24시간 안에 신고한 서로 다른 사람 수 */
const AUTO_RESTRICT_REPORTER_THRESHOLD = 5;

@Injectable()
export class ReputationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly adminAlerts: DiscordAdminAlertService,
  ) {}

  // ========================================
  // Rating System
  // ========================================

  async submitRating(reporterId: string, dto: SubmitRatingDto) {
    // Validate ratings are 1-5
    if (
      dto.skillRating < 1 ||
      dto.skillRating > 5 ||
      dto.attitudeRating < 1 ||
      dto.attitudeRating > 5 ||
      dto.communicationRating < 1 ||
      dto.communicationRating > 5
    ) {
      throw new BadRequestException("Ratings must be between 1 and 5");
    }

    // Cannot rate yourself
    if (reporterId === dto.targetUserId) {
      throw new BadRequestException("Cannot rate yourself");
    }

    // Verify match exists
    const match = await this.prisma.match.findUnique({
      where: { id: dto.matchId },
      include: {
        teamA: { include: { members: true } },
        teamB: { include: { members: true } },
        // 방이 정리되면 팀·팀멤버가 사라진다. 스냅샷이 유일한 참가자 근거다.
        rosterSnapshots: true,
      },
    });

    if (!match) {
      throw new NotFoundException("Match not found");
    }

    if (match.status !== MatchStatus.COMPLETED) {
      throw new BadRequestException("완료된 매치만 평가할 수 있습니다.");
    }

    // Verify both users were in the match
    const allMembers = resolveMatchMembers(match).map(
      (member) => member.userId,
    );

    if (
      !allMembers.includes(reporterId) ||
      !allMembers.includes(dto.targetUserId)
    ) {
      throw new ForbiddenException(
        "해당 경기에 참여한 유저만 서로 평가할 수 있습니다.",
      );
    }

    // Check if already rated
    const existingRating = await this.prisma.userRating.findUnique({
      where: {
        reporterId_targetUserId_matchId: {
          reporterId,
          targetUserId: dto.targetUserId,
          matchId: dto.matchId,
        },
      },
    });

    if (existingRating) {
      throw new ConflictException("You already rated this user for this match");
    }

    // Create rating
    const rating = await this.prisma.userRating.create({
      data: {
        reporterId,
        targetUserId: dto.targetUserId,
        matchId: dto.matchId,
        skillRating: dto.skillRating,
        attitudeRating: dto.attitudeRating,
        communicationRating: dto.communicationRating,
        comment: dto.comment,
      },
    });

    // Update user's reputation stats
    await this.updateUserReputationStats(dto.targetUserId);

    return rating;
  }

  async getUserRatings(userId: string, limit = 10) {
    return this.prisma.userRating.findMany({
      where: { targetUserId: userId },
      include: {
        reporter: {
          select: {
            id: true,
            username: true,
            avatar: true,
          },
        },
        match: {
          select: {
            id: true,
            createdAt: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
      take: limit,
    });
  }

  async getUserReputationStats(userId: string) {
    const [ratings, commendationMap] = await Promise.all([
      this.prisma.userRating.findMany({
        where: { targetUserId: userId },
      }),
      // 평판 표시는 칭찬으로 바뀌었다. 별점 필드는 옛 화면 호환용으로 남긴다.
      summarizeCommendations(this.prisma, [userId]),
    ]);
    const commendations = commendationMap.get(userId) ?? {
      total: 0,
      topTags: [],
    };

    if (ratings.length === 0) {
      return {
        totalRatings: 0,
        averageSkill: 0,
        averageAttitude: 0,
        averageCommunication: 0,
        overallAverage: 0,
        commendations,
      };
    }

    const avgSkill =
      ratings.reduce(
        (sum: number, r: (typeof ratings)[number]) => sum + r.skillRating,
        0,
      ) / ratings.length;
    const avgAttitude =
      ratings.reduce(
        (sum: number, r: (typeof ratings)[number]) => sum + r.attitudeRating,
        0,
      ) / ratings.length;
    const avgCommunication =
      ratings.reduce(
        (sum: number, r: (typeof ratings)[number]) =>
          sum + r.communicationRating,
        0,
      ) / ratings.length;

    const overall = (avgSkill + avgAttitude + avgCommunication) / 3;

    return {
      totalRatings: ratings.length,
      averageSkill: parseFloat(avgSkill.toFixed(2)),
      averageAttitude: parseFloat(avgAttitude.toFixed(2)),
      averageCommunication: parseFloat(avgCommunication.toFixed(2)),
      overallAverage: parseFloat(overall.toFixed(2)),
      commendations,
    };
  }

  private async updateUserReputationStats(userId: string) {
    const stats = await this.getUserReputationStats(userId);

    // Update user record with reputation stats
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        reputationScore: stats.overallAverage,
      },
    });
  }

  // ========================================
  // Report System
  // ========================================

  async submitReport(reporterId: string, dto: SubmitReportDto) {
    // Cannot report yourself
    if (reporterId === dto.targetUserId) {
      throw new BadRequestException("Cannot report yourself");
    }

    // Validate description
    if (!dto.description || dto.description.trim().length === 0) {
      throw new BadRequestException("Description is required");
    }

    if (dto.description.length > 1000) {
      throw new BadRequestException(
        "Description too long (max 1000 characters)",
      );
    }

    // 매치가 제공된 경우 존재 여부 확인
    if (dto.matchId) {
      const match = await this.prisma.match.findUnique({
        where: { id: dto.matchId },
      });

      if (!match) {
        throw new NotFoundException("Match not found");
      }
    }

    // 클랜 채팅 메시지가 제공된 경우 존재 여부 확인
    if (dto.clanChatMessageId) {
      const clanMsg = await this.prisma.clanChatMessage.findUnique({
        where: { id: dto.clanChatMessageId },
      });

      if (!clanMsg) {
        throw new NotFoundException("Clan chat message not found");
      }
    }

    // Check for duplicate reports (same reporter, target, and reason within 24h)
    const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const existingReport = await this.prisma.userReport.findFirst({
      where: {
        reporterId,
        targetUserId: dto.targetUserId,
        reason: dto.reason,
        createdAt: { gte: oneDayAgo },
      },
    });

    if (existingReport) {
      throw new ConflictException(
        "You already reported this user for this reason recently",
      );
    }

    // 신고 생성 (클랜 채팅 메시지 ID 포함)
    const report = await this.prisma.userReport.create({
      data: {
        reporterId,
        targetUserId: dto.targetUserId,
        matchId: dto.matchId,
        clanChatMessageId: dto.clanChatMessageId,
        reason: dto.reason,
        description: dto.description.trim(),
        status: ReportStatus.PENDING,
      },
      include: {
        reporter: {
          select: {
            id: true,
            username: true,
          },
        },
        target: {
          select: {
            id: true,
            username: true,
          },
        },
        // 클랜 채팅 메시지 내용도 함께 반환
        clanChatMessage: {
          select: {
            id: true,
            content: true,
            createdAt: true,
          },
        },
      },
    });

    // Check if user should be auto-banned (multiple reports)
    await this.checkAutoModeration(dto.targetUserId);

    await this.adminAlerts.notifyReportSubmitted({
      reportId: report.id,
      reportType: "USER",
      reporterId: report.reporter.id,
      reporterName: report.reporter.username,
      targetId: report.target.id,
      targetName: report.target.username,
      reason: report.reason,
    });

    return report;
  }

  // ========================================
  // Auto-Moderation
  // ========================================

  private async checkAutoModeration(userId: string) {
    // 이미 밴/제한 중인 유저는 중복 처리 생략
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        role: true,
        isBanned: true,
        isRestricted: true,
        restrictedUntil: true,
      },
    });
    if (!user) return;
    // 운영진은 자동 제한 대상이 아니다. 신고는 그대로 접수돼 운영 채널에 뜨고,
    // 조치는 다른 운영자가 판단한다 — 신고 몇 건으로 운영 계정이 잠기면
    // 그 신고를 처리할 사람이 없어진다.
    if (user.role === UserRole.ADMIN || user.role === UserRole.MODERATOR) {
      return;
    }
    // 제재는 기한이 지나면 효력 없음 — 만료된 제재는 활성으로 간주하지 않음
    const restrictionActive =
      user.isRestricted &&
      (!user.restrictedUntil || user.restrictedUntil > new Date());
    if (user.isBanned || restrictionActive) return;

    const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);

    // 24시간 내 PENDING 신고를 낸 "서로 다른 사람" 수.
    // 신고 건수로 세면 한 사람이 사유만 바꿔 5번 내는 것으로 임계값을 채운다
    // (중복 검사가 신고자·대상·사유 조합이라 사유가 다르면 따로 접수된다).
    const recentReporters = await this.prisma.userReport.findMany({
      where: {
        targetUserId: userId,
        status: ReportStatus.PENDING,
        createdAt: { gte: oneDayAgo },
      },
      distinct: ["reporterId"],
      select: { reporterId: true },
    });

    // 5명 이상 → 영구 밴 대신 24시간 임시 제한 (관리자 검토 후 결정)
    // 허위 신고·집단 신고로 인한 무고한 유저 피해 방지
    if (recentReporters.length >= AUTO_RESTRICT_REPORTER_THRESHOLD) {
      const restrictedUntil = new Date(Date.now() + 24 * 60 * 60 * 1000);
      await this.prisma.user.update({
        where: { id: userId },
        data: {
          isRestricted: true,
          restrictedUntil,
        },
      });
      // 임시 제한 자동 해제는 tasks.service.ts의 Cron이 처리
      // 관리자는 신고 목록을 검토 후 수동으로 밴/해제를 결정해야 함
    }
  }
}
