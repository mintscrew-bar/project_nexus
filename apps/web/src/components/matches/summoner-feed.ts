"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { statsApi } from "@/lib/api-client";

/**
 * 소환사 전적 피드(GET /stats/feed/:puuid) — 서버가 저장해 둔 판을 바로 주고, 새 판은 뒤에서 받는다.
 *
 * 예전 주소는 Riot 에서 판을 다 받을 때까지 응답이 오지 않아(10판 14.8초) 그동안 화면이 비었다.
 * 지금은 응답이 바로 오고, `sync.active` 인 동안 2초마다 다시 읽어 새 판을 한 줄씩 채운다.
 */

/** 서버가 가볍게 만든 Riot 경기 — 자리(metadata·info.participants·info.teams)는 Riot 원본과 같다 */
export type FeedMatch = any;

export interface SummonerFeed {
  matches: FeedMatch[];
  hasMore: boolean;
  sync: {
    /** 뒤에서 새 판을 받는 중 */
    active: boolean;
    /** 아직 못 받은 판 수 */
    pending: number;
    /** 마지막으로 Riot 과 맞춘 시각(ISO) */
    syncedAt: string | null;
    /** 마지막 시도에서 Riot 목록을 못 받았다 */
    failed: boolean;
  };
}

/** 받는 중일 때 다시 읽는 간격 */
const POLL_MS = 2000;
const STALE_MS = 3 * 60 * 1000;

const feedKey = (puuid?: string) => ["summonerFeed", puuid] as const;

export function useSummonerFeed({
  puuid,
  queueIds,
  count,
  enabled = true,
}: {
  puuid?: string;
  /** 비우면 전체 큐. 일반은 [400, 430] */
  queueIds?: number[];
  count: number;
  enabled?: boolean;
}) {
  const queueKey = (queueIds ?? []).join(",");
  return useQuery<SummonerFeed>({
    queryKey: [...feedKey(puuid), queueKey, count],
    queryFn: () => statsApi.getSummonerFeed(puuid!, { queueIds, count }),
    enabled: enabled && !!puuid,
    staleTime: STALE_MS,
    refetchInterval: (query) =>
      query.state.data?.sync.active ? POLL_MS : false,
    // 「더 보기」로 개수만 늘 때는 지금 목록을 그대로 두고 채운다(큐를 바꾸면 비운다)
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[2] === queueKey ? previous : undefined,
    retry: 1,
  });
}

/**
 * 「새로고침」 — 3분이 안 지났어도 서버가 Riot 목록을 다시 받게 한 뒤, 열려 있는 피드를 전부 다시 읽는다.
 * 실패해도 던지지 않는다(저장분은 그대로 보인다).
 */
export function useRefreshSummonerFeed(puuid?: string) {
  const queryClient = useQueryClient();
  return useCallback(async () => {
    if (!puuid) return;
    // 지금 화면에 떠 있는 큐 조합마다 다시 받게 한다
    const queueKeys = new Set(
      queryClient
        .getQueryCache()
        .findAll({ queryKey: feedKey(puuid), type: "active" })
        .map((query) => String(query.queryKey[2] ?? "")),
    );
    if (queueKeys.size === 0) queueKeys.add("");
    await Promise.all(
      [...queueKeys].map((key) =>
        statsApi
          .getSummonerFeed(puuid, {
            queueIds: key ? key.split(",").map(Number) : undefined,
            count: 1,
            refresh: true,
          })
          .catch(() => undefined),
      ),
    );
    await queryClient.invalidateQueries({ queryKey: feedKey(puuid) });
  }, [puuid, queryClient]);
}
