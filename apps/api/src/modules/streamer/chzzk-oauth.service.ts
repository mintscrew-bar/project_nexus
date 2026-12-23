import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { GameTitle, StreamerPlatform } from "@nexus/database";
import axios from "axios";
import { randomBytes, timingSafeEqual } from "crypto";
import type { CookieOptions } from "express";
import { PrismaService } from "../prisma/prisma.service";
import { RedisService } from "../redis/redis.service";
import { releaseUnverifiedChannelClaims } from "./streamer-verification.service";

const CHZZK_AUTH_URL = "https://chzzk.naver.com/account-interlock";
const CHZZK_API_URL = "https://openapi.chzzk.naver.com";
const OAUTH_STATE_TTL_SECONDS = 10 * 60;

/**
 * 인증을 시작한 브라우저에 심는 state 쿠키.
 *
 * state 는 Redis 에서 "어느 Nexus 계정이 시작했는가"만 알려 준다. 공격자가 자기 계정으로
 * 받은 인증 링크를 스트리머에게 눌리게 하면 그 스트리머의 채널이 공격자 계정에 인증됐다
 * (2026-12 전수 점검 M-B2). 공격자는 피해자 브라우저에 이 쿠키를 심을 수 없으므로,
 * 콜백의 state 가 이 쿠키와 같아야만 그 브라우저가 시작한 흐름으로 인정한다.
 */
export const CHZZK_STATE_COOKIE = "chzzk_oauth_state";

interface ChzzkResponse<T> {
  code: number;
  message: string | null;
  content: T;
}

interface ChzzkToken {
  accessToken: string;
  refreshToken: string;
  tokenType: string;
  expiresIn: string;
}

interface ChzzkUser {
  channelId: string;
  channelName: string;
}

