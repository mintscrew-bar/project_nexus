import { ForbiddenException } from "@nestjs/common";
import { TeamCaptainSelection, TeamMode } from "@nexus/database";
import { AuctionService } from "../modules/auction/auction.service";
import { RoomService } from "../modules/room/room.service";
import { RoleSelectionService } from "../modules/role-selection/role-selection.service";

/**
 * 소켓 동작은 권한·단계 확인을 통과한 뒤에만 상태를 바꾼다 (2026-12 전수 점검
 * M-M1, L-R1, L-R2, L-R4). 확인보다 먼저 상태를 건드리거나 확인이 아예 없던 곳들이다.
 */
describe("소켓 동작의 권한·단계 확인", () => {
  describe("팀장 지원 (M-M1)", () => {
    const build = (role: string | null) => {
      const service = Object.create(AuctionService.prototype) as any;
      const phase = {
        mode: TeamCaptainSelection.VOLUNTEER,
        volunteers: [] as string[],
      };
      Object.assign(service, {
        captainPhases: new Map([["room-1", phase]]),
        prisma: {
          roomParticipant: {
            findFirst: jest.fn(async () => (role ? { role } : null)),
          },
        },
        _setCaptainPhase: jest.fn(),
      });
      return { service, phase };
    };

    it("관전자는 지원할 수 없다", async () => {
      const { service, phase } = build("SPECTATOR");

      await expect(service.handleVolunteer("u1", "room-1")).rejects.toThrow(
        "관전자는 팀장에 지원할 수 없습니다.",
      );
      expect(phase.volunteers).toEqual([]);
    });

    it("방에 없는 사람은 지원할 수 없다", async () => {
      const { service, phase } = build(null);

      await expect(service.handleVolunteer("u1", "room-1")).rejects.toThrow(
        ForbiddenException,
      );
      expect(phase.volunteers).toEqual([]);
    });

    it("선수는 지원하고, 다시 누르면 취소된다", async () => {
      const { service } = build("PLAYER");

      expect(await service.handleVolunteer("u1", "room-1")).toEqual({
        volunteers: ["u1"],
      });
      expect(await service.handleVolunteer("u1", "room-1")).toEqual({
        volunteers: [],
      });
    });
  });

  describe("자동 밸런스 자리 교체 (L-R4)", () => {
    const build = (room: object | null) => {
      const service = Object.create(RoomService.prototype) as any;
      const pushHistory = jest.fn(async () => undefined);
      const runTx = jest.fn(async () => undefined);
      Object.assign(service, {
        prisma: { room: { findUnique: jest.fn(async () => room) } },
        pushAutoBalanceHistory: pushHistory,
        runSerializableTx: runTx,
      });
      return { service, pushHistory, runTx };
    };
    const room = {
      hostId: "host",
      teamMode: TeamMode.AUTO_BALANCE,
      status: "DRAFT_COMPLETED",
    };

    it("방장이 아니면 되감기 이력을 쌓지 않고 거절한다", async () => {
      const { service, pushHistory, runTx } = build(room);

      await expect(
        service.swapAutoBalanceMembers("stranger", "room-1", "a", "b"),
      ).rejects.toThrow("방장만 편성을 바꿀 수 있습니다.");
      expect(pushHistory).not.toHaveBeenCalled();
      expect(runTx).not.toHaveBeenCalled();
    });

    it("편성 확인 단계가 아니면 이력을 쌓지 않는다", async () => {
      const { service, pushHistory } = build({
        ...room,
        status: "IN_PROGRESS",
      });

      await expect(
        service.swapAutoBalanceMembers("host", "room-1", "a", "b"),
      ).rejects.toThrow("편성 확인 단계에서만 자리를 바꿀 수 있습니다.");
      expect(pushHistory).not.toHaveBeenCalled();
    });

    it("방장이면 이력을 쌓은 뒤 교체로 넘어간다", async () => {
      const { service, pushHistory, runTx } = build(room);
      // 교체 뒤 이어지는 조회·방송은 이 테스트의 관심사가 아니다
      runTx.mockRejectedValueOnce(new Error("여기까지"));

      await expect(
        service.swapAutoBalanceMembers("host", "room-1", "a", "b"),
      ).rejects.toThrow("여기까지");
      expect(pushHistory).toHaveBeenCalledWith("room-1");
    });
  });

  describe("라인 취소 (L-R2)", () => {
    const build = (status: string) => {
      const prisma: any = {
        teamMember: {
          findFirst: jest.fn(async () => ({
            id: "member-1",
            teamId: "team-1",
            assignedRole: "TOP",
            team: { room: { teamMode: TeamMode.AUCTION, status } },
          })),
          update: jest.fn(),
        },
      };
      return {
        prisma,
        service: new RoleSelectionService(prisma, {} as any),
      };
    };

    it("경기 중에는 라인을 지울 수 없다", async () => {
      const { service, prisma } = build("IN_PROGRESS");

      await expect(service.cancelRole("u1", "room-1")).rejects.toThrow(
        "역할 선택 단계가 아닙니다.",
      );
      expect(prisma.teamMember.update).not.toHaveBeenCalled();
    });

    it("라인 선택 단계에서는 취소된다", async () => {
      const { service, prisma } = build("ROLE_SELECTION");

      await expect(service.cancelRole("u1", "room-1")).resolves.toEqual({
        memberId: "member-1",
        teamId: "team-1",
      });
      expect(prisma.teamMember.update).toHaveBeenCalled();
    });
  });

  describe("라인 선택 시간 연장 (L-R1)", () => {
    const build = (isMember: boolean, hostId: string) => {
      const prisma: any = {
        teamMember: {
          findFirst: jest.fn(async () => (isMember ? { id: "m" } : null)),
        },
        room: { findUnique: jest.fn(async () => ({ hostId })) },
      };
      return new RoleSelectionService(prisma, {} as any);
    };

    it("방과 무관한 사람은 연장할 수 없다", async () => {
      await expect(
        build(false, "host").assertCanExtendTimer("stranger", "room-1"),
      ).rejects.toThrow("이 방의 참가자만 시간을 연장할 수 있습니다.");
    });

    it("팀에 속한 선수는 연장할 수 있다", async () => {
      await expect(
        build(true, "host").assertCanExtendTimer("player", "room-1"),
      ).resolves.toBeUndefined();
    });

    it("방장은 선수가 아니어도 연장할 수 있다", async () => {
      await expect(
        build(false, "host").assertCanExtendTimer("host", "room-1"),
      ).resolves.toBeUndefined();
    });
  });
});
