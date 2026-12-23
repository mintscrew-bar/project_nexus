import type { Response } from "express";
import { PATH_METADATA } from "@nestjs/common/constants";
import { ChzzkOAuthController } from "./chzzk-oauth.controller";
import { ChzzkOAuthService } from "./chzzk-oauth.service";

describe("ChzzkOAuthController", () => {
  const chzzkOAuth = {
    completeAuthorization: jest.fn(),
    stateCookieOptions: jest.fn(() => ({ path: "/api" })),
    getSettingsRedirect: jest.fn(
      (result: "success" | "error") =>
        `https://example.com/settings?tab=broadcast&chzzk_oauth=${result}`,
    ),
  };
  const response = {
    redirect: jest.fn(),
    clearCookie: jest.fn(),
  } as unknown as Response;
  // 인증을 시작한 브라우저 — state 쿠키를 갖고 있다
  const request = { cookies: { chzzk_oauth_state: "state" } } as never;
  let controller: ChzzkOAuthController;

  beforeEach(() => {
    jest.clearAllMocks();
    controller = new ChzzkOAuthController(
      chzzkOAuth as unknown as ChzzkOAuthService,
    );
  });

  it("registers the callback at the configured CHZZK redirect path", () => {
    expect(Reflect.getMetadata(PATH_METADATA, ChzzkOAuthController)).toBe(
      "auth/chzzk",
    );
    expect(
      Reflect.getMetadata(
        PATH_METADATA,
        ChzzkOAuthController.prototype.callback,
      ),
    ).toBe("callback");
  });

  it("completes authorization and redirects to the success result", async () => {
    chzzkOAuth.completeAuthorization.mockResolvedValue({ id: "profile-1" });

    await controller.callback("code", "state", request, response);

    // 쿠키의 state 를 서비스에 넘기고, 한 번 쓴 쿠키는 지운다
    expect(chzzkOAuth.completeAuthorization).toHaveBeenCalledWith(
      "code",
      "state",
      "state",
    );
    expect(response.clearCookie).toHaveBeenCalledWith("chzzk_oauth_state", {
      path: "/api",
    });
    expect(response.redirect).toHaveBeenCalledWith(
      "https://example.com/settings?tab=broadcast&chzzk_oauth=success",
    );
  });

  it("redirects to the error result when authorization fails", async () => {
    chzzkOAuth.completeAuthorization.mockRejectedValue(new Error("expired"));

    await controller.callback("code", "state", request, response);

    expect(response.redirect).toHaveBeenCalledWith(
      "https://example.com/settings?tab=broadcast&chzzk_oauth=error",
    );
  });
});
