"use client";

import { skipToken, useQuery } from "@tanstack/react-query";
import { matchApi, rankingApi } from "@/lib/api-client";
import { useAuthStore } from "@/stores/auth-store";
import type { NexusMatchHistoryEntry } from "@/components/matches/match-utils";

/** 앱 홈 블록들이 함께 쓰는 내 내전 데이터 — 같은 키라 한 번만 받는다 */
export interface InhouseRanking {
  totalGames: number;
  wins: number;
  losses: number;
  winRate: number;
  globalRank: number | null;
}

const RECENT_COUNT = 10;

export function useMyRanking() {
  const userId = useAuthStore((s) => s.user?.id);
  return useQuery<InhouseRanking>({
    queryKey: ["userRanking", userId],
    queryFn: userId ? () => rankingApi.getUserRanking(userId) : skipToken,
    staleTime: 60_000,
  });
}

/** 최근 내전 10판 — 결과만 있고 Riot 전적이 없는 판도(participant 없음) 함께 */
export function useMyRecentMatches() {
  const userId = useAuthStore((s) => s.user?.id);
  return useQuery<NexusMatchHistoryEntry[]>({
    queryKey: ["desktop", "recent-inhouse-matches", userId],
    queryFn: userId
      ? () => matchApi.getUserMatchHistory(userId, RECENT_COUNT, 0, true)
      : skipToken,
    staleTime: 60_000,
  });
}

/** 최근 판들의 평균 KDA·킬관여 없이 KDA 만 — 전적이 있는 판만 센다 */
export function averageKda(entries: NexusMatchHistoryEntry[]) {
  const played = entries.filter((e) => e.participant);
  if (played.length === 0) return null;
  const sum = played.reduce(
    (acc, e) => {
      acc.k += e.participant!.kills;
      acc.d += e.participant!.deaths;
      acc.a += e.participant!.assists;
      return acc;
    },
    { k: 0, d: 0, a: 0 },
  );
  return {
    ratio: (sum.k + sum.a) / Math.max(1, sum.d),
    games: played.length,
  };
}

/** 최근 5판 승패(최신이 왼쪽) — 결과를 모르는 판은 건너뛴다 */
export function lastResults(entries: NexusMatchHistoryEntry[], n = 5) {
  return entries
    .map(
      (e) =>
        e.result ??
        (e.participant ? (e.participant.win ? "WIN" : "LOSS") : null),
    )
    .filter((r): r is "WIN" | "LOSS" => r !== null)
    .slice(0, n);
}
