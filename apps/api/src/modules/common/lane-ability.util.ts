import { Role } from "@nexus/database";
import {
  LANE_EDGE_PRIOR_GAMES,
  LANE_METRIC_DEVIATIONS,
  type BalanceLaneEdgeInput,
} from "./balance-score.util";

/**
 * 프로필 능력치(2026-12-10) — 라인별 점수(자동 밸런스)의 「라인 대결 보정」에 쓰는
 * 맞라이너 대비 다섯 지표를 평균 내지 않고 따로 꺼낸다. 기준이 라인별 점수와 같아
 * 두 숫자가 서로 어긋나지 않는다.
 *
 * - 솔로랭크는 실력(MMR)이 비슷한 사람끼리 붙이므로 맞라이너 대비 = 사실상 「같은 실력대 같은 라인 대비」.
 *   (참가자 티어는 경기 기록에 없어 티어별 평균은 낼 수 없다 — 경기마다 9명 조회는 키 한도 밖)
 * - 라인마다 다른 자(LANE_METRIC_DEVIATIONS — 우리 DB 라인 대결 19만 쌍 실측 편차)로 나눠
 *   서포터의 골드·CS 가 낮게 나오지 않게 한다.
 * - 판수가 적으면 라인별 점수와 같은 사전 판수(10판)로 0 쪽에 당긴다.
 * - 점수 = 표준정규 누적분포 × 100. 50 = 맞라이너와 같음.
 */

export const LANE_ABILITY_KEYS = [
  "growth",
  "farming",
  "damage",
  "vision",
  "combat",
] as const;
export type LaneAbilityKey = (typeof LANE_ABILITY_KEYS)[number];

/** 능력치 → 라인 대결 지표 */
const METRIC_OF: Record<
  LaneAbilityKey,
  keyof Omit<BalanceLaneEdgeInput, "role" | "games" | "rawGames">
> = {
  growth: "goldPerMin",
  farming: "csPerMin",
  damage: "damagePerMin",
  vision: "visionPerMin",
  combat: "netKills",
};

/** 실제 판수가 이보다 적으면 「표본 부족」 — 화면이 흐리게 보여 준다 */
export const LANE_ABILITY_MIN_GAMES = 10;

export interface LaneAbilityMetric {
  /** 0~100, 50 = 맞라이너와 같음 */
  score: number;
  /** 맞라이너 대비 평균 차이(분당, combat 만 경기당 킬+어시−데스) */
  diff: number;
}

export interface LaneAbilitySet {
  /** 유효표본수(최근 경기 가중) */
  games: number;
  /** 실제 판수 */
  rawGames: number;
  enoughGames: boolean;
  metrics: Record<LaneAbilityKey, LaneAbilityMetric>;
}

export interface LaneAbilities {
  overall: LaneAbilitySet;
  /** 라인별 — 판수 많은 순 */
  byRole: (LaneAbilitySet & { role: Role })[];
}

/** 표준정규 누적분포(Abramowitz–Stegun 7.1.26, 오차 1.5e-7) */
function normalCdf(z: number): number {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const erf =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) *
      t +
      0.254829592) *
      t *
      Math.exp(-x * x);
  return z >= 0 ? (1 + erf) / 2 : (1 - erf) / 2;
}

const toScore = (z: number) => Math.round(normalCdf(z) * 100);

/** 라인 하나의 표본 신뢰도로 줄인 z 와 차이 */
function roleZ(edge: BalanceLaneEdgeInput) {
  const dev = LANE_METRIC_DEVIATIONS[edge.role];
  const games = Math.max(0, edge.games);
  const confidence = games / (games + LANE_EDGE_PRIOR_GAMES);
  const z = {} as Record<LaneAbilityKey, number>;
  for (const key of LANE_ABILITY_KEYS) {
    const metric = METRIC_OF[key];
    z[key] = dev ? (edge[metric] / dev[metric]) * confidence : 0;
  }
  return { z, games, rawGames: Math.max(0, edge.rawGames ?? edge.games) };
}

export function calculateLaneAbilities(
  edges: BalanceLaneEdgeInput[] | null | undefined,
): LaneAbilities | null {
  const usable = (edges ?? []).filter(
    (e) => LANE_METRIC_DEVIATIONS[e.role] && e.games > 0,
  );
  if (usable.length === 0) return null;

  const byRole = usable
    .map((edge) => {
      const { z, games, rawGames } = roleZ(edge);
      const metrics = {} as Record<LaneAbilityKey, LaneAbilityMetric>;
      for (const key of LANE_ABILITY_KEYS) {
        metrics[key] = { score: toScore(z[key]), diff: edge[METRIC_OF[key]] };
      }
      return {
        role: edge.role,
        games,
        rawGames,
        enoughGames: rawGames >= LANE_ABILITY_MIN_GAMES,
        metrics,
        z,
      };
    })
    .sort((a, b) => b.rawGames - a.rawGames);

  // 전체 — 라인별 z·차이를 판수로 가중 평균(라인마다 다른 자로 이미 맞춰 둔 값)
  const totalGames = byRole.reduce((a, r) => a + r.games, 0);
  const rawGames = byRole.reduce((a, r) => a + r.rawGames, 0);
  const metrics = {} as Record<LaneAbilityKey, LaneAbilityMetric>;
  for (const key of LANE_ABILITY_KEYS) {
    const z =
      byRole.reduce((a, r) => a + r.z[key] * r.games, 0) / (totalGames || 1);
    const diff =
      byRole.reduce((a, r) => a + r.metrics[key].diff * r.games, 0) /
      (totalGames || 1);
    metrics[key] = { score: toScore(z), diff };
  }

  return {
    overall: {
      games: totalGames,
      rawGames,
      enoughGames: rawGames >= LANE_ABILITY_MIN_GAMES,
      metrics,
    },
    byRole: byRole.map(({ z: _z, ...rest }) => rest),
  };
}
