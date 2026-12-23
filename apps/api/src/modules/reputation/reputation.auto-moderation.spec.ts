import { ReputationService } from "./reputation.service";

/**
 * 신고 누적 자동 제한 (2026-12 전수 점검 H7).
 *
 * 예전에는 24시간 안의 신고 "건수"가 5 이상이면 대상을 24시간 제한했다. 중복 검사는
 * 신고자·대상·사유 조합이라, 한 사람이 사유만 바꿔 5번 신고하면 누구든 — 운영자도 —
 * 로그인이 막혔다.
 */
describe("ReputationService 신고 누적 자동 제한", () => {
  const baseReport = {
    targetUserId: "target-1",
    reason: "TOXICITY" as any,
    description: "욕설",
  };

  function build(opts: { role?: string; reporterCount: number }) {
    const prisma: any = {
      userReport: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({
          id: "report-1",
          reason: "TOXICITY",
          reporter: { id: "reporter-1", username: "신고자" },
          target: { id: "target-1", username: "대상" },
        }),
        findMany: jest.fn().mockResolvedValue(
          Array.from({ length: opts.reporterCount }, (_, i) => ({
            reporterId: `reporter-${i}`,
          })),
        ),
        // 건수 조회는 더 이상 판정에 쓰지 않는다 — 불려도 결과에 영향이 없어야 한다
        count: jest.fn().mockResolvedValue(99),
      },
      user: {
        findUnique: jest.fn().mockResolvedValue({
          role: opts.role ?? "USER",
          isBanned: false,
          isRestricted: false,
          restrictedUntil: null,
        }),
        update: jest.fn().mockResolvedValue({}),
      },
    };
    const adminAlerts = {
      notifyReportSubmitted: jest.fn().mockResolvedValue(undefined),
    };
    const service = new ReputationService(prisma, adminAlerts as any);
    return { service, prisma };
  }

  it("신고가 여러 건이어도 신고한 사람이 한 명이면 제한하지 않는다", async () => {
    const { service, prisma } = build({ reporterCount: 1 });

    await service.submitReport("reporter-1", baseReport);

    expect(prisma.userReport.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        distinct: ["reporterId"],
        where: expect.objectContaining({ targetUserId: "target-1" }),
      }),
    );
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it("서로 다른 5명이 신고하면 24시간 제한한다", async () => {
    const { service, prisma } = build({ reporterCount: 5 });

    await service.submitReport("reporter-1", baseReport);

    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: "target-1" },
      data: { isRestricted: true, restrictedUntil: expect.any(Date) },
    });
  });

  it.each(["ADMIN", "MODERATOR"])(
    "%s 는 신고가 쌓여도 자동 제한하지 않는다",
    async (role) => {
      const { service, prisma } = build({ role, reporterCount: 10 });

      await service.submitReport("reporter-1", baseReport);

      expect(prisma.user.update).not.toHaveBeenCalled();
    },
  );
});
