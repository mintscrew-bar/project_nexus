import { createHash, createHmac, timingSafeEqual } from "crypto";
import { RoomStatus } from "@nexus/database";
import { PrismaService } from "../prisma/prisma.service";

/**
 * 방송 토큰(원문) → SHA-256 hash. 저장/조회 공통.
 */
export function hashBroadcastToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * ── 조작 패널 미리보기 토큰 ──
 *
 * 방송 토큰 원문은 발급 순간에만 보여 주고 해시로만 저장한다. 그래서 조작 패널이
 * "지금 OBS 에 나가는 화면"을 띄우려 해도 원문이 없다. 대신 로그인한 본인에게
 * 짧게 사는 서명 토큰을 발급해, 같은 오버레이 페이지를 그 토큰으로 연다.
 *
 * 형식: pv_<base64url(JSON {u, e})>.<서명>
 *  - u: 방송인 userId, e: 만료 시각(ms)
 *  - 서명: HMAC-SHA256(JWT_ACCESS_SECRET, 앞부분)
 * 읽기 전용 스냅샷·선수 프로필·소켓 구독에만 쓰이고, 조작(쓰기)에는 쓰이지 않는다.
 */
export const PREVIEW_TOKEN_PREFIX = "pv_";
export const PREVIEW_TOKEN_TTL_MS = 12 * 60 * 60 * 1000;

function previewSecret(): string | null {
  return process.env.JWT_ACCESS_SECRET || null;
}

function signPreview(body: string, secret: string): string {
  return createHmac("sha256", secret)
    .update(`broadcast-preview:${body}`)
    .digest("base64url");
}

/** 미리보기 토큰 발급. 비밀키가 없으면(설정 누락) null */
export function createPreviewToken(
  userId: string,
  now = Date.now(),
  ttlMs = PREVIEW_TOKEN_TTL_MS,
): { token: string; expiresAt: number } | null {
  const secret = previewSecret();
  if (!secret) return null;
  const expiresAt = now + ttlMs;
  const body = Buffer.from(
    JSON.stringify({ u: userId, e: expiresAt }),
  ).toString("base64url");
  return {
    token: `${PREVIEW_TOKEN_PREFIX}${body}.${signPreview(body, secret)}`,
    expiresAt,
  };
}

/** 미리보기 토큰 검증 → userId. 형식·서명·만료 중 하나라도 어긋나면 null */
export function verifyPreviewToken(
  token: string,
  now = Date.now(),
): string | null {
  if (!token?.startsWith(PREVIEW_TOKEN_PREFIX)) return null;
  const secret = previewSecret();
  if (!secret) return null;
  const [body, sig] = token.slice(PREVIEW_TOKEN_PREFIX.length).split(".");
  if (!body || !sig) return null;
  const expected = Buffer.from(signPreview(body, secret));
  const actual = Buffer.from(sig);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString());
    if (typeof payload?.u !== "string" || typeof payload?.e !== "number") {
      return null;
    }
    return payload.e > now ? payload.u : null;
  } catch {
    return null;
  }
}

/**
 * 방송 링크 토큰 → 방송인을 찾는 where 절.
 * 미리보기 토큰이면 서명으로 확인한 userId, 아니면 OBS 토큰 해시로 찾는다.
 * 미리보기 형식인데 검증에 실패하면 어떤 유저와도 맞지 않는 조건을 돌려준다.
 */
export function broadcastStreamerWhere(
  token: string,
): { id: string } | { broadcastTokenHash: string } {
  if (token.startsWith(PREVIEW_TOKEN_PREFIX)) {
    // 빈 문자열 id 는 존재하지 않으므로 "없음"으로 처리된다
    return { id: verifyPreviewToken(token) ?? "" };
  }
  return { broadcastTokenHash: hashBroadcastToken(token) };
}

/**
 * 방이 끝난 뒤에도 그 방을 송출 대상으로 붙들어 두는 시간.
 *
 * 마지막 경기 결과가 들어오면 방은 그 자리에서 COMPLETED 가 된다. 예전에는 "종료되지 않은 방"만 찾아서,
 * 단판 내전이나 결승이 끝나는 순간 송출할 방이 없다고 보고 결과 화면 대신 대기(STANDBY) 화면으로 넘어갔다
 * (2026-12-27 사용자 제보: "끝났을 때 결과 화면이 안 뜨고 바로 STANDBY 로 넘어간다").
 * 결과 장면(22초)과 그 뒤의 「최종 결과」 장면이 나올 수 있게, 끝난 방을 이만큼 더 붙든다.
 */
export const COMPLETED_ROOM_HOLD_MS = 10 * 60_000;

