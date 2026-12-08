"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { GAMES } from "@nexus/types";
import { streamerApi, type StreamerListItem } from "@/lib/api-client";
import { getDesktopBridge } from "@/lib/desktop";

const PLATFORM: Record<string, { label: string; className: string }> = {
  CHZZK: { label: "치지직", className: "bg-[#00ffa3] text-black" },
  SOOP: { label: "숲", className: "bg-[#5b8cff] text-white" },
};

/** 방송 중인 스트리머 — 시참 내전 방이 있으면 참가, 없으면 방송 보기(기본 브라우저) */
export function LiveStreamers({ count = 3 }: { count?: number }) {
  const router = useRouter();
  const { data } = useQuery({
    queryKey: ["desktop", "live-streamers"],
    queryFn: () => streamerApi.list("LOL"),
    refetchInterval: 60_000,
  });
  const lives = (data ?? [])
    .filter((s) => s.live?.isLive)
    .sort((a, b) => (b.live?.viewerCount ?? 0) - (a.live?.viewerCount ?? 0))
    .slice(0, count);

  const watch = (s: StreamerListItem) => {
    const bridge = getDesktopBridge();
    if (bridge) void bridge.openExternal(s.channelUrl);
    else window.open(s.channelUrl, "_blank", "noopener,noreferrer");
  };

  return (
    <section className="rounded-lg bg-bg-tertiary px-4 py-3.5" data-home-live>
      <div className="mb-1.5 flex items-center justify-between">
        <h2 className="text-[13px] font-extrabold text-text-secondary">
          방송 중
        </h2>
        <Link
          href="/streamers"
          className="whitespace-nowrap text-xs font-bold text-accent-primary"
        >
          전체 보기 →
        </Link>
      </div>
      {lives.length === 0 && (
        <p className="py-3 text-[13px] text-text-muted">
          지금 방송 중인 스트리머가 없어요
        </p>
      )}
      {lives.map((s) => {
        const platform = PLATFORM[s.platform] ?? {
          label: s.platform,
          className: "bg-bg-elevated",
        };
        const thumb = s.live?.thumbnailUrl ?? s.channelImageUrl;
        // 시참 내전 방이 있으면 참가, 없으면 방송 보기(기본 브라우저)
        const act = () =>
          s.activeRoom
            ? router.push(
                `/${GAMES[s.activeRoom.gameTitle ?? "LOL"].slug}/tournaments/${s.activeRoom.id}/lobby`,
              )
            : watch(s);
        return (
          <button
            key={s.userId}
            type="button"
            onClick={act}
            className="-mx-2 grid w-[calc(100%+1rem)] grid-cols-[96px_minmax(0,1fr)] items-center gap-2.5 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-bg-elevated"
          >
            <span
              className="relative h-[54px] w-24 overflow-hidden rounded bg-bg-secondary bg-cover bg-center"
              style={thumb ? { backgroundImage: `url(${thumb})` } : undefined}
            >
              <span className="absolute left-1 top-1 rounded-sm bg-accent-danger px-1 text-[9px] font-black text-white">
                LIVE
              </span>
            </span>
            <span className="min-w-0">
              <span className="block truncate text-[12px] font-extrabold text-text-primary">
                {s.username}
              </span>
              <span className="block truncate text-[11px] text-text-muted">
                {s.live?.title ?? s.channelName}
              </span>
              <span className="block whitespace-nowrap text-[11px] text-text-muted">
                <span
                  className={`mr-1 rounded-sm px-1 text-[9px] font-black ${platform.className}`}
                >
                  {platform.label}
                </span>
                {s.live?.viewerCount != null &&
                  `${s.live.viewerCount.toLocaleString()}명 시청`}
                {s.activeRoom && (
                  <span className="ml-1 font-bold text-accent-primary">
                    · 시참 내전 참가
                  </span>
                )}
              </span>
            </span>
          </button>
        );
      })}
    </section>
  );
}
