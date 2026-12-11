// 방송 경기 중 오버레이 규칙·계산(React 없이 따로 확인할 수 있게 뺐다)
// docs/features/2026-12-08-live-match-official-record-design.md 「실시간 경기 오버레이」

/** 앱 소식(1초마다)이 이만큼 없으면 게임이 끝났거나 앱이 끊긴 것 — 경기 중 화면을 내린다 */
export const LIVE_STALE_MS = 5_000;

/** 받은 지 얼마 안 된 경기 상태인지 */
export function liveGameFresh(receivedAt: number | null, now: number) {
  return receivedAt != null && now - receivedAt <= LIVE_STALE_MS;
}

/**
 * 경기 중 화면을 띄울지 — 자동이나 「경기 HUD」 장면일 때 살아 있는 경기 상태가 있으면.
 * 휴식·대진표처럼 직접 고른 장면은 덮지 않는다.
 */
export function shouldShowLiveHud(controlScene: string, fresh: boolean) {
  return fresh && (controlScene === "auto" || controlScene === "match");
}

const LANE_ORDER = ["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY"];

/**
 * 라인 순서로 — 다섯 명 모두 라인이 있고 겹치지 않을 때만(사설방은 라인이 비어 있을 수 있다).
 * 아니면 받은 순서(로비 순서) 그대로.
 */
export function laneSorted<T extends { position: string | null }>(
  players: T[],
): T[] {
  const index = players.map((p) =>
    LANE_ORDER.indexOf((p.position ?? "").toUpperCase()),
  );
  const complete =
    index.every((i) => i >= 0) && new Set(index).size === index.length;
  if (!complete) return players;
  return players
    .map((p, i) => ({ p, i: index[i] }))
    .sort((a, b) => a.i - b.i)
    .map(({ p }) => p);
}

/** 아이템 가치 합(골드 추정치) — 상대 아이템은 Tab 점수판에 보이는 정보 */
export function itemGold(items: number[], prices: Record<number, number>) {
  return items.reduce((sum, id) => sum + (id ? (prices[id] ?? 0) : 0), 0);
}

/** 38,412 → "38.4K", 1,234 → "1.2K", 800 → "800" */
export function formatGold(gold: number) {
  const abs = Math.abs(gold);
  return abs >= 1000 ? `${(abs / 1000).toFixed(1)}K` : `${Math.round(abs)}`;
}

/** 초 → "21:37" */
export function formatGameClock(seconds: number) {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** 드래곤 종류 → 아이콘 파일 */
export const DRAGON_ICON: Record<string, string> = {
  Fire: "dragon_infernal",
  Water: "dragon_ocean",
  Earth: "dragon_mountain",
  Air: "dragon_cloud",
  Hextech: "dragon_hextech",
  Chemtech: "dragon_chemtech",
  Elder: "dragon_elder",
};
