import { AdminService } from "../modules/admin/admin.service";
import { DiscordBotService } from "../modules/discord/discord-bot.service";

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
      return service as {
        sanctionNoticeFor(id: string): Promise<string | null>;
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
      ).resolves.toContain("기한 없음");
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
});
