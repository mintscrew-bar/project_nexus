import { Module } from "@nestjs/common";
import { DesktopController } from "./desktop.controller";
import { DesktopService } from "./desktop.service";
import { DesktopDeviceGuard } from "./desktop-device.guard";

/**
 * 넥서스 데스크톱 앱 (docs/features/2026-12-07-nexus-desktop-design.md).
 * 1단계는 PC 열쇠만. 가드는 3·4단계 엔드포인트가 쓰도록 내보낸다.
 */
@Module({
  controllers: [DesktopController],
  providers: [DesktopService, DesktopDeviceGuard],
  exports: [DesktopService, DesktopDeviceGuard],
})
export class DesktopModule {}
