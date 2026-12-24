import { Injectable, NotFoundException } from "@nestjs/common";
import { randomBytes } from "crypto";
import { PrismaService } from "../prisma/prisma.service";
import { hashBroadcastToken } from "../broadcast/broadcast-resolve.util";
import { isLoginBlocked } from "../../common/security/access-revocation";

/** 마지막 접속 시각을 이보다 자주 쓰지 않는다 — 본체가 30분마다 확인하지만 3·4단계 송출은 초 단위로 온다 */
const LAST_SEEN_WRITE_INTERVAL_MS = 60_000;

export interface AuthenticatedDesktopDevice {
  id: string;
  userId: string;
}

/**
 * 넥서스 데스크톱 앱 PC 열쇠.
 *
 * 앱 본체는 창(사이트 화면)이 닫혀 있어도 서버와 이야기해야 해서(밴픽 송출·판 기록)
 * 로그인 쿠키 대신 PC 마다 받은 열쇠를 쓴다. 열쇠 원문은 발급 순간에만 돌려주고,
 * DB 에는 방송 토큰과 같은 SHA-256 해시로만 둔다.
 */
@Injectable()
export class DesktopService {
  constructor(private readonly prisma: PrismaService) {}

  /** 새 열쇠 발급 — 앱 안에서 로그인하면 사이트가 부른다 */
  async issueDevice(
    userId: string,
    input: { name: string; appVersion: string },
  ) {
    const key = `nxd_${randomBytes(32).toString("base64url")}`;
    const device = await this.prisma.desktopDevice.create({
      data: {
        userId,
        name: input.name,
        appVersion: input.appVersion,
        keyHash: hashBroadcastToken(key),
      },
    });
    return {
      id: device.id,
      key,
      name: device.name,
      createdAt: device.createdAt,
    };
  }

  /** 내 연결된 PC — 끊긴 것 빼고 최근 접속순 */
  listDevices(userId: string) {
    return this.prisma.desktopDevice.findMany({
      where: { userId, revokedAt: null },
      orderBy: [{ lastSeenAt: "desc" }],
      select: {
        id: true,
        name: true,
        appVersion: true,
        createdAt: true,
        lastSeenAt: true,
      },
    });
  }

  /** 끊기 — 내 것만. 끊은 기록은 남긴다(삭제하지 않음) */
  async revokeDevice(userId: string, deviceId: string) {
    const device = await this.prisma.desktopDevice.findFirst({
      where: { id: deviceId, userId, revokedAt: null },
      select: { id: true },
    });
    if (!device) throw new NotFoundException("연결된 PC 를 찾을 수 없습니다.");
    await this.prisma.desktopDevice.update({
      where: { id: device.id },
      data: { revokedAt: new Date() },
    });
    return { ok: true };
  }

  /**
   * 열쇠 주인 기기 자신을 끊는다 — 앱 본체가 짝을 풀 때 부른다(가드가 열쇠를 이미 확인).
   * 사이트에 누가 로그인해 있든 상관없이 이 PC 열쇠를 폐기할 수 있다.
   */
  async revokeSelf(deviceId: string) {
    await this.prisma.desktopDevice.update({
      where: { id: deviceId },
      data: { revokedAt: new Date() },
    });
    return { ok: true };
  }

  /**
   * 열쇠 원문 → 기기. 모르는 열쇠·끊긴 열쇠는 null.
   * 통과하면 마지막 접속을 갱신한다(1분 안의 재방문은 생략해 쓰기를 줄인다).
   */
  async authenticate(
    rawKey: string,
  ): Promise<AuthenticatedDesktopDevice | null> {
    const device = await this.prisma.desktopDevice.findUnique({
      where: { keyHash: hashBroadcastToken(rawKey) },
      select: {
        id: true,
        userId: true,
        revokedAt: true,
        lastSeenAt: true,
        // 열쇠 주인이 밴·제한 중이면 앱도 막는다 — 같은 조회로 함께 읽는다(2026-12 보안 점검)
        user: {
          select: {
            isBanned: true,
            banUntil: true,
            isRestricted: true,
            restrictedUntil: true,
          },
        },
      },
    });
    if (!device || device.revokedAt) return null;
    // 영구 밴만 막는다 — 기간 제재는 로그인이 되는 것과 같은 기준
    if (device.user && isLoginBlocked(device.user)) {
      return null;
    }

    const now = Date.now();
    if (
      !device.lastSeenAt ||
      now - device.lastSeenAt.getTime() >= LAST_SEEN_WRITE_INTERVAL_MS
    ) {
      await this.prisma.desktopDevice.update({
        where: { id: device.id },
        data: { lastSeenAt: new Date(now) },
      });
    }
    return { id: device.id, userId: device.userId };
  }
}
