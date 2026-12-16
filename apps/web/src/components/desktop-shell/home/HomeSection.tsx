import Link from "next/link";
import type { ReactNode } from "react";

/**
 * 앱 홈 한 구역 — 제목 줄 + 내용.
 * 제목은 작게(16px) — 2026-12-16 「실속이 없다」는 지적 뒤 큰 제목(22px)과 넓은 여백을 줄였다.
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
      <div className="mb-2.5 flex items-end justify-between gap-3">
        <h2 className="flex items-baseline gap-2 text-[16px] font-extrabold leading-tight tracking-[-0.03em] text-text-primary">
          {title}
          {count && (
            <span className="text-xs font-bold tabular-nums tracking-normal text-text-muted">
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
