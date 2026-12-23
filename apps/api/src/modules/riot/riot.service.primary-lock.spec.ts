import { BadRequestException, Logger } from "@nestjs/common";
import { RoomStatus } from "@nexus/database";
import { RiotService } from "./riot.service";

/**
 * 팀 구성 중에는 대표 계정을 바꿀 수 없다 (2026-12 전수 점검 H11).
 *
 * 경매 매물 순서와 카드의 티어는 대표 계정으로 정해진다. 구성 도중 대표 계정을
 * 높거나 낮은 부계정으로 바꾸면 남은 순서와 입찰자가 보는 정보가 달라진다.
 */
describe("RiotService 대표 계정 전환 — 팀 구성 중 잠금", () => {
  function build(opts: { inTeamFormation: boolean; isPrimary?: boolean }) {
    const prisma = {
      riotAccount: {
        findFirst: jest.fn().mockResolvedValue({
          id: "acc-2",
          userId: "user-1",
          isPrimary: opts.isPrimary ?? false,
        }),
        findUnique: jest.fn().mockResolvedValue({
          id: "acc-1",
          userId: "user-1",
          isPrimary: opts.isPrimary ?? true,
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        update: jest.fn().mockResolvedValue({ id: "acc-2", isPrimary: true }),
        delete: jest.fn().mockResolvedValue({}),
      },
      roomParticipant: {
        findFirst: jest
          .fn()
          .mockResolvedValue(
            opts.inTeamFormation ? { roomId: "room-1" } : null,
          ),
      },
    };
    // 생성자는 Riot API 설정을 읽으므로 건너뛰고 필요한 의존만 꽂는다
    const service = Object.create(RiotService.prototype) as RiotService;
    Object.assign(service, {
      prisma,
      logger: new Logger("test"),
      balanceScores: { refreshAccount: jest.fn().mockResolvedValue(null) },
      discordBotService: {
        syncUserTierAndLineRoles: jest.fn().mockResolvedValue(undefined),
      },
    });
    return { service, prisma };
  }

  it("경매·드래프트가 진행 중인 방의 선수는 대표 계정을 바꾸지 못한다", async () => {
    const { service, prisma } = build({ inTeamFormation: true });

    await expect(service.setPrimaryAccount("user-1", "acc-2")).rejects.toThrow(
      BadRequestException,
    );

    expect(prisma.roomParticipant.findFirst).toHaveBeenCalledWith({
      where: {
        userId: "user-1",
        role: { not: "SPECTATOR" },
        room: {
          status: { in: [RoomStatus.TEAM_SELECTION, RoomStatus.DRAFT] },
        },
      },
      select: { roomId: true },
    });
    expect(prisma.riotAccount.updateMany).not.toHaveBeenCalled();
    expect(prisma.riotAccount.update).not.toHaveBeenCalled();
  });

  it("팀 구성 중이 아니면 평소처럼 바꾼다", async () => {
    const { service, prisma } = build({ inTeamFormation: false });

    await service.setPrimaryAccount("user-1", "acc-2");

    expect(prisma.riotAccount.update).toHaveBeenCalledWith({
      where: { id: "acc-2" },
      data: { isPrimary: true },
    });
  });

  it("이미 대표인 계정을 다시 고르는 것은 막지 않는다", async () => {
    const { service, prisma } = build({
      inTeamFormation: true,
      isPrimary: true,
    });

    await expect(
      service.setPrimaryAccount("user-1", "acc-2"),
    ).resolves.toBeDefined();
    expect(prisma.roomParticipant.findFirst).not.toHaveBeenCalled();
  });

  it("팀 구성 중에는 대표 계정을 지워서 대표를 바꾸는 것도 막는다", async () => {
    const { service, prisma } = build({ inTeamFormation: true });

    await expect(service.deleteRiotAccount("user-1", "acc-1")).rejects.toThrow(
      BadRequestException,
    );
    expect(prisma.riotAccount.delete).not.toHaveBeenCalled();
  });

  it("대표가 아닌 계정은 팀 구성 중에도 지울 수 있다", async () => {
    const { service, prisma } = build({
      inTeamFormation: true,
      isPrimary: false,
    });

    await service.deleteRiotAccount("user-1", "acc-1");

    expect(prisma.riotAccount.delete).toHaveBeenCalled();
  });
});
