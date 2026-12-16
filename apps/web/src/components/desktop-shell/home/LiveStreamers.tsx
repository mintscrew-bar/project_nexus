"use client";

import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { getGame } from "@nexus/types";
import { streamerApi, type StreamerListItem } from "@/lib/api-client";
import { getDesktopBridge } from "@/lib/desktop";
import { HomeSection } from "./HomeSection";

const PLATFORM: Record<string, { label: string; className: string }> = {
  CHZZK: { label: "치지직", className: "bg-[#00ffa3] text-black" },
  SOOP: { label: "숲", className: "bg-[#5b8cff] text-white" },
};

/** 받아 둘 방송 수(시청자 많은 순) — 홈에는 앞의 세 명만 나오고 제목 옆 숫자는 이 범위까지 센다 */
const MAX_LIVES = 6;
/** 홈 한 줄에 놓는 방송 수 */
const SHOWN_LIVES = 3;

/**
 * 지금 방송 중인 스트리머(시청자 많은 순) — 홈이 「방송 중」 블록을 띄울지도 이걸로 정한다.
 * 같은 쿼리 키라 블록과 홈이 함께 불러도 요청은 한 번이다.
 */
export function useLiveStreamers() {
  const { data, isSuccess } = useQuery({
    queryKey: ["desktop", "live-streamers"],
    queryFn: () => streamerApi.list("LOL"),
    refetchInterval: 60_000,
  });
  const lives = (data ?? [])
    .filter((s) => s.live?.isLive)
    .sort((a, b) => (b.live?.viewerCount ?? 0) - (a.live?.viewerCount ?? 0))
    .slice(0, MAX_LIVES);
  return { lives, loaded: isSuccess };
}

/**
 * 앱 홈 「방송 중」(시안 A 스크롤, 2026-12-16) — 구역 하나를 통째로 쓰고 세 명이 같은 크기로 나란히.
 * 예전엔 한 명씩 넘어가는 캐러셀이었다. 시참 내전 방이 있으면 누르면 그 방으로, 없으면 방송 보기(기본 브라우저).
 * 방송하는 사람이 없으면 홈이 이 구역을 숨긴다.
 */
export function LiveStreamers() {
  const router = useRouter();
  const { lives } = useLiveStreamers();

  const open = (st: StreamerListItem) => {
    if (st.activeRoom) {
      router.push(
        `/${getGame(st.activeRoom.gameTitle).slug}/tournaments/${st.activeRoom.id}/lobby`,
      );
      return;
    }
    const bridge = getDesktopBridge();
    if (bridge) void bridge.openExternal(st.channelUrl);
    else window.open(st.channelUrl, "_blank", "noopener,noreferrer");
  };

  if (lives.length === 0) return null;

  return (
    <HomeSection
      data-home-live=""
      title="방송 중"
      count={`${lives.length}명`}
      moreHref="/streaming?tab=streamers"
    >
      <div className="grid grid-cols-3 gap-3">
        {lives.slice(0, SHOWN_LIVES).map((s) => {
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
              className="group relative h-[210px] overflow-hidden rounded-lg bg-bg-tertiary bg-cover bg-center text-left"
              style={thumb ? { backgroundImage: `url(${thumb})` } : undefined}
            >
              <span className="absolute left-2.5 top-2.5 flex items-center gap-1">
                <span className="rounded bg-accent-danger px-2 py-0.5 text-[11px] font-black text-white">
                  LIVE
                </span>
                <span
                  className={`rounded px-2 py-0.5 text-[11px] font-black ${platform.className}`}
                >
                  {platform.label}
                </span>
              </span>
              <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 to-transparent px-3.5 pb-3 pt-9">
                <b className="block truncate text-[15px] font-extrabold text-white">
                  {s.username}
                </b>
                <span className="block truncate text-xs text-white/75">
                  {s.activeRoom ? (
                    <span className="font-bold text-[#a5b4fc]">
                      시참 내전 참가
                    </span>
                  ) : (
                    (s.live?.title ?? s.channelName)
                  )}
                  {s.live?.viewerCount != null &&
                    `, 시청 ${s.live.viewerCount.toLocaleString()}`}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </HomeSection>
  );
}
