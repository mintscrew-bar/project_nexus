"use client";

import { cn } from "@/lib/utils";
import { useDesktopBridge } from "@/hooks/useDesktopBridge";
import { lobbyHint } from "./lobby-hint";

/** 데스크톱 앱 로비 안내 줄 — 앱 안에서만 보인다 */
export function DesktopLobbyHint() {
  const { bridge, status } = useDesktopBridge();
  if (!bridge) return null;
  const hint = lobbyHint(status);
  return (
    <div
      data-desktop-lobby-hint
      className={cn(
        "flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-xs text-text-secondary",
        hint.tone === "ok" ? "bg-accent-success/10" : "bg-bg-tertiary",
      )}
    >
      <span
        className={cn(
          "h-2 w-2 flex-shrink-0 rounded-full",
          hint.tone === "ok" ? "bg-accent-success" : "bg-text-muted",
        )}
      />
      {hint.text}
    </div>
  );
}
