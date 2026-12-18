import { Module } from "@nestjs/common";
import { RankingModule } from "../ranking/ranking.module";
import { MedalModule } from "../medal/medal.module";
import { NotificationModule } from "../notification/notification.module";
import { MatchWinnerCorrectionService } from "./match-winner-correction.service";

/**
 * 내전 승패 정정 — 관리자 수정(AdminModule)과 기록 대조(MatchModule)가 같이 쓴다.
 * 둘 다 이 모듈만 바라보게 해서 서로를 들여오지 않게 한다.
 */
@Module({
  imports: [RankingModule, MedalModule, NotificationModule],
  providers: [MatchWinnerCorrectionService],
  exports: [MatchWinnerCorrectionService],
})
export class MatchResultModule {}
