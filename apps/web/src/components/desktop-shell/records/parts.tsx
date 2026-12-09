import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** 티어 영문 → 한글(앱 전적 화면 공통) */
export const TIER_KO: Record<string, string> = {
  IRON: "아이언",
  BRONZE: "브론즈",
  SILVER: "실버",
  GOLD: "골드",
  PLATINUM: "플래티넘",
  EMERALD: "에메랄드",
  DIAMOND: "다이아몬드",
  MASTER: "마스터",
  GRANDMASTER: "그랜드마스터",
  CHALLENGER: "챌린저",
};

/** 숫자 블록 하나 — 라벨 · 큰 숫자 · 보조 글자(앱 전적 탭·소환사 전적 머리 공통) */
export function Stat({
  label,
  value,
  sub,
  valueClassName,
}: {
  label: ReactNode;
  value: ReactNode;
  sub?: ReactNode;
  /** 큰 숫자 색·크기를 바꿀 때(강조색 승률 등) */
  valueClassName?: string;
}) {
  return (
    <div className="flex min-w-0 flex-col justify-between rounded-lg bg-bg-tertiary px-4 py-3">
      <span className="truncate text-xs font-bold text-text-muted">
        {label}
      </span>
      <span
        className={cn(
          "truncate text-[22px] font-extrabold leading-tight tabular-nums text-text-primary",
          valueClassName,
        )}
      >
        {value}
      </span>
      <span className="truncate text-[11px] text-text-muted">{sub ?? ""}</span>
    </div>
  );
}
