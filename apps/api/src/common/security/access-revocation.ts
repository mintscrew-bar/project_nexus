import { Logger } from "@nestjs/common";
import { disconnectUserSockets } from "../ws/socket-root";

/**
 * 영구 밴을 건 순간 그 사람의 접속을 끊는다(2026-12 보안 점검).
 *
 * 접속을 끊는 것은 **영구 밴뿐**이다(운영자 결정 2026-12-24). 기간 밴·임시 제한은
 * 로그인이 되고 참가·글쓰기만 막힌다 — `participation.ts`.
 *
 * 예전엔 밴해도
 * - 이미 받은 접근 토큰(15분)이 그대로 통했고
 * - 열린 소켓은 접속 때 한 번만 토큰을 봐서 새로고침 전까지 채팅이 계속됐다.
 * 리프레시 단계는 DB 로 밴을 확인하므로, 접근 토큰이 살아 있는 동안만 막으면 된다.
 *
 * Redis 에 `auth:revoked:<userId>` 표시를 남기고(기간 제재는 끝나는 시각에 저절로 사라진다),
 * 접근 토큰 검사(JwtStrategy)와 소켓 접속 검사(AuthService.validateToken)가 이를 본다.
 * 데스크톱 앱 열쇠는 열쇠 조회 때 DB 로 같이 확인한다(DesktopService.authenticate).
 */
const logger = new Logger("AccessRevocation");

type RevocationStore = {
  set(key: string, value: string, ttl?: number): Promise<void>;
  del(key: string): Promise<void>;
  exists(key: string): Promise<boolean>;
};

/** 사용자 표의 제재 칸 — 밴·제한 */
export type SanctionState = {
  isBanned?: boolean | null;
  banUntil?: Date | null;
  isRestricted?: boolean | null;
  restrictedUntil?: Date | null;
};

/**
 * 지금 걸린 제재가 끝나는 시각. 없으면 undefined, 영구면 null.
 * 기준은 리프레시 검사(AuthService.refreshTokens)와 같다 — 밴은 banUntil 이 없거나 미래면,
 * 제한은 restrictedUntil 이 미래일 때만 효력이 있다. 둘 다면 늦게 끝나는 쪽.
 */
export function activeSanctionEnd(
  user: SanctionState,
  now = Date.now(),
): Date | null | undefined {
  const ends: (Date | null)[] = [];
  if (user.isBanned && (!user.banUntil || user.banUntil.getTime() > now)) {
    ends.push(user.banUntil ?? null);
  }
  if (
    user.isRestricted &&
    user.restrictedUntil &&
    user.restrictedUntil.getTime() > now
  ) {
    ends.push(user.restrictedUntil);
  }
  if (ends.length === 0) return undefined;
  if (ends.includes(null)) return null;
  return new Date(Math.max(...ends.map((d) => (d as Date).getTime())));
}

/**
 * 로그인 자체가 막히는 제재인가 — 영구 밴(기한 없는 밴)뿐이다.
 * 기간 밴·임시 제한은 로그인이 되고 참가·글쓰기만 막힌다(`participation.ts`).
 */
export function isLoginBlocked(user: SanctionState): boolean {
  return !!user.isBanned && !user.banUntil;
}

export function revokedKey(userId: string): string {
  return `auth:revoked:${userId}`;
}

/**
 * 접속을 끊고 표시를 남긴다. `until` 이 null 이면 해제할 때까지.
 * Redis 가 실패해도 제재 자체(DB)는 이미 걸렸으므로 던지지 않는다 — 소켓은 그래도 끊는다.
 */
export async function revokeUserAccess(
  redis: RevocationStore,
  userId: string,
  until: Date | null,
  now = Date.now(),
): Promise<void> {
  const ttlSeconds = until
    ? Math.ceil((until.getTime() - now) / 1000)
    : undefined;
  if (ttlSeconds !== undefined && ttlSeconds <= 0) return;

  try {
    await redis.set(revokedKey(userId), "1", ttlSeconds);
  } catch (error) {
    logger.warn(
      `접속 차단 표시를 남기지 못했습니다(${userId}): ${String(error)} — 접근 토큰은 만료(최대 15분)까지 통합니다`,
    );
  }
  disconnectUserSockets(userId);
}

/** 해제 — 표시를 지운다. 실패하면 기간 제재는 끝나는 시각에, 영구는 다음 해제 때 지워진다 */
export async function restoreUserAccess(
  redis: RevocationStore,
  userId: string,
): Promise<void> {
  try {
    await redis.del(revokedKey(userId));
  } catch (error) {
    logger.warn(
      `접속 차단 표시를 지우지 못했습니다(${userId}): ${String(error)}`,
    );
  }
}

/**
 * 끊긴 사용자인가. Redis 가 실패하면 false — 모두를 쫓아내지 않는다.
 * 그 경우에도 리프레시는 DB 로 밴을 확인하므로 최대 15분 안에 막힌다.
 */
export async function isUserAccessRevoked(
  redis: RevocationStore,
  userId: string,
): Promise<boolean> {
  try {
    return await redis.exists(revokedKey(userId));
  } catch {
    return false;
  }
}