/**
 * 스트리머가 지금 송출 중인 방 id를 해석한다.
 * 1) 수동 오버라이드(broadcastLiveRoomId)가 여전히 내 방이고 종료 전이면 그 방
 * 2) 방금(COMPLETED_ROOM_HOLD_MS 안에) 끝난 내 방 — 결과·최종 결과 화면을 마저 보여 준다.
 *    단, 그 방이 끝난 뒤에 새 방을 열었으면 다음 판으로 넘어간 것이므로 새 방이 먼저다.
 *    (끝나기 전에 만들어 둔 방 — 예약 방 등 — 은 결과 화면을 밀어내지 않는다)
 * 3) 아니면 내가 호스트인 가장 최근 활성(미종료) 방
 * 활성 방도 방금 끝난 방도 없으면(대기 상태) null.
 *
 * @param now 테스트에서 시각을 고정하려고 받는다
 */
export async function activeRoomIdForUser(
  prisma: PrismaService,
  userId: string,
  liveRoomId: string | null,
  now: number = Date.now(),
): Promise<string | null> {
  if (liveRoomId) {
    const override = await prisma.room.findFirst({
      where: {
        id: liveRoomId,
        hostId: userId,
        status: { not: RoomStatus.COMPLETED },
      },
      select: { id: true },
    });
    if (override) return override.id;
  }

  const [latest, justCompleted] = await Promise.all([
    prisma.room.findFirst({
      where: { hostId: userId, status: { not: RoomStatus.COMPLETED } },
      orderBy: { createdAt: "desc" },
      select: { id: true, createdAt: true },
    }),
    prisma.room.findFirst({
      where: {
        hostId: userId,
        status: RoomStatus.COMPLETED,
        completedAt: { gte: new Date(now - COMPLETED_ROOM_HOLD_MS) },
      },
      orderBy: { completedAt: "desc" },
      select: { id: true, completedAt: true },
    }),
  ]);

  if (justCompleted?.completedAt) {
    // 끝난 뒤에 연 새 방이 있으면 그쪽으로 — 다음 판 대기실이 지난 판 결과에 가리면 안 된다
    const movedOn =
      !!latest?.createdAt &&
      latest.createdAt.getTime() > justCompleted.completedAt.getTime();
    if (!movedOn) return justCompleted.id;
  }
  return latest?.id ?? null;
}

/**
 * 방송 토큰(원문) → 현재 송출 중인 방 id. 토큰이 유효하지 않거나 활성 방이 없으면 null.
 * (소켓 인증처럼 방 id만 필요할 때 사용)
 */
export async function resolveBroadcastRoomId(
  prisma: PrismaService,
  token: string,
): Promise<string | null> {
  return (await resolveBroadcastSession(prisma, token))?.roomId ?? null;
}

/** 방송 오버레이(read-only) 소켓이 붙는 네임스페이스 — 링크를 바꾸면 여기 붙은 소켓을 끊는다 */
export const BROADCAST_SOCKET_NAMESPACES = [
  "/match",
  "/auction",
  "/role-selection",
  "/snake-draft",
] as const;

/**
 * 방송 링크(OBS 토큰)로 붙은 소켓을 주인별로 모아 두는 룸 이름.
 * 링크를 다시 만들거나 지울 때 이 룸의 소켓을 한꺼번에 끊는다.
 */
export function broadcastLinkRoom(userId: string): string {
  return `broadcast-link:${userId}`;
}

/**
 * 방송 토큰(원문) → 소켓 인증에 필요한 것: 송출 중인 방 id 와 링크 주인 룸.
 *
 * 예전에는 방 id 만 돌려줘서, 링크를 다시 만들거나 지워도 이미 붙어 있던 소켓은
 * 누구 것인지 알 수 없어 끊지 못했다 — 새어 나간 옛 링크로 열어 둔 화면이 소켓을
 * 다시 붙기 전까지 그 방의 실시간 이벤트를 계속 받았다(2026-12-28 점검).
 *
 * `linkRoom` 은 OBS 토큰으로 붙었을 때만 준다. 조작 패널 미리보기 토큰(`pv_`)은
 * 링크와 따로 12시간 뒤 스스로 만료되므로, 링크를 바꿨다고 끊지 않는다 — 서버가 끊은
 * 소켓은 스스로 다시 붙지 않아 미리보기가 멈춘다.
 *
 * 토큰이 유효하지 않거나 송출할 방이 없으면 null.
 */
export async function resolveBroadcastSession(
  prisma: PrismaService,
  token: string,
): Promise<{ roomId: string; linkRoom: string | null } | null> {
  if (!token) return null;
  const user = await prisma.user.findUnique({
    where: broadcastStreamerWhere(token),
    select: { id: true, broadcastLiveRoomId: true },
  });
  if (!user) return null;
  const roomId = await activeRoomIdForUser(
    prisma,
    user.id,
    user.broadcastLiveRoomId,
  );
  if (!roomId) return null;
  return {
    roomId,
    linkRoom: token.startsWith(PREVIEW_TOKEN_PREFIX)
      ? null
      : broadcastLinkRoom(user.id),
  };
}
