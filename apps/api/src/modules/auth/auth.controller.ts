import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Logger,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { AuthGuard } from "@nestjs/passport";
import { Throttle } from "@nestjs/throttler";
import { OAUTH_CODE_BINDING_COOKIE, REFRESH_SESSION_MS } from "@nexus/types";
import { CookieOptions, Request, Response } from "express";
import { AuthService } from "./auth.service";
import { AgreeToTermsDto, ExchangeCodeDto } from "./dto";
import { CurrentUser } from "./decorators/current-user.decorator";
import { JwtAuthGuard } from "./guards/jwt-auth.guard";
import { JwtRefreshGuard } from "./guards/jwt-refresh.guard";
import {
  ATTRIBUTION_COOKIE,
  parseAttributionCookie,
} from "../common/signup-attribution.util";

/** 두 주소의 호스트(포트 제외)가 같은가 — 쿠키는 포트가 달라도 호스트가 같으면 실린다 */
function sameHost(a: string, b: string): boolean {
  try {
    return new URL(a).hostname === new URL(b).hostname;
  } catch {
    return false;
  }
}

@Controller("auth")
export class AuthController {
  private readonly logger = new Logger(AuthController.name);

  constructor(
    private readonly authService: AuthService,
    private readonly configService: ConfigService,
  ) {}

  private getRefreshCookieOptions(): CookieOptions {
    return {
      httpOnly: true,
      secure: this.configService.get("NODE_ENV") === "production",
      sameSite: "lax",
      // 세션 행과 같은 기간. 갱신 때 세션을 늘리면 쿠키도 이 값으로 다시 심는다.
      maxAge: REFRESH_SESSION_MS,
      path: "/api/auth",
    };
  }

  /**
   * OAuth 로그인 state 쿠키.
   * 공격자는 피해자 브라우저에 이 쿠키를 심을 수 없으므로,
   * 콜백의 state 쿼리와 이 값이 일치해야만 우리가 시작시킨 흐름으로 인정한다.
   */
  private getOAuthStateCookieOptions(): CookieOptions {
    return {
      httpOnly: true,
      secure: this.configService.get("NODE_ENV") === "production",
      sameSite: "lax",
      maxAge: 10 * 60 * 1000,
      path: "/api/auth",
    };
  }

  /** Discord 에 등록한 로그인 콜백 주소 — 브라우저가 실제로 돌아오는 주소다 */
  private getDiscordCallbackUrl(): string {
    return (
      this.configService.get<string>("DISCORD_CALLBACK_URL") ||
      `${this.configService.get("API_URL") || "http://localhost:4000"}/api/auth/discord/callback`
    );
  }

  private setRefreshTokenCookie(res: Response, refreshToken: string) {
    res.cookie(
      "refresh_token",
      this.authService.createRefreshCookieValue(refreshToken),
      this.getRefreshCookieOptions(),
    );
  }

  // ========================================
  // Email Registration & Login — 닫음 (2026-12 전수 점검 H4)
  // ========================================
  //
  // 로그인 화면은 처음부터 Discord 전용인데 `POST /auth/register`·`/auth/login` 이
  // 열려 있었다. 가입 API 는 이메일 소유를 확인하지 않아, 아직 가입하지 않은 사람의
  // 주소로 누군가 먼저 계정을 만들어 두면 그 사람이 Discord 로 처음 들어올 때
  // (이메일이 같다는 이유로) 그 계정에 연결돼 두 사람이 한 계정을 쓰게 됐다.
  // 쓰는 화면도, 이메일로 가입한 계정도 없어(운영자 확인 2026-12-23) 엔드포인트를 없앤다.
  // 이메일 가입을 다시 열려면 이메일 인증 절차를 먼저 만든다.

  // ========================================
  // Discord OAuth
  // ========================================

