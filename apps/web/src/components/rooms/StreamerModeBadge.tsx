import { Radio } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * 스트리머 모드 방 표시.
 *
 * 스트리머 모드 방은 경기 승패를 방장(스트리머)만 입력한다. 팀장이 대진표에서
 * 승리 보고 버튼을 못 찾고 헤매지 않도록 방 목록·대기실에서 미리 알린다.
 * 마우스를 올리면 무엇이 달라지는지 설명이 뜬다.
 */
export function StreamerModeBadge({ className }: { className?: string }) {
  return (
    <span
      title="스트리머 모드 — 경기 승패는 방장만 입력합니다"
      className={cn(
        "inline-flex flex-shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-accent-primary/15 px-2 py-0.5 text-[10px] font-bold text-accent-primary",
        className,
      )}
    >
      <Radio className="h-3 w-3" />
      스트리머 모드
    </span>
  );
}
