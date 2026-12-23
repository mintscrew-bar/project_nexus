import { AuthService } from "./auth.service";

/**
 * 로그인 단회 코드는 그 로그인을 마친 브라우저에서만 교환된다 (2026-12 전수 점검 L-W1).
 *
 * 예전에는 코드만으로 교환됐다. 공격자가 자기 코드가 담긴 `/api/auth/callback?code=`
 * 주소를 피해자에게 열게 하면, 피해자 브라우저가 공격자 계정으로 로그인됐다.
 */
describe("AuthService 로그인 단회 코드 결속", () => {
  const build = () => {
    const store = new Map<string, string>();
    const redis = {
      set: jest.fn(async (key: string, value: string) => {
        store.set(key, value);
      }),
      get: jest.fn(async (key: string) => store.get(key) ?? null),
      del: jest.fn(async (key: string) => {
        store.delete(key);
      }),
    };
    const service = Object.create(AuthService.prototype) as any;
    Object.assign(service, {
      redis,
      // 봉인은 이 테스트의 관심사가 아니다
      sealSensitiveValue: (value: string) => value,
      unsealSensitiveValue: (value: string) => value,
    });
    return { service: service as AuthService, redis, store };
  };
  const tokens = { accessToken: "access", refreshToken: "refresh" };

  it("코드와 함께 브라우저에 심을 값을 만든다", async () => {
    const { service } = build();

    const { code, binding } = await service.generateOAuthCode(tokens);

    expect(code).toMatch(/^[0-9a-f-]{36}$/);
    expect(binding).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("같은 브라우저의 값이 오면 토큰을 돌려주고 코드를 지운다", async () => {
    const { service, store } = build();
    const { code, binding } = await service.generateOAuthCode(tokens);

    expect(binding).toBeDefined();
    await expect(service.exchangeOAuthCode(code, binding)).resolves.toEqual(
      tokens,
    );
    expect(store.size).toBe(0);
    // 단회용 — 다시 쓰면 거절된다
    await expect(service.exchangeOAuthCode(code, binding)).rejects.toThrow(
      "유효하지 않거나 만료된 인증 코드입니다.",
    );
  });

  it("값 없이 코드만 오면 거절하고, 진짜 브라우저는 그 뒤에도 교환할 수 있다", async () => {
    const { service } = build();
    const { code, binding } = await service.generateOAuthCode(tokens);

    await expect(service.exchangeOAuthCode(code)).rejects.toThrow(
      "로그인을 시작한 브라우저에서 완료해주세요.",
    );
    await expect(service.exchangeOAuthCode(code, "wrong")).rejects.toThrow(
      "로그인을 시작한 브라우저에서 완료해주세요.",
    );
    await expect(service.exchangeOAuthCode(code, binding)).resolves.toEqual(
      tokens,
    );
  });

  it("결속 없이 발급하라고 하면 값 없이 발급하고 코드만으로 교환된다", async () => {
    // 콜백과 웹의 호스트가 달라 쿠키가 웹 서버에 닿지 않는 배치
    const { service } = build();

    const issued = await service.generateOAuthCode(tokens, {
      bindToBrowser: false,
    });

    expect(issued.binding).toBeUndefined();
    await expect(service.exchangeOAuthCode(issued.code)).resolves.toEqual(
      tokens,
    );
  });

  it("이 확인이 생기기 전에 발급된 코드(값 없이 저장)는 그대로 교환된다", async () => {
    const { service, store } = build();
    store.set("oauth_code:legacy", JSON.stringify(tokens));

    await expect(service.exchangeOAuthCode("legacy")).resolves.toEqual(tokens);
  });
});
