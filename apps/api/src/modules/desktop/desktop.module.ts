import { Module } from "@nestjs/common";
import { DesktopController } from "./desktop.controller";
import { DesktopService } from "./desktop.service";
import { DesktopDeviceGuard } from "./desktop-device.guard";
import { DesktopEogService } from "./desktop-eog.service";
import { DesktopHomeService } from "./desktop-home.service";
import { MatchModule } from "../match/match.module";
import { BroadcastModule } from "../broadcast/broadcast.module";
import { RiotModule } from "../riot/riot.module";
import { PresenceModule } from "../presence/presence.module";
import { DesktopPresenceService } from "./desktop-presence.service";
import { DesktopResultService } from "./desktop-result.service";
import { DesktopDiagService } from "./desktop-diag.service";

/**
 * 넥서스 데스크톱 앱 (docs/features/2026-12-07-nexus-desktop-design.md).
 * 1단계는 PC 열쇠만. 가드는 3·4단계 엔드포인트가 쓰도록 내보낸다.
 */
@Module({
  // 결과창이 오면 오버레이에 알리려고 MatchGateway, 챔피언 번호 → 이름은 DataDragonService
  imports: [MatchModule, BroadcastModule, RiotModule, PresenceModule],
  controllers: [DesktopController],
  providers: [
    DesktopService,
    DesktopDeviceGuard,
    DesktopEogService,
    DesktopHomeService,
    DesktopResultService,
    DesktopPresenceService,
    DesktopDiagService,
  ],
  exports: [DesktopService, DesktopDeviceGuard],
})
export class DesktopModule {}
