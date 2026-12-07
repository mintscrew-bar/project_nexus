"use client";

import { Minus, Square, Users, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useDesktopBridge } from "@/hooks/useDesktopBridge";
import { useFriendStore } from "@/stores/friend-store";
import { useAuthStore } from "@/stores/auth-store";
import { lcuStatusLabel } from "./lcu-status-label";

const TONE_DOT: Record<"ok" | "wait" | "live", string> = {
  ok: "bg-accent-success shadow-[0_0_0_3px_rgba(0,200,83,0.18)]",
  wait: "bg-text-muted",
  live: "bg-accent-danger shadow-[0_0_0_3px_rgba(255,23,68,0.2)]",
};

/**
 * 앱 틀 제목 표시줄 — 기본 제목 표시줄을 끈 대신 넥서스식으로 그린다.
 * 빈 곳을 끌면 창이 움직이고, 두 번 누르면 최대화. 오른쪽에 친구창·창 버튼.
 */
export function DesktopTitleBar() {
  const { bridge, status } = useDesktopBridge();
  const label = lcuStatusLabel(status);
  const socialOpen = useFriendStore((s) => s.isOpen);
  const toggleSocial = useFriendStore((s) => s.togglePanel);
  // 로그아웃이면 친구창이 없다 — 버튼도 숨긴다
  const loggedIn = useAuthStore((s) => s.isAuthenticated);

  // 버튼이 아닌 빈 곳을 눌렀을 때만 창을 끈다
  const isDragArea = (target: EventTarget) =>
    !(target as HTMLElement).closest("button, a");

  return (
    <div
      data-desktop-titlebar
      className="fixed inset-x-0 top-0 z-[60] flex h-10 select-none items-center bg-bg-primary pl-3.5"
      onMouseDown={(e) => {
        if (e.button === 0 && isDragArea(e.target))
          void bridge?.windowStartDrag();
      }}
      onDoubleClick={(e) => {
        if (isDragArea(e.target)) void bridge?.windowToggleMaximize();
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/icon.png" alt="" className="h-[22px] w-[22px] rounded-md" />
      <span className="ml-2.5 text-[13px] font-black tracking-[0.08em] text-text-primary">
        NEXUS
      </span>
      <span className="ml-5 inline-flex items-center gap-2 whitespace-nowrap rounded-full bg-bg-tertiary px-3 py-1 text-xs font-semibold text-text-secondary">
        <span className={cn("h-2 w-2 rounded-full", TONE_DOT[label.tone])} />
        {label.text}
      </span>

      <div className="ml-auto flex h-10 items-stretch">
        {loggedIn && (
          <button
            type="button"
            aria-label="친구창"
            aria-pressed={socialOpen}
            onClick={toggleSocial}
            className={cn(
              "grid w-11 place-items-center transition-colors hover:bg-bg-tertiary",
              socialOpen ? "text-accent-primary" : "text-text-secondary",
            )}
          >
            <Users className="h-4 w-4" />
          </button>
        )}
        <button
          type="button"
          aria-label="최소화"
          onClick={() => void bridge?.windowMinimize()}
          className="grid w-[46px] place-items-center text-text-secondary transition-colors hover:bg-bg-tertiary"
        >
          <Minus className="h-4 w-4" />
        </button>
        <button
          type="button"
          aria-label="최대화"
          onClick={() => void bridge?.windowToggleMaximize()}
          className="grid w-[46px] place-items-center text-text-secondary transition-colors hover:bg-bg-tertiary"
        >
          <Square className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          aria-label="닫기"
          onClick={() => void bridge?.windowClose()}
          className="grid w-[46px] place-items-center text-text-secondary transition-colors hover:bg-[#c42b1c] hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
