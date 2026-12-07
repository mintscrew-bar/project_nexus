/**
 * 데스크톱 앱 로비 안내 줄 문구 — 지금 실제로 되는 것만 말한다
 * (밴픽 정찰은 아직 없는 기능이라 언급하지 않는다).
 */
import type { DesktopStatus } from "../../lib/desktop";

export function lobbyHint(status: DesktopStatus | null): {
  tone: "ok" | "wait";
  text: string;
} {
  if (status?.lcu === "connected") {
    return {
      tone: "ok",
      text: "롤 클라이언트가 연결돼 있어요 — 게임이 끝나면 결과가 바로 떠요",
    };
  }
  return {
    tone: "wait",
    text: "롤 클라이언트를 켜면 자동으로 연결돼요",
  };
}
