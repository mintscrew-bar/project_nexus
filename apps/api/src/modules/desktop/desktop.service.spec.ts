import { NotFoundException } from "@nestjs/common";
import { DesktopService } from "./desktop.service";
import { hashBroadcastToken } from "../broadcast/broadcast-resolve.util";

/** prisma.desktopDevice 만 흉내 낸다 */
function makePrisma() {
  return {
    desktopDevice: {
      create: jest.fn(async ({ data }: any) => ({
        id: "dev-1",
        createdAt: new Date("2026-12-08T00:00:00Z"),
        ...data,
      })),
      findUnique: jest.fn(),
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn(),
      update: jest.fn().mockResolvedValue({}),
    },
  };
}

describe("DesktopService", () => {
  it("issueDevice — nxd_ 열쇠 원문은 돌려주기만 하고 저장은 해시로만 한다", async () => {
    const prisma = makePrisma();
    const service = new DesktopService(prisma as never);

    const issued = await service.issueDevice("user-1", {
      name: "Windows PC",
      appVersion: "0.1.0",
    });

    expect(issued.key).toMatch(/^nxd_[A-Za-z0-9_-]{43}$/);
    const data = prisma.desktopDevice.create.mock.calls[0][0].data;
    expect(data.keyHash).toBe(hashBroadcastToken(issued.key));
    expect(JSON.stringify(data)).not.toContain(issued.key);
    expect(data).toMatchObject({
      userId: "user-1",
      name: "Windows PC",
      appVersion: "0.1.0",
    });
    expect(issued).toMatchObject({ id: "dev-1", name: "Windows PC" });
  });

  it("authenticate — 모르는 열쇠는 null", async () => {
    const prisma = makePrisma();
    prisma.desktopDevice.findUnique.mockResolvedValue(null);
    const service = new DesktopService(prisma as never);
    await expect(service.authenticate("nxd_틀림")).resolves.toBeNull();
  });

  it("authenticate — 끊긴 열쇠는 null", async () => {
    const prisma = makePrisma();
    prisma.desktopDevice.findUnique.mockResolvedValue({
      id: "dev-1",
      userId: "user-1",
      revokedAt: new Date(),
      lastSeenAt: null,
    });
    const service = new DesktopService(prisma as never);
    await expect(service.authenticate("nxd_abc")).resolves.toBeNull();
  });

  it("authenticate — 정상 열쇠는 기기를 돌려주고 마지막 접속을 갱신한다", async () => {
    const prisma = makePrisma();
    prisma.desktopDevice.findUnique.mockResolvedValue({
      id: "dev-1",
      userId: "user-1",
      revokedAt: null,
      lastSeenAt: null,
    });
    const service = new DesktopService(prisma as never);

    await expect(service.authenticate("nxd_abc")).resolves.toEqual({
      id: "dev-1",
      userId: "user-1",
    });
    expect(prisma.desktopDevice.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { keyHash: hashBroadcastToken("nxd_abc") },
      }),
    );
    expect(prisma.desktopDevice.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "dev-1" } }),
    );
  });

  it("authenticate — 1분 안에 다시 오면 마지막 접속을 또 쓰지 않는다", async () => {
    const prisma = makePrisma();
    prisma.desktopDevice.findUnique.mockResolvedValue({
      id: "dev-1",
      userId: "user-1",
      revokedAt: null,
      lastSeenAt: new Date(Date.now() - 10_000),
    });
    const service = new DesktopService(prisma as never);
    await service.authenticate("nxd_abc");
    expect(prisma.desktopDevice.update).not.toHaveBeenCalled();
  });

  it("revokeDevice — 남의 기기면 NotFound", async () => {
    const prisma = makePrisma();
    prisma.desktopDevice.findFirst.mockResolvedValue(null);
    const service = new DesktopService(prisma as never);
    await expect(service.revokeDevice("user-1", "dev-x")).rejects.toThrow(
      NotFoundException,
    );
    expect(prisma.desktopDevice.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "dev-x", userId: "user-1", revokedAt: null },
      }),
    );
  });

  it("revokeDevice — 내 기기면 끊은 시각을 적는다", async () => {
    const prisma = makePrisma();
    prisma.desktopDevice.findFirst.mockResolvedValue({ id: "dev-1" });
    const service = new DesktopService(prisma as never);
    await expect(service.revokeDevice("user-1", "dev-1")).resolves.toEqual({
      ok: true,
    });
    expect(prisma.desktopDevice.update).toHaveBeenCalledWith({
      where: { id: "dev-1" },
      data: { revokedAt: expect.any(Date) },
    });
  });

  it("listDevices — 끊기지 않은 내 기기만 최근 접속순", async () => {
    const prisma = makePrisma();
    const service = new DesktopService(prisma as never);
    await service.listDevices("user-1");
    expect(prisma.desktopDevice.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: "user-1", revokedAt: null },
        orderBy: [{ lastSeenAt: "desc" }],
      }),
    );
  });

  it("revokeSelf — 열쇠 주인 기기 자신을 끊는다(앱 본체가 계정과 상관없이 부른다)", async () => {
    const prisma = makePrisma();
    const service = new DesktopService(prisma as never);
    await expect(service.revokeSelf("dev-1")).resolves.toEqual({ ok: true });
    expect(prisma.desktopDevice.update).toHaveBeenCalledWith({
      where: { id: "dev-1" },
      data: { revokedAt: expect.any(Date) },
    });
  });

  describe("authenticate — 밴·제한된 사람의 열쇠 (2026-12 보안 점검)", () => {
    const device = (user: Record<string, unknown>) => ({
      id: "dev-1",
      userId: "user-1",
      revokedAt: null,
      lastSeenAt: null,
      user,
    });
    const future = () => new Date(Date.now() + 3600_000);
    const past = () => new Date(Date.now() - 3600_000);

    it("영구 밴이면 null — 앱이 결과창·접속 상태를 계속 보내지 못한다", async () => {
      const prisma = makePrisma();
      prisma.desktopDevice.findUnique.mockResolvedValue(
        device({ isBanned: true, banUntil: null }),
      );
      const service = new DesktopService(prisma as never);
      await expect(service.authenticate("nxd_abc")).resolves.toBeNull();
    });

    it("기간 밴 중이면 null", async () => {
      const prisma = makePrisma();
      prisma.desktopDevice.findUnique.mockResolvedValue(
        device({ isBanned: true, banUntil: future() }),
      );
      const service = new DesktopService(prisma as never);
      await expect(service.authenticate("nxd_abc")).resolves.toBeNull();
    });

    it("제한 중이면 null", async () => {
      const prisma = makePrisma();
      prisma.desktopDevice.findUnique.mockResolvedValue(
        device({ isRestricted: true, restrictedUntil: future() }),
      );
      const service = new DesktopService(prisma as never);
      await expect(service.authenticate("nxd_abc")).resolves.toBeNull();
    });

    it("기간이 지난 밴·제한이면 통과한다", async () => {
      const prisma = makePrisma();
      prisma.desktopDevice.findUnique.mockResolvedValue(
        device({
          isBanned: true,
          banUntil: past(),
          isRestricted: true,
          restrictedUntil: past(),
        }),
      );
      const service = new DesktopService(prisma as never);
      await expect(service.authenticate("nxd_abc")).resolves.toEqual({
        id: "dev-1",
        userId: "user-1",
      });
    });
  });
});
