import { BadRequestException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import axios from "axios";
import { ChzzkOAuthService } from "./chzzk-oauth.service";

jest.mock("axios");
const mockedAxios = axios as jest.Mocked<typeof axios>;

describe("ChzzkOAuthService", () => {
  const config = {
    get: jest.fn(
      (key: string) =>
        ({
          CHZZK_CLIENT_ID: "client-id",
          CHZZK_CLIENT_SECRET: "client-secret",
          CHZZK_CALLBACK_URL: "https://api.example.com/api/auth/chzzk/callback",
          APP_URL: "https://example.com/",
        })[key],
    ),
  } as unknown as ConfigService;
  const prisma = {
    streamerProfile: {
      findFirst: jest.fn(),
      upsert: jest.fn(),
      // 확정 직전에 다른 미인증 계정의 채널 ID 를 비운다 (M-B3)
      updateMany: jest.fn(),
    },
  };
  const redis = {
    set: jest.fn(),
    getdel: jest.fn(),
  };
  let service: ChzzkOAuthService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new ChzzkOAuthService(config, prisma as any, redis as any);
  });

  it("creates a short-lived state-bound authorization URL", async () => {
    const result = await service.createAuthorizationUrl("user-1");
    const url = new URL(result.url);

    expect(url.origin + url.pathname).toBe(
      "https://chzzk.naver.com/account-interlock",
    );
    expect(url.searchParams.get("clientId")).toBe("client-id");
    expect(url.searchParams.get("redirectUri")).toContain(
      "/api/auth/chzzk/callback",
    );
    expect(redis.set).toHaveBeenCalledWith(
      expect.stringMatching(/^streamer:chzzk-oauth:/),
      "user-1",
      600,
    );
  });

  it("consumes state and verifies the channel from the OAuth identity", async () => {
    redis.getdel.mockResolvedValue("user-1");
    mockedAxios.post.mockResolvedValue({
      data: { content: { accessToken: "access-token" } },
    } as any);
    mockedAxios.get.mockResolvedValue({
      data: {
        content: { channelId: "channel-1", channelName: "테스트 채널" },
      },
    } as any);
    prisma.streamerProfile.findFirst.mockResolvedValue(null);
    prisma.streamerProfile.upsert.mockResolvedValue({ id: "profile-1" });

    await service.completeAuthorization("code", "state", "state");

    expect(redis.getdel).toHaveBeenCalledWith("streamer:chzzk-oauth:state");
    // OAuth 로 소유가 확인된 채널을 쥔 다른 미인증 신청은 비운다
    expect(prisma.streamerProfile.updateMany).toHaveBeenCalledWith({
      where: {
        platform: "CHZZK",
        channelId: "channel-1",
        verifiedAt: null,
        NOT: { userId: "user-1" },
      },
      data: {
        channelId: null,
        verificationCode: null,
        verificationExpiresAt: null,
      },
    });
    expect(mockedAxios.get).toHaveBeenCalledWith(
      "https://openapi.chzzk.naver.com/open/v1/users/me",
      expect.objectContaining({
        headers: { Authorization: "Bearer access-token" },
      }),
    );
    expect(prisma.streamerProfile.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({
          channelId: "channel-1",
          verifiedAt: expect.any(Date),
        }),
      }),
    );
  });

  it("rejects an expired or reused state before contacting CHZZK", async () => {
    redis.getdel.mockResolvedValue(null);

    await expect(
      service.completeAuthorization("code", "expired", "expired"),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(mockedAxios.post).not.toHaveBeenCalled();
  });

  it("OAuth를 다녀와도 연결 전에 선택한 게임을 보존한다", async () => {
    await service.createAuthorizationUrl("user-1", ["LOL"]);
    const stored = redis.set.mock.calls[0][1];
    expect(JSON.parse(stored)).toEqual({ userId: "user-1", games: ["LOL"] });
    redis.getdel.mockResolvedValue(stored);
    mockedAxios.post.mockResolvedValue({
      data: { content: { accessToken: "token" } },
    } as any);
    mockedAxios.get.mockResolvedValue({
      data: { content: { channelId: "channel-1", channelName: "롤 채널" } },
    } as any);
    prisma.streamerProfile.findFirst.mockResolvedValue(null);
    await service.completeAuthorization("code", "state", "state");
    expect(prisma.streamerProfile.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ games: ["LOL"] }),
        update: expect.objectContaining({ games: ["LOL"] }),
      }),
    );
  });

  it("redirects back to the broadcast settings tab", () => {
    expect(service.getSettingsRedirect("success")).toBe(
      "https://example.com/settings?tab=broadcast&chzzk_oauth=success",
    );
  });
  describe("state 를 브라우저에 묶는다 (2026-12 전수 점검 M-B2)", () => {
    it("인증 주소와 함께 쿠키로 심을 state 를 돌려준다", async () => {
      const result = await service.createAuthorizationUrl("user-1");

      expect(new URL(result.url).searchParams.get("state")).toBe(result.state);
      expect(service.stateCookieOptions()).toEqual(
        expect.objectContaining({
          httpOnly: true,
          sameSite: "lax",
          path: "/api",
        }),
      );
    });

    it("쿠키가 없는 브라우저의 콜백은 거절하고 state 를 소비하지 않는다", async () => {
      await expect(
        service.completeAuthorization("code", "state", undefined),
      ).rejects.toThrow("인증을 시작한 브라우저에서 완료해주세요");
      // 진짜 사용자가 진행 중인 인증을 태우면 안 된다
      expect(redis.getdel).not.toHaveBeenCalled();
      expect(mockedAxios.post).not.toHaveBeenCalled();
    });

    it("쿠키의 state 가 다르면 거절한다", async () => {
      await expect(
        service.completeAuthorization("code", "attacker-state", "my-state"),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(redis.getdel).not.toHaveBeenCalled();
    });
  });
});
