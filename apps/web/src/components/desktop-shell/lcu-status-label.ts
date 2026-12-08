/**
 * 앱 틀 제목 표시줄의 롤 연결 상태 글자.
 * (상대 경로·type import 만 써서 node 로도 바로 확인할 수 있게 둔다)
 */
import type { DesktopStatus } from "../../lib/desktop";

export interface LcuStatusLabel {
  /** ok 초록 · wait 회색 · live 빨강(밴픽·게임 중) */
  tone: "ok" | "wait" | "live";
  text: string;
}

export function lcuStatusLabel(
  status: DesktopStatus | null,
  bridgeError?: string | null,
): LcuStatusLabel {
  // 사이트가 앱 본체에 상태를 묻지 못함 — 롤과는 별개 문제라 따로 알린다(설정 → 데스크톱 앱 「앱 진단」)
  if (!status && bridgeError) {
    return { tone: "wait", text: "앱 연결 오류" };
  }
  if (!status || status.lcu !== "connected") {
    return { tone: "wait", text: "롤 대기 중" };
  }
  switch (status.phase) {
    case "Lobby":
      return { tone: "ok", text: "롤 연결됨 · 로비" };
    case "ChampSelect":
      return { tone: "live", text: "밴픽 중" };
    case "GameStart":
    case "InProgress":
      return { tone: "live", text: "게임 중" };
    case "PreEndOfGame":
    case "EndOfGame":
      return { tone: "ok", text: "게임 종료" };
    default:
      return { tone: "ok", text: "롤 연결됨" };
  }
}
