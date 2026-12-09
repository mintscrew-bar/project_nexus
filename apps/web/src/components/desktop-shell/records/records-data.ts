"use client";

import { skipToken, useQuery } from "@tanstack/react-query";
import { matchApi, statsApi, userApi } from "@/lib/api-client";
import type { NexusMatchHistoryEntry } from "@/components/matches/match-utils";
import type { ChampionStat } from "@/components/matches/ChampionStatsCard";

/** 앱 전적 탭 데이터 — 프로필 전적 화면과 같은 출처(같은 키라 함께 쓴다) */
export const RECENT_RECORDS = 30;

/** 내전 지표(승률·KDA·피해량·CS·시야·칭찬) — 호버 프로필 응답 */
export function useRecordsProfile(userId?: string) {
  return useQuery({
    queryKey: ["hoverProfile", userId, "LOL"],
    queryFn: userId ? () => userApi.getHoverProfile(userId, "LOL") : skipToken,
    staleTime: 10 * 60 * 1000,
  });
}

/** 최근 내전 30판 — 결과만 있는 판(전적 미수집)도 함께 */
export function useRecordsHistory(userId?: string) {
  return useQuery<NexusMatchHistoryEntry[]>({
    queryKey: ["desktop", "records-history", userId],
    queryFn: userId
      ? () => matchApi.getUserMatchHistory(userId, RECENT_RECORDS, 0, true)
      : skipToken,
    staleTime: 60_000,
  });
}

export function useRecordsChampions(userId?: string) {
  return useQuery<ChampionStat[]>({
    queryKey: ["championStats", userId],
    queryFn: userId ? () => statsApi.getUserChampionStats(userId) : skipToken,
    staleTime: 5 * 60 * 1000,
  });
}

/** 판 결과 — 결과 입력 기준이 우선, 없으면 Riot 전적의 승패 */
export function entryResult(e: NexusMatchHistoryEntry): "WIN" | "LOSS" | null {
  if (e.result) return e.result;
  if (e.participant) return e.participant.win ? "WIN" : "LOSS";
  return null;
}

const LANE_ORDER = ["TOP", "JUNGLE", "MID", "ADC", "SUPPORT"] as const;
export const LANE_KO: Record<string, string> = {
  TOP: "탑",
  JUNGLE: "정글",
  MID: "미드",
  ADC: "원딜",
  SUPPORT: "서폿",
};

/** 라인 이름 맞추기 — Riot 표기(MIDDLE·BOTTOM·UTILITY)도 같은 칸으로 */
function normalizeLane(raw?: string | null): string | null {
  const v = (raw ?? "").toUpperCase();
  if (v === "MIDDLE") return "MID";
  if (v === "BOTTOM") return "ADC";
  if (v === "UTILITY") return "SUPPORT";
  return (LANE_ORDER as readonly string[]).includes(v) ? v : null;
}

/** 최근 판들의 라인별 판수·승률 — 판수 많은 순 */
export function laneStats(entries: NexusMatchHistoryEntry[]) {
  const map = new Map<string, { games: number; wins: number }>();
  for (const e of entries) {
    const lane = normalizeLane(e.assignedRole ?? e.participant?.position);
    const result = entryResult(e);
    if (!lane || !result) continue;
    const cur = map.get(lane) ?? { games: 0, wins: 0 };
    cur.games += 1;
    if (result === "WIN") cur.wins += 1;
    map.set(lane, cur);
  }
  return [...map.entries()]
    .map(([lane, v]) => ({ lane, ...v, winRate: (v.wins / v.games) * 100 }))
    .sort((a, b) => b.games - a.games);
}
