import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { DesktopService } from "./desktop.service";

const DEVICE_SCHEME = "Device ";

/**
 * 데스크톱 앱 본체 인증 — `Authorization: Device <열쇠>`.
 * 통과하면 `request.desktopDevice = { id, userId }`. 3단계(밴픽 송출)·4단계(판 기록)가 쓴다.
 * 끊긴 열쇠는 401 — 본체는 401 을 받으면 보관함을 비우고 다시 짝 맺기를 기다린다.
 */
@Injectable()
export class DesktopDeviceGuard implements CanActivate {
  constructor(private readonly desktopService: DesktopService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const header: unknown = request.headers?.authorization;
    if (typeof header !== "string" || !header.startsWith(DEVICE_SCHEME)) {
      throw new UnauthorizedException("데스크톱 앱 연결이 끊겼습니다.");
    }
    const device = await this.desktopService.authenticate(
      header.slice(DEVICE_SCHEME.length).trim(),
    );
    if (!device) {
      throw new UnauthorizedException("데스크톱 앱 연결이 끊겼습니다.");
    }
    request.desktopDevice = device;
    return true;
  }
}
