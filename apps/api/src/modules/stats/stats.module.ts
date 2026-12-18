import { Module } from "@nestjs/common";
import { StatsController } from "./stats.controller";
import { StatsService } from "./stats.service";
import { RiotModule } from "../riot/riot.module";
import { SummonerFeedService } from "./summoner-feed.service";

@Module({
  imports: [RiotModule],
  controllers: [StatsController],
  providers: [StatsService, SummonerFeedService],
  exports: [StatsService],
})
export class StatsModule {}
