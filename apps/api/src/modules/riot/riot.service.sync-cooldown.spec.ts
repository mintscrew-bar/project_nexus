import { Logger } from "@nestjs/common";
import { RANK_SYNC_COOLDOWN_MS, RiotService } from "./riot.service";

/**
 * 랭크 강제 갱신 쿨다운 (2026-12 전수 점검 H14).
 *
 * `lastSyncedAt` 을 기록만 하고 검사하지 않아, 회원 한 명이 갱신을 반복해 전역 Riot
 * 예산(2분에 95건)을 혼자 비울 수 있었다.
 */
describe("RiotService.syncRankedInfo — 쿨다운", () => {
  function build(lastSyncedAt: Date | null) {
    const account = {
      id: "acc-1",
      userId: "user-1",
      puuid: "puuid-1",
      gameName: "Faker",
      tagLine: "KR1",
      tier: "GOLD",
      peakTier: null,
      peakRank: null,
      lastSyncedAt,
    };
    const prisma = {
      riotAccount: {
        findUnique: jest.fn().mockResolvedValue(account),
        update: jest.fn().mockResolvedValue({ ...account, tier: "PLATINUM" }),
      },
    };
    const service = Object.create(RiotService.prototype) as RiotService;
    Object.assign(service, {
      prisma,
      logger: new Logger("test"),
      balanceScores: { refreshAccount: jest.fn().mockResolvedValue(null) },
      discordBotService: {
        syncUserTierAndLineRoles: jest.fn().mockResolvedValue(undefined),
      },
    });
    const ranked = jest
      .spyOn(service as any, "getRankedInfoByPuuid")
      .mockResolvedValue({
        tier: "PLATINUM",
        rank: "IV",
        lp: 10,
        wins: 1,
        losses: 1,
        flex: { tier: null, rank: null, lp: 0, wins: 0, losses: 0 },
      });
    jest
      .spyOn(service as any, "syncChampionMastery")
      .mockResolvedValue(undefined);
    jest.spyOn(service as any, "upsertKnownPuuid").mockResolvedValue(undefined);
    jest
      .spyOn(service as any, "enqueueStatsRecompute")
      .mockResolvedValue(undefined);
    return { service, prisma, ranked, account };
  }

  afterEach(() => jest.restoreAllMocks());

  it("방금 갱신한 계정은 Riot 을 부르지 않고 저장된 값을 돌려준다", async () => {
    const { service, prisma, ranked, account } = build(
      new Date(Date.now() - 60 * 1000),
    );

    await expect(service.syncRankedInfo("user-1", "acc-1")).resolves.toBe(
      account,
    );
    expect(ranked).not.toHaveBeenCalled();
    expect(prisma.riotAccount.update).not.toHaveBeenCalled();
  });

  it("쿨다운이 지나면 Riot 에서 다시 받는다", async () => {
    const { service, ranked } = build(
      new Date(Date.now() - RANK_SYNC_COOLDOWN_MS - 1000),
    );

    const updated = await service.syncRankedInfo("user-1", "acc-1");

    expect(ranked).toHaveBeenCalledWith("puuid-1");
    expect(updated.tier).toBe("PLATINUM");
  });

  it("한 번도 갱신한 적 없는 계정은 바로 받는다", async () => {
    const { service, ranked } = build(null);

    await service.syncRankedInfo("user-1", "acc-1");

    expect(ranked).toHaveBeenCalledTimes(1);
  });

  it("남의 계정은 쿨다운과 무관하게 거절한다", async () => {
    const { service, ranked } = build(new Date());

    await expect(
      service.syncRankedInfo("someone-else", "acc-1"),
    ).rejects.toThrow("Cannot sync another user's account");
    expect(ranked).not.toHaveBeenCalled();
  });
});
