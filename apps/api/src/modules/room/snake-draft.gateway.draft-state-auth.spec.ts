import { SnakeDraftGateway } from "./snake-draft.gateway";

/**
 * get-draft-state 는 입장(join-draft-room)과 같은 확인을 거친다 (2026-12-28 점검).
 *
 * 예전에는 확인 없이 아무 방의 드래프트 상태를 돌려줘서, 방 id 만 알면 비공개 방의
 * 진행 상황(팀·남은 선수)도 읽을 수 있었다. 방송(read-only) 연결도 입장은 자기 방만
 * 됐지만 이 조회는 남의 방까지 됐다.
 */
describe("SnakeDraftGateway get-draft-state 권한 확인", () => {
  const STATE = { teams: [], availablePlayers: [] };

  const build = (participantRooms: string[] = []) => {
    const service = { getClientDraftState: jest.fn(async () => STATE) };
    const prisma = {
      roomParticipant: {
        findFirst: jest.fn(async ({ where }: any) =>
          where.userId === "member" && participantRooms.includes(where.roomId)
            ? { id: "p1" }
            : null,
        ),
      },
    };
    // 생성자 의존성이 많아 프로토타입으로 만들고 필요한 것만 꽂는다
    const gateway = Object.create(SnakeDraftGateway.prototype) as any;
    Object.assign(gateway, { snakeDraftService: service, prisma });
    return { gateway, service };
  };

  it("방송 연결은 자기 방의 상태만 받는다", async () => {
    const { gateway, service } = build();
    const client = { isBroadcast: true, broadcastRoomId: "room-1" };

    await expect(
      gateway.handleGetDraftState(client, { roomId: "room-1" }),
    ).resolves.toEqual({ success: true, state: STATE });
    await expect(
      gateway.handleGetDraftState(client, { roomId: "room-2" }),
    ).resolves.toEqual({ success: false, error: "Forbidden" });
    expect(service.getClientDraftState).toHaveBeenCalledTimes(1);
  });

  it("로그인 연결은 그 방 참가자만 받는다", async () => {
    const { gateway, service } = build(["room-1"]);

    await expect(
      gateway.handleGetDraftState({ userId: "member" }, { roomId: "room-1" }),
    ).resolves.toEqual({ success: true, state: STATE });
    await expect(
      gateway.handleGetDraftState({ userId: "member" }, { roomId: "room-2" }),
    ).resolves.toMatchObject({ success: false });
    await expect(
      gateway.handleGetDraftState({ userId: "stranger" }, { roomId: "room-1" }),
    ).resolves.toMatchObject({ success: false });
    expect(service.getClientDraftState).toHaveBeenCalledTimes(1);
  });

  it("누구인지 모르는 연결은 거절한다", async () => {
    const { gateway, service } = build(["room-1"]);

    await expect(
      gateway.handleGetDraftState({}, { roomId: "room-1" }),
    ).resolves.toMatchObject({ success: false });
    expect(service.getClientDraftState).not.toHaveBeenCalled();
  });
});
