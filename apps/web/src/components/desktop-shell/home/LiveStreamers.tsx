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
export function LiveStreamers() {
  const router = useRouter();
  const { data } = useQuery({
    queryKey: ["desktop", "live-streamers"],
    queryFn: () => streamerApi.list("LOL"),
    refetchInterval: 60_000,
  });
  const lives = (data ?? [])
    .filter((s) => s.live?.isLive)
    .sort((a, b) => (b.live?.viewerCount ?? 0) - (a.live?.viewerCount ?? 0))
    .slice(0, 3);
  if (lives.length === 0) return null;

  const watch = (s: StreamerListItem) => {
    const bridge = getDesktopBridge();
    if (bridge) void bridge.openExternal(s.channelUrl);
    else window.open(s.channelUrl, "_blank", "noopener,noreferrer");
  };

  return (
    <section className="rounded-2xl bg-bg-tertiary p-[18px]">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-[13px] font-extrabold text-text-secondary">
          방송 중인 스트리머
        </h2>
        <Link
          href="/streamers"
          className="text-xs font-bold text-accent-primary"
        >
          전체 보기 →
        </Link>
      </div>
      <div className="grid grid-cols-3 gap-2.5">
        {lives.map((s) => {
          const platform = PLATFORM[s.platform] ?? {
            label: s.platform,
            className: "bg-bg-elevated",
          };
          const thumb = s.live?.thumbnailUrl ?? s.channelImageUrl;
          return (
            <div
              key={s.userId}
              className="overflow-hidden rounded-xl bg-bg-elevated"
            >
              <div
                className="relative h-[92px] bg-bg-secondary bg-cover bg-center"
                style={thumb ? { backgroundImage: `url(${thumb})` } : undefined}
              >
                <span className="absolute left-2 top-2 rounded bg-accent-danger px-1.5 py-0.5 text-[10px] font-black text-white">
                  LIVE
                </span>
                <span
                  className={`absolute right-2 top-2 rounded px-1.5 py-0.5 text-[10px] font-black ${platform.className}`}
                >
                  {platform.label}
                </span>
                {s.live?.viewerCount != null && (
                  <span className="absolute bottom-2 right-2 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-extrabold text-white">
                    {s.live.viewerCount.toLocaleString()}명 시청
                  </span>
                )}
              </div>
              <div className="px-2.5 pb-2.5 pt-2">
                <p className="truncate text-[13px] font-black text-text-primary">
                  {s.username}
                </p>
                <p className="truncate text-xs text-text-secondary">
                  {s.live?.title ?? s.channelName}
                </p>
                {s.activeRoom ? (
                  <button
                    type="button"
                    onClick={() =>
                      router.push(
                        `/${GAMES[s.activeRoom!.gameTitle ?? "LOL"].slug}/tournaments/${s.activeRoom!.id}/lobby`,
                      )
                    }
                    className="mt-2 h-7 w-full rounded-lg bg-accent-primary text-xs font-extrabold text-white"
                  >
                    시참 내전 참가
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => watch(s)}
                    className="mt-2 h-7 w-full rounded-lg bg-bg-secondary text-xs font-extrabold text-text-primary"
                  >
                    방송 보기
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
