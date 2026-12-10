"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { Compass, Shield } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * 클랜 화면 맨 위 [내 클랜 | 둘러보기] — 가입한 클랜 홈과 둘러보기를 오간다(앱·웹 공통).
 * 클랜이 없는 사람에겐 둘러보기뿐이라 부르는 쪽에서 띄우지 않는다.
 * 예전엔 클랜 홈의 「클랜 둘러보기」 버튼, 둘러보기의 「내 클랜」 버튼이 서로 다른 자리에 있었다.
 */
export function ClanViewTabs({
  active,
  gameTitle,
  right,
  className,
}: {
  active: "home" | "explore";
  gameTitle: "LOL" | "PUBG";
  /** 탭 줄 오른쪽에 붙일 것(선택) */
  right?: ReactNode;
  className?: string;
}) {
  const game = gameTitle.toLowerCase();
  const tabs = [
    {
      key: "home",
      label: "내 클랜",
      icon: Shield,
      href: `/clans?game=${game}`,
    },
    {
      key: "explore",
      label: "둘러보기",
      icon: Compass,
      href: `/clans?game=${game}&view=explore`,
    },
  ] as const;
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <div className="flex gap-1 rounded-lg bg-bg-tertiary/60 p-0.5">
        {tabs.map(({ key, label, icon: Icon, href }) => (
          <Link
            key={key}
            href={href}
            aria-current={active === key ? "page" : undefined}
            className={cn(
              "inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-bold transition-colors",
              active === key
                ? "bg-bg-elevated text-text-primary shadow-sm"
                : "text-text-tertiary hover:text-text-secondary",
            )}
          >
            <Icon className="h-3.5 w-3.5" />
            {label}
          </Link>
        ))}
      </div>
      {right && <div className="ml-auto flex items-center gap-2">{right}</div>}
    </div>
  );
}
