"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  userApi,
  type LaneAbilities,
  type LaneAbilityKey,
} from "@/lib/api-client";
import { getRoleLabel } from "@/lib/role-icon";
import { cn } from "@/lib/utils";

/** 능력치 이름·단위 — 숫자는 맞라이너 대비 평균 차이 */
const ABILITY: Record<
  LaneAbilityKey,
  { label: string; unit: string; digits: number }
> = {
  growth: { label: "성장", unit: "분당 골드", digits: 0 },
  farming: { label: "파밍", unit: "분당 CS", digits: 1 },
  damage: { label: "딜", unit: "분당 피해량", digits: 0 },
  vision: { label: "시야", unit: "분당 시야", digits: 2 },
  combat: { label: "교전", unit: "판당 킬+어시−데스", digits: 1 },
};
const KEYS = Object.keys(ABILITY) as LaneAbilityKey[];

const signed = (n: number, digits: number) =>
  `${n > 0 ? "+" : n < 0 ? "−" : "±"}${Math.abs(n).toFixed(digits)}`;

/**
 * 능력치(프로필 요약, 2026-12-10) — 라인별 점수와 같은 기준(솔로랭크 맞라이너 대비)의 다섯 지표.
 * 솔로랭크는 비슷한 실력끼리 붙으므로 문구는 「같은 실력대 ○○ 대비」로 쓴다.
 * 50 = 맞라이너와 같음. 실제 판수 10판 미만은 흐리게 「표본 부족」.
 */
export function LaneAbilityPanel({ userId }: { userId: string }) {
  const { data, isLoading } = useQuery<LaneAbilities | null>({
    queryKey: ["laneAbilities", userId],
    queryFn: () => userApi.getLaneAbilities(userId),
    staleTime: 10 * 60 * 1000,
  });
  const [role, setRole] = useState<string | null>(null);

  if (isLoading) {
    return (
      <div className="h-[220px] animate-pulse rounded-lg bg-bg-tertiary/40" />
    );
  }
  if (!data) {
    return (
      <p className="rounded-lg bg-bg-tertiary/50 p-4 text-sm text-text-secondary">
        솔로랭크 라인 대결 기록이 아직 없어요. 롤 계정을 연동하고 솔로랭크
        전적이 모이면 능력치가 생겨요.
      </p>
    );
  }

  const pick = role ? data.byRole.find((r) => r.role === role) : null;
  const set = pick ?? data.overall;
  const lineName = pick ? getRoleLabel(pick.role) : "같은 라인";

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-1.5">
        <h3 className="mr-auto text-sm font-bold text-text-primary">능력치</h3>
        {[{ role: null as string | null, label: "전체" }]
          .concat(
            data.byRole
              .filter((r) => r.rawGames > 0)
              .map((r) => ({
                role: r.role,
                label: getRoleLabel(r.role) ?? r.role,
              })),
          )
          .map((c) => (
            <button
              key={c.role ?? "all"}
              type="button"
              onClick={() => setRole(c.role)}
              className={cn(
                "rounded-md px-2 py-0.5 text-[11px] font-bold transition-colors",
                role === c.role
                  ? "bg-accent-primary/15 text-accent-primary"
                  : "text-text-muted hover:text-text-secondary",
              )}
            >
              {c.label}
            </button>
          ))}
      </div>
      <div className={cn("space-y-2.5", !set.enoughGames && "opacity-55")}>
        {KEYS.map((key) => {
          const m = set.metrics[key];
          const a = ABILITY[key];
          return (
            <div
              key={key}
              className="grid grid-cols-[2.5rem_minmax(0,1fr)_2rem] items-center gap-2.5"
            >
              <span className="text-[13px] font-bold text-text-primary">
                {a.label}
              </span>
              <div className="min-w-0">
                <div className="h-1.5 overflow-hidden rounded-full bg-bg-tertiary">
                  <div
                    className={cn(
                      "h-full rounded-full",
                      m.score >= 60
                        ? "bg-accent-primary"
                        : m.score >= 40
                          ? "bg-accent-primary/60"
                          : "bg-accent-danger/70",
                    )}
                    style={{ width: `${m.score}%` }}
                  />
                </div>
                <p className="mt-1 truncate text-[11px] text-text-muted">
                  같은 실력대 {lineName}보다 {a.unit}{" "}
                  <span
                    className={
                      m.diff > 0
                        ? "font-semibold text-accent-success"
                        : m.diff < 0
                          ? "font-semibold text-accent-danger"
                          : ""
                    }
                  >
                    {signed(m.diff, a.digits)}
                  </span>
                </p>
              </div>
              <span className="text-right text-sm font-extrabold tabular-nums text-text-primary">
                {m.score}
              </span>
            </div>
          );
        })}
      </div>
      <p className="mt-2 text-[11px] text-text-muted">
        솔로랭크 맞라이너 대비 · 50이면 같은 실력대와 비슷 ·{" "}
        {set.enoughGames
          ? `라인 대결 ${set.rawGames}판`
          : `표본 부족(${set.rawGames}판) — 10판부터 믿을 만해요`}
      </p>
    </div>
  );
}
