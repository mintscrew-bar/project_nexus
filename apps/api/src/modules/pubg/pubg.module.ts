import { Module } from "@nestjs/common";
import { DiscordModule } from "../discord/discord.module";
import { DiscordBotService } from "../discord/discord-bot.service";
import { PubgService } from "./pubg.service";
import { PubgApiService } from "./pubg-api.service";
import { PubgRateLimiterService } from "./pubg-rate-limiter.service";
import { PubgHistoryService } from "./pubg-history.service";
import { PubgRankingService } from "./pubg-ranking.service";
import { PubgSearchService } from "./pubg-search.service";

@Module({
  imports: [DiscordModule],
  // 배그 분리 1단계(2026-12-14): HTTP 경로를 닫는다. 디스코드 모듈이 아직 서비스를
  // 쓰므로 providers 는 남긴다. 2단계에서 모듈째 지운다.
  controllers: [],
  providers: [
    PubgService,
    PubgApiService,
    PubgRateLimiterService,
    PubgHistoryService,
    PubgRankingService,
    PubgSearchService,
    // 봇이 꺼져 있어도 결과 보고는 되어야 해서 선택 의존으로 넣는다.
    { provide: "DISCORD_BOT_SERVICE", useExisting: DiscordBotService },
  ],
  // 결과 수집(Phase 5)과 로비가 계정·매치 조회를 함께 쓴다.
  exports: [
    PubgService,
    PubgApiService,
    PubgHistoryService,
    PubgRankingService,
  ],
})
export class PubgModule {}
