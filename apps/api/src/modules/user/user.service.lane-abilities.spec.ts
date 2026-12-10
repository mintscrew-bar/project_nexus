import { UserService } from "./user.service";

/** 프로필 능력치 — 대표 롤 계정의 맞라이너 대비 다섯 지표. 롤 계정을 숨긴 사람은 남에게 안 보인다 */
describe("UserService.getLaneAbilities", () => {
  const build = (showRiotAccounts: boolean) => {
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: "u1",
          settings: { showRiotAccounts },
          riotAccounts: [{ puuid: "p-main" }],
        }),
      },
    };
    const abilities = { overall: { rawGames: 40 } };
    const balanceScores = {
      getLaneAbilities: jest.fn().mockResolvedValue(abilities),
    };
    const service = new UserService(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      balanceScores as never,
    );
    return { service, prisma, balanceScores, abilities };
  };

  it("대표 계정 puuid 로 능력치를 계산해 준다", async () => {
    const { service, prisma, balanceScores, abilities } = build(true);
    await expect(service.getLaneAbilities("u1", "viewer")).resolves.toBe(
      abilities,
    );
    expect(balanceScores.getLaneAbilities).toHaveBeenCalledWith("p-main");
    // 대표 계정만 — 부계정 전적이 섞이면 안 된다
    expect(JSON.stringify(prisma.user.findUnique.mock.calls[0][0])).toContain(
      "isPrimary",
    );
  });

  it("롤 계정을 숨긴 사람은 남에게 null, 본인에겐 보인다", async () => {
    const hidden = build(false);
    await expect(
      hidden.service.getLaneAbilities("u1", "viewer"),
    ).resolves.toBeNull();
    expect(hidden.balanceScores.getLaneAbilities).not.toHaveBeenCalled();
    const self = build(false);
    await expect(self.service.getLaneAbilities("u1", "u1")).resolves.toBe(
      self.abilities,
    );
  });
});
