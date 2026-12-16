export interface RoleTier {
  role: string;
  tier: string;
  rank?: string;
  lp?: number;
  /** 이 방의 방장(인증 스트리머)이 조정한 값 — 그 스트리머의 방 안에서만 붙어 온다 */
  adjustedByHost?: boolean;
}

export function getRoleTier(
  riotAccount: { roleTiers?: RoleTier[] } | null | undefined,
  role: string | null | undefined,
): RoleTier | null {
  if (!role) return null;
  return riotAccount?.roleTiers?.find((entry) => entry.role === role) ?? null;
}
