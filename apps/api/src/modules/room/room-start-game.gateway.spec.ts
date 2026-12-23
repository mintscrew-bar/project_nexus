import "reflect-metadata";
import { ForbiddenException } from "@nestjs/common";
import { RoomStatus, TeamMode } from "@nexus/database";
import { RoomGateway } from "./room.gateway";

/**
 * 소켓 `start-game` 의 실패 처리 (2026-12 전수 점검 H3).
 *
 * 예전에는 시작이 거절되기만 하면 — 방장이 아니어도, 이미 진행 중인 방이어도 —
 * catch 가 방을 대기실로 되돌리고 팀·드래프트·경매 상태를 지웠다. 아무 회원이
 * 남의 진행 중인 내전에 `start-game` 한 번을 보내면 그 내전이 처음으로 돌아갔다.
 * 되돌리기는 "이 호출이 방을 넘긴 뒤 그다음 단계가 실패한 경우"에만 해야 한다.
 */
function makeGateway() {
  const roomService = {
    startGame: jest.fn(),
    getRoomById: jest.fn(),
    rollbackToWaiting: jest.fn().mockResolvedValue(undefined),
  };
  const snakeDraftService = {
    startSnakeDraft: jest.fn(),
    getClientDraftState: jest.fn(),
    clearDraftState: jest.fn(),
  };
  const auctionService = {
    startAuction: jest.fn(),
    clearAuctionState: jest.fn(),
  };
  const shutdownService = { isShuttingDown: jest.fn().mockReturnValue(false) };

  // 생성자 인자 순서: roomService, authService, snakeDraftService, snakeDraftGateway,
  // shutdownService, auctionService, auctionGateway, …
  const deps = Array(12).fill({}) as any[];
  deps[0] = roomService;
  deps[2] = snakeDraftService;
  deps[4] = shutdownService;
  deps[5] = auctionService;
  const gateway = new (RoomGateway as any)(...deps) as RoomGateway;
  (gateway as any).server = { to: jest.fn(() => ({ emit: jest.fn() })) };
  return { gateway, roomService, snakeDraftService, auctionService };
}

const socket = (userId = "u1") => ({ id: "s1", userId }) as any;

describe("start-game 실패 처리", () => {
  let errorSpy: jest.SpyInstance;
  let warnSpy: jest.SpyInstance;
  beforeEach(() => {
    errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    errorSpy.mockRestore();
    warnSpy.mockRestore();
  });

  it("방장이 아닌 사람의 요청은 진행 중인 방을 되돌리지 않는다", async () => {
    const { gateway, roomService, snakeDraftService, auctionService } =
      makeGateway();
    roomService.startGame.mockRejectedValue(
      new ForbiddenException("방장만 내전을 시작할 수 있습니다."),
    );
    roomService.getRoomById.mockResolvedValue({
      id: "room-1",
      status: RoomStatus.IN_PROGRESS,
    });

    const result = await gateway.handleStartGame(socket("intruder"), {
      roomId: "room-1",
    });

    expect(result).toMatchObject({
      error: "방장만 내전을 시작할 수 있습니다.",
    });
    expect(roomService.rollbackToWaiting).not.toHaveBeenCalled();
    expect(snakeDraftService.clearDraftState).not.toHaveBeenCalled();
    expect(auctionService.clearAuctionState).not.toHaveBeenCalled();
  });

  it("이 호출이 방을 넘긴 뒤 다음 단계가 실패하면 대기실로 되돌린다", async () => {
    const { gateway, roomService, snakeDraftService, auctionService } =
      makeGateway();
    roomService.startGame.mockResolvedValue({ teamMode: TeamMode.AUCTION });
    roomService.getRoomById.mockResolvedValue({
      id: "room-1",
      hostId: "u1",
      teamMode: TeamMode.AUCTION,
      status: RoomStatus.DRAFT,
    });
    auctionService.startAuction.mockRejectedValue(new Error("경매 시작 실패"));

    const result = await gateway.handleStartGame(socket(), {
      roomId: "room-1",
    });

    expect(result).toMatchObject({ error: "경매 시작 실패" });
    expect(roomService.rollbackToWaiting).toHaveBeenCalledWith("room-1");
    expect(snakeDraftService.clearDraftState).toHaveBeenCalledWith("room-1");
    expect(auctionService.clearAuctionState).toHaveBeenCalledWith("room-1");
  });

  it("처리 중에 온 두 번째 요청이 첫 번째의 락을 풀지 않는다", async () => {
    const { gateway, roomService } = makeGateway();
    // 첫 요청을 startGame 안에서 붙잡아 둔다
    let rejectFirst!: (reason: Error) => void;
    roomService.startGame.mockImplementationOnce(
      () => new Promise((_resolve, reject) => (rejectFirst = reject)),
    );
    roomService.getRoomById.mockResolvedValue({
      id: "room-1",
      status: RoomStatus.WAITING,
    });

    const first = gateway.handleStartGame(socket(), { roomId: "room-1" });
    await Promise.resolve();

    const second = await gateway.handleStartGame(socket(), {
      roomId: "room-1",
    });
    expect(second).toMatchObject({
      error: "이미 시작 처리 중입니다. 잠시만 기다려주세요.",
    });

    // 두 번째가 돌아간 뒤에도 첫 번째의 락이 살아 있어야 한다
    const third = await gateway.handleStartGame(socket(), {
      roomId: "room-1",
    });
    expect(third).toMatchObject({
      error: "이미 시작 처리 중입니다. 잠시만 기다려주세요.",
    });
    expect(roomService.startGame).toHaveBeenCalledTimes(1);

    // 첫 번째가 끝나면 락이 풀려 다시 시도할 수 있다
    rejectFirst(new Error("조건 미충족"));
    await first;
    roomService.startGame.mockRejectedValueOnce(new Error("조건 미충족"));
    await gateway.handleStartGame(socket(), { roomId: "room-1" });
    expect(roomService.startGame).toHaveBeenCalledTimes(2);
  });
});
