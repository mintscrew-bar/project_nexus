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

/**
 * 앱 홈 「방송 중」(시안 M2 오른쪽 가운데) — 큰 썸네일 타일.
 * 시참 내전 방이 있으면 누르면 그 방으로, 없으면 방송 보기(기본 브라우저).
 */
export function LiveStreamers({ count = 2 }: { count?: number }) {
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

  const open = (s: StreamerListItem) => {
    if (s.activeRoom) {
      router.push(
        `/${GAMES[s.activeRoom.gameTitle ?? "LOL"].slug}/tournaments/${s.activeRoom.id}/lobby`,
      );
      return;
    }
    const bridge = getDesktopBridge();
    if (bridge) void bridge.openExternal(s.channelUrl);
    else window.open(s.channelUrl, "_blank", "noopener,noreferrer");
  };

  return (
    <section
      data-home-live
      className="flex h-[236px] shrink-0 flex-col rounded-lg bg-bg-tertiary px-4 py-3.5"
    >
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-[13px] font-extrabold text-text-secondary">
          방송 중
        </h2>
        <Link
          href="/streaming?tab=streamers"
          className="text-xs font-bold text-accent-primary"
        >
          전체 →
        </Link>
      </div>
      {lives.length === 0 ? (
        <p className="py-2 text-[13px] text-text-muted">
          지금 방송 중인 스트리머가 없어요
        </p>
      ) : (
        <div
          className="grid min-h-0 flex-1 gap-3"
          style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}
        >
          {lives.map((s) => {
            const platform = PLATFORM[s.platform] ?? {
              label: s.platform,
              className: "bg-bg-elevated",
            };
            const thumb = s.live?.thumbnailUrl ?? s.channelImageUrl;
            return (
              <button
                key={s.userId}
                type="button"
                onClick={() => open(s)}
                className="group relative overflow-hidden rounded-md bg-bg-secondary bg-cover bg-center text-left"
                style={thumb ? { backgroundImage: `url(${thumb})` } : undefined}
              >
                <span className="absolute inset-0 bg-gradient-to-b from-transparent via-transparent to-black/85" />
                <span className="absolute left-2 top-2 rounded-sm bg-accent-danger px-1.5 text-[10px] font-black text-white">
                  LIVE
                </span>
                <span className="absolute bottom-2.5 left-3 right-3">
                  <b className="block truncate text-[13px] font-extrabold text-white">
                    {s.username}
                  </b>
                  <span className="mt-0.5 flex items-center gap-1.5 truncate text-[11px] text-white/75">
                    <span
                      className={`rounded-sm px-1 text-[9px] font-black ${platform.className}`}
                    >
                      {platform.label}
                    </span>
                    {s.live?.viewerCount != null &&
                      `${s.live.viewerCount.toLocaleString()}명 · `}
                    {s.activeRoom ? (
                      <span className="font-bold text-[#a5b4fc]">
                        시참 내전 참가
                      </span>
                    ) : (
                      (s.live?.title ?? s.channelName)
                    )}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
