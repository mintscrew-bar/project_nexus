import { cn } from "@/lib/utils";

/**
 * 승·패 막대 — 이긴 판은 파랑, 진 판은 빨강으로 한 줄에 나눠 그린다. 회색 바탕 줄은 없다.
 *
 * 쓰임이 둘이다(2026-12-19, 가는 줄 막대를 상황별로 바꾸면서):
 * - `max` 를 주면 막대 길이가 판수다(견주는 것 중 가장 많은 판수 대비). 라인별 기록처럼
 *   「몇 판 했나」와 「얼마나 이겼나」를 한 줄로 같이 보일 때.
 * - `max` 를 안 주면 끝까지 채운다. 승률 하나만 보일 때 — 파랑이 차지한 만큼이 승률이다.
 *
 * 판수가 0이면 옅은 빈 줄만 둔다(자리를 지켜 옆 글자가 흔들리지 않게).
 */
export function RecordBar({
  wins,
  losses,
  max,
  size = "sm",
  className,
  label,
}: {
  wins: number;
  losses: number;
  /** 막대가 끝까지 차는 판수. 생략하면 항상 끝까지 */
  max?: number;
  /** sm 10px(목록) · xs 6px(좁은 칸) */
  size?: "sm" | "xs";
  className?: string;
  /** 화면 낭독용 설명 */
  label?: string;
}) {
  const games = wins + losses;
  const height = size === "sm" ? "h-2.5" : "h-1.5";
  const radius = size === "sm" ? "rounded-[3px]" : "rounded-[2px]";
  if (games <= 0) {
    return (
      <span
        aria-hidden
        className={cn(
          "block min-w-0 bg-text-primary/[0.07]",
          height,
          radius,
          className,
        )}
      />
    );
  }
  // 한 판뿐인 줄도 보이게 최소 길이를 둔다
  const width =
    max && max > 0 ? Math.max(6, Math.min(100, (games / max) * 100)) : 100;
  return (
    <span
      role="img"
      aria-label={label ?? `${wins}승 ${losses}패`}
      className={cn("block min-w-0", className)}
    >
      <span
        className={cn("flex gap-px overflow-hidden", height, radius)}
        style={{ width: `${width}%` }}
      >
        {wins > 0 && (
          <span className="bg-accent-primary" style={{ flexGrow: wins }} />
        )}
        {losses > 0 && (
          <span className="bg-accent-danger/75" style={{ flexGrow: losses }} />
        )}
      </span>
    </span>
  );
}
