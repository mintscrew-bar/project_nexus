import { BadRequestException, ForbiddenException } from "@nestjs/common";
import { HostTierAdjustmentService } from "./host-tier-adjustment.service";
import { BALANCE_SCORE_VERSION } from "./balance-score.util";

const SCORES = { TOP: 20, JUNGLE: 20, MID: 31.5, ADC: 20, SUPPORT: 20 };

describe("HostTierAdjustmentService", () => {
  let prisma: any;
  let balanceScores: any;
  let service: HostTierAdjustmentService;

  /** 방 하나 — 방장 host, 참가자 u1(조정 대상)·u2 */
  const makeRoom = () => ({
    id: "room-1",
    hostId: "host",
    participants: [
      {
        userId: "u1",
        user: {
          id: "u1",
          riotAccounts: [
            {
              tier: "GOLD",
              roleTiers: [{ role: "MID", tier: "GOLD", rank: "II", lp: 0 }],
              balanceScores: {
                TOP: 20,
                JUNGLE: 20,
                MID: 20,
                ADC: 20,
                SUPPORT: 20,
              },
              balanceScoreVersion: BALANCE_SCORE_VERSION,
            },
          ],
        },
      },
      {
        userId: "u2",
        user: { id: "u2", riotAccounts: [{ tier: "SILVER", roleTiers: [] }] },
      },
    ],
    teams: [],
  });
  const row = (over: Record<string, unknown> = {}) => ({
    id: "adj-1",
    hostId: "host",
    targetUserId: "u1",
    roleTiers: { MID: { tier: "DIAMOND", rank: "II", lp: null } },
    balanceScores: SCORES,
    balanceScoreVersion: BALANCE_SCORE_VERSION,
    riotAccountId: "riot-1",
    ...over,
  });

  beforeEach(() => {
    prisma = {
      streamerProfile: { findFirst: jest.fn().mockResolvedValue({ id: "sp" }) },
      room: {
        findUnique: jest.fn().mockResolvedValue({
          hostId: "host",
          participants: [{ id: "p1", userId: "u1" }],
        }),
        findMany: jest.fn().mockResolvedValue([]),
      },
      riotAccount: { findFirst: jest.fn().mockResolvedValue({ id: "riot-1" }) },
      // 개인 페이지 조정용 — 내 방에서 뛴 내전 기록, 지금 열려 있는 내 방
      match: { findFirst: jest.fn().mockResolvedValue({ id: "match-1" }) },
      hostTierAdjustment: {
        findMany: jest.fn().mockResolvedValue([]),
        upsert: jest.fn().mockResolvedValue({}),
        update: jest.fn().mockResolvedValue({}),
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    balanceScores = {
      // 실제 서비스처럼 지금 산식의 캐시만 읽는다
      readCached: jest.fn((a: any) =>
        a.balanceScoreVersion === BALANCE_SCORE_VERSION
          ? a.balanceScores
          : null,
      ),
      computeWithRoleTiers: jest.fn().mockResolvedValue(SCORES),
    };
    service = new HostTierAdjustmentService(prisma, balanceScores);
  });

  describe("parse", () => {
    it("고친 라인만 남기고 비운 라인은 뺀다", () => {
      expect(
        service.parse({
          MID: { tier: "DIAMOND", rank: "II" },
          TOP: { tier: "", rank: "IV" },
          ADC: null,
        }),
      ).toEqual({ MID: { tier: "DIAMOND", rank: "II", lp: null } });
    });

    it("마스터 이상은 단계 없이 LP 로 받는다", () => {
      expect(service.parse({ MID: { tier: "MASTER", lp: 120 } })).toEqual({
        MID: { tier: "MASTER", rank: null, lp: 120 },
      });
    });

    it("모르는 티어·단계는 거절한다", () => {
      expect(() => service.parse({ MID: { tier: "PLASTIC" } })).toThrow(
        BadRequestException,
      );
      expect(() => service.parse({ MID: { tier: "GOLD", rank: "V" } })).toThrow(
        BadRequestException,
      );
      expect(() => service.parse("x")).toThrow(BadRequestException);
    });
  });

  describe("setForRoom", () => {
    const tiers = { MID: { tier: "DIAMOND", rank: "II" } };

    it("방장이 아니면 조정할 수 없다", async () => {
      await expect(
        service.setForRoom("someone", "room-1", "u1", tiers),
      ).rejects.toThrow(ForbiddenException);
      expect(prisma.hostTierAdjustment.upsert).not.toHaveBeenCalled();
    });

    it("인증 스트리머가 아니면 조정할 수 없다", async () => {
      prisma.streamerProfile.findFirst.mockResolvedValue(null);
      await expect(
        service.setForRoom("host", "room-1", "u1", tiers),
      ).rejects.toThrow(ForbiddenException);
    });

    it("지금 방에 없는 사람은 조정할 수 없다", async () => {
      prisma.room.findUnique.mockResolvedValue({
        hostId: "host",
        participants: [],
      });
      await expect(
        service.setForRoom("host", "room-1", "u9", tiers),
      ).rejects.toThrow(BadRequestException);
    });

    it("조정을 저장하고 예전에 계산한 점수는 비운다", async () => {
      await service.setForRoom("host", "room-1", "u1", tiers);
      const call = prisma.hostTierAdjustment.upsert.mock.calls[0][0];
      expect(call.where).toEqual({
        hostId_targetUserId: { hostId: "host", targetUserId: "u1" },
      });
      expect(call.update.roleTiers).toEqual({
        MID: { tier: "DIAMOND", rank: "II", lp: null },
      });
      expect(call.update.balanceScoreVersion).toBeNull();
    });

    it("라인을 전부 비우면 조정을 지운다", async () => {
      await service.setForRoom("host", "room-1", "u1", { MID: null });
      expect(prisma.hostTierAdjustment.deleteMany).toHaveBeenCalledWith({
        where: { hostId: "host", targetUserId: "u1" },
      });
      expect(prisma.hostTierAdjustment.upsert).not.toHaveBeenCalled();
    });
  });

  describe("listForHost — 스트리머 개인 페이지", () => {
    it("내가 정해 둔 조정을 전부 userId 별로 돌려준다", async () => {
      prisma.hostTierAdjustment.findMany.mockResolvedValue([
        row(),
        row({
          id: "adj-2",
          targetUserId: "u2",
          roleTiers: { TOP: { tier: "MASTER", rank: null, lp: 50 } },
        }),
      ]);
      await expect(service.listForHost("host")).resolves.toEqual({
        u1: { MID: { tier: "DIAMOND", rank: "II", lp: null } },
        u2: { TOP: { tier: "MASTER", rank: null, lp: 50 } },
      });
      expect(prisma.hostTierAdjustment.findMany.mock.calls[0][0].where).toEqual(
        { hostId: "host" },
      );
    });
  });

  describe("setForHost — 스트리머 개인 페이지에서 조정", () => {
    const tiers = { MID: { tier: "DIAMOND", rank: "II" } };

    it("인증 스트리머가 아니면 조정할 수 없다", async () => {
      prisma.streamerProfile.findFirst.mockResolvedValue(null);
      await expect(service.setForHost("host", "u1", tiers)).rejects.toThrow(
        ForbiddenException,
      );
      expect(prisma.hostTierAdjustment.upsert).not.toHaveBeenCalled();
    });

    it("내 방에서 내전을 뛴 사람이면 방에 없어도 저장한다", async () => {
      const result = await service.setForHost("host", "u1", tiers);
      // 내가 방장이었던, 끝난 내전의 명단에 그 사람이 있는지 본다
      const where = prisma.match.findFirst.mock.calls[0][0].where;
      expect(where.roomHostId).toBe("host");
      expect(where.rosterSnapshots).toEqual({ some: { userId: "u1" } });
      const call = prisma.hostTierAdjustment.upsert.mock.calls[0][0];
      expect(call.where).toEqual({
        hostId_targetUserId: { hostId: "host", targetUserId: "u1" },
      });
      expect(call.update.balanceScoreVersion).toBeNull();
      expect(result).toEqual({
        roleTiers: { MID: { tier: "DIAMOND", rank: "II", lp: null } },
        openRoomIds: [],
      });
    });

    it("지금 내 방에 들어와 있는 사람은 뛴 기록이 없어도 조정할 수 있고, 그 방 번호를 돌려준다", async () => {
      prisma.match.findFirst.mockResolvedValue(null);
      prisma.room.findMany.mockResolvedValue([{ id: "room-1" }]);
      const result = await service.setForHost("host", "u1", tiers);
      expect(prisma.hostTierAdjustment.upsert).toHaveBeenCalled();
      expect(result.openRoomIds).toEqual(["room-1"]);
      const where = prisma.room.findMany.mock.calls[0][0].where;
      expect(where.hostId).toBe("host");
      expect(where.participants).toEqual({ some: { userId: "u1" } });
    });

    it("내 방에서 뛴 적도 없고 지금 내 방에도 없는 사람은 조정할 수 없다", async () => {
      prisma.match.findFirst.mockResolvedValue(null);
      await expect(service.setForHost("host", "u9", tiers)).rejects.toThrow(
        BadRequestException,
      );
      expect(prisma.hostTierAdjustment.upsert).not.toHaveBeenCalled();
    });

    it("라인을 전부 비우면 조정을 지운다", async () => {
      const result = await service.setForHost("host", "u1", { MID: null });
      expect(prisma.hostTierAdjustment.deleteMany).toHaveBeenCalledWith({
        where: { hostId: "host", targetUserId: "u1" },
      });
      expect(prisma.hostTierAdjustment.upsert).not.toHaveBeenCalled();
      expect(result.roleTiers).toEqual({});
    });
  });

  describe("applyToRoom", () => {
    it("조정이 없는 방은 그대로 두고 스트리머 확인도 하지 않는다", async () => {
      const room = makeRoom();
      await service.applyToRoom(room);
      expect(prisma.streamerProfile.findFirst).not.toHaveBeenCalled();
      expect(room.participants[0].user.riotAccounts[0].roleTiers).toEqual([
        { role: "MID", tier: "GOLD", rank: "II", lp: 0 },
      ]);
    });

    it("방장이 인증 스트리머가 아니면 조정을 적용하지 않는다", async () => {
      prisma.hostTierAdjustment.findMany.mockResolvedValue([row()]);
      prisma.streamerProfile.findFirst.mockResolvedValue(null);
      const room = makeRoom();
      await service.applyToRoom(room);
      const account: any = room.participants[0].user.riotAccounts[0];
      expect(account.hostAdjustedRoles).toBeUndefined();
      expect(account.roleTiers[0].tier).toBe("GOLD");
    });

    it("조정한 라인의 티어와 점수를 바꾸고 표시를 붙인다 — 다른 참가자는 그대로", async () => {
      prisma.hostTierAdjustment.findMany.mockResolvedValue([row()]);
      const room = makeRoom();
      await service.applyToRoom(room);

      const account: any = room.participants[0].user.riotAccounts[0];
      expect(account.roleTiers).toEqual([
        {
          role: "MID",
          tier: "DIAMOND",
          rank: "II",
          lp: 0,
          adjustedByHost: true,
        },
      ]);
      expect(account.hostAdjustedRoles).toEqual(["MID"]);
      expect(account.balanceScores).toEqual(SCORES);
      // 저장된 점수가 지금 산식이라 다시 계산하지 않는다
      expect(balanceScores.computeWithRoleTiers).not.toHaveBeenCalled();

      const other: any = room.participants[1].user.riotAccounts[0];
      expect(other.hostAdjustedRoles).toBeUndefined();
    });

    it("저장된 점수가 없으면 조정을 넣어 다시 계산하고 저장한다", async () => {
      prisma.hostTierAdjustment.findMany.mockResolvedValue([
        row({ balanceScores: null, balanceScoreVersion: null }),
      ]);
      const room = makeRoom();
      await service.applyToRoom(room);

      expect(balanceScores.computeWithRoleTiers).toHaveBeenCalledWith(
        "riot-1",
        [{ role: "MID", tier: "DIAMOND", rank: "II", lp: null }],
      );
      expect(prisma.hostTierAdjustment.update.mock.calls[0][0].data).toEqual(
        expect.objectContaining({
          balanceScores: SCORES,
          balanceScoreVersion: BALANCE_SCORE_VERSION,
          riotAccountId: "riot-1",
        }),
      );
      expect(
        (room.participants[0].user.riotAccounts[0] as any).balanceScores,
      ).toEqual(SCORES);
    });

    it("팀에 들어간 뒤(팀원 목록)에도 같은 조정이 보인다", async () => {
      prisma.hostTierAdjustment.findMany.mockResolvedValue([row()]);
      const room: any = makeRoom();
      room.teams = [
        {
          members: [
            {
              userId: "u1",
              user: { riotAccounts: [{ roleTiers: [], balanceScores: null }] },
            },
          ],
        },
      ];
      await service.applyToRoom(room);
      expect(
        room.teams[0].members[0].user.riotAccounts[0].hostAdjustedRoles,
      ).toEqual(["MID"]);
    });

    it("조회가 실패해도 방 읽기를 막지 않는다", async () => {
      prisma.hostTierAdjustment.findMany.mockRejectedValue(
        new Error("db down"),
      );
      await expect(service.applyToRoom(makeRoom())).resolves.toBeUndefined();
    });
  });

  describe("applyToAccountInRoom — 방 안에서 여는 프로필 카드", () => {
    const account = () => ({
      roleTiers: [{ role: "MID", tier: "GOLD", rank: "II", lp: 0 }],
      balanceScores: null as unknown,
    });

    beforeEach(() => {
      prisma.room.findUnique.mockResolvedValue({
        hostId: "host",
        participants: [{ id: "p1" }],
      });
      prisma.hostTierAdjustment.findUnique = jest.fn().mockResolvedValue(row());
    });

    it("그 방의 방장이 조정해 둔 값으로 바꾼다", async () => {
      const acc: any = account();
      await service.applyToAccountInRoom("room-1", "u1", acc);
      expect(prisma.hostTierAdjustment.findUnique).toHaveBeenCalledWith({
        where: { hostId_targetUserId: { hostId: "host", targetUserId: "u1" } },
      });
      expect(acc.roleTiers[0]).toEqual(
        expect.objectContaining({ tier: "DIAMOND", adjustedByHost: true }),
      );
      expect(acc.balanceScores).toEqual(SCORES);
    });

    it("그 방 참가자가 아니면 조정을 보여 주지 않는다", async () => {
      prisma.room.findUnique.mockResolvedValue({
        hostId: "host",
        participants: [],
      });
      const acc: any = account();
      await service.applyToAccountInRoom("room-1", "u1", acc);
      expect(acc.roleTiers[0].tier).toBe("GOLD");
      expect(prisma.hostTierAdjustment.findUnique).not.toHaveBeenCalled();
    });

    it("방이 없거나 조회가 실패해도 프로필은 그대로 돌려준다", async () => {
      prisma.room.findUnique.mockRejectedValue(new Error("db down"));
      const acc: any = account();
      await expect(
        service.applyToAccountInRoom("room-x", "u1", acc),
      ).resolves.toBeUndefined();
      expect(acc.roleTiers[0].tier).toBe("GOLD");
    });
  });
});
