import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { AdminAction, MedalReason, Prisma } from "@nexus/database";
import { PrismaService } from "../prisma/prisma.service";
import { RankingService } from "../ranking/ranking.service";
import { MatchMedalService } from "../medal/match-medal.service";
import { MedalService } from "../medal/medal.service";
import { NotificationService } from "../notification/notification.service";
import { resolveWinnerSlot } from "../match/match-roster.util";

/** 승패 수정·대조 판단에 쓰는 매치 필드 */
export const WINNER_EDIT_MATCH_SELECT = {
  id: true,
  isInternal: true,
  status: true,
  roomId: true,
  roomName: true,
  roomHostId: true,
  round: true,
  bracketRound: true,
  seriesId: true,
  riotMatchId: true,
  completedAt: true,
  teamAId: true,
  teamBId: true,
  teamAIdSnapshot: true,
  teamBIdSnapshot: true,
  teamAName: true,
  teamBName: true,
  winnerId: true,
  winnerIdSnapshot: true,
  winnerName: true,
  resultCheck: true,
  series: { select: { id: true, bestOf: true } },
} as const;

export type WinnerEditMatch = {
  id: string;
  isInternal: boolean;
  status: string;
  roomId: string | null;
  roomName: string | null;
  roomHostId?: string | null;
  round: number | null;
  bracketRound: string | null;
  seriesId: string | null;
  riotMatchId: string | null;
  completedAt: Date | null;
  teamAId: string | null;
  teamBId: string | null;
  teamAIdSnapshot: string | null;
  teamBIdSnapshot: string | null;
  teamAName: string | null;
  teamBName: string | null;
  winnerId: string | null;
  winnerIdSnapshot: string | null;
  winnerName: string | null;
  resultCheck?: unknown;
  series: { id: string; bestOf: number } | null;
};

/** 승패를 뒷받침하는 기록의 출처 — Riot 공식 기록 | 방장 넥서스 앱의 롤 결과창 */
export type ResultRecordSource = "riot" | "client";

/** 누가 승패를 고치는가 — 관리자(사유 기록) | 기록 대조(자동) */
export type WinnerChangeBy =
  | { kind: "admin"; adminId: string; memo: string }
  | { kind: "record"; source: ResultRecordSource };

/** Match.resultCheck 에 남기는 값 */
export type ResultCheck = {
  state: "corrected" | "conflict";
  source: ResultRecordSource;
  at: string;
  /** 입력돼 있던 승리 팀 이름 */
  from: string | null;
  /** 기록의 승리 팀 이름 */
  to: string | null;
  /** 자동으로 못 고친 까닭(conflict 일 때) */
  reason?: string;
};

const SOURCE_LABEL: Record<ResultRecordSource, string> = {
  riot: "Riot 기록",
  client: "방장 앱 결과창",
};

/**
 * 대진표가 이 판 결과로 이미 다음으로 넘어갔으면 막는다.
 *
 * - 다전제(bestOf > 1) 세트는 시리즈 점수·다음 세트와 얽혀 있어 한 판만 고치면 어긋난다.
 * - 이 판 승자가 같은 방의 더 뒤 라운드 경기에 올라가 있으면, 그 경기를 먼저 정리해야 한다.
 * 방이 지워진 판(roomId 없음)은 대진표가 남아 있지 않아 따질 것이 없다.
 */
export async function assertMatchNotAdvanced(
  prisma: Pick<PrismaService, "match">,
  match: WinnerEditMatch,
  label: string,
): Promise<void> {
  if (match.series && match.series.bestOf > 1) {
    throw new BadRequestException(
      `다전제(${match.series.bestOf}판) 세트는 ${label}할 수 없습니다. 시리즈 점수와 다음 세트가 어긋납니다.`,
    );
  }
  if (!match.roomId || match.round === null || !match.winnerId) return;

  const advanced = await prisma.match.count({
    where: {
      roomId: match.roomId,
      id: { not: match.id },
      round: { gt: match.round },
      OR: [{ teamAId: match.winnerId }, { teamBId: match.winnerId }],
    },
  });
  if (advanced > 0) {
    throw new BadRequestException(
      `이 경기의 승자가 이미 다음 라운드에 올라가 있어 ${label}할 수 없습니다. 뒤 경기를 먼저 정리해 주세요.`,
    );
  }
}

