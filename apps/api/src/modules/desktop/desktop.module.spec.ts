import { Test } from "@nestjs/testing";
import { DesktopController } from "./desktop.controller";
import { DesktopService } from "./desktop.service";
import { DesktopDeviceGuard } from "./desktop-device.guard";
import { DesktopEogService } from "./desktop-eog.service";
import { DesktopHomeService } from "./desktop-home.service";
import { DesktopResultService } from "./desktop-result.service";
import { PrismaService } from "../prisma/prisma.service";
import { MatchGateway } from "../match/match.gateway";
import { MatchDataCollectionService } from "../match/match-data-collection.service";
import { MatchResultFlowService } from "../match/match-result-flow.service";
import { MatchModule } from "../match/match.module";
import { BroadcastService } from "../broadcast/broadcast.service";
import { DataDragonService } from "../riot/data-dragon.service";
import { RiotModule } from "../riot/riot.module";
import { PresenceService } from "../presence/presence.service";
import { PresenceGateway } from "../presence/presence.gateway";
import { DesktopPresenceService } from "./desktop-presence.service";
import { LiveDraftService } from "../broadcast/live-draft.service";
import { LiveGameService } from "../broadcast/live-game.service";
import { BroadcastModule } from "../broadcast/broadcast.module";

/** 컨트롤러가 쓰는 서비스가 모두 주입되는지 — 모듈 등록 누락을 잡는다 */
describe("DesktopModule 구성", () => {
  it("컨트롤러가 만들어진다", async () => {
    const { DesktopModule } = await import("./desktop.module");
    const providers = Reflect.getMetadata(
      "providers",
      DesktopModule,
    ) as unknown[];
    for (const needed of [
      DesktopService,
      DesktopDeviceGuard,
      DesktopEogService,
      DesktopHomeService,
      DesktopResultService,
      DesktopPresenceService,
    ]) {
      expect(providers).toContain(needed);
    }
    // 챔피언 번호 → 이름(DataDragonService)은 RiotModule 에서 받는다
    expect(Reflect.getMetadata("imports", DesktopModule)).toContain(RiotModule);
    // 밴픽 오버레이 서비스는 BroadcastModule 이 내보낸다
    expect(Reflect.getMetadata("exports", BroadcastModule)).toContain(
      LiveDraftService,
    );
    expect(Reflect.getMetadata("exports", MatchModule)).toContain(
      MatchResultFlowService,
    );
    const moduleRef = await Test.createTestingModule({
      controllers: [DesktopController],
      providers: [
        ...(providers as any[]),
        { provide: PrismaService, useValue: {} },
        { provide: MatchGateway, useValue: {} },
        { provide: MatchDataCollectionService, useValue: {} },
        // 방장 결과창 자동 종료 — MatchModule 이 내보낸다
        { provide: MatchResultFlowService, useValue: {} },
        { provide: BroadcastService, useValue: {} },
        { provide: LiveDraftService, useValue: {} },
        { provide: LiveGameService, useValue: {} },
        { provide: DataDragonService, useValue: {} },
        { provide: PresenceService, useValue: {} },
        { provide: PresenceGateway, useValue: {} },
      ],
    }).compile();
    expect(moduleRef.get(DesktopController)).toBeDefined();
  });
});
