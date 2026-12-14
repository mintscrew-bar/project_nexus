import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { DiscordModule } from "../discord/discord.module";
import { DiscordBotService } from "../discord/discord-bot.service";
import { ScrimService } from "./scrim.service";
import { ScrimGateway } from "./scrim.gateway";
import { ScrimCollectorService } from "./scrim-collector.service";
import { PubgModule } from "../pubg/pubg.module";
import { KillMatchCollectorService } from "./kill-match-collector.service";

@Module({
  imports: [AuthModule, DiscordModule, PubgModule],
  // 배그 분리 1단계(2026-12-14): 스크림 HTTP 경로를 닫는다. 2단계에서 모듈째 지운다.
  controllers: [],
  providers: [
    ScrimService,
    ScrimGateway,
    ScrimCollectorService,
    KillMatchCollectorService,
    // 봇이 꺼져 있어도 스크림은 굴러가야 해서 선택 의존으로 넣는다.
    { provide: "DISCORD_BOT_SERVICE", useExisting: DiscordBotService },
  ],
  exports: [ScrimService],
})
export class ScrimModule {}