/**
 * 내전 승패 정정 — 관리자 수정과 기록 대조(자동)가 같이 쓴다.
 *
 * 전적·승률·라인 기록·클랜 랭킹은 매치 기록에서 유저별로 다시 계산하는 구조라
 * (ranking.service updateRanking), 고친 뒤 그 판 참가자만 다시 계산하면 맞아진다.
 * 메달은 원장에 이미 들어가 있으므로 회수 줄을 따로 남겨 되돌린다.
 *
 * 기록 대조(사용자 결정 2026-12-18): 승패는 손으로 입력하는데 잘못 누르는 일이 있다.
 * Riot 기록이나 방장 앱 결과창이 붙으면 그 승리 팀을 따른다 — 다르면 자동으로 고치고,
 * 대진이 이미 넘어가 못 고치면 「승패 불일치」로 표시만 한다(Match.resultCheck).
 */
@Injectable()
export class MatchWinnerCorrectionService {
  private readonly logger = new Logger(MatchWinnerCorrectionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly rankingService: RankingService,
    private readonly matchMedals: MatchMedalService,
    private readonly medalService: MedalService,
    @Optional() private readonly notifications?: NotificationService,
  ) {}

  async loadMatch(matchId: string): Promise<WinnerEditMatch> {
    const match = (await this.prisma.match.findUnique({
      where: { id: matchId },
      select: WINNER_EDIT_MATCH_SELECT,
    })) as WinnerEditMatch | null;
    if (!match || !match.isInternal) {
      throw new NotFoundException("내전 기록을 찾을 수 없습니다.");
    }
    return match;
  }

  /**
   * 승패를 반대로 고친다. 이긴 팀을 상대 팀으로 바꾼다.
   *
   * 메달: 잘못 이긴 쪽이 받은 승리 메달은 회수하고, 실제로 이긴 쪽에는 승리 메달을 준다.
   * MVP·ACE 는 Riot 기록(참가자 win)으로 정하므로 건드리지 않는다.
   */
  async changeWinner(
    matchId: string,
    winnerSlot: "A" | "B",
    by: WinnerChangeBy,
  ) {
    const match = await this.loadMatch(matchId);
    if (match.status !== "COMPLETED") {
      throw new BadRequestException("끝난 경기만 승패를 수정할 수 있습니다.");
    }
    const currentSlot = resolveWinnerSlot(match);
    if (currentSlot === winnerSlot) {
      throw new BadRequestException(
        "이미 그 팀이 이긴 것으로 기록돼 있습니다.",
      );
    }
    await assertMatchNotAdvanced(this.prisma, match, "승패 수정");

    const next =
      winnerSlot === "A"
        ? {
            winnerId: match.teamAId,
            winnerIdSnapshot: match.teamAIdSnapshot,
            winnerName: match.teamAName,
          }
        : {
            winnerId: match.teamBId,
            winnerIdSnapshot: match.teamBIdSnapshot,
            winnerName: match.teamBName,
          };
    if (!next.winnerIdSnapshot && !next.winnerId) {
      throw new BadRequestException(
        "그 팀의 정보가 남아 있지 않아 바꿀 수 없습니다.",
      );
    }

    // 기록 대조로 고쳤으면 그 사실을 남기고, 관리자가 직접 고쳤으면 남아 있던 대조 표시를 지운다
    // (불일치로 표시된 판을 사람이 정리한 것이다).
    const resultCheck: ResultCheck | typeof Prisma.DbNull =
      by.kind === "record"
        ? {
            state: "corrected",
            source: by.source,
            at: new Date().toISOString(),
            from: match.winnerName,
            to: next.winnerName,
          }
        : Prisma.DbNull;
    const memo =
      by.kind === "admin"
        ? by.memo
        : `${SOURCE_LABEL[by.source]}과 입력된 승패가 달라 자동 수정`;

    await this.prisma.$transaction(async (tx) => {
      // 읽은 승패 그대로일 때만 바꾼다. 같은 판을 두 요청이 동시에 고치면(수집 재시도가 겹치거나
      // 관리자 수정과 겹칠 때) 둘 다 통과해 승리 메달을 두 번 옮기게 된다 — 뒤에 온 쪽은 여기서 멈춘다.
      const changed = await tx.match.updateMany({
        where: {
          id: matchId,
          winnerId: match.winnerId,
          winnerIdSnapshot: match.winnerIdSnapshot,
        },
        data: {
          ...next,
          ...(by.kind === "record" || match.resultCheck ? { resultCheck } : {}),
        },
      });
      if (changed.count === 0) {
        throw new ConflictException(
          "다른 요청이 방금 이 경기의 승패를 바꿨습니다. 다시 확인해 주세요.",
        );
      }
      // 단판 시리즈는 시리즈 승자도 같이 맞춘다(다전제는 assertMatchNotAdvanced 에서 막는다).
      if (match.seriesId && next.winnerId) {
        await tx.matchSeries.update({
          where: { id: match.seriesId },
          data: { winnerId: next.winnerId },
        });
      }
      if (by.kind === "admin") {
        await tx.adminAuditLog.create({
          data: {
            adminId: by.adminId,
            action: AdminAction.MATCH_RESULT_EDIT,
            targetType: "match",
            targetId: matchId,
            details: {
              memo: by.memo,
              from: match.winnerName,
              to: next.winnerName,
              roomName: match.roomName,
            },
          },
        });
      }
    });

    const medal = await this.fixWinMedals(matchId, winnerSlot, {
      memo,
      ...(by.kind === "admin"
        ? { adminId: by.adminId }
        : { source: by.source }),
    });

    const userIds = await this.rosterUserIds(matchId);
    await this.recomputeRankings(userIds);
    return {
      ok: true,
      winnerName: next.winnerName,
      medalClawed: medal.clawed,
      medalGranted: medal.granted,
      userIds,
      match,
    };
  }

