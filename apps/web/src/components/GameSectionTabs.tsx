"use client";

import Link from "next/link";
import { enabledGames, type GameTitle } from "@nexus/types";
import {
  scopedSectionPath,
  type GameScopedSection,
} from "@/lib/scoped-section-routes";
import { cn } from "@/lib/utils";

/** 공유 섹션에서 선택한 게임을 URL에 명시한다. */
export function GameSectionTabs({
  section,
  game,
  hrefFor,
  className,
}: {
  section: GameScopedSection;
  game: GameTitle;
  /** 게임별 주소를 따로 만들 때(방송 화면의 스트리머 탭 등) */
  hrefFor?: (game: GameTitle) => string;
  className?: string;
}) {
  return (
    <nav aria-label="게임 선택" className={cn("mb-5 flex gap-2", className)}>
      {enabledGames().map((item) => (
        <Link
          key={item.title}
          href={
            hrefFor
              ? hrefFor(item.title)
              : scopedSectionPath(section, item.title)
          }
          aria-current={game === item.title ? "page" : undefined}
          className={cn(
            "rounded-lg border px-4 py-2 text-sm font-semibold",
            game === item.title
              ? "border-accent-primary bg-accent-primary/10 text-accent-primary"
              : "border-bg-elevated text-text-secondary hover:text-text-primary",
          )}
        >
          {item.label}
        </Link>
      ))}
    </nav>
  );
}
