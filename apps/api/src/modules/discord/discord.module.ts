import { Module, OnModuleInit } from "@nestjs/common";
import { DiscordService } from "./discord.service";
import { DiscordBotService } from "./discord-bot.service";
import { DiscordVoiceService } from "./discord-voice.service";
import { DiscordController } from "./discord.controller";
import { DiscordAdminAlertService } from "./discord-admin-alert.service";
import { DiscordEmojiService } from "./discord-emoji.service";
import { DiscordScheduleService } from "./discord-schedule.service";
import { DiscordAvatarRefreshService } from "./discord-avatar-refresh.service";
import { AuthModule } from "../auth/auth.module";
import { RankingModule } from "../ranking/ranking.module";
import { MedalModule } from "../medal/medal.module";

@Module({
  // 봇 명령(leaderboard·stats·attendance·medal)이 웹과 같은 값을 쓰도록 서비스를 그대로 가져온다
  imports: [AuthModule, RankingModule, MedalModule],
  controllers: [DiscordController],
  providers: [
    DiscordService,
    DiscordBotService,
    DiscordVoiceService,
    DiscordAdminAlertService,
    DiscordEmojiService,
    DiscordScheduleService,
    DiscordAvatarRefreshService,
  ],
  exports: [
    DiscordService,
    DiscordBotService,
    DiscordVoiceService,
    DiscordAdminAlertService,
    DiscordEmojiService,
    DiscordScheduleService,
  ],
})
export class DiscordModule implements OnModuleInit {
  constructor(
    private readonly botService: DiscordBotService,
    private readonly voiceService: DiscordVoiceService,
  ) {}

  async onModuleInit() {
    // Connect VoiceService with Bot's Discord client
    const client = this.botService.getClient();
    this.voiceService.setClient(client);
    this.botService.setVoiceService(this.voiceService);
  }
}
