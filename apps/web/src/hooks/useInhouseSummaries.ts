"use client";

import { useQuery } from "@tanstack/react-query";
import { userApi, type InhouseSummary } from "@/lib/api-client";

/**
 * 여러 사람의 내전 전적 한 줄(판 수·승률·KDA)을 한 번에 읽는다.
 *
 * 대기실 참가자 카드와 스네이크 드래프트의 선수 카드가 쓴다. 카드마다 따로 부르면
 * 참가자 수만큼 요청이 나가므로 화면이 ID 를 모아 한 번만 부른다(꾸미기 장착 조회와 같은 방식).
 * 못 읽으면(비로그인 관전 등) 빈 객체 — 카드는 전적 칸을 「-」로 그린다.
 */
export function useInhouseSummaries(userIds: (string | null | undefined)[]) {
  const ids = [...new Set(userIds.filter((id): id is string => !!id))].sort();
  const { data } = useQuery({
    queryKey: ["inhouseSummaries", ids.join(",")],
    queryFn: () => userApi.getInhouseSummaries(ids),
    enabled: ids.length > 0,
    // 전적은 경기가 끝나야 바뀐다 — 대기실·드래프트에 머무는 동안은 다시 읽을 일이 거의 없다
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
  return (data ?? {}) as Record<string, InhouseSummary>;
}
