import type { DesktopStatus } from "@/lib/desktop";

/** 밴픽·게임 중(결과 집계 대기 포함) — 앱을 내리면 안 되는 때(본체 can_restart_for_update 와 같은 목록) */
const BUSY = new Set([
  "ChampSelect",
  "GameStart",
  "InProgress",
  "Reconnect",
  "WaitingForStats",
]);

/**
 * 제목 표시줄 「새 버전 준비됨 · 다시 시작」을 띄울 버전 — 띄우지 않으면 null.
 * 본체가 새 버전을 받아 두었고, 설치 명령이 있는 앱(0.1.3+)이고, 밴픽·게임 중이 아닐 때만.
 */
export function updateNoticeVersion(
  status: DesktopStatus | null | undefined,
  canInstall: boolean,
): string | null {
  if (!status || !canInstall || !status.pendingUpdate) return null;
  if (status.phase && BUSY.has(status.phase)) return null;
  return status.pendingUpdate;
}
