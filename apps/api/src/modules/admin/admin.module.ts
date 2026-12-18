import { Module, forwardRef } from "@nestjs/common";
import { AdminController } from "./admin.controller";
import { AdminService } from "./admin.service";
import { PrismaModule } from "../prisma/prisma.module";
import { RoomModule } from "../room/room.module";
import { TasksModule } from "../tasks/tasks.module";
import { DiscordModule } from "../discord/discord.module";
import { DmModule } from "../dm/dm.module";
import { NotificationModule } from "../notification/notification.module";
import { AdminStatsSnapshotService } from "./admin-stats-snapshot.service";
import { AdminOpsAlertService } from "./admin-ops-alert.service";
import { ClientErrorLogController } from "./client-error-log.controller";
import { AdminMatchEditService } from "./admin-match-edit.service";
import { RankingModule } from "../ranking/ranking.module";
import { MedalModule } from "../medal/medal.module";
import { MatchResultModule } from "../match-result/match-result.module";

@Module({
  imports: [
    PrismaModule,
    forwardRef(() => RoomModule),
    TasksModule,
    DiscordModule,
    DmModule,
    NotificationModule,
    // 내전 기록 정정(삭제·승패 수정) 뒤 전적 재계산·메달 회수에 쓴다
    RankingModule,
    MedalModule,
    MatchResultModule,
  ],
  controllers: [AdminController, ClientErrorLogController],
  providers: [
    AdminService,
    AdminStatsSnapshotService,
    AdminOpsAlertService,
    AdminMatchEditService,
  ],
  exports: [AdminService],
})
export class AdminModule {}
