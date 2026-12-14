import "reflect-metadata";
import { RoomGateway } from "./room.gateway";

/**
 * 방 채팅 "입력 중" 표시는 그 방에 들어온 소켓만 보낼 수 있다.
 *
 * 예전엔 방에 없는 사람도 roomId 만 알면 그 방 채팅창에 "○○ 입력 중…" 을 띄울 수 있었다
 * (2026-12 보안 점검). 클랜은 멤버 확인을 하고 있었다. 방은 join-room 에서 소켓을
 * roomId 룸에 넣으므로, 소켓이 그 룸에 있는지로 확인한다(DB 조회 없음).
 */
function makeGateway() {
  const emit = jest.fn();
  const to = jest.fn(() => ({ emit }));
  const redis = {
    checkRateLimit: jest
      .fn()
      .mockResolvedValue({ allowed: true, remaining: 10, resetIn: 0 }),
  };
  // 생성자는 의존성을 담기만 한다 — 이 테스트에 필요한 건 redis 하나
  const deps = Array(12).fill({}) as any[];
  deps[11] = redis;
  const gateway = new (RoomGateway as any)(...deps) as RoomGateway;
  (gateway as any).server = { to };
  return { gateway, to, emit };
}

function socketIn(...rooms: string[]) {
  return {
    id: "s1",
    userId: "u1",
    username: "장난꾼",
    rooms: new Set(["s1", ...rooms]),
  } as any;
}

describe("방 채팅 입력 중 표시", () => {
  afterEach(() => jest.clearAllTimers());
  beforeEach(() => jest.useFakeTimers());
  afterAll(() => jest.useRealTimers());

  it("방에 들어온 소켓의 입력 중은 그 방에 알린다", async () => {
    const { gateway, to, emit } = makeGateway();
    await gateway.handleIsTyping(socketIn("room-1"), {
      roomId: "room-1",
      isTyping: true,
    });
    expect(to).toHaveBeenCalledWith("room-1");
    expect(emit).toHaveBeenCalledWith("user-typing", {
      userId: "u1",
      username: "장난꾼",
    });
  });

  it("방에 없는 소켓은 그 방에 입력 중을 띄울 수 없다", async () => {
    const { gateway, emit } = makeGateway();
    await gateway.handleIsTyping(socketIn("other-room"), {
      roomId: "room-1",
      isTyping: true,
    });
    await gateway.handleIsTyping(socketIn("other-room"), {
      roomId: "room-1",
      isTyping: false,
    });
    expect(emit).not.toHaveBeenCalled();
  });
});
