import { Module } from "@nestjs/common";
import { BroadcastController } from "./broadcast.controller";
import { BroadcastService } from "./broadcast.service";
import { MatchModule } from "../match/match.module";
import { UploadModule } from "../upload/upload.module";
import { UserModule } from "../user/user.module";

@Module({
  imports: [MatchModule, UploadModule, UserModule],
  controllers: [BroadcastController],
  // 데스크톱 앱 결과 화면이 결과 요약(riotResult)을 같이 쓴다
  exports: [BroadcastService],
  providers: [BroadcastService],
})
export class BroadcastModule {}
