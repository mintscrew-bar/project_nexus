import {
  PositionIcon,
  POSITION_LABELS,
} from "@/app/[game]/tournaments/[id]/lobby/_components/icons";
import type { RoleTier } from "@/lib/role-tier";

const ROLE_ORDER = ["TOP", "JUNGLE", "MID", "ADC", "SUPPORT"];
const APEX_TIERS = new Set(["MASTER", "GRANDMASTER", "CHALLENGER"]);

export function RoleTierBadges({
  roleTiers,
  className = "",
  compact = false,
}: {
  roleTiers?: RoleTier[] | null;
  className?: string;
  compact?: boolean;
}) {
  if (!roleTiers?.length) return null;

  const sorted = [...roleTiers].sort(
    (left, right) =>
      ROLE_ORDER.indexOf(left.role) - ROLE_ORDER.indexOf(right.role),
  );

  return (
    <div className={`flex flex-wrap gap-1.5 ${className}`}>
      {sorted.map((roleTier) => {
        const detail = APEX_TIERS.has(roleTier.tier)
          ? roleTier.lp != null
            ? `${roleTier.lp}LP`
            : ""
          : roleTier.rank || "";
        return (
          <span
            key={roleTier.role}
            // 방장이 조정한 라인은 금빛 바탕으로 구분한다(그 스트리머의 방 안에서만 붙어 온다)
            className={`inline-flex min-w-0 items-center gap-1 rounded-md ${roleTier.adjustedByHost ? "bg-amber-400/15 text-amber-200" : "bg-bg-tertiary text-text-secondary"} ${compact ? "px-1.5 py-1 text-[10px]" : "px-2 py-1.5 text-xs"}`}
            title={
              roleTier.adjustedByHost
                ? `${POSITION_LABELS[roleTier.role] || roleTier.role} 라인 티어 — 방장이 이 방에서 조정`
                : `${POSITION_LABELS[roleTier.role] || roleTier.role} 라인 티어`
            }
          >
            <PositionIcon
              position={roleTier.role}
              className={compact ? "!h-3 !w-3" : "!h-3.5 !w-3.5"}
            />
            <span className="truncate font-semibold">
              {roleTier.tier} {detail}
            </span>
          </span>
        );
      })}
    </div>
  );
}
