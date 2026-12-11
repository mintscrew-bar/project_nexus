import { LiveDraftService } from "./live-draft.service";

const draft = (phase = "BAN_PICK") =>
  ({
    phase,
    timeLeftMs: 30_000,
    sentAt: 0,
    actingSide: "blue",
    actingType: "pick",
    blue: {
      bans: [],
      players: [
        {
          cellId: 0,
          puuid: "p0",
          gameName: "롤0",
          tagLine: "KR1",
          position: null,
          championId: null,
          intentId: null,
          isActing: true,
        },
      ],
    },
    red: { bans: [], players: [] },
  }) as any;

function setup(hostedRoom: string | null) {
  const store = new Map<string, { value: string; ttl?: number }>();
  const redis = {
    set: jest.fn(async (k: string, value: string, ttl?: number) => {
      store.set(k, { value, ttl });
    }),
    get: jest.fn(async (k: string) => store.get(k)?.value ?? null),
    del: jest.fn(async (k: string) => {
      store.delete(k);
    }),
  };
  const prisma = {
    user: {
      findUnique: jest.fn(async () => ({ broadcastLiveRoomId: null })),
    },
    room: {
      findFirst: jest.fn(async () => (hostedRoom ? { id: hostedRoom } : null)),
    },
    riotAccount: {
      findMany: jest.fn(async () => [
        {
          puuid: "p0",
          userId: "u0",
          tier: "GOLD",
          user: { username: "하루" },
        },
      ]),
    },
    team: {
      findMany: jest.fn(async () => [
        { name: "하루팀", members: [{ userId: "u0" }] },
      ]),
    },
  };
  const gateway = { emitBroadcastDraft: jest.fn() };
  const service = new LiveDraftService(
    prisma as any,
    redis as any,
    gateway as any,
  );
  return { service, store, redis, prisma, gateway };
}

describe("LiveDraftService", () => {
  it("송출 중인 방이 없으면 오버레이로 보내지 않는다", async () => {
    const { service, gateway, store } = setup(null);
    await expect(service.publish("u0", draft(), 1000)).resolves.toEqual({
      delivered: false,
    });
    expect(gateway.emitBroadcastDraft).not.toHaveBeenCalled();
    expect(store.has("broadcast:draft:room1")).toBe(false);
  });

  it("송출 중인 방이면 선수·팀 이름을 붙여 오버레이로 보내고 15초 동안 둔다", async () => {
    const { service, gateway, store } = setup("room1");
    await expect(service.publish("u0", draft(), 1000)).resolves.toEqual({
      delivered: true,
    });
    const [roomId, view] = gateway.emitBroadcastDraft.mock.calls[0];
    expect(roomId).toBe("room1");
    expect(view.blue.teamName).toBe("하루팀");
    expect(view.blue.players[0].username).toBe("하루");
    expect(store.get("broadcast:draft:room1")?.ttl).toBe(15);
  });

  it("스냅샷은 받은 뒤 지난 시간만큼 남은 시간을 줄여 돌려준다", async () => {
    const { service } = setup("room1");
    await service.publish("u0", draft(), 1000);
    const view = await service.snapshotFor("room1", 11_000);
    expect(view?.timeLeftMs).toBe(20_000);
    expect((await service.snapshotFor("room1", 99_000))?.timeLeftMs).toBe(0);
  });

  it("밴픽이 끝나면(닷지·로비 복귀) 저장한 상태를 지우고 끝났다고 알린다", async () => {
    const { service, gateway, store } = setup("room1");
    await service.publish("u0", draft(), 1000);
    await service.publish("u0", draft("ENDED"), 2000);
    expect(store.has("broadcast:draft:room1")).toBe(false);
    expect(gateway.emitBroadcastDraft.mock.calls[1][1].phase).toBe("ENDED");
    await expect(service.snapshotFor("room1")).resolves.toBeNull();
  });

  it("같은 선수 묶음이면 1분 동안 DB 를 다시 읽지 않는다", async () => {
    const { service, prisma } = setup("room1");
    await service.publish("u0", draft(), 1000);
    await service.publish("u0", draft(), 1250);
    await service.publish("u0", draft(), 70_000);
    expect(prisma.riotAccount.findMany).toHaveBeenCalledTimes(2);
  });

  it("마지막 수신 시각을 남긴다(조작 패널 표시)", async () => {
    const { service } = setup(null);
    await service.publish("u0", draft(), 4321);
    await expect(service.lastSeenAt("u0")).resolves.toBe(4321);
  });
});