  @Get("discord")
  async discordAuth(@Res() res: Response) {
    // Passport 기본 리다이렉트 대신 직접 URL을 만든다.
    // 로그인 CSRF를 막으려면 state를 우리가 발급해 쿠키와 묶어야 하는데,
    // 이 앱은 무상태 JWT 구조라 passport의 세션 기반 state 옵션을 쓸 수 없다.
    const callbackUrl = this.getDiscordCallbackUrl();

    const state = await this.authService.issueOAuthLoginState();
    // state 는 비밀번호가 아니라 한 번 쓰고 버리는 무작위 값(Redis 1회 소비) — 해시하지 않고 HttpOnly 쿠키로 브라우저에 묶는다
    res.cookie("oauth_state", state, this.getOAuthStateCookieOptions());

    const discordAuthUrl =
      `https://discord.com/api/oauth2/authorize` +
      `?client_id=${this.configService.get("DISCORD_CLIENT_ID")}` +
      `&redirect_uri=${encodeURIComponent(callbackUrl)}` +
      `&response_type=code` +
      `&scope=identify%20email` +
      `&state=${state}`;

    return res.redirect(discordAuthUrl);
  }

  @Get("discord/callback")
  @UseGuards(AuthGuard("discord"))
  async discordCallback(@Req() req: Request, @Res() res: Response) {
    const appUrl = this.configService.get("APP_URL") || "http://localhost:3000";
    const code = req.query.code as string;
    const state = req.query.state as string;

    // state가 있어도 일반 OAuth 로그인에서 함께 전달될 수 있으므로
    // 실제 Redis link token인지 확인된 경우에만 연동 로직으로 분기한다.
    if (state && (await this.authService.isValidLinkToken(state, "discord"))) {
      return this.handleDiscordLink(code, state, res);
    }

    // ── 로그인 CSRF 방어 ──
    // 우리가 발급한 state여야 하고(Redis 단회), 그 state를 받은 브라우저여야 한다(쿠키).
    // 둘 중 하나라도 어긋나면 공격자가 자기 인가 코드를 피해자에게 흘린 경우다.
    const stateCookie = req.cookies?.oauth_state as string | undefined;
    res.clearCookie("oauth_state", this.getOAuthStateCookieOptions());

    const stateMatchesBrowser =
      !!state && !!stateCookie && state === stateCookie;
    const stateConsumed =
      stateMatchesBrowser &&
      (await this.authService.consumeOAuthLoginState(state));

    if (!stateConsumed) {
      this.logger.warn(
        "Discord OAuth 콜백 state 검증 실패 — 로그인 CSRF 가능성",
      );
      return res.redirect(`${appUrl}/auth/login?error=invalid_state`);
    }

    try {
      const { user, isNewUser } = req.user as any;
      await this.authService.checkAccountStatus(user.id);

      if (isNewUser) {
        await this.authService.recordSignupAttribution(
          user.id,
          parseAttributionCookie(req.cookies?.[ATTRIBUTION_COOKIE]),
        );
        // 신규 가입: 약관 동의 없이 임시 토큰으로 /auth/agree 페이지로 이동
        const pendingToken = await this.authService.generatePendingTermsToken(
          user.id,
        );
        return res.redirect(`${appUrl}/auth/agree?token=${pendingToken}`);
      }

      const tokens = await this.authService.generateTokens(user);
      // 토큰을 URL에 직접 노출하지 않고 단회용 코드로 교환
      // (브라우저 히스토리, 프록시 로그, Referer 헤더 노출 방지)
      // 코드를 이 브라우저에 묶는다. 웹 서버(/api/auth/callback)가 이 쿠키를 읽어
      // 코드와 함께 교환을 요청한다 — 코드만 든 주소를 남에게 열게 해도 교환되지 않는다.
      // 쿠키는 이 응답의 호스트에 심기므로, 웹과 호스트가 같을 때만 웹 서버에 닿는다.
      // 호스트가 다른 배치에서 묶으면 로그인이 전부 막히므로 그때는 묶지 않는다.
      // 브라우저가 보는 콜백 호스트는 Discord 에 등록한 콜백 주소의 호스트다
      // (프록시 뒤라 req.hostname 은 믿지 않는다).
      const bindToBrowser = sameHost(this.getDiscordCallbackUrl(), appUrl);
      if (!bindToBrowser) {
        this.logger.warn(
          "OAuth 콜백과 웹의 호스트가 달라 로그인 코드를 브라우저에 묶지 못했다",
        );
      }
      const { code, binding } = await this.authService.generateOAuthCode(
        tokens,
        { bindToBrowser },
      );
      if (binding) {
        res.cookie(OAUTH_CODE_BINDING_COOKIE, binding, {
          httpOnly: true,
          secure: this.configService.get("NODE_ENV") === "production",
          sameSite: "lax",
          maxAge: 2 * 60 * 1000,
          path: "/api/auth",
        });
      }
      res.redirect(`${appUrl}/api/auth/callback?code=${code}`);
    } catch (error) {
      this.logger.error(`Discord OAuth 콜백 실패: ${(error as Error).message}`);
      res.redirect(`${appUrl}/auth/login?error=auth_failed`);
    }
  }

