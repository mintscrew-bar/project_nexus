import { COIN_FLIP_ANIM_MS, MatchGateway, coinBlueTeam } from "./match.gateway";

/**
 * 동전 던지기 진영 결정(2026-12-29) — 방 설정에서 켠 방은 방장·운영자가 동전을 던져
 * 블루·레드를 곧바로 정한다(이긴 쪽이 고르는 단계 없음).
 */
function make(ctxOverrides: Record<string, unknown> = {}) {
  const ctx = {
    teamAId: "team-a",
    teamBId: "team-b",
    captainAId: "captain-a",
    captainBId: "captain-b",
    hostId: "host-1",
    coinFlipSide: true,
    status: "PENDING",
    blueSideTeamId: null,
    gameNumber: 1,
    autoSideSwap: false,
    ...ctxOverrides,
  };
  const matchService = {
    getRpsContext: jest.fn().mockResolvedValue(ctx),
    isStaffUser: jest.fn().mockResolvedValue(false),
    setBlueSide: jest.fn().mockResolvedValue(undefined),
    startMatch: jest.fn().mockResolvedValue({ tournamentCode: "CODE-1" }),
    findById: jest.fn().mockResolvedValue({ roomId: "room-1" }),
  };
  const emit = jest.fn();
  const to = jest.fn().mockReturnValue({ emit });
  const gateway = new MatchGateway(
    {} as any,
    matchService as any,
    {} as any,
    {} as any,
  );
  (gateway as any).server = { to };
  const flip = (userId: string | undefined, extra: object = {}) =>
    gateway.handleCoinFlip({ userId, id: "sock", ...extra } as any, {
      matchId: "match-1",
    });
  return { gateway, matchService, emit, to, flip };
}

describe("coinBlueTeam", () => {
  it("앞면(0)은 팀 A, 뒷면(1)은 팀 B 가 블루", () => {
    expect(coinBlueTeam("a", "b", 0)).toBe("a");
    expect(coinBlueTeam("a", "b", 1)).toBe("b");
  });
});

describe("MatchGateway 동전 던지기", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("방장이 던지면 진영을 저장하고 결과를 알린 뒤, 연출이 끝나고 경기를 시작한다", async () => {
    const { matchService, emit, to, flip } = make();

    const res = await flip("host-1");
    expect(res).toEqual({ success: true });

    const blue = matchService.setBlueSide.mock.calls[0][1];
    expect(["team-a", "team-b"]).toContain(blue);
    expect(to).toHaveBeenCalledWith("match:match-1");
    expect(emit).toHaveBeenCalledWith(
      "coin:result",
      expect.objectContaining({
        matchId: "match-1",
        blueSideTeamId: blue,
        redSideTeamId: blue === "team-a" ? "team-b" : "team-a",
        durationMs: COIN_FLIP_ANIM_MS,
        elapsedMs: 0,
      }),
    );
    // 연출이 끝나기 전에는 시작하지 않는다
    expect(matchService.startMatch).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(COIN_FLIP_ANIM_MS);
    // 시작은 방장 권한으로(운영자가 던져도 startMatch 는 방장 id 를 요구한다)
    expect(matchService.startMatch).toHaveBeenCalledWith("host-1", "match-1");
    expect(emit).toHaveBeenCalledWith("match-started", {
      tournamentCode: "CODE-1",
    });
  });

  it("방송 오버레이(bracket 방)에도 결과를 보내고 참가자 경기 창을 연다", async () => {
    const { emit, to, flip } = make();
    await flip("host-1");
    await jest.advanceTimersByTimeAsync(0);
    expect(to).toHaveBeenCalledWith("bracket:room-1");
    expect(emit).toHaveBeenCalledWith(
      "broadcast-coin",
      expect.objectContaining({ matchId: "match-1" }),
    );
    expect(emit).toHaveBeenCalledWith("rps:invite", { matchId: "match-1" });
  });

  it("운영자는 방장이 아니어도 던질 수 있다", async () => {
    const { matchService, flip } = make();
    matchService.isStaffUser.mockResolvedValue(true);
    expect(await flip("admin-1")).toEqual({ success: true });
    expect(matchService.setBlueSide).toHaveBeenCalled();
  });

  it("방장도 운영자도 아니면 던지지 못한다", async () => {
    const { matchService, flip } = make();
    const res = await flip("captain-a");
    expect(res.success).toBe(false);
    expect(matchService.setBlueSide).not.toHaveBeenCalled();
  });

  it("방송 연결(읽기 전용)은 던지지 못한다", async () => {
    const { matchService, flip } = make();
    const res = await flip("host-1", { isBroadcast: true });
    expect(res.success).toBe(false);
    expect(matchService.setBlueSide).not.toHaveBeenCalled();
  });

  it("가위바위보 방에서는 동전을 던질 수 없다", async () => {
    const { matchService, flip } = make({ coinFlipSide: false });
    const res = await flip("host-1");
    expect(res.success).toBe(false);
    expect(matchService.setBlueSide).not.toHaveBeenCalled();
  });

  it("이미 시작된 경기에는 던질 수 없다", async () => {
    const { matchService, flip } = make({ status: "IN_PROGRESS" });
    const res = await flip("host-1");
    expect(res.success).toBe(false);
    expect(matchService.setBlueSide).not.toHaveBeenCalled();
  });

  it("연출 중에 또 누르면 다시 던지지 않는다", async () => {
    const { matchService, flip } = make();
    await flip("host-1");
    const again = await flip("host-1");
    expect(again.success).toBe(false);
    expect(matchService.setBlueSide).toHaveBeenCalledTimes(1);
  });

  it("경기 시작이 실패하면 알리고, 다시 누르면 같은 진영으로 시작만 다시 한다", async () => {
    const { matchService, emit, flip } = make();
    matchService.startMatch.mockRejectedValueOnce(new Error("코드 발급 실패"));
    await flip("host-1");
    await jest.advanceTimersByTimeAsync(COIN_FLIP_ANIM_MS);
    expect(emit).toHaveBeenCalledWith(
      "coin:error",
      expect.objectContaining({ matchId: "match-1" }),
    );

    const retry = await flip("host-1");
    expect(retry).toEqual({ success: true, retried: true });
    await jest.advanceTimersByTimeAsync(0);
    // 동전은 한 번만 — 진영이 바뀌지 않는다
    expect(matchService.setBlueSide).toHaveBeenCalledTimes(1);
    expect(matchService.startMatch).toHaveBeenCalledTimes(2);
  });

  it("다전제 2세트부터는 동전 없이 직전 세트와 진영을 바꿔 바로 시작한다", async () => {
    const { matchService, emit, flip } = make({
      autoSideSwap: true,
      gameNumber: 2,
      blueSideTeamId: "team-b",
    });
    const res = await flip("host-1");
    expect(res).toEqual({ success: true, swapped: true });
    expect(matchService.setBlueSide).not.toHaveBeenCalled();
    expect(matchService.startMatch).toHaveBeenCalledWith("host-1", "match-1");
    expect(emit).not.toHaveBeenCalledWith("coin:result", expect.anything());
  });

  it("동전 방에서는 팀장 준비(가위바위보 시작)를 받지 않는다", async () => {
    const { gateway, matchService } = make();
    const res = await gateway.handleRpsCaptainReady(
      { userId: "captain-a", id: "sock" } as any,
      { matchId: "match-1" },
    );
    expect(res.success).toBe(false);
    expect((gateway as any).rpsStates.has("match-1")).toBe(false);
    expect(matchService.startMatch).not.toHaveBeenCalled();
  });
});
