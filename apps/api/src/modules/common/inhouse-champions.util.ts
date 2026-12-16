/**
 * 내전에서 실제로 쓴 챔피언을 선호 챔피언에 서서히 반영한다 (2026-12-16 사용자 결정: 「판 수만큼 서서히 교체」).
 *
 * 가입 때 직접 고른 선호 챔피언(라인당 3~5개)은 그대로 저장해 두고, 화면에 보여 줄 때만 섞는다:
 * 그 라인으로 뛴 내전이 3판 쌓일 때마다 한 칸씩 「내전에서 많이 쓴 챔피언」이 앞에서부터 자리를 차지한다.
 * 15판이면 다섯 칸이 전부 내전 기록이다. 남는 칸은 직접 고른 챔피언이 고른 순서대로 채운다.
 *
 * 직접 고른 목록(champion_preferences)은 건드리지 않는다 — 계정 수정 화면은 그 목록을 그대로 보여 주고,
 * 규칙을 바꾸거나 되돌릴 때도 잃는 것이 없다.
 */

/** 한 칸을 내전 기록에 내주는 데 필요한 그 라인 내전 판 수 */
export const INHOUSE_GAMES_PER_SLOT = 3;
/** 라인당 보여 주는 선호 챔피언 칸 수 */
export const CHAMPION_SLOTS = 5;

const ROLES = ["TOP", "JUNGLE", "MID", "ADC", "SUPPORT"] as const;
type RoleKey = (typeof ROLES)[number];

/** 라인별 내전 챔피언 요약 — RiotAccount.inhouseChampions 에 저장한다 */
export type InhouseChampions = Partial<
  Record<RoleKey, { games: number; champions: string[] }>
>;

export interface ChampionPreferenceLike {
  role: string;
  championId: string;
  order: number;
}

/**
 * 내전 참가 기록(라인·챔피언·경기 시각)을 라인별로 요약한다.
 * 챔피언은 그 라인에서 많이 쓴 순, 같으면 더 최근에 쓴 순. 라인을 알 수 없는 기록은 버린다.
 */
export function summarizeInhouseChampions(
  rows: { position: string; championId: number; playedAt: Date | null }[],
): InhouseChampions {
  const byRole = new Map<
    RoleKey,
    { games: number; champs: Map<string, { games: number; last: number }> }
  >();
  for (const row of rows) {
    if (!(ROLES as readonly string[]).includes(row.position)) continue;
    if (!Number.isFinite(row.championId) || row.championId <= 0) continue;
    const role = row.position as RoleKey;
    const entry = byRole.get(role) ?? { games: 0, champs: new Map() };
    entry.games += 1;
    const key = String(row.championId);
    const champ = entry.champs.get(key) ?? { games: 0, last: 0 };
    champ.games += 1;
    champ.last = Math.max(champ.last, row.playedAt?.getTime() ?? 0);
    entry.champs.set(key, champ);
    byRole.set(role, entry);
  }

  const result: InhouseChampions = {};
  for (const [role, entry] of byRole) {
    result[role] = {
      games: entry.games,
      champions: [...entry.champs.entries()]
        .sort((a, b) => b[1].games - a[1].games || b[1].last - a[1].last)
        .slice(0, CHAMPION_SLOTS)
        .map(([championId]) => championId),
    };
  }
  return result;
}

/** 저장된 JSON 을 믿을 수 있는 모양으로 읽는다. 모양이 다르면 그 라인은 없는 것으로 본다. */
export function readInhouseChampions(raw: unknown): InhouseChampions {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const result: InhouseChampions = {};
  for (const role of ROLES) {
    const value = (raw as Record<string, unknown>)[role];
    if (!value || typeof value !== "object") continue;
    const { games, champions } = value as {
      games?: unknown;
      champions?: unknown;
    };
    if (typeof games !== "number" || !Array.isArray(champions)) continue;
    result[role] = {
      games,
      champions: champions.filter((c): c is string => typeof c === "string"),
    };
  }
  return result;
}

/**
 * 화면에 보여 줄 선호 챔피언 — 내전 판 수만큼 앞 칸을 내전 기록으로 바꾼 목록.
 * 돌려주는 모양은 저장된 목록과 같다({ role, championId, order }) — 읽는 쪽 코드를 바꾸지 않아도 된다.
 */
export function effectiveChampionPreferences(
  manual: ChampionPreferenceLike[],
  inhouse: InhouseChampions | null | undefined,
): ChampionPreferenceLike[] {
  const result: ChampionPreferenceLike[] = [];
  for (const role of ROLES) {
    const picked = manual
      .filter((p) => p.role === role)
      .sort((a, b) => a.order - b.order)
      .map((p) => p.championId);
    const played = inhouse?.[role];
    const slots = played
      ? Math.min(
          CHAMPION_SLOTS,
          Math.floor(played.games / INHOUSE_GAMES_PER_SLOT),
        )
      : 0;
    const fromInhouse = played ? played.champions.slice(0, slots) : [];
    const merged = [
      ...fromInhouse,
      ...picked.filter((id) => !fromInhouse.includes(id)),
    ].slice(0, CHAMPION_SLOTS);
    merged.forEach((championId, order) =>
      result.push({ role, championId, order }),
    );
  }
  return result;
}

/**
 * 응답으로 나갈 객체를 훑어, 계정 객체(championPreferences 와 inhouseChampions 를 함께 가진 것)의
 * 선호 챔피언을 섞은 목록으로 바꾸고 inhouseChampions 는 뺀다.
 * 선호 챔피언을 읽는 곳이 방·경매·역할 선택·대진·방송·호버 프로필로 흩어져 있고 계정이 놓인 깊이도
 * 제각각이라, 읽는 쪽은 select 에 inhouseChampions 만 더하고 결과를 이 함수에 한 번 통과시킨다.
 * 받은 객체를 그 자리에서 고친다(방 하나에 참가자 수십 명 — 복사하지 않는다).
 */
export function applyEffectiveChampions<T>(payload: T): T {
  const seen = new Set<object>();
  const walk = (node: unknown): void => {
    if (!node || typeof node !== "object") return;
    if (node instanceof Date) return;
    if (seen.has(node)) return;
    seen.add(node);
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    const record = node as Record<string, unknown>;
    if (
      Array.isArray(record.championPreferences) &&
      "inhouseChampions" in record
    ) {
      record.championPreferences = effectiveChampionPreferences(
        record.championPreferences as ChampionPreferenceLike[],
        readInhouseChampions(record.inhouseChampions),
      );
      delete record.inhouseChampions;
    }
    for (const value of Object.values(record)) walk(value);
  };
  walk(payload);
  return payload;
}
