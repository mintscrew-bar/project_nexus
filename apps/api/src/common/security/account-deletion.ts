import { ConflictException } from "@nestjs/common";
import type { NexusPrismaClient } from "../../modules/prisma/prisma.service";

/**
 * 계정 삭제(회원 탈퇴·관리자 대리 삭제)의 공통 처리.
 *
 * 예전에는 `user.delete` 한 줄이었다. 방장·팀장·클랜장은 DB 의 RESTRICT 에 걸려
 * 안내 없이 "서버 내부 오류"(500)만 받았고, 관리자가 탈퇴하면 그 사람이 남긴 감사
 * 로그가 연쇄 삭제됐다(2026-12 전수 점검 M-A4, M-A5).
 *
 * 지금은(운영자 결정 2026-12-24):
 * - **진행에 영향을 주는 자리**(방장, 진행 중인 내전의 팀장, 클랜장)에 있으면 무엇을
 *   먼저 해야 하는지 알려 주고 막는다(409).
 * - **지난 기록**은 남긴다 — 끝난 방의 팀은 팀장 칸만 비우고(SetNull), 감사 로그는
 *   관리자 칸을 비우되 이름을 `adminName` 에 남긴다.
 */

type Db = Pick<
  NexusPrismaClient,
  "clan" | "room" | "team" | "user" | "adminAuditLog" | "$transaction"
>;

/** 이름 목록을 안내 문구용으로 줄인다 — 「a」, 「b」 외 2개 */
function nameList(names: string[]): string {
  const shown = names
    .slice(0, 2)
    .map((name) => `「${name}」`)
    .join(", ");
  return names.length > 2 ? `${shown} 외 ${names.length - 2}개` : shown;
}

/**
 * 지금 지워도 되는 계정인지 확인한다. 안 되면 무엇을 먼저 해야 하는지 담아 409.
 * 순서는 사용자가 직접 풀 수 있는 것부터다.
 */
export async function assertAccountDeletable(
  prisma: Db,
  userId: string,
): Promise<void> {
  const [clans, rooms, teams] = await Promise.all([
    prisma.clan.findMany({
      where: { ownerId: userId },
      select: { name: true },
    }),
    prisma.room.findMany({
      where: { hostId: userId },
      select: { name: true },
    }),
    // 끝난 방(COMPLETED)의 팀은 팀장 칸만 비우면 되므로 막지 않는다
    prisma.team.findMany({
      where: { captainId: userId, room: { status: { not: "COMPLETED" } } },
      select: { room: { select: { name: true } } },
    }),
  ]);

  if (clans.length > 0) {
    throw new ConflictException(
      `클랜장인 클랜 ${nameList(clans.map((clan) => clan.name))}이(가) 있습니다. 클랜을 다른 사람에게 넘기거나 해산한 뒤 탈퇴할 수 있습니다.`,
    );
  }
  if (rooms.length > 0) {
    throw new ConflictException(
      `방장인 방 ${nameList(rooms.map((room) => room.name))}이(가) 남아 있습니다. 방을 닫은 뒤 탈퇴할 수 있습니다.`,
    );
  }
  if (teams.length > 0) {
    throw new ConflictException(
      `팀장으로 참가 중인 내전 ${nameList(teams.map((team) => team.room.name))}이(가) 있습니다. 내전이 끝난 뒤 탈퇴할 수 있습니다.`,
    );
  }
}

/**
 * 계정을 지운다. 지우기 전에 지난 기록에 이름을 남긴다.
 * 연관 데이터는 DB 규칙대로(Cascade·SetNull) 처리된다.
 */
export async function deleteAccountKeepingRecords(
  prisma: Db,
  userId: string,
): Promise<void> {
  await assertAccountDeletable(prisma, userId);

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { username: true },
  });
  if (!user) return;

  await prisma.$transaction([
    // 이 사람이 관리자로서 남긴 감사 로그 — 계정이 지워지면 adminId 가 비므로
    // 누가 했는지 이름을 남겨 둔다.
    prisma.adminAuditLog.updateMany({
      where: { adminId: userId },
      data: { adminName: user.username },
    }),
    prisma.user.delete({ where: { id: userId } }),
  ]);
}
