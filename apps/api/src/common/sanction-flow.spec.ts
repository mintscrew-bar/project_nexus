import { AdminService } from "../modules/admin/admin.service";
import { DiscordBotService } from "../modules/discord/discord-bot.service";
import { AuthService } from "../modules/auth/auth.service";
import { DmService } from "../modules/dm/dm.service";
import { RoomService } from "../modules/room/room.service";
import { isLoginBlocked } from "./security/access-revocation";
import { sanctionNotice } from "./security/participation";

/**
 * 제재 흐름 (2026-12 전수 점검 M-A3, M-D3).
 * - 이의제기를 승인하면 DB 뿐 아니라 접속 차단 표시(Redis)도 풀린다.
 * - 정지·제한 중인 계정은 봇으로 방을 열거나 참가하거나 출석할 수 없다.
 */
describe("제재 흐름", () => {
  describe("이의제기 승인 (M-A3)", () => {
    const build = (userAfter: object) => {
      const redis = { set: jest.fn(), del: jest.fn(), exists: jest.fn() };
      const tx = {
        appeal: { update: jest.fn(async () => ({ id: "appeal-1" })) },
        user: { update: jest.fn() },
        adminAuditLog: { create: jest.fn() },
      };
      const prisma = {
        appeal: {
          findUnique: jest.fn(async () => ({
            id: "appeal-1",
            userId: "user-1",
            status: "PENDING",
            user: { id: "user-1", isBanned: true, isRestricted: false },
          })),
        },
        user: { findUnique: jest.fn(async () => userAfter) },
        $transaction: jest.fn(async (fn: any) => fn(tx)),
      };
      const service = Object.create(AdminService.prototype) as any;
      Object.assign(service, { prisma, redis });
      return { service: service as AdminService, redis, tx };
    };
    const cleared = {
      isBanned: false,
      banUntil: null,
      isRestricted: false,
      restrictedUntil: null,
    };

    it("승인하면 영구 밴의 접속 차단 표시를 지운다", async () => {
      const { service, redis, tx } = build(cleared);

      await service.reviewAppeal("appeal-1", "APPROVED", "admin-1");

      expect(tx.user.update).toHaveBeenCalled();
      expect(redis.del).toHaveBeenCalledWith("auth:revoked:user-1");
    });

    it("거절하면 차단 표시를 건드리지 않는다", async () => {
      const { service, redis, tx } = build(cleared);

      await service.reviewAppeal("appeal-1", "REJECTED", "admin-1");

      expect(tx.user.update).not.toHaveBeenCalled();
      expect(redis.del).not.toHaveBeenCalled();
      expect(redis.set).not.toHaveBeenCalled();
    });
  });

  describe("봇 경로의 제재 확인 (M-D3)", () => {
    const build = (user: object | null) => {
      const service = Object.create(DiscordBotService.prototype) as any;
      Object.assign(service, {
        prisma: { user: { findUnique: jest.fn(async () => user) } },
      });
      return {
        sanctionNoticeFor: (id: string): Promise<string | null> =>
          service.sanctionNoticeFor(id, "방에 참가할"),
      };
    };
    const future = new Date(Date.now() + 86_400_000);
    const past = new Date(Date.now() - 86_400_000);

    it("제재가 없으면 통과한다", async () => {
      await expect(
        build({ isBanned: false, isRestricted: false }).sanctionNoticeFor("u"),
      ).resolves.toBeNull();
    });

    it("영구 밴은 막는다", async () => {
      await expect(
        build({ isBanned: true, banUntil: null }).sanctionNoticeFor("u"),
      ).resolves.toBe("이용이 정지된 계정입니다. 방에 참가할 수 없습니다.");
    });

    it("기간이 남은 밴·제한은 막는다", async () => {
      await expect(
        build({ isBanned: true, banUntil: future }).sanctionNoticeFor("u"),
      ).resolves.toContain("이용이 제한된 계정입니다");
      await expect(
        build({
          isRestricted: true,
          restrictedUntil: future,
        }).sanctionNoticeFor("u"),
      ).resolves.toContain("이용이 제한된 계정입니다");
    });

    it("기간이 끝난 제재는 통과한다(로그인과 같은 기준)", async () => {
      await expect(
        build({ isBanned: true, banUntil: past }).sanctionNoticeFor("u"),
      ).resolves.toBeNull();
      await expect(
        build({
          isRestricted: true,
          restrictedUntil: past,
        }).sanctionNoticeFor("u"),
      ).resolves.toBeNull();
    });
  });

  /**
   * 제재의 효력 (운영자 결정 2026-12-24).
   * 영구 밴은 로그인 자체가 막히고, 기간 밴·임시 제한은 로그인이 되되
   * 게임 참가와 글쓰기가 막힌다 — 그래야 설정 화면에서 이의제기를 낼 수 있다.
   */
  describe("기간 제재는 로그인이 되고 참가·글쓰기만 막힌다", () => {
    const future = new Date(Date.now() + 86_400_000);
    const sanctions: [string, object][] = [
      ["기간 밴", { isBanned: true, banUntil: future }],
      ["임시 제한", { isRestricted: true, restrictedUntil: future }],
    ];

    const authWith = (user: object) => {
      const redis = { set: jest.fn(), del: jest.fn(), exists: jest.fn() };
      const service = Object.create(AuthService.prototype) as any;
      Object.assign(service, {
        redis,
        prisma: {
          user: { findUnique: jest.fn(async () => user), update: jest.fn() },
        },
      });
      return { service: service as AuthService, redis };
    };

    it.each(sanctions)(
      "%s 중에도 로그인이 되고, 예전 기준의 접속 차단 표시를 지운다",
      async (_name, sanction) => {
        const { service, redis } = authWith(sanction);

        await expect(service.checkAccountStatus("u1")).resolves.toBeUndefined();
        expect(redis.del).toHaveBeenCalledWith("auth:revoked:u1");
      },
    );

    it("영구 밴은 로그인이 막힌다", async () => {
      const { service, redis } = authWith({ isBanned: true, banUntil: null });

      await expect(service.checkAccountStatus("u1")).rejects.toThrow(
        "Account is banned permanently",
      );
      expect(redis.del).not.toHaveBeenCalled();
    });

    it("제재가 없는 계정의 로그인은 Redis 를 건드리지 않는다", async () => {
      const { service, redis } = authWith({ isBanned: false });

      await service.checkAccountStatus("u1");
      expect(redis.del).not.toHaveBeenCalled();
    });

    it("로그인을 막는 것은 영구 밴뿐이다", () => {
      expect(isLoginBlocked({ isBanned: true, banUntil: null })).toBe(true);
      expect(isLoginBlocked({ isBanned: true, banUntil: future })).toBe(false);
      expect(
        isLoginBlocked({ isRestricted: true, restrictedUntil: future }),
      ).toBe(false);
      expect(isLoginBlocked({})).toBe(false);
    });

    describe.each(sanctions)("%s 중인 계정", (_name, sanction) => {
      const prisma = () => ({
        user: { findUnique: jest.fn(async () => sanction) },
        roomParticipant: { findFirst: jest.fn(async () => ({ id: "p1" })) },
        clanMember: { findFirst: jest.fn(async () => ({ id: "m1" })) },
        chatMessage: { create: jest.fn() },
        clanChatMessage: { create: jest.fn() },
      });

      it("방을 만들 수 없다", async () => {
        const service = Object.create(RoomService.prototype) as any;
        Object.assign(service, {
          prisma: prisma(),
          shutdownService: { isShuttingDown: () => false },
        });

        await expect(service.createRoom("u1", {})).rejects.toThrow(
          /제한 중에는 방을 만들 수 없습니다\. 설정 화면에서 이의제기/,
        );
      });

      it("방에 참가할 수 없다", async () => {
        const service = Object.create(RoomService.prototype) as any;
        Object.assign(service, { prisma: prisma() });

        await expect(service.joinRoom("u1", { roomId: "r1" })).rejects.toThrow(
          /제한 중에는 방에 참가할 수 없습니다/,
        );
      });

      it("들어와 있던 방에서도 채팅을 보낼 수 없다", async () => {
        const db = prisma();
        const service = Object.create(RoomService.prototype) as any;
        Object.assign(service, { prisma: db });

        await expect(
          service.sendChatMessage("u1", "r1", "안녕"),
        ).rejects.toThrow(/제한 중에는 채팅을 보낼 수 없습니다/);
        expect(db.chatMessage.create).not.toHaveBeenCalled();
      });

      it("DM 을 보낼 수 없다", async () => {
        const service = Object.create(DmService.prototype) as any;
        Object.assign(service, { prisma: prisma() });

        await expect(service.sanctionNoticeFor("u1")).resolves.toMatch(
          /제한 중에는 메시지를 보낼 수 없습니다/,
        );
      });
    });

    it("제재가 없으면 안내 문구가 없다", () => {
      expect(sanctionNotice({ isBanned: false }, "방을 만들")).toBeNull();
      expect(sanctionNotice(null, "방을 만들")).toBeNull();
    });
  });
});
