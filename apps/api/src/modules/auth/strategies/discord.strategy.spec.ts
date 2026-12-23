import { DiscordStrategy } from "./discord.strategy";

/**
 * 디스코드가 내려준 이메일은 인증된 것만 쓴다 (2026-12 전수 점검 H4).
 *
 * validateOAuthUser 는 이메일이 같은 기존 계정이 있으면 그 계정에 디스코드 로그인을
 * 연결한다. 인증 안 된 주소까지 넘기면, 자기 디스코드에 남의 주소를 적어 넣기만 한
 * 사람이 그 주소로 만들어진 계정에 로그인된다.
 */
describe("DiscordStrategy 이메일 인증 여부", () => {
  const config = {
    get: (key: string) =>
      ({
        API_URL: "http://localhost:4000",
        DISCORD_CLIENT_ID: "client-id",
        DISCORD_CLIENT_SECRET: "client-secret",
      })[key],
  };

  const profile = (overrides: Record<string, unknown>) =>
    ({
      id: "discord-1",
      username: "tester",
      discriminator: "0",
      avatar: null,
      email: "someone@example.com",
      verified: true,
      ...overrides,
    }) as any;

  function makeStrategy() {
    const authService = {
      validateOAuthUser: jest
        .fn()
        .mockResolvedValue({ user: { id: "u1" }, isNewUser: false }),
    };
    const strategy = new DiscordStrategy(config as any, authService as any);
    return { strategy, authService };
  }

  it("인증된 이메일은 그대로 넘긴다", async () => {
    const { strategy, authService } = makeStrategy();
    await strategy.validate("at", "rt", profile({ verified: true }));
    expect(authService.validateOAuthUser).toHaveBeenCalledWith(
      expect.objectContaining({ email: "someone@example.com" }),
    );
  });

  it("인증 안 된 이메일은 넘기지 않는다", async () => {
    const { strategy, authService } = makeStrategy();
    await strategy.validate("at", "rt", profile({ verified: false }));
    const arg = authService.validateOAuthUser.mock.calls[0][0];
    expect(arg.email).toBeUndefined();
    expect(arg.providerId).toBe("discord-1");
  });

  it("verified 값이 아예 없어도 넘기지 않는다", async () => {
    const { strategy, authService } = makeStrategy();
    await strategy.validate("at", "rt", profile({ verified: undefined }));
    expect(
      authService.validateOAuthUser.mock.calls[0][0].email,
    ).toBeUndefined();
  });
});
