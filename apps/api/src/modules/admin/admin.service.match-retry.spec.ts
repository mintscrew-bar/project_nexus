import { makeAdminService } from "./__tests__/make-admin-service";

/**
 * 관리자의 롤 경기 수집 재시도. 수집이 멈춘 경기를 수집기가 다시 보게 한다.
 */
function makeService(overrides: Record<string, any> = {}) {
  const prisma: any = {
    match: { findUnique: jest.fn(), update: jest.fn().mockResolvedValue({}) },
    adminAuditLog: { create: jest.fn().mockResolvedValue({}) },
    $transaction: jest.fn().mockResolvedValue([]),
    ...overrides,
  };
  const service = makeAdminService({ prisma });
  return { service, prisma };
}

describe("AdminService 경기 수집 재시도", () => {
  describe("retryMatchCollection (롤)", () => {
    const base = {
      id: "m1",
      isInternal: true,
      status: "COMPLETED",
      dataCollected: false,
      collectAttempts: 10,
      tournamentCode: "KR-ABC",
      riotMatchId: null,
    };

    it("시도 횟수를 0 으로 돌려 수집기가 다시 보게 한다", async () => {
      const { service, prisma } = makeService();
      prisma.match.findUnique.mockResolvedValue(base);

      await service.retryMatchCollection("m1", "admin-1");

      expect(prisma.match.update).toHaveBeenCalledWith({
        where: { id: "m1" },
        data: { collectAttempts: 0, lastCollectAttemptAt: null },
      });
      expect(prisma.adminAuditLog.create.mock.calls[0][0].data).toMatchObject({
        action: "MATCH_COLLECT_RETRY",
        details: { previousAttempts: 10, mode: "queue", recollect: false },
      });
    });

    // 2026-11-01: 외부 토너먼트 코드로 한 판은 Nexus 에 코드가 없어도 Riot 에 있다
    it("코드·매치 ID 가 없으면 거부하지 않고 크로스레퍼런스 모드를 돌려준다", async () => {
      const { service, prisma } = makeService();
      prisma.match.findUnique.mockResolvedValue({
        ...base,
        tournamentCode: null,
      });

      await expect(service.retryMatchCollection("m1", "a")).resolves.toEqual({
        ok: true,
        mode: "crossref",
      });
      expect(prisma.match.update).toHaveBeenCalled();
    });

    // 11-02 이전 저장분은 부계정·대타를 빼고 저장했다 — 다시 받으면 채워진다
    it("이미 수집된 경기도 Riot 매치 ID 가 있으면 미수집으로 돌려 다시 받는다", async () => {
      const { service, prisma } = makeService();
      prisma.match.findUnique.mockResolvedValue({
        ...base,
        dataCollected: true,
        riotMatchId: "KR_1",
      });

      await expect(service.retryMatchCollection("m1", "a")).resolves.toEqual({
        ok: true,
        mode: "queue",
      });
      expect(prisma.match.update).toHaveBeenCalledWith({
        where: { id: "m1" },
        data: {
          collectAttempts: 0,
          lastCollectAttemptAt: null,
          dataCollected: false,
        },
      });
    });

    it("방장 결과창으로 만든 전적(client)은 Riot 매치 ID 가 없어도 참가자 대조로 다시 찾는다(전적은 그대로 둠)", async () => {
      const { service, prisma } = makeService();
      prisma.match.findUnique.mockResolvedValue({
        ...base,
        dataCollected: true,
        dataSource: "client",
        riotMatchId: null,
        tournamentCode: null,
      });
      await expect(
        service.retryMatchCollection("m1", "a"),
      ).resolves.toMatchObject({
        ok: true,
        mode: "crossref",
      });
      const data = prisma.match.update.mock.calls[0][0].data;
      expect(data.collectAttempts).toBe(0);
      // 결과창 전적은 그대로 보이게 — 수집 대상엔 dataSource=client 로 이미 들어간다
      expect(data.dataCollected).toBeUndefined();
    });

    it.each([
      [
        "수집됐는데 매치 ID 없음",
        { dataCollected: true, riotMatchId: null },
        "Riot 매치 ID 가 없어",
      ],
      ["아직 안 끝남", { status: "IN_PROGRESS" }, "끝난 경기만"],
    ])("%s 는 거부한다", async (_n, over, message) => {
      const { service, prisma } = makeService();
      prisma.match.findUnique.mockResolvedValue({ ...base, ...over });

      await expect(service.retryMatchCollection("m1", "a")).rejects.toThrow(
        message,
      );
      expect(prisma.match.update).not.toHaveBeenCalled();
    });

    it("외부 랭크 매치나 없는 경기는 404", async () => {
      const { service, prisma } = makeService();
      prisma.match.findUnique.mockResolvedValue({ ...base, isInternal: false });
      await expect(service.retryMatchCollection("m1", "a")).rejects.toThrow(
        "찾을 수 없습니다",
      );
    });
  });
});
