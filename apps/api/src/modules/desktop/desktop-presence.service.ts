import { Injectable } from "@nestjs/common";
import { PresenceService } from "../presence/presence.service";
import { PresenceGateway } from "../presence/presence.gateway";
import type { DesktopPresenceDto } from "./dto/presence.dto";

/**
 * 앱이 알린 롤 활동(밴픽 중·게임 중) — 저장하고, 바뀌었을 때만 친구들에게 알린다.
 * 앱은 활동 중 1분마다 같은 내용을 다시 보내므로(하트비트) 그때는 알리지 않는다.
 */
@Injectable()
export class DesktopPresenceService {
  constructor(
    private readonly presence: PresenceService,
    private readonly gateway: PresenceGateway,
  ) {}

  async record(userId: string, body: DesktopPresenceDto) {
    const lol = body.lol
      ? { kind: body.lol.kind, custom: body.lol.custom }
      : null;
    if (this.presence.setLolActivity(userId, lol)) {
      await this.gateway.notifyLolActivity(userId);
    }
    return { ok: true };
  }
}
