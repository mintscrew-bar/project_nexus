import { RoomGateway } from "../modules/room/room.gateway";
import { RoomController } from "../modules/room/room.controller";
import { ClanGateway } from "../modules/clan/clan.gateway";
import { ClanController } from "../modules/clan/clan.controller";

/**
 * 방·클랜을 떠난 사람의 소켓은 룸에서 빠진다 (2026-12 전수 점검 M-R6, M-C3).
 *
 * 예전에는 REST 로 나가거나 강퇴돼도 DB 행만 지워지고 소켓은 룸에 남아, 떠난 사람이
 * 채팅과 갱신을 계속 받았다.
 */
describe("떠난 사람의 소켓을 룸에서 뺀다", () => {
  const fakeSocket = (userId: string) => ({
    userId,
    emit: jest.fn(),
    leave: jest.fn(),
  });

  describe("방", () => {
    const buildGateway = () => {
      const gateway = Object.create(RoomGateway.prototype) as any;
      const mine = fakeSocket("kicked");
      const other = fakeSocket("other");
      Object.assign(gateway, {
        server: {
          sockets: new Map([
            ["s1", mine],
            ["s2", other],
          ]),
        },
        roomUserSockets: new Map([
          ["room-1:kicked", new Set(["s1"])],
          ["room-1:other", new Set(["s2"])],
        ]),
        socketRooms: new Map([
          ["s1", "room-1"],
          ["s2", "room-1"],
        ]),
        disconnectCleanupTimers: new Map(),
        stopTyping: jest.fn(),
      });
      return { gateway, mine, other };
    };

    it("강퇴는 당사자 소켓에 room-kicked 를 보내고 룸에서 뺀다", () => {
      const { gateway, mine, other } = buildGateway();

      gateway.detachUserFromRoom("room-1", "kicked", { event: "room-kicked" });

      expect(mine.emit).toHaveBeenCalledWith("room-kicked", {
        roomId: "room-1",
      });
      expect(mine.leave).toHaveBeenCalledWith("room-1");
      expect(gateway.socketRooms.has("s1")).toBe(false);
      expect(gateway.roomUserSockets.has("room-1:kicked")).toBe(false);
      // 남은 사람은 건드리지 않는다
      expect(other.leave).not.toHaveBeenCalled();
      expect(other.emit).not.toHaveBeenCalled();
    });

    it("스스로 나간 것은 room-left 로 알린다", () => {
      const { gateway, mine } = buildGateway();

      gateway.detachUserFromRoom("room-1", "kicked");

      expect(mine.emit).toHaveBeenCalledWith("room-left", { roomId: "room-1" });
    });

    const buildController = (service: object) => {
      const gateway = {
        detachUserFromRoom: jest.fn(),
        notifyRoomUpdate: jest.fn(),
        broadcastRoomDelta: jest.fn(),
        notifyRoomDisbanded: jest.fn(),
      };
      const controller = Object.create(RoomController.prototype) as any;
      Object.assign(controller, { roomService: service, roomGateway: gateway });
      return { controller, gateway };
    };

    it("강퇴 API 는 대상의 소켓을 빼고, 응답에 내부 식별자를 싣지 않는다", async () => {
      const { controller, gateway } = buildController({
        kickParticipant: jest.fn(async () => ({
          message: "Participant kicked",
          kickedUserId: "kicked",
        })),
      });

      const result = await controller.kickParticipant("host", "room-1", "p-1");

      expect(gateway.detachUserFromRoom).toHaveBeenCalledWith(
        "room-1",
        "kicked",
        { event: "room-kicked" },
      );
      expect(result).toEqual({ message: "Participant kicked" });
      // 당사자를 뺀 뒤에 남은 사람들에게 알린다
      expect(
        gateway.detachUserFromRoom.mock.invocationCallOrder[0],
      ).toBeLessThan(gateway.notifyRoomUpdate.mock.invocationCallOrder[0]);
    });

    it("REST 퇴장은 나간 사람의 소켓을 뺀다", async () => {
      const { controller, gateway } = buildController({
        leaveRoom: jest.fn(async () => ({ username: "u" })),
      });

      await controller.leaveRoom("leaver", "room-1");

      expect(gateway.detachUserFromRoom).toHaveBeenCalledWith(
        "room-1",
        "leaver",
      );
    });

    it("게임 중이라 자리가 보존된 퇴장은 소켓을 그대로 둔다", async () => {
      const { controller, gateway } = buildController({
        leaveRoom: jest.fn(async () => ({ preserved: true })),
      });

      await controller.leaveRoom("leaver", "room-1");

      expect(gateway.detachUserFromRoom).not.toHaveBeenCalled();
    });
  });

  describe("클랜", () => {
    const buildGateway = () => {
      const gateway = Object.create(ClanGateway.prototype) as any;
      const mine1 = fakeSocket("leaver");
      const mine2 = fakeSocket("leaver");
      const other = fakeSocket("other");
      Object.assign(gateway, {
        server: {
          sockets: new Map([
            ["s1", mine1],
            ["s2", mine2],
            ["s3", other],
          ]),
        },
        typingUsers: new Map(),
      });
      return { gateway, mine1, mine2, other };
    };

    it("그 사람의 모든 소켓을 클랜 룸에서 빼고 남은 사람은 두지 않는다", () => {
      const { gateway, mine1, mine2, other } = buildGateway();

      gateway.detachUserFromClan("clan-1", "leaver");

      expect(mine1.leave).toHaveBeenCalledWith("clan:clan-1");
      expect(mine2.leave).toHaveBeenCalledWith("clan:clan-1");
      expect(other.leave).not.toHaveBeenCalled();
    });

    const buildController = () => {
      const gateway = {
        emitMemberLeft: jest.fn(),
        emitMemberKicked: jest.fn(),
        detachUserFromClan: jest.fn(),
      };
      const controller = Object.create(ClanController.prototype) as any;
      Object.assign(controller, {
        clanGateway: gateway,
        clanService: {
          leaveClan: jest.fn(async () => ({ success: true })),
          kickMember: jest.fn(async () => ({ kickedUser: { username: "k" } })),
        },
      });
      return { controller, gateway };
    };

    it("탈퇴 API 는 방송을 보낸 뒤 소켓을 뺀다", async () => {
      const { controller, gateway } = buildController();

      await controller.leaveClan("leaver", "name", "clan-1");

      expect(gateway.detachUserFromClan).toHaveBeenCalledWith(
        "clan-1",
        "leaver",
      );
      expect(gateway.emitMemberLeft.mock.invocationCallOrder[0]).toBeLessThan(
        gateway.detachUserFromClan.mock.invocationCallOrder[0],
      );
    });

    it("강퇴 API 는 대상의 소켓을 뺀다", async () => {
      const { controller, gateway } = buildController();

      await controller.kickMember("owner", "owner-name", "clan-1", "target");

      expect(gateway.detachUserFromClan).toHaveBeenCalledWith(
        "clan-1",
        "target",
      );
    });
  });
});