@Injectable()
export class ChzzkOAuthService {
  private readonly logger = new Logger(ChzzkOAuthService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  /** state 쿠키 옵션 — 심을 때와 지울 때 같은 값을 써야 한다 */
  stateCookieOptions(): CookieOptions {
    return {
      httpOnly: true,
      secure: this.config.get("NODE_ENV") === "production",
      // 치지직에서 돌아오는 최상위 이동(GET)에는 실려야 하므로 lax
      sameSite: "lax",
      maxAge: OAUTH_STATE_TTL_SECONDS * 1000,
      // 콜백 경로가 두 개(/api/auth/chzzk/callback, /api/streamers/verify/chzzk/callback)다
      path: "/api",
    };
  }

  /**
   * 인증 주소와 state 를 만든다. `state` 는 컨트롤러가 쿠키로 심는 데만 쓰고
   * 응답 본문에는 싣지 않는다(주소의 쿼리에 이미 들어 있다).
   */
  async createAuthorizationUrl(
    userId: string,
    games?: GameTitle[],
  ): Promise<{ url: string; state: string }> {
    const { clientId, callbackUrl } = this.getConfig();
    const state = randomBytes(32).toString("base64url");
    await this.redis.set(
      `streamer:chzzk-oauth:${state}`,
      games ? JSON.stringify({ userId, games: [...new Set(games)] }) : userId,
      OAUTH_STATE_TTL_SECONDS,
    );

    const params = new URLSearchParams({
      clientId,
      redirectUri: callbackUrl,
      state,
    });
    return { url: `${CHZZK_AUTH_URL}?${params.toString()}`, state };
  }

  /**
   * @param browserState 콜백을 받은 브라우저의 state 쿠키 값. 인증을 시작한 브라우저가
   *   아니면 없거나 다르다.
   */
  private sameState(state: string, browserState: string | undefined) {
    if (!browserState) return false;
    const a = Buffer.from(state);
    const b = Buffer.from(browserState);
    return a.length === b.length && timingSafeEqual(a, b);
  }

  async completeAuthorization(
    code: string,
    state: string,
    browserState: string | undefined,
  ) {
    if (!code || !state) {
      throw new BadRequestException("치지직 인증 응답이 올바르지 않습니다.");
    }

    // Redis 의 state 를 소비하기 전에 본다 — 다른 브라우저에서 온 콜백이 진짜 사용자의
    // 진행 중인 인증을 태워 버리지 않게.
    if (!this.sameState(state, browserState)) {
      throw new BadRequestException(
        "인증을 시작한 브라우저에서 완료해주세요. 다시 연결해주세요.",
      );
    }

    const storedState = await this.redis.getdel(
      `streamer:chzzk-oauth:${state}`,
    );
    if (!storedState) {
      throw new BadRequestException(
        "인증 요청이 만료되었거나 이미 사용되었습니다. 다시 연결해주세요.",
      );
    }

    // 기존 발급된 OAuth 상태(사용자 ID 문자열)도 10분 만료 전까지 받을 수 있다.
    const { userId, games } = storedState.startsWith("{")
      ? (JSON.parse(storedState) as { userId: string; games?: GameTitle[] })
      : { userId: storedState, games: undefined };

    const { clientId, clientSecret } = this.getConfig();
    try {
      const tokenResponse = await axios.post<ChzzkResponse<ChzzkToken>>(
        `${CHZZK_API_URL}/auth/v1/token`,
        {
          grantType: "authorization_code",
          clientId,
          clientSecret,
          code,
          state,
        },
        { timeout: 10_000 },
      );
      const accessToken = tokenResponse.data.content?.accessToken;
      if (!accessToken) throw new Error("Access token missing");

      const userResponse = await axios.get<ChzzkResponse<ChzzkUser>>(
        `${CHZZK_API_URL}/open/v1/users/me`,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
          timeout: 10_000,
        },
      );
      const channel = userResponse.data.content;
      if (!channel?.channelId) throw new Error("Channel ID missing");

      const taken = await this.prisma.streamerProfile.findFirst({
        where: {
          platform: StreamerPlatform.CHZZK,
          channelId: channel.channelId,
          verifiedAt: { not: null },
          NOT: { userId },
        },
        select: { id: true },
      });
      if (taken) {
        throw new BadRequestException("이미 다른 계정이 인증한 채널입니다.");
      }

      // OAuth 로 소유가 확인됐다. 이 채널 ID 를 쥔 다른 미인증 계정이 있으면 비운다 —
      // 안 그러면 유니크 충돌로 진짜 스트리머의 인증이 막힌다(2026-12 전수 점검 M-B3).
      await releaseUnverifiedChannelClaims(
        this.prisma,
        StreamerPlatform.CHZZK,
        channel.channelId,
        userId,
      );

      const profile = await this.prisma.streamerProfile.upsert({
        where: {
          userId_platform: { userId, platform: StreamerPlatform.CHZZK },
        },
        create: {
          userId,
          platform: StreamerPlatform.CHZZK,
          ...(games ? { games } : {}),
          channelUrl: `https://chzzk.naver.com/${channel.channelId}`,
          channelId: channel.channelId,
          channelName: channel.channelName,
          verifiedAt: new Date(),
        },
        update: {
          ...(games ? { games } : {}),
          channelUrl: `https://chzzk.naver.com/${channel.channelId}`,
          channelId: channel.channelId,
          channelName: channel.channelName,
          verifiedAt: new Date(),
          verificationCode: null,
          verificationExpiresAt: null,
          isActive: true,
        },
      });

      this.logger.log(`치지직 OAuth 채널 인증 완료: ${userId}`);
      return profile;
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      const oauthError = this.describeOAuthError(error);
      this.logger.warn(`치지직 OAuth 처리 실패: ${oauthError}`);
      throw new BadGatewayException(
        "치지직 채널 정보를 확인하지 못했습니다. 잠시 후 다시 시도해주세요.",
      );
    }
  }

  private describeOAuthError(error: unknown): string {
    if (axios.isAxiosError(error)) {
      const data = error.response?.data as
        { code?: string | number; message?: string } | undefined;
      return [
        `status=${error.response?.status ?? "network"}`,
        `code=${data?.code ?? "unknown"}`,
        `message=${data?.message ?? error.message}`,
      ].join(" ");
    }
    return error instanceof Error ? error.message : String(error);
  }

  getSettingsRedirect(result: "success" | "error"): string {
    const appUrl =
      this.config.get<string>("APP_URL")?.replace(/\/$/, "") ||
      "http://localhost:3000";
    return `${appUrl}/settings?tab=broadcast&chzzk_oauth=${result}`;
  }

  private getConfig() {
    const clientId = this.config.get<string>("CHZZK_CLIENT_ID")?.trim();
    const clientSecret = this.config.get<string>("CHZZK_CLIENT_SECRET")?.trim();
    const callbackUrl = this.config.get<string>("CHZZK_CALLBACK_URL")?.trim();
    if (!clientId || !clientSecret || !callbackUrl) {
      throw new ServiceUnavailableException(
        "치지직 채널 연결이 아직 설정되지 않았습니다.",
      );
    }
    return { clientId, clientSecret, callbackUrl };
  }
}
