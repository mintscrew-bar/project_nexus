import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { ReportReason, ReportStatus } from "../community/community.types";
import { DiscordAdminAlertService } from "../discord/discord-admin-alert.service";
import { UserRole } from "@nexus/database";
import { summarizeCommendations } from "./commendation.service";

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

  // 옛 별점 평가(`submitRating`·`getUserRatings`)는 없앴다 — 경기 뒤 평가는 칭찬
  // (CommendationService)으로 바뀌어 화면이 쓰지 않는다. 조회 쪽은 로그인 없이 평가자
  // 신원을 내주고 limit 상한도 없었다(2026-12 전수 점검 L-A9).
  // 이미 쌓인 별점은 아래 통계 조회가 계속 읽는다.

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
