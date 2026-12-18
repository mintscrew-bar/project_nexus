import { MatchResultFlowService } from "./match-result-flow.service";

/**
 * 경기 결과 기록 + 방에 알리기. 손 입력(컨트롤러)과 방장 결과창 자동 종료가 같이 쓴다.
 */
describe("MatchResultFlowService.report", () => {
  const make = (result: Record<string, unknown> = {}) => {
    const matchService = {
      reportMatchResult: jest.fn().mockResolvedValue({
        winnerId: "T-A",
        roomId: "room-1",
        bracketAdvanced: false,
        tournamentCompleted: false,
        series: null,
        ...result,
      }),
      getRoomMatches: jest.fn().mockResolvedValue([{ id: "m2" }]),
      findById: jest.fn().mockResolvedValue({ roomId: "room-1" }),
    };
    const gateway = {
      emitMatchResult: jest.fn().mockResolvedValue(undefined),
      emitBroadcastControl: jest.fn(),
      emitSeriesUpdate: jest.fn(),
      emitBracketUpdate: jest.fn(),
      emitTournamentCompleted: jest.fn().mockResolvedValue(undefined),
    };
    const service = new MatchResultFlowService(
      matchService as never,
      gateway as never,
    );
    return { service, matchService, gateway };
  };

  it("결과를 기록하고 경기 화면·방송에 알린다", async () => {
    const { service, matchService, gateway } = make();

    await service.report("host", "m1", "T-A");

    expect(matchService.reportMatchResult).toHaveBeenCalledWith(
      "host",
      "m1",
      "T-A",
    );
    expect(gateway.emitMatchResult).toHaveBeenCalledWith("m1", {
      winnerId: "T-A",
    });
    expect(gateway.emitBroadcastControl).toHaveBeenCalledWith("room-1", {
      focusMatchId: "m1",
    });
    expect(gateway.emitBracketUpdate).not.toHaveBeenCalled();
  });

  it("결과창으로 자동 종료했으면 그 사실을 같이 알린다", async () => {
    const { service, gateway } = make();

    await service.report("host", "m1", "T-A", { auto: "client" });

    expect(gateway.emitMatchResult).toHaveBeenCalledWith("m1", {
      winnerId: "T-A",
      auto: "client",
    });
  });

  it("다음 라운드로 올라갔거나 대회가 끝났으면 대진표·종료를 알린다", async () => {
    const { service, gateway } = make({
      bracketAdvanced: true,
      tournamentCompleted: true,
      series: { seriesId: "s1" },
    });

    await service.report("host", "m1", "T-A");

    expect(gateway.emitSeriesUpdate).toHaveBeenCalledWith("room-1", {
      seriesId: "s1",
    });
    expect(gateway.emitBracketUpdate).toHaveBeenCalledWith("room-1", {
      matches: [{ id: "m2" }],
    });
    expect(gateway.emitTournamentCompleted).toHaveBeenCalledWith("room-1");
  });
});
