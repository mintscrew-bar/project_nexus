"use client";

import { skipToken, useQuery } from "@tanstack/react-query";
import { getGame } from "@nexus/types";
import { desktopApi, matchApi, rankingApi, roomApi } from "@/lib/api-client";
import { getRoomEntry } from "@/components/domain/room-entry";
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

/* ───────── 방 (큰 내전 칸 · 다른 내전) ───────── */

/** 방 목록 한 줄 — 서버 방 목록 항목 또는 「참가 중인 방」 요약(joined) */
export type HomeRoom = any;

export const lobbyHref = (room: { id: string; gameTitle?: string | null }) =>
  `/${getGame(room.gameTitle).slug}/tournaments/${room.id}/lobby`;

const ENTER_RANK = { return: 3, join: 2, watch: 1, none: 0 } as const;

/**
 * 홈에 보여 줄 방 — 내가 참가 중인 방이 맨 앞, 그 뒤로 모집 중인 방을 사람 많은 순으로.
 * 큰 칸(HomeHero)과 「다른 내전」(OtherRooms)이 같은 목록을 나눠 쓴다.
 */
export function useHomeRooms(): { rooms: HomeRoom[]; loaded: boolean } {
  const loggedIn = useAuthStore((s) => s.isAuthenticated);
  const userId = useAuthStore((s) => s.user?.id);
  const { data: home } = useQuery({
    queryKey: ["desktop", "home"],
    queryFn: desktopApi.home,
    enabled: loggedIn,
    refetchInterval: 30_000,
  });
  // limit 은 서버가 10~50 만 받는다(RoomQueryDto) — 6 을 보내면 400 이라 방이 늘 비어 보였다
  const { data, isSuccess } = useQuery({
    queryKey: ["desktop", "recruiting-rooms"],
    queryFn: () =>
      roomApi.getRooms({ gameTitle: "LOL", status: "WAITING", limit: 10 }),
    refetchInterval: 30_000,
  });
  const active = home?.activeRoom ?? null;
  const open = ((data?.items ?? []) as HomeRoom[])
    .filter((r) => r.id !== active?.id)
    .map((room) => ({ room, entry: getRoomEntry(room, userId) }))
    // 자리가 남은 방 → 꽉 차서 관전만 되는 방 → 못 들어가는 방 순, 그 안에서는 사람 많은 순
    // (같으면 서버 순서 그대로)
    .sort(
      (a, b) =>
        ENTER_RANK[b.entry.enterAs ?? "none"] -
          ENTER_RANK[a.entry.enterAs ?? "none"] ||
        b.entry.currentPlayers - a.entry.currentPlayers,
    )
    .map((v) => v.room);
  return {
    rooms: [...(active ? [{ ...active, joined: true }] : []), ...open],
    loaded: isSuccess,
  };
}
