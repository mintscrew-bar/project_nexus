"use client";

import { getRoleLabel } from "@/lib/role-icon";

const ROLES = ["TOP", "JUNGLE", "MID", "ADC", "SUPPORT"] as const;

/**
 * 오각형 자 — 라인별 점수(자동 밸런스)는 티어 점수 자(아이언 10 · 골드 22 · 에메랄드 32 ·
 * 다이아 38 · 마스터 46 · 챌린저 66)에 보정이 붙는다. 안쪽 끝을 아이언(10)으로 두고, 바깥 끝은
 * 이 사람의 최고 점수보다 한 칸 넉넉히(최소 50) — 고정 75 로 두면 골드~플래티넘 사람은
 * 모양이 가운데 작게 몰렸다(2026-12-10).
 */
const SCALE_MIN = 10;
const scaleMaxOf = (values: (number | undefined)[]) =>
  Math.max(
    50,
    Math.ceil(
      (Math.max(...values.map((v) => (typeof v === "number" ? v : 0))) + 8) /
        10,
    ) * 10,
  );

interface RoleTier {
  role: string;
  tier: string;
  rank: string;
}

const TIER_SHORT: Record<string, string> = {
  IRON: "아이언",
  BRONZE: "브론즈",
  SILVER: "실버",
  GOLD: "골드",
  PLATINUM: "플래티넘",
  EMERALD: "에메랄드",
  DIAMOND: "다이아",
  MASTER: "마스터",
  GRANDMASTER: "그마",
  CHALLENGER: "챌린저",
};

/**
 * 라인별 점수 오각형(프로필 요약, 2026-12-10) — 팀 나누기에 쓰는 라인별 점수를 모양으로.
 * 꼭짓점마다 라인 · 점수(소수 한 자리, 기존 표시와 같게) · 라인 티어. 주 라인은 밝게, 부 라인은 「부」.
 */
export function RoleScorePentagon({
  scores,
  roleTiers,
  mainRole,
  subRole,
  size = 260,
}: {
  scores?: Partial<Record<string, number>> | null;
  roleTiers?: RoleTier[] | null;
  mainRole?: string | null;
  subRole?: string | null;
  size?: number;
}) {
  const values = ROLES.map((r) => scores?.[r]);
  if (values.every((v) => typeof v !== "number")) {
    return (
      <div
        className="flex items-center justify-center text-center text-xs text-text-muted"
        style={{ width: size, height: size }}
      >
        라인별 점수가 아직 없어요
        <br />롤 계정을 연동하면 생겨요
      </div>
    );
  }
  const scaleMax = scaleMaxOf(values);
  const ratio = (v: number | undefined) =>
    Math.min(
      1,
      Math.max(0.04, ((v ?? SCALE_MIN) - SCALE_MIN) / (scaleMax - SCALE_MIN)),
    );
  const cx = size / 2;
  const cy = size / 2 + 4;
  const R = size * 0.31;
  const pt = (i: number, f: number) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / 5;
    return [cx + Math.cos(a) * R * f, cy + Math.sin(a) * R * f] as const;
  };
  const poly = (f: (i: number) => number) =>
    ROLES.map((_, i) =>
      pt(i, f(i))
        .map((n) => n.toFixed(1))
        .join(","),
    ).join(" ");
  const tierOf = (role: string) => roleTiers?.find((t) => t.role === role);

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label="라인별 점수"
      className="overflow-visible"
    >
      {[1, 0.75, 0.5, 0.25].map((f) => (
        <polygon
          key={f}
          points={poly(() => f)}
          fill={f === 1 ? "currentColor" : "none"}
          fillOpacity={f === 1 ? 0.03 : 0}
          stroke="currentColor"
          strokeOpacity={0.12}
        />
      ))}
      {ROLES.map((_, i) => {
        const [x, y] = pt(i, 1);
        return (
          <line
            key={i}
            x1={cx}
            y1={cy}
            x2={x}
            y2={y}
            stroke="currentColor"
            strokeOpacity={0.08}
          />
        );
      })}
      <polygon
        points={poly((i) => ratio(values[i]))}
        className="fill-accent-primary/30 stroke-accent-primary"
        strokeWidth={2}
      />
      {ROLES.map((role, i) => {
        const v = values[i];
        const [x, y] = pt(i, ratio(v));
        return (
          <circle
            key={role}
            cx={x}
            cy={y}
            r={3.5}
            className="fill-accent-primary"
          />
        );
      })}
      {ROLES.map((role, i) => {
        const [x, y] = pt(i, 1.32);
        const v = values[i];
        const t = tierOf(role);
        const isMain = role === mainRole;
        return (
          <g key={role} textAnchor="middle">
            <text
              x={x}
              y={y - 6}
              fontSize={12}
              fontWeight={800}
              className={isMain ? "fill-text-primary" : "fill-text-secondary"}
            >
              {getRoleLabel(role)}
              {role === subRole ? " 부" : isMain ? " 주" : ""}{" "}
              <tspan className="fill-accent-primary">
                {typeof v === "number" ? v.toFixed(1) : "—"}
              </tspan>
            </text>
            {t && (
              <text x={x} y={y + 9} fontSize={10.5} className="fill-text-muted">
                {TIER_SHORT[t.tier] ?? t.tier} {t.rank}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
