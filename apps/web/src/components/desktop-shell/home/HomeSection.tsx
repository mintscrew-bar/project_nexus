import Link from "next/link";
import type { ReactNode } from "react";

/**
 * 앱 홈 한 구역(시안 A 스크롤, 2026-12-16) — 큰 제목 줄 + 내용.
 * 구역마다 화면 폭 전체를 쓰고 아래로 이어진다(홈만 페이지가 스크롤한다).
 */
export function HomeSection({
  title,
  count,
  moreHref,
  moreLabel = "전체",
  actions,
  children,
  ...rest
}: {
  title: string;
  /** 제목 옆 작은 숫자(「3명」) */
  count?: string;
  moreHref?: string;
  moreLabel?: string;
  /** 「전체」 왼쪽에 놓는 것(방 만들기 등) */
  actions?: ReactNode;
  children: ReactNode;
} & Record<`data-${string}`, string>) {
  return (
    <section {...rest}>
      <div className="mb-3.5 flex items-end justify-between gap-3">
        <h2 className="flex items-baseline gap-2 text-[22px] font-black leading-tight tracking-[-0.05em] text-text-primary">
          {title}
          {count && (
            <span className="text-sm font-bold tabular-nums tracking-normal text-text-muted">
              {count}
            </span>
          )}
        </h2>
        <div className="flex items-center gap-3">
          {actions}
          {moreHref && (
            <Link
              href={moreHref}
              className="whitespace-nowrap text-xs font-bold text-accent-primary"
            >
              {moreLabel}
            </Link>
          )}
        </div>
      </div>
      {children}
    </section>
  );
}
