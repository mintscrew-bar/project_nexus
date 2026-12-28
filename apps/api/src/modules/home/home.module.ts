import { Module } from "@nestjs/common";
import { HomeBannerController } from "./home-banner.controller";
import { HomeBannerService } from "./home-banner.service";

/** 홈 화면 전용 공개 데이터 — 지금은 배너의 숫자와 스트리머 줄 */
@Module({
  controllers: [HomeBannerController],
  providers: [HomeBannerService],
})
export class HomeModule {}
