import { PresenceService } from "./presence.service";

/** 친구창 「밴픽 중 · 게임 중 · 방 참가 중」 — 앱이 알린 롤 활동과 참가 중인 방 */
describe("PresenceService 활동", () => {
  const NOW = new Date("2026-12-08T12:00:00Z").getTime();
  const friendRow = (id: string, show = true) => ({
    userId: "me",
    friendId: id,
    user: {
      id: "me",
      username: "나",
      avatar: null,
      status: "ONLINE",
      lastSeenAt: null,
      settings: null,
    },
    friend: {
      id,
      username: `친구${id}`,
      avatar: null,
      status: "ONLINE",
      lastSeenAt: null,
      settings: { showOnlineStatus: show },
    },
  });
  const make = (rooms: any[] = []) => {
    const prisma = {
      friendship: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            friendRow("a"),
            friendRow("b"),
            friendRow("c", false),
          ]),
      },
      room: { findMany: jest.fn().mockResolvedValue(rooms) },
    };
    return { prisma, service: new PresenceService(prisma as never) };
  };

  it("앱이 알린 롤 활동을 친구 상태에 싣는다(시작 시각은 처음 알린 때)", async () => {
    const { service } = make();
    expect(
      service.setLolActivity("a", { kind: "inGame", custom: true }, NOW),
    ).toBe(true);
    // 같은 활동을 1분 뒤 다시 알리면 시작 시각 유지, 바뀐 것 없음
    expect(
      service.setLolActivity(
        "a",
        { kind: "inGame", custom: true },
        NOW + 60_000,
      ),
    ).toBe(false);
    const friends = await service.getFriendsStatuses("me", NOW + 90_000);
    expect(friends.find((f) => f.id === "a")?.lolActivity).toEqual({
      kind: "inGame",
      custom: true,
      since: new Date(NOW).toISOString(),
    });
    expect(friends.find((f) => f.id === "b")?.lolActivity).toBeNull();
  });

  it("활동이 바뀌면 시작 시각을 새로", () => {
    const { service } = make();
    service.setLolActivity("a", { kind: "champSelect", custom: true }, NOW);
    expect(
      service.setLolActivity(
        "a",
        { kind: "inGame", custom: true },
        NOW + 120_000,
      ),
    ).toBe(true);
    expect(service.getLolActivity("a", NOW + 130_000)?.since).toBe(
      new Date(NOW + 120_000).toISOString(),
    );
  });

  it("3분 넘게 소식이 없으면 사라진다(앱 꺼짐·PC 잠듦)", () => {
    const { service } = make();
    service.setLolActivity("a", { kind: "inGame", custom: false }, NOW);
    expect(service.getLolActivity("a", NOW + 179_000)).not.toBeNull();
    expect(service.getLolActivity("a", NOW + 181_000)).toBeNull();
  });

  it("활동 없음(null)을 알리면 지운다", () => {
    const { service } = make();
    service.setLolActivity("a", { kind: "inGame", custom: false }, NOW);
    expect(service.setLolActivity("a", null, NOW + 1000)).toBe(true);
    expect(service.getLolActivity("a", NOW + 2000)).toBeNull();
  });

  it("온라인 상태를 숨긴 친구는 활동·방도 숨긴다", async () => {
    const { service } = make([
      {
        id: "r1",
        name: "방",
        isPrivate: false,
        gameTitle: "LOL",
        hostId: "c",
        participants: [],
      },
    ]);
    service.setLolActivity("c", { kind: "inGame", custom: false }, NOW);
    const c = (await service.getFriendsStatuses("me", NOW)).find(
      (f) => f.id === "c",
    );
    expect(c?.lolActivity).toBeNull();
    expect(c?.currentRoomId).toBeNull();
  });

  it("참가 중인 방(끝나지 않은 방의 방장·참가자)을 싣는다", async () => {
    const { prisma, service } = make([
      {
        id: "r1",
        name: "클랜 정기전",
        isPrivate: true,
        gameTitle: "LOL",
        hostId: "x",
        participants: [{ userId: "a" }],
      },
    ]);
    const friends = await service.getFriendsStatuses("me", NOW);
    expect(friends.find((f) => f.id === "a")).toMatchObject({
      currentRoomId: "r1",
      currentRoomName: "클랜 정기전",
      currentRoomIsPrivate: true,
      currentRoomGameTitle: "LOL",
    });
    expect(friends.find((f) => f.id === "b")?.currentRoomId).toBeNull();
    // 끝난 방은 빼고, 보이는 친구만 묻는다
    const where = prisma.room.findMany.mock.calls[0][0].where;
    expect(where.status).toEqual({ not: "COMPLETED" });
  });
});
