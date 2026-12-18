import { Injectable } from "@nestjs/common";
import { MatchService } from "./match.service";
import { MatchGateway } from "./match.gateway";

/**
 * 경기 결과 기록 + 방에 알리기.
 *
 * 손 입력(POST /matches/:id/result)과 방장 결과창 자동 종료(DesktopEogService)가 같이 쓴다.
 * 결과를 기록한 뒤 해야 하는 알림 — 경기 화면·대진표·방송 오버레이·대회 종료 — 이 한곳에 있어야
 * 자동 종료된 경기도 손으로 입력한 경기와 똑같이 화면이 넘어간다.
 */
@Injectable()
export class MatchResultFlowService {
  constructor(
    private readonly matchService: MatchService,
    private readonly matchGateway: MatchGateway,
  ) {}

  /**
   * @param userId 결과를 기록하는 사람 — 권한 검사(방장·팀장)는 reportMatchResult 가 한다.
   *   자동 종료는 결과창을 보낸 방장 이름으로 기록한다.
   * @param opts.auto 결과창으로 자동 종료했으면 "client" — 화면이 「자동으로 기록됐어요」를 알린다
   */
  async report(
    userId: string,
    matchId: string,
    winnerId: string,
    opts: { auto?: "client" } = {},
  ) {
    const result = await this.matchService.reportMatchResult(
      userId,
      matchId,
      winnerId,
    );

    // Emit match result to all clients
    await this.matchGateway.emitMatchResult(matchId, {
      winnerId,
      ...(opts.auto ? { auto: opts.auto } : {}),
    });
    if (result.roomId) {
      this.matchGateway.emitBroadcastControl(result.roomId, {
        focusMatchId: matchId,
      });
    }

    // 다전제 진행 상황을 대진표에 알린다 (스코어 갱신 / 다음 세트 안내).
    if (result.series && result.roomId) {
      this.matchGateway.emitSeriesUpdate(result.roomId, result.series);
    }

    // 진출했거나(준결승 → 결승) 다음 세트가 새로 생겼으면 대진표를 갱신한다.
    if (
      (result.bracketAdvanced || result.series?.nextMatchId) &&
      result.roomId
    ) {
      const updatedMatches = await this.matchService.getRoomMatches(
        result.roomId,
      );
      this.matchGateway.emitBracketUpdate(result.roomId, {
        matches: updatedMatches,
      });
    }

    // If tournament is completed, emit tournament completion event
    if (result.tournamentCompleted) {
      const match = await this.matchService.findById(matchId);
      if (match?.roomId) {
        await this.matchGateway.emitTournamentCompleted(match.roomId);
      }
    }

    return result;
  }
}
