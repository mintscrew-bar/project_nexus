import { AdminAction } from "@nexus/database";
import { makeAdminService } from "./__tests__/make-admin-service";

/** 관리자 계정 삭제 — 로그인 못 하는 사용자의 탈퇴 요청을 대신 처리(회원 탈퇴와 같은 처리) */
function makeService(target: any) {
  const prisma: any = {
    user: {
      findUnique: jest.fn().mockResolvedValue(target),
      delete: jest.fn().mockResolvedValue({}),
    },
    adminAuditLog: {
      create: jest.fn().mockResolvedValue({}),
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    // 삭제 전 확인(account-deletion.ts) — 방장·팀장·클랜장이 아닌 계정
    clan: { findMany: jest.fn().mockResolvedValue([]) },
    room: { findMany: jest.fn().mockResolvedValue([]) },
    team: { findMany: jest.fn().mockResolvedValue([]) },
    $transaction: jest.fn(async (ops: unknown[]) => Promise.all(ops)),
  };
  const service = makeAdminService({ prisma });
  return { service, prisma };
}

const user = (over: Record<string, any> = {}) => ({
  id: "u-9",
  username: "덕후의삶",
  role: "USER",
  ...over,
});

describe("AdminService.deleteUser (관리자 계정 삭제)", () => {
  it("확인 닉네임이 맞으면 지우고, 지운 닉네임을 관리자 기록에 남긴다", async () => {
    const { service, prisma } = makeService(user());
    await expect(
      service.deleteUser(
        "u-9",
        "admin-1",
        "덕후의삶",
        "디스코드 로그인이 안 돼 본인 요청",
      ),
    ).resolves.toEqual({ ok: true, username: "덕후의삶" });
    expect(prisma.user.delete).toHaveBeenCalledWith({ where: { id: "u-9" } });
    const log = prisma.adminAuditLog.create.mock.calls[0][0].data;
    expect(log).toMatchObject({
      adminId: "admin-1",
      action: AdminAction.USER_DELETE,
      targetType: "user",
      targetId: "u-9",
    });
    expect(JSON.stringify(log)).toContain("덕후의삶");
    expect(JSON.stringify(log)).toContain("본인 요청");
    // 기록을 먼저 남긴다 — 지운 뒤엔 누구였는지 알 수 없다
    expect(
      prisma.adminAuditLog.create.mock.invocationCallOrder[0],
    ).toBeLessThan(prisma.user.delete.mock.invocationCallOrder[0]);
  });

  it.each([
    ["확인 닉네임이 다르면", user(), "u-9", "admin-1", "덕후의 삶", "닉네임"],
    [
      "자기 자신은",
      user({ id: "admin-1" }),
      "admin-1",
      "admin-1",
      "덕후의삶",
      "자신",
    ],
    [
      "다른 관리자는",
      user({ role: "ADMIN" }),
      "u-9",
      "admin-1",
      "덕후의삶",
      "관리자",
    ],
  ])(
    "%s 지우지 않는다",
    async (_n, target, id, requester, confirm, message) => {
      const { service, prisma } = makeService(target);
      await expect(
        service.deleteUser(id, requester, confirm, "사유"),
      ).rejects.toThrow(message);
      expect(prisma.user.delete).not.toHaveBeenCalled();
    },
  );

  it("없는 유저면 찾을 수 없다", async () => {
    const { service, prisma } = makeService(null);
    await expect(
      service.deleteUser("nope", "admin-1", "x", "사유"),
    ).rejects.toThrow("찾을 수 없");
    expect(prisma.user.delete).not.toHaveBeenCalled();
  });
});
