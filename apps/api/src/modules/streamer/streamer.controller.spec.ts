import { StreamerController } from "./streamer.controller";
import { ROUTE_ARGS_METADATA } from "@nestjs/common/constants";

describe("StreamerController", () => {
  const chzzkOAuth = {
    createAuthorizationUrl: jest.fn(),
    stateCookieOptions: jest.fn(() => ({ path: "/api" })),
  };
  const verificationService = {
    issueCode: jest.fn(),
    confirm: jest.fn(),
  };

  const controller = new StreamerController(
    {} as never,
    verificationService as never,
    chzzkOAuth as never,
    {} as never,
  );

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("reads the user id from the JWT subject", () => {
    // 팔로우·목록·페이지도 포함한다 — 예전에 JWT 에 없는 `id` 를 읽어 늘 undefined 였다
    // (2026-12 전수 점검 M-B4)
    for (const method of [
      "issueCode",
      "confirm",
      "startChzzkOAuth",
      "follow",
      "unfollow",
      "list",
      "page",
    ]) {
      const metadata = Reflect.getMetadata(
        ROUTE_ARGS_METADATA,
        StreamerController,
        method,
      ) as Record<string, { data?: string }>;

      expect(Object.values(metadata).some(({ data }) => data === "sub")).toBe(
        true,
      );
      expect(Object.values(metadata).some(({ data }) => data === "id")).toBe(
        false,
      );
    }
  });

  it("passes the authenticated user id to channel verification", async () => {
    verificationService.issueCode.mockResolvedValue({ code: "NEXUS-1234" });
    verificationService.confirm.mockResolvedValue({ verified: true });

    await controller.issueCode("user-1", { platform: "SOOP" } as never);
    await controller.confirm("user-1", { platform: "SOOP" } as never);

    expect(verificationService.issueCode).toHaveBeenCalledWith(
      "user-1",
      "SOOP",
    );
    expect(verificationService.confirm).toHaveBeenCalledWith("user-1", "SOOP");
  });

  it("binds the CHZZK OAuth state to the authenticated user id", async () => {
    chzzkOAuth.createAuthorizationUrl.mockResolvedValue({
      url: "https://chzzk.naver.com/account-interlock",
      state: "state-1",
    });
    const response = { cookie: jest.fn() };

    const result = await controller.startChzzkOAuth(
      "user-1",
      {},
      response as never,
    );

    expect(chzzkOAuth.createAuthorizationUrl).toHaveBeenCalledWith(
      "user-1",
      undefined,
    );
    // state 는 이 브라우저에 쿠키로 심고, 응답 본문에는 주소만 싣는다 (M-B2)
    expect(response.cookie).toHaveBeenCalledWith(
      "chzzk_oauth_state",
      "state-1",
      {
        path: "/api",
      },
    );
    expect(result).toEqual({
      url: "https://chzzk.naver.com/account-interlock",
    });
  });
});
