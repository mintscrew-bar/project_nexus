import { Injectable } from "@nestjs/common";
import { MatchStatus } from "@nexus/database";
import { PrismaService } from "../prisma/prisma.service";
import { BroadcastService } from "../broadcast/broadcast.service";

/** 끝난 지 이만큼 안의 경기만 결과 화면에 띄운다 */
const RESULT_WINDOW_MS = 30 * 60_000;

/**
 * 데스크톱 앱 게임 종료 결과 화면 — 내 가장 최근 판 결과
 * (docs/features/2026-12-07-desktop-app-shell-design.md 6절).
 * 앱 결과창으로 만든 임시 결과가 있으면 그것, 없고 Riot 기록이 있으면 Riot 요약(방송 결과 장면과 같은 모양).
 * 승패 입력 전(진행 중)이어도 임시 결과가 있으면 보여 준다 — 결과창은 보통 승패 입력보다 먼저 온다.
 */
@Injectable()
export class DesktopResultService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly broadcast: BroadcastService,
  ) {}

  async lastResult(userId: string, now = Date.now()) {
    const select = {
      id: true,
      roomName: true,
      status: true,
      completedAt: true,
      startedAt: true,
      winnerId: true,
      blueSideTeamId: true,
      teamAId: true,
      teamBId: true,
      teamAName: true,
      teamBName: true,
      dataCollected: true,
      provisionalResult: true,
      provisionalReceivedAt: true,
    } as const;
    const [done, live] = await Promise.all([
      this.prisma.match.findMany({
        where: {
          isInternal: true,
          status: MatchStatus.COMPLETED,
          completedAt: { gte: new Date(now - RESULT_WINDOW_MS) },
          OR: [
            { roomHostId: userId },
            { rosterSnapshots: { some: { userId } } },
          ],
        },
        orderBy: { completedAt: "desc" },
        take: 1,
        select,
      }),
      // 진행 중 경기는 끝날 때 기록되는 스냅샷이 없어 현재 방·팀으로 찾는다
      this.prisma.match.findMany({
        where: {
          status: MatchStatus.IN_PROGRESS,
          // 결과창이 30분 안에 도착한 판만(승패 입력 없이 버려진 판이 계속 뜨지 않게)
          provisionalReceivedAt: { gte: new Date(now - RESULT_WINDOW_MS) },
          OR: [
            { room: { hostId: userId } },
            { teamA: { members: { some: { userId } } } },
            { teamB: { members: { some: { userId } } } },
          ],
        },
        orderBy: { startedAt: "desc" },
        take: 1,
        select,
      }),
    ]);

    // 진행 중 판(결과창 도착 시각)과 끝난 판(완료 시각) 중 더 최근 것
    const at = (m: {
      completedAt: Date | null;
      provisionalReceivedAt: Date | null;
    }) => (m.completedAt ?? m.provisionalReceivedAt)?.getTime() ?? 0;
    const match = [live[0], done[0]]
      .filter((m): m is NonNullable<typeof m> => !!m)
      .sort((a, b) => at(b) - at(a))[0];
    if (!match) return null;

    const blueId = match.blueSideTeamId ?? match.teamAId;
    const redId = blueId === match.teamAId ? match.teamBId : match.teamAId;
    const blueName =
      blueId === match.teamAId ? match.teamAName : match.teamBName;
    const redName =
      blueId === match.teamAId ? match.teamBName : match.teamAName;

    const stored = match.provisionalResult as
      ({ winnerSide?: "blue" | "red" } & Record<string, unknown>) | null;
    // 결과창 원본(raw)은 공식 전적 만들기용 — 앱 응답엔 싣지 않는다
    const provisional = stored
      ? (({ raw: _raw, ...rest }) => rest)(stored)
      : null;
    // 방송 결과 장면과 같은 우선순위 — Riot 기록이 있으면 그것, 없으면 임시 결과
    const result =
      (await this.broadcast.riotResult(match.id, blueId, redId)) ?? provisional;
    if (!result) return null;

    const winnerSide: "blue" | "red" | null = match.winnerId
      ? match.winnerId === blueId
        ? "blue"
        : "red"
      : (provisional?.winnerSide ?? null);

    return {
      matchId: match.id,
      roomName: match.roomName,
      completedAt: match.completedAt,
      winnerSide,
      blueName,
      redName,
      result,
    };
  }
}