  /**
   * 기록의 승리 팀(넥서스 팀 id)을 입력된 승패와 대조한다.
   *
   * @returns same(같음) · corrected(자동으로 고침) · conflict(달랐지만 못 고쳐 표시만) · skipped(대조할 수 없음)
   */
  async reconcileWithRecord(
    matchId: string,
    recordWinnerTeamId: string | null | undefined,
    source: ResultRecordSource,
  ): Promise<"same" | "corrected" | "conflict" | "skipped"> {
    if (!recordWinnerTeamId) return "skipped";
    const match = (await this.prisma.match.findUnique({
      where: { id: matchId },
      select: WINNER_EDIT_MATCH_SELECT,
    })) as WinnerEditMatch | null;
    if (!match || !match.isInternal || match.status !== "COMPLETED") {
      return "skipped";
    }

    const recordSlot =
      recordWinnerTeamId === match.teamAId ||
      recordWinnerTeamId === match.teamAIdSnapshot
        ? "A"
        : recordWinnerTeamId === match.teamBId ||
            recordWinnerTeamId === match.teamBIdSnapshot
          ? "B"
          : null;
    const currentSlot = resolveWinnerSlot(match);
    if (!recordSlot || !currentSlot) return "skipped";
    if (recordSlot === currentSlot) return "same";

    const recordWinnerName =
      recordSlot === "A" ? match.teamAName : match.teamBName;
    const room = match.roomName ? `「${match.roomName}」` : "내전";
    const link = match.roomId
      ? `/lol/tournaments/${match.roomId}/bracket`
      : undefined;

    try {
      const changed = await this.changeWinner(matchId, recordSlot, {
        kind: "record",
        source,
      });
      this.logger.warn(
        `[resultCheck] ${SOURCE_LABEL[source]}에 맞춰 승패 자동 수정 matchId=${matchId} ${match.winnerName} → ${recordWinnerName}`,
      );
      await this.notify(
        [...new Set([...changed.userIds, match.roomHostId ?? ""])],
        {
          title: "승패를 바로잡았어요",
          message: `${room} 경기의 승패가 ${SOURCE_LABEL[source]}과 달라 고쳤어요. 승리 팀: ${recordWinnerName ?? "상대 팀"}`,
          link,
          data: { matchId, resultCheck: "corrected", source },
        },
      );
      return "corrected";
    } catch (error) {
      if (!(error instanceof BadRequestException)) throw error;
      const previous = match.resultCheck as ResultCheck | null | undefined;
      const already =
        previous?.state === "conflict" && previous.to === recordWinnerName;
      const check: ResultCheck = {
        state: "conflict",
        source,
        at: new Date().toISOString(),
        from: match.winnerName,
        to: recordWinnerName,
        reason: error.message,
      };
      if (already) return "conflict";

      await this.prisma.match.update({
        where: { id: matchId },
        data: { resultCheck: check },
      });
      this.logger.warn(
        `[resultCheck] 승패 불일치 — 자동 수정 불가 matchId=${matchId} 입력=${match.winnerName} ${SOURCE_LABEL[source]}=${recordWinnerName}: ${error.message}`,
      );
      await this.notify([match.roomHostId ?? ""], {
        title: "승패가 기록과 달라요",
        message: `${room} 경기는 ${SOURCE_LABEL[source]}으로는 ${recordWinnerName ?? "상대 팀"} 승리인데 ${match.winnerName ?? "다른 팀"} 승리로 입력돼 있어요. 대진이 이미 다음으로 넘어가 자동으로 고치지 못했어요.`,
        link,
        data: { matchId, resultCheck: "conflict", source },
      });
      return "conflict";
    }
  }

  // ── 내부 도우미 ─────────────────────────────────────────────────────────────

  private async notify(
    userIds: string[],
    body: {
      title: string;
      message: string;
      link?: string;
      data: Record<string, unknown>;
    },
  ) {
    if (!this.notifications) return;
    for (const userId of userIds) {
      if (!userId) continue;
      try {
        await this.notifications.create({
          userId,
          type: "MATCH_RESULT",
          ...body,
        });
      } catch (error) {
        this.logger.warn(`승패 대조 알림 실패 userId=${userId}: ${error}`);
      }
    }
  }

