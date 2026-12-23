import { SnakeDraftGateway } from "./snake-draft.gateway";

/**
 * make-pick 은 권한 확인을 통과한 뒤에만 픽 타이머를 건드린다 (2026-12 전수 점검 M-R1).
 *
 * 예전에는 타이머를 먼저 끄고 차례 팀장인지 확인했으며, 아니면 타이머를 되살리지 않았다.
 * 아무 회원이 남의 방에 make-pick 을 반복해 보내면 자동 픽이 계속 죽어 드래프트가 멈췄다.
 */
describe("SnakeDraftGateway make-pick 권한 확인 순서", () => {
  const ROOM = "room-1";

  const build = (over: Record<string, unknown> = {}) => {
    const service = {
      getDraftState: jest.fn(() => ({
        timerEnd: Date.now() + 30_000,
        availablePlayers: ["p1"],
      })),
      getCurrentPickingTeam: jest.fn(() => "team-a"),
      isTeamCaptain: jest.fn(async () => false),
      makePick: jest.fn(),
      ...over,
    };
    // 생성자 의존성이 많아 프로토타입으로 만들고 필요한 것만 꽂는다
    const gateway = Object.create(SnakeDraftGateway.prototype) as any;
    const timer = setTimeout(() => undefined, 60_000);
    Object.assign(gateway, {
      snakeDraftService: service,
      pickTimers: new Map([[ROOM, timer]]),
      autoPickingRooms: new Set<string>(),
      manualPickingRooms: new Set<string>(),
      completingDrafts: new Set<string>(),
      server: { to: () => ({ emit: jest.fn() }) },
    });
    return { gateway, service, timer };
  };

  const pick = (gateway: any, userId = "stranger") =>
    gateway.handleMakePick(
      { userId, username: "u" },
      {
        roomId: ROOM,
        targetPlayerId: "p1",
      },
    );

  afterEach(() => jest.clearAllTimers());

  it("차례 팀장이 아니면 타이머를 그대로 둔다", async () => {
    const { gateway, service, timer } = build();

    const result = await pick(gateway);

    expect(result).toEqual({ error: "현재 당신의 픽 차례가 아닙니다." });
    expect(gateway.pickTimers.get(ROOM)).toBe(timer);
    expect(gateway.manualPickingRooms.has(ROOM)).toBe(false);
    expect(service.makePick).not.toHaveBeenCalled();
    clearTimeout(timer);
  });

  it("드래프트가 없는 방이면 아무것도 건드리지 않는다", async () => {
    const { gateway, service, timer } = build({
      getCurrentPickingTeam: jest.fn(() => null),
    });

    const result = await pick(gateway);

    expect(result).toEqual({ error: "드래프트 상태를 찾을 수 없습니다." });
    expect(gateway.pickTimers.get(ROOM)).toBe(timer);
    expect(service.isTeamCaptain).not.toHaveBeenCalled();
    clearTimeout(timer);
  });

  it("차례 팀장의 픽이 실패하면 타이머를 되살린다", async () => {
    const { gateway, timer } = build({
      isTeamCaptain: jest.fn(async () => true),
      makePick: jest.fn(async () => {
        throw new Error("이미 뽑힌 선수입니다.");
      }),
    });

    const result = await pick(gateway, "captain-a");

    expect(result).toEqual({ error: "이미 뽑힌 선수입니다." });
    expect(gateway.pickTimers.has(ROOM)).toBe(true);
    expect(gateway.manualPickingRooms.has(ROOM)).toBe(false);
    clearTimeout(timer);
    clearTimeout(gateway.pickTimers.get(ROOM));
  });

  it("마감이 지난 뒤 픽이 실패해도 타이머를 되살린다(자동 픽이 곧바로 나가게)", async () => {
    const { gateway, timer } = build({
      getDraftState: jest.fn(() => ({
        timerEnd: Date.now() - 5_000,
        availablePlayers: ["p1"],
      })),
      isTeamCaptain: jest.fn(async () => true),
      makePick: jest.fn(async () => {
        throw new Error("시간이 지났습니다.");
      }),
    });

    await pick(gateway, "captain-a");

    expect(gateway.pickTimers.has(ROOM)).toBe(true);
    clearTimeout(timer);
    clearTimeout(gateway.pickTimers.get(ROOM));
  });
});
