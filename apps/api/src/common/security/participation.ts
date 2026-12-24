import { ForbiddenException } from "@nestjs/common";
import { activeSanctionEnd, type SanctionState } from "./access-revocation";

/**
 * 제재 중인 계정이 할 수 없는 일을 한 곳에서 막는다.
 *
 * 제재의 효력(운영자 결정 2026-12-24):
 * - **영구 밴** — 로그인 자체가 막힌다(`isLoginBlocked`). 이의제기도 없다.
 * - **기간 밴·임시 제한** — 로그인은 된다. 대신 게임 참가(방 만들기·참가)와
 *   글쓰기(게시글·댓글·채팅·DM)가 막힌다. 로그인이 되므로 설정 화면에서 사유와
 *   기한을 보고 이의제기를 낼 수 있다.
 *
 * 예전에는 모든 제재가 로그인을 막아서, 이의제기 양식이 로그인 뒤에 있는데 정작
 * 제재된 사람은 들어올 수 없었다(2026-12 전수 점검 M-A3).
 */

/** 제재 판정에 필요한 사용자 칸 — `select` 에 그대로 넣는다 */
export const SANCTION_SELECT = {
  isBanned: true,
  banUntil: true,
  isRestricted: true,
  restrictedUntil: true,
} as const;

type SanctionReader = {
  user: {
    findUnique(args: {
      where: { id: string };
      select: typeof SANCTION_SELECT;
    }): Promise<SanctionState | null>;
  };
};

/**
 * 제재 중이면 안내 문구를, 아니면 null 을 돌려준다.
 * @param action "방을 만들" 처럼 "~ 수 없습니다" 앞에 올 말
 */
export function sanctionNotice(
  user: SanctionState | null | undefined,
  action: string,
  now = Date.now(),
): string | null {
  if (!user) return null;
  const until = activeSanctionEnd(user, now);
  if (until === undefined) return null;
  if (until === null) {
    return `이용이 정지된 계정입니다. ${action} 수 없습니다.`;
  }
  const when = until.toLocaleString("ko-KR", { timeZone: "Asia/Seoul" });
  return `이용이 제한된 계정입니다(${when}까지). 제한 중에는 ${action} 수 없습니다. 설정 화면에서 이의제기를 할 수 있습니다.`;
}

/** DB 에서 제재 상태를 읽어 안내 문구(또는 null)를 돌려준다 */
export async function sanctionNoticeFor(
  prisma: SanctionReader,
  userId: string,
  action: string,
): Promise<string | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: SANCTION_SELECT,
  });
  return sanctionNotice(user, action);
}

/** 제재 중이면 403 으로 끊는다 */
export async function assertNotSanctioned(
  prisma: SanctionReader,
  userId: string,
  action: string,
): Promise<void> {
  const notice = await sanctionNoticeFor(prisma, userId, action);
  if (notice) throw new ForbiddenException(notice);
}
