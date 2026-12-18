import { cn } from "@/lib/utils";

/**
 * 칸 막대 — 값을 여러 칸으로 나눠 채운다.
 *
 * 기준이 있는 점수(능력치 — 평균 50)와 단계가 정해진 점수(5점 만점)에 쓴다
 * (2026-12-19 사용자 결정 — 프로필 능력치 시안 「나-1」). 아무 막대에나 쓰지 않는다:
 * 판수·승패는 `RecordBar`, 횟수 비교는 바탕 줄 없는 막대가 맞다.
 *
 * - 어중간하게 반만 찬 칸은 두지 않는다. 가장 가까운 칸 수로 맞추고, 정확한 값은 옆 숫자가 맡는다.
 *   값이 0보다 크면 한 칸은 채운다(1판뿐인 라인이 빈 줄로 보이지 않게).
 * - `baseline` 을 주면 그 칸 수가 기준(평균·승률 50% 같은)이 된다. 기준까지는 옅게,
 *   기준을 넘긴 칸은 진하게, 기준에 모자란 칸은 붉게 칠하고, 기준 자리에 틈을 둔다.
 */
export function SegmentBar({
  value,
  max = 100,
  segments = 10,
  baseline,
  size = "sm",
  fillClassName = "bg-accent-primary",
  className,
  label,
}: {
  value: number;
  /** value 가 이 값이면 끝까지 찬다 */
  max?: number;
  segments?: number;
  /** 기준이 되는 칸 수(예: 10칸에서 평균 50 이면 5) */
  baseline?: number;
  /** md 16px(능력치) · sm 10px(목록) · xs 6px(좁은 칸) */
  size?: "md" | "sm" | "xs";
  /** 채운 칸 색 — 기준을 쓸 때는 기준을 넘긴 칸의 색 */
  fillClassName?: string;
  className?: string;
  /** 화면 낭독용 설명 */
  label?: string;
}) {
  const ratio = max > 0 ? value / max : 0;
  const filled =
    ratio <= 0
      ? 0
      : Math.min(segments, Math.max(1, Math.round(ratio * segments)));
  const shape =
    size === "md"
      ? "h-4 rounded-[4px]"
      : size === "sm"
        ? "h-2.5 rounded-[3px]"
        : "h-1.5 rounded-[2px]";
  return (
    <span
      role="img"
      aria-label={label}
      className={cn(
        "flex min-w-0",
        size === "md" ? "gap-1" : size === "sm" ? "gap-[3px]" : "gap-0.5",
        className,
      )}
    >
      {Array.from({ length: segments }, (_, i) => (
        <span
          key={i}
          className={cn(
            "min-w-0 flex-1",
            shape,
            baseline !== undefined &&
              i === baseline &&
              (size === "md" ? "ml-1.5" : "ml-1"),
            i < filled
              ? baseline !== undefined && i < baseline
                ? "bg-accent-primary/45"
                : fillClassName
              : baseline !== undefined && i < baseline
                ? "bg-accent-danger/45"
                : "bg-text-primary/[0.07]",
          )}
        />
      ))}
    </span>
  );
}
