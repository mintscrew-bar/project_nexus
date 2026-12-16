import { Global, Module } from "@nestjs/common";
import { BalanceScoreService } from "./balance-score.service";
import { HostTierAdjustmentService } from "./host-tier-adjustment.service";

/**
 * 밸런스 점수 캐시는 라이엇 계정(riot)·방(room)·랭킹(ranking) 등 여러 모듈에서
 * 갱신·조회한다. 모듈마다 import 를 늘리는 대신 전역으로 둔다. (PrismaModule 과 동일)
 */
@Global()
@Module({
  // 스트리머 방 전용 티어 조정도 점수 캐시를 다루므로 같은 전역 모듈에 둔다
  providers: [BalanceScoreService, HostTierAdjustmentService],
  exports: [BalanceScoreService, HostTierAdjustmentService],
})
export class BalanceScoreModule {}