  // ========================================
  // 약관 동의 (신규 OAuth 가입자 전용)
  // ========================================

  /**
   * 신규 OAuth 가입자의 약관 동의를 처리하고 정식 JWT를 발급한다.
   * 개인정보보호법 제21조: 명시적 동의 취득 필수
   */
  @Post("agree")
  @HttpCode(HttpStatus.OK)
  async agreeToTerms(
    @Query("token") pendingToken: string,
    @Body() dto: AgreeToTermsDto,
    @Res() res: Response,
  ) {
    if (!pendingToken) {
      throw new BadRequestException("약관 동의 토큰이 필요합니다.");
    }

    // 임시 토큰 검증 + userId 획득 (1회용, 검증 후 Redis에서 삭제)
    const userId = await this.authService.verifyPendingTermsToken(pendingToken);

    // 약관 동의 저장 (필수 항목 미동의 시 예외 발생)
    await this.authService.agreeToTerms(userId, dto);

    // 동의 완료 후 정식 토큰 발급
    const user = await this.authService.getUserById(userId);
    const tokens = await this.authService.generateTokens(user);

    this.setRefreshTokenCookie(res, tokens.refreshToken);

    return res.json({
      accessToken: tokens.accessToken,
      message: "약관 동의 완료",
    });
  }

  // ========================================
  // OAuth 코드 교환 (단회용, 60초 유효)
  // ========================================

  /**
   * OAuth 콜백에서 발급한 단회용 코드를 실제 토큰으로 교환한다.
   * 프론트엔드 Next.js API 라우트가 서버 사이드에서 호출하므로
   * 브라우저에 토큰이 직접 노출되지 않는다.
   */
  @Post("exchange")
  @HttpCode(HttpStatus.OK)
  async exchangeCode(@Body() body: ExchangeCodeDto, @Res() res: Response) {
    const tokens = await this.authService.exchangeOAuthCode(
      body.code,
      body.binding,
    );

    this.setRefreshTokenCookie(res, tokens.refreshToken);

    return res.json({ accessToken: tokens.accessToken });
  }

  // ========================================
  // Token Management
  // ========================================

  // 토큰 갱신: 내전 단계 전환 시 여러 탭/플레이어가 동시에 갱신해도 세션이 끊기지 않게 여유를 둔다.
  @Post("refresh")
  @Throttle({ default: { limit: 300, ttl: 60000 } })
  @UseGuards(JwtRefreshGuard)
  async refresh(@Req() req: Request, @Res() res: Response) {
    try {
      const user = req.user as any;
      const refreshCookieValue = req.cookies?.refresh_token;
      const refreshToken =
        this.authService.readRefreshTokenCookie(refreshCookieValue);

      const { accessToken, sessionRenewed } =
        await this.authService.refreshTokens(user.sub, refreshToken);

      // 쿠키를 다시 심는 두 경우:
      // - 세션을 방금 늘렸다 → 쿠키 수명도 같이 늘려야 브라우저가 먼저 버리지 않는다
      //   (쿠키가 로그인 시점부터 7일로 고정돼 매일 들어와도 7일마다 풀렸다)
      // - 옛 평문 쿠키 → 암호화된 값으로 바꾼다
      if (
        refreshToken &&
        (sessionRenewed ||
          this.authService.shouldUpgradeRefreshCookie(refreshCookieValue))
      ) {
        this.setRefreshTokenCookie(res, refreshToken);
      }

      // Refresh token은 교체하지 않음 — 같은 토큰을 쿠키에 유지(수명만 늘린다)
      return res.json({ accessToken });
    } catch (err) {
      this.logger.error(
        `토큰 갱신 실패: ${err instanceof Error ? err.message : err}`,
      );
      throw err;
    }
  }

