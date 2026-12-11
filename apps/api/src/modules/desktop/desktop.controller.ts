import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { CurrentUser } from "../auth/decorators/current-user.decorator";
import { PrismaService } from "../prisma/prisma.service";
import { DesktopService } from "./desktop.service";
import { DesktopDeviceGuard } from "./desktop-device.guard";
import { IssueDesktopDeviceDto } from "./dto/issue-device.dto";
import { EogDto } from "./dto/eog.dto";
import { DesktopPresenceDto } from "./dto/presence.dto";
import { DesktopPresenceService } from "./desktop-presence.service";
import { DesktopEogService } from "./desktop-eog.service";
import { DesktopHomeService } from "./desktop-home.service";
import { DesktopResultService } from "./desktop-result.service";
import { DesktopDiagService } from "./desktop-diag.service";
import { DesktopDiagDto } from "./dto/diag.dto";
import { LiveDraftDto } from "./dto/draft.dto";
import { LiveDraftService } from "../broadcast/live-draft.service";
import { LiveGameDto } from "./dto/live.dto";
import { LiveGameService } from "../broadcast/live-game.service";
import { Throttle } from "@nestjs/throttler";

/**
 * 넥서스 데스크톱 앱 — PC 열쇠 발급·목록·끊기(사이트 로그인)와 열쇠 확인(앱 본체).
 */
@Controller("desktop")
export class DesktopController {
  constructor(
    private readonly desktopService: DesktopService,
    private readonly prisma: PrismaService,
    private readonly eogService: DesktopEogService,
    private readonly homeService: DesktopHomeService,
    private readonly resultService: DesktopResultService,
    private readonly presenceService: DesktopPresenceService,
    private readonly diagService: DesktopDiagService,
    private readonly liveDraft: LiveDraftService,
    private readonly liveGame: LiveGameService,
  ) {}

  /** 앱 안에서 로그인하면 사이트가 부른다. 열쇠 원문은 이 응답에만 실린다 */
  @Post("devices")
  @UseGuards(JwtAuthGuard)
  issueDevice(
    @CurrentUser("sub") userId: string,
    @Body() body: IssueDesktopDeviceDto,
  ) {
    return this.desktopService.issueDevice(userId, body);
  }

  @Get("devices")
  @UseGuards(JwtAuthGuard)
  listDevices(@CurrentUser("sub") userId: string) {
    return this.desktopService.listDevices(userId);
  }

  @Delete("devices/:id")
  @UseGuards(JwtAuthGuard)
  revokeDevice(@CurrentUser("sub") userId: string, @Param("id") id: string) {
    return this.desktopService.revokeDevice(userId, id);
  }

  /** 앱 본체가 열쇠가 아직 살아 있는지 확인한다(시작·짝 맺기 직후·30분마다) */
  @Get("me")
  @UseGuards(DesktopDeviceGuard)
  async me(@Req() req: { desktopDevice: { id: string; userId: string } }) {
    const { id, userId } = req.desktopDevice;
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { username: true },
    });
    return { deviceId: id, userId, username: user?.username ?? null };
  }

  /** 앱 본체가 짝을 풀 때 — 이 열쇠를 스스로 폐기한다 */
  @Delete("me")
  @UseGuards(DesktopDeviceGuard)
  revokeMe(@Req() req: { desktopDevice: { id: string; userId: string } }) {
    return this.desktopService.revokeSelf(req.desktopDevice.id);
  }

  /** 게임 종료 결과창 — 방송용 임시 결과(공식 기록과 무관). 사설방 게임만 온다 */
  @Post("eog")
  @UseGuards(DesktopDeviceGuard)
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  recordEog(
    @Req() req: { desktopDevice: { id: string; userId: string } },
    @Body() body: EogDto,
  ) {
    return this.eogService.record(req.desktopDevice.userId, body);
  }

  /**
   * 롤 챔피언 선택(사설방만) — 방송 밴픽 오버레이. 앱은 바뀔 때마다(초당 4번까지)와 5초마다 보낸다.
   * 열쇠 주인이 송출 중인 방이 없으면 delivered=false — 앱은 그동안 천천히 다시 보낸다.
   */
  @Post("draft")
  @UseGuards(DesktopDeviceGuard)
  @Throttle({ default: { limit: 300, ttl: 60000 } })
  recordDraft(
    @Req() req: { desktopDevice: { id: string; userId: string } },
    @Body() body: LiveDraftDto,
  ) {
    return this.liveDraft.publish(req.desktopDevice.userId, body);
  }

  /**
   * 롤 경기 중 실시간 데이터(사설방 관전 중만, 1초마다) — 방송 경기 중 오버레이.
   * 열쇠 주인이 송출 중인 방이 없으면 delivered=false — 앱은 그동안 15초마다만 보낸다.
   */
  @Post("live")
  @UseGuards(DesktopDeviceGuard)
  @Throttle({ default: { limit: 120, ttl: 60000 } })
  recordLive(
    @Req() req: { desktopDevice: { id: string; userId: string } },
    @Body() body: LiveGameDto,
  ) {
    return this.liveGame.publish(req.desktopDevice.userId, body);
  }

  /** 앱이 알리는 롤 활동(밴픽 중·게임 중) — 친구창 상태. 바뀔 때와 활동 중 1분마다 온다 */
  @Post("presence")
  @UseGuards(DesktopDeviceGuard)
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  recordPresence(
    @Req() req: { desktopDevice: { id: string; userId: string } },
    @Body() body: DesktopPresenceDto,
  ) {
    return this.presenceService.record(req.desktopDevice.userId, body);
  }

  /** 앱 진단 — 웹 화면이 보내는 측정값(애니메이션·그리기 시간). 서버 로그에만 남는다(2026-12-11) */
  @Post("diag/web")
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  recordWebDiag(
    @CurrentUser("sub") userId: string,
    @Body() body: DesktopDiagDto,
  ) {
    return this.diagService.record("web", userId, body.samples);
  }

  /** 앱 진단 — 앱 본체가 보내는 측정값(CPU·GPU·롤 연결). 서버 로그에만 남는다(2026-12-11) */
  @Post("diag/app")
  @UseGuards(DesktopDeviceGuard)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  recordAppDiag(
    @Req() req: { desktopDevice: { id: string; userId: string } },
    @Body() body: DesktopDiagDto,
  ) {
    return this.diagService.record(
      "app",
      req.desktopDevice.userId,
      body.samples,
    );
  }

  /** 데스크톱 앱 홈 — 내가 지금 참가 중인 방 */
  @Get("home")
  @UseGuards(JwtAuthGuard)
  home(@CurrentUser("sub") userId: string) {
    return this.homeService.home(userId);
  }

  /** 게임 종료 결과 화면 — 내 가장 최근 판 결과(없으면 null) */
  @Get("last-result")
  @UseGuards(JwtAuthGuard)
  lastResult(@CurrentUser("sub") userId: string) {
    return this.resultService.lastResult(userId);
  }
}
