"use client";

import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Radio, Sparkles } from "lucide-react";
import { streamerApi } from "@/lib/api-client";
import { LoadingSpinner } from "@/components/ui";
import {
  LiveStreamerCard,
  OfflineStreamerCard,
} from "@/components/domain/StreamerCard";
import type { StreamerListItem } from "@/lib/api-client";
import { useAuthStore } from "@/stores/auth-store";
import { useToast } from "@/components/ui/Toast";
import { useRouter } from "next/navigation";
import { StreamersTour } from "@/components/onboarding/PrimaryPageTours";
import { useNavigationGame } from "@/hooks/useCurrentGame";
import { GameSectionTabs } from "@/components/GameSectionTabs";
import { streamingPath } from "@/lib/streaming-path";
import { AdSlotCard } from "@/components/ads/AdSlot";

/**
 * 스트리머 목록 — 방송 화면(/streaming)의 「스트리머」 탭.
 * 예전 /streamers 는 이 탭으로 보낸다. 맨 위에 파트너 모집 칸(예전 사이트 위쪽 띠를 옮김).
 */
export function StreamersClient() {
  const game = useNavigationGame();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { isAuthenticated, user } = useAuthStore();
  const { addToast } = useToast();
  const { data, isLoading, isError } = useQuery({
    queryKey: ["streamers", game, user?.id ?? null],
    queryFn: () => streamerApi.list(game),
    // 라이브 상태는 서버가 1분마다 갱신하므로 화면도 비슷한 주기로 따라간다.
    refetchInterval: 60_000,
    staleTime: 30_000,
  });

  const followMutation = useMutation({
    mutationFn: async (streamer: StreamerListItem) => {
      if (streamer.isFollowing) {
        await streamerApi.unfollow(streamer.userId);
      } else {
        await streamerApi.follow(streamer.userId);
      }
      return streamer;
    },
    onSuccess: (streamer) => {
      // 두 게임 모두에 등록된 스트리머의 팔로우 상태가 다른 탭에도 반영되어야 한다.
      void queryClient.invalidateQueries({ queryKey: ["streamers"] });
      addToast(
        streamer.isFollowing
          ? "방송 시작 알림을 해제했습니다."
          : "방송을 시작하면 알림으로 알려드릴게요.",
        "success",
      );
    },
    onError: () => addToast("알림 설정을 변경하지 못했습니다.", "error"),
  });

  const toggleFollow = (streamer: StreamerListItem) => {
    if (!isAuthenticated) {
      router.push(
        `/auth/login?redirect=${encodeURIComponent(streamingPath("streamers", game))}`,
      );
      return;
    }
    followMutation.mutate(streamer);
  };

  const streamers = data ?? [];
  const liveStreamers = streamers.filter((streamer) => streamer.live?.isLive);
  const offlineStreamers = streamers.filter(
    (streamer) => !streamer.live?.isLive,
  );

  return (
    <div>
      <StreamersTour />
      <GameSectionTabs
        section="streamers"
        game={game}
        hrefFor={(g) => streamingPath("streamers", g)}
      />
      {/* 파트너 모집 — 예전엔 사이트 맨 위 띠였다(세로 61px 를 늘 먹어 2026-12-10 여기로) */}
      <Link
        data-tour="streamers-intro"
        href="/partners"
        className="group mb-8 flex items-center gap-4 rounded-xl bg-gradient-to-r from-accent-primary/15 via-accent-primary/5 to-transparent px-5 py-4 transition-colors hover:from-accent-primary/20"
      >
        <Sparkles className="h-5 w-5 shrink-0 text-accent-primary" />
        <div className="min-w-0">
          <p className="text-sm font-bold text-text-primary">
            스트리머·클랜 파트너 모집
          </p>
          <p className="mt-0.5 text-xs text-text-secondary">
            NEXUS와 함께 시참 내전을 열 스트리머와 클랜을 찾고 있어요. 방송
            중이면 아래 목록 맨 위에 올라옵니다.
          </p>
        </div>
        <span className="ml-auto inline-flex shrink-0 items-center gap-1 text-xs font-bold text-accent-primary">
          안내 보기
          <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
        </span>
      </Link>

      <div data-tour="streamers-list">
        {isLoading && (
          <div className="flex justify-center py-20">
            <LoadingSpinner />
          </div>
        )}

        {isError && (
          <p className="rounded-xl border border-bg-tertiary bg-bg-secondary p-6 text-center text-sm text-text-secondary">
            스트리머 목록을 불러오지 못했습니다. 잠시 후 다시 시도해주세요.
          </p>
        )}

        {!isLoading && !isError && streamers.length === 0 && <EmptyState />}

        {liveStreamers.length > 0 && (
          <section className="mb-10">
            <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold text-text-primary">
              <span className="flex h-2 w-2 animate-pulse rounded-full bg-red-500" />
              지금 방송 중
              <span className="text-text-muted">({liveStreamers.length})</span>
            </h2>

            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {liveStreamers.map((streamer) => (
                <LiveStreamerCard
                  key={streamer.userId}
                  streamer={streamer}
                  onToggleFollow={toggleFollow}
                  followPending={
                    followMutation.isPending &&
                    followMutation.variables?.userId === streamer.userId
                  }
                />
              ))}
            </div>
          </section>
        )}

        {offlineStreamers.length > 0 && (
          <section>
            <h2 className="mb-4 text-sm font-semibold text-text-primary">
              전체 스트리머
              <span className="ml-1.5 text-text-muted">
                ({offlineStreamers.length})
              </span>
            </h2>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {offlineStreamers.map((streamer) => (
                <OfflineStreamerCard
                  key={streamer.userId}
                  streamer={streamer}
                  onToggleFollow={toggleFollow}
                  followPending={
                    followMutation.isPending &&
                    followMutation.variables?.userId === streamer.userId
                  }
                />
              ))}
            </div>
          </section>
        )}

        {/* 광고 — 스트리머 목록을 다 본 뒤 */}
        <AdSlotCard slotKey="feed" minHeight={90} className="mt-10" />
      </div>
    </div>
  );
}

/** 등록된 스트리머가 아예 없을 때만 보이는 화면 */
function EmptyState() {
  return (
    <div className="rounded-2xl border border-dashed border-bg-tertiary bg-bg-secondary/60 px-6 py-16 text-center">
      <Radio className="mx-auto h-10 w-10 text-text-muted" />
      <p className="mt-4 font-semibold text-text-primary">
        아직 등록된 스트리머가 없어요
      </p>
      <p className="mx-auto mt-2 max-w-md text-sm text-text-secondary">
        방송하면서 내전을 진행하신다면 NEXUS와 함께해요. 방송 중일 때 이
        페이지와 내전 방 목록에 노출됩니다.
      </p>
      <Link
        href="/partners"
        className="mt-6 inline-flex items-center gap-2 rounded-xl bg-accent-primary px-5 py-2.5 text-sm font-semibold text-accent-on transition-opacity hover:opacity-90"
      >
        <Sparkles className="h-4 w-4" />
        스트리머로 함께하기
      </Link>
    </div>
  );
}
