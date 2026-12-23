import { Controller, Get, Logger, Query, Req, Res } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import type { Request, Response } from "express";
import { CHZZK_STATE_COOKIE, ChzzkOAuthService } from "./chzzk-oauth.service";

@Controller("auth/chzzk")
export class ChzzkOAuthController {
  private readonly logger = new Logger(ChzzkOAuthController.name);

  constructor(private readonly chzzkOAuth: ChzzkOAuthService) {}

  @Get("callback")
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  async callback(
    @Query("code") code: string,
    @Query("state") state: string,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    // 인증을 시작한 브라우저에만 있는 쿠키. 한 번 쓰고 지운다.
    const browserState = request.cookies?.[CHZZK_STATE_COOKIE] as
      string | undefined;
    response.clearCookie(
      CHZZK_STATE_COOKIE,
      this.chzzkOAuth.stateCookieOptions(),
    );
    try {
      await this.chzzkOAuth.completeAuthorization(code, state, browserState);
      return response.redirect(this.chzzkOAuth.getSettingsRedirect("success"));
    } catch (error) {
      this.logger.warn(
        `치지직 OAuth 콜백 실패: ${error instanceof Error ? error.message : String(error)}`,
      );
      return response.redirect(this.chzzkOAuth.getSettingsRedirect("error"));
    }
  }
}
