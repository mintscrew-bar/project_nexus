"use client";

import { cn } from "@/lib/utils";
import { useDesktopBridge } from "@/hooks/useDesktopBridge";

/**
 * 머리글 「롤 연결됨 / 롤 대기 중」 — 데스크톱 앱 안에서만 보인다.
 * 폰 폭에서는 머리글 자리를 아끼려고 숨긴다(앱은 PC 전용이라 실제로 볼 일은 없다).
 */
export function DesktopLcuStatus() {
  const { bridge, status } = useDesktopBridge();
  if (!bridge) return null;

  const connected = status?.lcu === "connected";
  return (
    <span
      className="hidden min-h-10 items-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-xs font-semibold text-text-secondary sm:inline-flex"
      title={
        connected
          ? "롤 클라이언트와 연결되어 있어요"
          : "롤 클라이언트가 켜지면 자동으로 연결돼요"
      }
    >
      <span
        aria-hidden
        className={cn(
          "h-2 w-2 rounded-full",
          connected ? "bg-emerald-500" : "bg-text-muted",
        )}
      />
      {connected ? "롤 연결됨" : "롤 대기 중"}
    </span>
  );
}
