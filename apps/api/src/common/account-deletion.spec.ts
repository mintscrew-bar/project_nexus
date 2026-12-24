import { readFileSync } from "fs";
import { join } from "path";
import {
  assertAccountDeletable,
  deleteAccountKeepingRecords,
} from "./security/account-deletion";
import { AdminService } from "../modules/admin/admin.service";
import { UserService } from "../modules/user/user.service";

/**
 * 계정 삭제 (2026-12 전수 점검 M-A4, M-A5).
 * 방장·진행 중인 내전의 팀장·클랜장은 안내와 함께 막고(500 이 아니라 409),
 * 지난 기록(끝난 방의 팀, 감사 로그)은 남긴다.
 */
describe("계정 삭제", () => {
  const makePrisma = (over: Record<string, unknown[]> = {}) => {
    const prisma: any = {
      clan: { findMany: jest.fn(async () => over.clans ?? []) },
      room: { findMany: jest.fn(async () => over.rooms ?? []) },
      team: { findMany: jest.fn(async () => over.teams ?? []) },
      user: {
        findUnique: jest.fn(async () => ({
          id: "u1",
          username: "철수",
          role: "USER",
        })),
        delete: jest.fn(() => "delete-op"),
      },
      adminAuditLog: {
        updateMany: jest.fn(() => "audit-op"),
        create: jest.fn(),
      },
      $transaction: jest.fn(async (ops: unknown[]) => ops),
    };
    return prisma;
  };

  it("걸리는 자리가 없으면 감사 로그에 이름을 남기고 지운다", async () => {
    const prisma = makePrisma();

    await deleteAccountKeepingRecords(prisma, "u1");

    expect(prisma.adminAuditLog.updateMany).toHaveBeenCalledWith({
      where: { adminId: "u1" },
      data: { adminName: "철수" },
    });
    expect(prisma.user.delete).toHaveBeenCalledWith({ where: { id: "u1" } });
    // 이름을 남기는 일과 삭제가 한 트랜잭션이고, 이름이 먼저다
    expect(prisma.$transaction).toHaveBeenCalledWith(["audit-op", "delete-op"]);
  });

  it.each([
    [
      "클랜장",
      { clans: [{ name: "넥서스" }] },
      /클랜장인 클랜 「넥서스」.*넘기거나 해산/,
    ],
    [
      "방장",
      { rooms: [{ name: "저녁 내전" }] },
      /방장인 방 「저녁 내전」.*방을 닫은 뒤/,
    ],
    [
      "진행 중인 내전의 팀장",
      { teams: [{ room: { name: "결승" } }] },
      /팀장으로 참가 중인 내전 「결승」.*끝난 뒤/,
    ],
  ])("%s이면 할 일을 알려 주고 막는다(409)", async (_name, over, message) => {
    const prisma = makePrisma(over);

    await expect(
      deleteAccountKeepingRecords(prisma, "u1"),
    ).rejects.toMatchObject({
      status: 409,
      message: expect.stringMatching(message),
    });
    expect(prisma.user.delete).not.toHaveBeenCalled();
    expect(prisma.adminAuditLog.updateMany).not.toHaveBeenCalled();
  });

  it("끝난 방의 팀장은 막지 않는다 — 조회가 끝난 방을 뺀다", async () => {
    const prisma = makePrisma();

    await assertAccountDeletable(prisma, "u1");

    expect(prisma.team.findMany.mock.calls[0][0].where).toEqual({
      captainId: "u1",
      room: { status: { not: "COMPLETED" } },
    });
  });

  it("여러 개면 두 개까지만 이름을 보여 준다", async () => {
    const prisma = makePrisma({
      rooms: [{ name: "a" }, { name: "b" }, { name: "c" }, { name: "d" }],
    });

    await expect(assertAccountDeletable(prisma, "u1")).rejects.toThrow(
      "방장인 방 「a」, 「b」 외 2개이(가) 남아 있습니다.",
    );
  });

  it("회원 탈퇴가 이 처리를 거친다", async () => {
    const prisma = makePrisma({ rooms: [{ name: "저녁 내전" }] });
    const service = Object.create(UserService.prototype) as any;
    Object.assign(service, { prisma, findById: jest.fn() });

    await expect(service.deleteAccount("u1")).rejects.toMatchObject({
      status: 409,
    });
    expect(prisma.user.delete).not.toHaveBeenCalled();
  });

  it("관리자 대리 삭제는 걸리면 '삭제함' 기록도 남기지 않는다", async () => {
    const prisma = makePrisma({ clans: [{ name: "넥서스" }] });
    const service = Object.create(AdminService.prototype) as any;
    Object.assign(service, { prisma });

    await expect(
      (service as AdminService).deleteUser("u1", "admin-1", "철수", "요청"),
    ).rejects.toMatchObject({ status: 409 });
    expect(prisma.adminAuditLog.create).not.toHaveBeenCalled();
    expect(prisma.user.delete).not.toHaveBeenCalled();
  });

  it("마이그레이션이 감사 로그와 팀장 관계를 '비우기'로 바꾼다", () => {
    const sql = readFileSync(
      join(
        __dirname,
        "../../../../packages/database/prisma/migrations/20261224_keep_records_on_withdrawal/migration.sql",
      ),
      "utf8",
    );
    expect(sql).toMatch(
      /"admin_audit_logs_adminId_fkey"\s+FOREIGN KEY \("adminId"\) REFERENCES "users"\("id"\) ON DELETE SET NULL/,
    );
    expect(sql).toMatch(
      /"teams_captainId_fkey"\s+FOREIGN KEY \("captainId"\) REFERENCES "users"\("id"\) ON DELETE SET NULL/,
    );
    expect(sql).not.toMatch(/ON DELETE CASCADE/);
  });
});
