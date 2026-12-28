import { Controller, Get } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { Public } from "../auth/decorators/public.decorator";
import { HomeBannerService } from "./home-banner.service";

/**
 * 홈 배너용 공개 집계 — 로그인하지 않은 방문자의 첫 화면에도 뜬다.
 * 내보내는 것은 숫자와, 이미 스트리머 목록에 공개돼 있는 이름·프로필 사진뿐이다.
 */
@Controller("public/home-banner")
@Public()
export class HomeBannerController {
  constructor(private readonly homeBanner: HomeBannerService) {}

  /** GET /api/public/home-banner */
  @Get()
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  get() {
    return this.homeBanner.get();
  }
}
