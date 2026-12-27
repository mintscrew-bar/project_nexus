import { Module } from "@nestjs/common";
import { BroadcastController } from "./broadcast.controller";
import { BroadcastService } from "./broadcast.service";
import { LiveDraftService } from "./live-draft.service";
import { LiveGameService } from "./live-game.service";
import { MatchModule } from "../match/match.module";
import { MedalModule } from "../medal/medal.module";
import { UploadModule } from "../upload/upload.module";
import { UserModule } from "../user/user.module";

@Module({
  // MedalModule — 대기실 화면의 참가자 카드가 꾸미기(ShopService.getLoadouts)를 그린다
  imports: [MatchModule, UploadModule, UserModule, MedalModule],
  controllers: [BroadcastController],
  // 데스크톱 앱 결과 화면이 결과 요약(riotResult)을 같이 쓴다
  // 밴픽·경기 중 오버레이는 데스크톱 앱 엔드포인트(DesktopModule)가 보낸다
  exports: [BroadcastService, LiveDraftService, LiveGameService],
  providers: [BroadcastService, LiveDraftService, LiveGameService],
})
export class BroadcastModule {}
