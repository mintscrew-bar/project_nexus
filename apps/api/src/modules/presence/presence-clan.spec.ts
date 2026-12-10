import { ForbiddenException } from "@nestjs/common";
import { PresenceService } from "./presence.service";

/** 앱 클랜 홈 멤버 칸 — 친구가 아닌 클랜원도 접속 상태를 본다(숨긴 사람은 숨긴 채로) */
describe("PresenceService 클랜 멤버 상태", () => {
  const NOW = new Date("2026-12-10T12:00:00Z").getTime();
  const member = (id: string, show = true, status = "ONLINE") => ({
    userId: id,
    user: {
      id,
      username: `멤버${id}`,
      avatar: null,
      status,
      lastSeenAt: new Date(NOW - 3_600_000),
      settings: { showOnlineStatus: show },
    },
  });
  const make = (isMember = true, rooms: unknown[] = []) => {
    const prisma = {
      clanMember: {
        findFirst: jest
          .fn()
          .mockResolvedValue(isMember ? { userId: "me", clanId: "c1" } : null),
        findMany: jest
          .fn()
          .mockResolvedValue([
            member("a"),
            member("b", false),
            member("c", true, "OFFLINE"),
          ]),
      },
      room: { findMany: jest.fn().mockResolvedValue(rooms) },
    };
    return { prisma, service: new PresenceService(prisma as never) };
  };

  it("클랜원이 아니면 거절한다", async () => {
    const { service } = make(false);
    await expect(
      service.getClanMemberStatuses("me", "c1", NOW),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("멤버마다 접속·롤 활동·방을 친구 상태와 같은 모양으로 준다", async () => {
    const { service, prisma } = make(true, [
      {
        id: "r1",
        name: "클랜 정기전",
        isPrivate: false,
        gameTitle: "LOL",
        hostId: "a",
        participants: [],
      },
    ]);
    service.setLolActivity("a", { kind: "inGame", custom: false }, NOW);
    const list = await service.getClanMemberStatuses("me", "c1", NOW + 60_000);

    expect(prisma.clanMember.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { clanId: "c1" } }),
    );
    const a = list.find((m) => m.id === "a")!;
    expect(a.status).toBe("ONLINE");
    expect(a.lolActivity?.kind).toBe("inGame");
    expect(a.currentRoomId).toBe("r1");
    expect(a.currentRoomName).toBe("클랜 정기전");
    expect(list.find((m) => m.id === "c")?.status).toBe("OFFLINE");
  });

  it("접속 상태를 숨긴 멤버는 오프라인·활동 없음·방 없음", async () => {
    const { service, prisma } = make(true, [
      {
        id: "r2",
        name: "비밀",
        isPrivate: true,
        gameTitle: "LOL",
        hostId: "b",
        participants: [],
      },
    ]);
    service.setLolActivity("b", { kind: "champSelect", custom: true }, NOW);
    const list = await service.getClanMemberStatuses("me", "c1", NOW);
    const b = list.find((m) => m.id === "b")!;
    expect(b).toMatchObject({
      status: "OFFLINE",
      lastSeenAt: null,
      lolActivity: null,
      currentRoomId: null,
    });
    // 숨긴 멤버의 방은 묻지도 않는다
    const asked = prisma.room.findMany.mock.calls[0][0];
    expect(JSON.stringify(asked)).not.toContain('"b"');
  });
});