  private async rosterUserIds(matchId: string): Promise<string[]> {
    const rows = await this.prisma.matchRosterSnapshot.findMany({
      where: { matchId, userId: { not: null } },
      select: { userId: true },
    });
    return [...new Set(rows.map((row) => row.userId!))];
  }

  /**
   * 승리 메달을 실제 승자 쪽으로 옮긴다.
   *
   * 사람마다 이 판의 승리 메달 순액(지급 + 정정 회수)을 보고
   * - 진 쪽인데 남아 있으면 → 그만큼 회수
   * - 이긴 쪽인데 없으면 → 예전에 받았다가 회수된 사람은 그 금액을 돌려주고,
   *   한 번도 안 받은 사람은 정상 정산(settleMatch)으로 받게 한다(하루 상한 등 규칙 그대로).
   * 메달 무효 처리된 판은 줄 것도 뺄 것도 없다.
   */
  private async fixWinMedals(
    matchId: string,
    winnerSlot: "A" | "B",
    meta: { memo: string; adminId?: string; source?: ResultRecordSource },
  ): Promise<{ clawed: number; granted: number }> {
    const voided = await this.prisma.medalMatchVoid.findUnique({
      where: { matchId },
      select: { matchId: true },
    });
    if (voided) return { clawed: 0, granted: 0 };

    const roster = await this.prisma.matchRosterSnapshot.findMany({
      where: { matchId, userId: { not: null } },
      select: { userId: true, teamSlot: true },
    });
    const rows = await this.prisma.medalLedger.findMany({
      where: {
        sourceId: matchId,
        userId: { not: null },
        OR: [
          { reason: MedalReason.MATCH_WIN },
          {
            reason: MedalReason.MATCH_VOID,
            metadata: { path: ["kind"], equals: "win-fix" },
          },
        ],
      },
      select: { userId: true, amount: true, reason: true },
    });

    // 사람별 순액과, 처음 받았던 승리 메달 금액(돌려줄 때 쓴다)
    const net = new Map<string, number>();
    const originalWin = new Map<string, number>();
    for (const row of rows) {
      const userId = row.userId!;
      net.set(userId, (net.get(userId) ?? 0) + row.amount);
      if (row.reason === MedalReason.MATCH_WIN && row.amount > 0) {
        originalWin.set(
          userId,
          Math.max(originalWin.get(userId) ?? 0, row.amount),
        );
      }
    }

    // 같은 사람이 여러 번 정정돼도 원장 키가 겹치지 않게 이번 정정의 번호를 붙인다.
    const op = `winfix:${matchId}:${Date.now()}`;
    const metadata = { kind: "win-fix", matchId, ...meta };
    let clawed = 0;
    let granted = 0;
    let needsSettle = false;

    for (const { userId, teamSlot } of roster) {
      const uid = userId!;
      const balance = net.get(uid) ?? 0;
      if (teamSlot !== winnerSlot && balance > 0) {
        const res = await this.medalService.record({
          userId: uid,
          amount: -balance,
          reason: MedalReason.MATCH_VOID,
          idempotencyKey: `${op}:${uid}`,
          sourceId: matchId,
          allowNegative: true,
          metadata,
        });
        if (!res.duplicated) clawed += balance;
      } else if (teamSlot === winnerSlot && balance <= 0) {
        const restore = originalWin.get(uid);
        if (restore) {
          const res = await this.medalService.record({
            userId: uid,
            amount: restore - balance,
            reason: MedalReason.MATCH_WIN,
            idempotencyKey: `${op}:${uid}`,
            sourceId: matchId,
            metadata,
          });
          if (!res.duplicated) granted += restore - balance;
        } else {
          needsSettle = true;
        }
      }
    }

    // 승리 메달을 한 번도 안 받은 승자 — 원래 정산 규칙(키·상한)으로 받게 한다.
    if (needsSettle) {
      try {
        const settled = await this.matchMedals.settleMatch(matchId);
        granted += settled.granted;
      } catch (error) {
        this.logger.warn(
          `승패 수정 후 메달 정산 실패 matchId=${matchId}: ${error}`,
        );
      }
    }
    return { clawed, granted };
  }

  /** 참가자 전적·랭킹(라인 기록·클랜 랭킹 포함)을 다시 계산한다. 실패해도 정정 자체는 끝났다. */
  private async recomputeRankings(userIds: string[]) {
    for (const userId of userIds) {
      try {
        await this.rankingService.updateRanking(userId);
      } catch (error) {
        this.logger.warn(`전적 재계산 실패 userId=${userId}: ${error}`);
      }
    }
  }
}