  @Post("logout")
  @UseGuards(JwtAuthGuard)
  async logout(
    @CurrentUser("sub") userId: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const refreshToken = this.authService.readRefreshTokenCookie(
      req.cookies?.refresh_token,
    );
    // Authorization 헤더에서 access token 추출 — 블랙리스트 등록용
    const authHeader = req.headers["authorization"] as string | undefined;
    const accessToken = authHeader?.startsWith("Bearer ")
      ? authHeader.slice(7)
      : undefined;

    await this.authService.logout(userId, refreshToken, accessToken);

    res.clearCookie("refresh_token", { path: "/api/auth" });

    return res
      .status(HttpStatus.OK)
      .json({ message: "Logged out successfully" });
  }

  // ========================================
  // Account Linking (OAuth 추가 연동)
  // ========================================

  @Get("link/discord")
  @UseGuards(JwtAuthGuard)
  async linkDiscord(@CurrentUser("sub") userId: string, @Res() res: Response) {
    // DISCORD_LINK_CALLBACK_URL이 없으면 기본 DISCORD_CALLBACK_URL 사용
    const allowedCallbackUrl =
      this.configService.get<string>("DISCORD_LINK_CALLBACK_URL") ||
      this.configService.get<string>("DISCORD_CALLBACK_URL");

    if (!allowedCallbackUrl) {
      this.logger.error("Discord 콜백 URL 환경변수가 설정되지 않았습니다.");
      throw new BadRequestException("Discord 연동 설정 오류입니다.");
    }

    // Generate temporary link token (5 minutes)
    const linkToken = await this.authService.generateLinkToken(
      userId,
      "discord",
    );

    const discordAuthUrl =
      `https://discord.com/api/oauth2/authorize` +
      `?client_id=${this.configService.get("DISCORD_CLIENT_ID")}` +
      `&redirect_uri=${encodeURIComponent(allowedCallbackUrl)}` +
      `&response_type=code` +
      `&scope=identify%20email` +
      `&state=${linkToken}`;

    return res.redirect(discordAuthUrl);
  }

  @Get("link/discord/callback")
  async linkDiscordCallback(
    @Query("code") code: string,
    @Query("state") linkToken: string,
    @Res() res: Response,
  ) {
    // This route is kept for backward compatibility if specifically registered
    return this.handleDiscordLink(code, linkToken, res);
  }

  private async handleDiscordLink(
    code: string,
    linkToken: string,
    res: Response,
  ) {
    const appUrl = this.configService.get("APP_URL") || "http://localhost:3000";
    try {
      // Verify link token and get userId
      const userId = await this.authService.verifyLinkToken(
        linkToken,
        "discord",
      );

      // Exchange code for access token and get profile
      const profile = await this.authService.getDiscordProfile(code);

      // Link account
      await this.authService.linkOAuthProvider(userId, {
        provider: "discord",
        providerId: profile.id,
        email: profile.email,
        username: profile.username,
        avatar: profile.avatar,
        metadata: {},
      });

      return res.redirect(`${appUrl}/settings?linked=discord&success=true`);
    } catch (error: any) {
      this.logger.error(`Discord 계정 연동 실패: ${error.message}`);
      return res.redirect(
        `${appUrl}/settings?linked=discord&success=false&error=link_failed`,
      );
    }
  }

  // ========================================
  // User Info
  // ========================================

  @Get("me")
  @UseGuards(JwtAuthGuard)
  async me(@CurrentUser("sub") userId: string) {
    return this.authService.getUserById(userId);
  }
}
