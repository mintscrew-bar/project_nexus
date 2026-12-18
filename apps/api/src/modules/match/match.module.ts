import { MedalModule } from "../medal/medal.module";
import { Module } from "@nestjs/common";
import { MatchController } from "./match.controller";
import { MatchService } from "./match.service";
import { MatchGateway } from "./match.gateway";
import { MatchResultFlowService } from "./match-result-flow.service";
import { MatchDataCollectionService } from "./match-data-collection.service";
import { MatchBracketService } from "./match-bracket.service";
import { MatchAdvancementService } from "./match-advancement.service";
import { MatchSeriesService } from "./match-series.service";
import { RiotMatchCacheIngestService } from "./riot-match-cache-ingest.service";
import { RiotModule } from "../riot/riot.module";
import { AuthModule } from "../auth/auth.module";
import { DiscordModule } from "../discord/discord.module";
import { DiscordBotService } from "../discord/discord-bot.service";
import { DiscordVoiceService } from "../discord/discord-voice.service";
import { NotificationModule } from "../notification/notification.module";
import { RankingModule } from "../ranking/ranking.module";
import { PublicMatchController } from "./public-match.controller";
import { MatchResultModule } from "../match-result/match-result.module";

@Module({
  imports: [
    AuthModule,
    RiotModule,
    DiscordModule,
    NotificationModule,
    RankingModule,
    MedalModule,
    // 전적이 붙을 때 기록의 승리 팀과 입력된 승패를 대조해 고친다
    MatchResultModule,
  ],
  controllers: [MatchController, PublicMatchController],
  providers: [
    MatchService,
    MatchGateway,
    MatchResultFlowService,
    MatchDataCollectionService,
    MatchBracketService,
    MatchAdvancementService,
    MatchSeriesService,
    RiotMatchCacheIngestService,
    {
      provide: "DISCORD_BOT_SERVICE",
      useExisting: DiscordBotService,
    },
    {
      provide: "DISCORD_VOICE_SERVICE",
      useExisting: DiscordVoiceService,
    },
  ],
  exports: [
    MatchService,
    MatchGateway,
    MatchResultFlowService,
    MatchDataCollectionService,
    MatchBracketService,
    MatchAdvancementService,
    MatchSeriesService,
    RiotMatchCacheIngestService,
  ],
})
export class MatchModule {}
