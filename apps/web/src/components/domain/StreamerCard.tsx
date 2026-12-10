"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { Bell, BellOff, ExternalLink, Eye, Radio, Swords } from "lucide-react";
import { cn } from "@/lib/utils";
import type { StreamerChannelItem, StreamerListItem } from "@/lib/api-client";
import { StreamerPlatformBadge } from "@/components/domain/StreamerPlatformBadge";
import { roomPath } from "@/lib/room-links";

const PLATFORM_LABELS: Record<string, string> = {
  CHZZK: "치지직",
  SOOP: "SOOP",
  YOUTUBE: "유튜브",
};

/**
 * 썸네일 URL은 방송 내내 고정이라 그냥 쓰면 브라우저가 첫 프레임을 캐시해
 * 화면이 멈춘 것처럼 보인다. 폴링 시각을 붙여 갱신될 때마다 새로 받게 한다.
 */
function withCacheBuster(url: string, checkedAt: string): string {
  const stamp = new Date(checkedAt).getTime();
  if (Number.isNaN(stamp)) return url;
  return `${url}${url.includes("?") ? "&" : "?"}t=${stamp}`;
}

/** 마지막 방송 시각을 "3일 전 방송" 형태로 표현한다. */
function formatLastLive(lastLiveAt: string | null): string {
  if (!lastLiveAt) return "방송 기록 없음";

  const diff = Date.now() - new Date(lastLiveAt).getTime();
  const hours = Math.floor(diff / (1000 * 60 * 60));

  if (hours < 1) return "방금 전 방송";
  if (hours < 24) return `${hours}시간 전 방송`;

  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}일 전 방송`;
  return `${Math.floor(days / 30)}개월 전 방송`;
}

/**
 * 방송 중인 스트리머 타일(시안 D2, 2026-12-10) — 치지직·SOOP 생방송 목록의 정보 배치를 빌렸다:
 * 썸네일 위 LIVE·시청자 수, 아래 채널 사진·제목 두 줄·이름·플랫폼.
 * 넥서스만의 것: 썸네일 오른쪽 아래 「시참 모집 중」(열린 방으로), 알림 버튼.
 * 타일을 누르면 스트리머 페이지(방송 내전 기록·공지·일정), 방송은 오른쪽 위 「○○에서 보기」로 바깥에서.
 * (임베드로 여기서 시청하게 하면 플랫폼 시청자 수에 안 잡혀 홍보에 손해라 시청은 늘 바깥으로)
 */
interface StreamerCardProps {
  streamer: StreamerListItem;
  onToggleFollow?: (streamer: StreamerListItem) => void;
  followPending?: boolean;
}

export function LiveStreamerCard({
  streamer,
  onToggleFollow,
  followPending,
}: StreamerCardProps) {
  // 실패한 URL 자체를 기억한다. 폴링으로 URL이 바뀌면 자연히 다시 시도하게 된다.
  const [failedThumbnail, setFailedThumbnail] = useState<string | null>(null);
  const channels = getStreamerChannels(streamer);
  const liveChannels = channels.filter((channel) => channel.live?.isLive);
  const [selectedPlatform, setSelectedPlatform] = useState(streamer.platform);
  const selectedChannel =
    liveChannels.find((channel) => channel.platform === selectedPlatform) ??
    liveChannels[0] ??
    channels[0];
  const live = selectedChannel.live;
  const displayStreamer = { ...streamer, ...selectedChannel };
  const thumbnail =
    live?.thumbnailUrl && live.checkedAt
      ? withCacheBuster(live.thumbnailUrl, live.checkedAt)
      : live?.thumbnailUrl;
  const thumbnailFailed = !!thumbnail && failedThumbnail === thumbnail;
  const platformLabel =
    PLATFORM_LABELS[selectedChannel.platform] ?? selectedChannel.platform;

  const pageHref = `/streamers/${streamer.userId}`;
  return (
    <div className="group min-w-0">
      {/* 썸네일 — 링크들을 겹쳐 올리려고 자리만 relative(앵커 중첩 금지: 덮는 링크 + 형제 링크) */}
      <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-bg-tertiary">
        {thumbnail && !thumbnailFailed ? (
          <Image
            src={thumbnail}
            alt=""
            fill
            unoptimized
            sizes="(max-width: 768px) 100vw, 420px"
            className="object-cover transition-transform duration-500 group-hover:scale-[1.03]"
            onError={() => thumbnail && setFailedThumbnail(thumbnail)}
          />
        ) : (
          <div className="flex h-full items-center justify-center text-text-muted">
            <Radio className="h-8 w-8" />
          </div>
        )}
        <Link
          href={pageHref}
          aria-label={`${streamer.username} 스트리머 페이지`}
          className="absolute inset-0"
        />
        <span className="pointer-events-none absolute left-2.5 top-2.5 flex items-center gap-1.5">
          <span className="flex items-center gap-1 rounded bg-red-600 px-1.5 py-0.5 text-[11px] font-black text-white">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />
            LIVE
          </span>
          {typeof live?.viewerCount === "number" && (
            <span className="flex items-center gap-1 rounded bg-black/70 px-1.5 py-0.5 text-[11px] font-bold tabular-nums text-white">
              <Eye className="h-3 w-3" />
              {live.viewerCount.toLocaleString()}
            </span>
          )}
        </span>
        {/* 방송 보러 가기 — 고른 플랫폼 채널로 새 창(올렸을 때, 터치 화면은 늘) */}
        <a
          href={selectedChannel.channelUrl}
          target="_blank"
          rel="noopener noreferrer"
          title={`${platformLabel}에서 방송 보기`}
          className="absolute right-2.5 top-2.5 flex items-center gap-1 rounded bg-black/70 px-2 py-0.5 text-[11px] font-semibold text-white opacity-0 transition-opacity hover:bg-accent-primary group-hover:opacity-100 [@media(hover:none)]:opacity-100"
        >
          {platformLabel}에서 보기
          <ExternalLink className="h-3 w-3" />
        </a>
        {/* 시참 모집 중 — 방 대기실로(/tournaments/{id} 자체엔 페이지가 없어 lobby 로) */}
        {streamer.activeRoom && (
          <Link
            href={roomPath(streamer.activeRoom)}
            title={`${streamer.activeRoom.name} 참가하기`}
            className="absolute bottom-2.5 right-2.5 flex items-center gap-1 rounded-md bg-accent-gold px-2 py-1 text-[11px] font-black text-black shadow-lg hover:brightness-110"
          >
            <Swords className="h-3 w-3" />
            시참 모집 중
          </Link>
        )}
      </div>

      <div className="mt-2.5 flex gap-2.5">
        <Link href={pageHref} className="flex min-w-0 flex-1 gap-2.5">
          <div className="h-fit rounded-full ring-2 ring-red-500 ring-offset-2 ring-offset-bg-primary">
            <StreamerAvatar streamer={displayStreamer} size={34} />
          </div>
          <div className="min-w-0 flex-1">
            <p className="line-clamp-2 text-[13.5px] font-bold leading-snug text-text-primary">
              {live?.title || selectedChannel.channelName || streamer.username}
            </p>
            <p className="mt-1 truncate text-xs text-text-muted">
              {streamer.username} · {platformLabel}
              {live?.categoryName ? ` · ${live.categoryName}` : ""}
            </p>
          </div>
        </Link>
        {onToggleFollow && (
          <FollowButton
            streamer={streamer}
            pending={followPending}
            small
            onClick={() => onToggleFollow(streamer)}
          />
        )}
      </div>

      {liveChannels.length > 1 && (
        <div className="mt-2 flex flex-wrap gap-1.5 pl-11">
          {liveChannels.map((channel) => (
            <button
              key={channel.platform}
              type="button"
              onClick={() => setSelectedPlatform(channel.platform)}
              title={`${PLATFORM_LABELS[channel.platform] ?? channel.platform} 미리보기`}
              className={cn(
                "rounded-md transition-opacity hover:opacity-80",
                channel.platform === selectedChannel.platform
                  ? "ring-2 ring-accent-primary ring-offset-1 ring-offset-bg-primary"
                  : "opacity-60",
              )}
            >
              <StreamerPlatformBadge platform={channel.platform} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * 왼쪽 스트리머 목록 한 줄(시안 D2) — 방송 중이면 빨간 테두리·제목·시청자 수, 아니면 흐리게 「N시간 전 방송」.
 * 누르면 스트리머 페이지. 꺼진 스트리머만 알림 버튼(방송 중엔 시청자 수 자리).
 */
export function StreamerSideRow({
  streamer,
  onToggleFollow,
  followPending,
}: StreamerCardProps) {
  const channels = getStreamerChannels(streamer);
  const liveChannel = channels.find((c) => c.live?.isLive);
  const live = liveChannel?.live;
  return (
    <div className="group flex min-w-0 items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-bg-tertiary/60">
      <Link
        href={`/streamers/${streamer.userId}`}
        className="flex min-w-0 flex-1 items-center gap-2.5"
      >
        <div
          className={cn(
            "rounded-full",
            live
              ? "ring-2 ring-red-500 ring-offset-2 ring-offset-bg-secondary"
              : "opacity-60 grayscale-[60%]",
          )}
        >
          <StreamerAvatar streamer={streamer} size={30} />
        </div>
        <div className="min-w-0 flex-1">
          <p
            className={cn(
              "truncate text-[13px] font-bold",
              live ? "text-text-primary" : "text-text-secondary",
            )}
          >
            {streamer.username}
          </p>
          <p className="truncate text-[11.5px] text-text-muted">
            {live
              ? live.title || "방송 중"
              : formatLastLive(streamer.lastLiveAt)}
          </p>
        </div>
      </Link>
      {live ? (
        <span className="flex shrink-0 items-center gap-1 text-[11px] font-extrabold tabular-nums text-red-400">
          <span className="h-1.5 w-1.5 rounded-full bg-red-500" />
          {typeof live.viewerCount === "number"
            ? live.viewerCount.toLocaleString()
            : "LIVE"}
        </span>
      ) : (
        onToggleFollow && (
          <FollowButton
            streamer={streamer}
            pending={followPending}
            small
            onClick={() => onToggleFollow(streamer)}
          />
        )
      )}
    </div>
  );
}

/** 마지막 방송 시각 — 목록 밖(빈 화면 안내 등)에서도 쓴다 */
export { formatLastLive };

function getStreamerChannels(
  streamer: StreamerListItem,
): StreamerChannelItem[] {
  return streamer.channels?.length ? streamer.channels : [streamer];
}

function FollowButton({
  streamer,
  pending,
  small,
  onClick,
}: {
  streamer: StreamerListItem;
  pending?: boolean;
  /** 왼쪽 목록 줄 — 한 단계 작게 */
  small?: boolean;
  onClick: () => void;
}) {
  const Icon = streamer.isFollowing ? BellOff : Bell;
  return (
    <button
      type="button"
      disabled={pending}
      onClick={onClick}
      aria-label={streamer.isFollowing ? "방송 알림 끄기" : "방송 알림 받기"}
      title={streamer.isFollowing ? "방송 알림 끄기" : "방송 알림 받기"}
      className={cn(
        "flex flex-shrink-0 items-center justify-center rounded-lg border transition-colors disabled:opacity-50",
        small ? "h-7 w-7" : "h-8 w-8",
        streamer.isFollowing
          ? "border-accent-primary/40 bg-accent-primary/15 text-accent-primary"
          : "border-bg-elevated text-text-muted hover:border-accent-primary/40 hover:text-accent-primary",
      )}
    >
      <Icon className={small ? "h-3.5 w-3.5" : "h-4 w-4"} />
    </button>
  );
}

function StreamerAvatar({
  streamer,
  size,
}: {
  streamer: StreamerListItem;
  size: number;
}) {
  const [failed, setFailed] = useState(false);
  const src = streamer.channelImageUrl ?? streamer.avatar;

  return (
    <div
      className={cn(
        "relative flex-shrink-0 overflow-hidden rounded-full bg-bg-tertiary",
      )}
      style={{ width: size, height: size }}
    >
      {src && !failed ? (
        <Image
          src={src}
          alt=""
          fill
          unoptimized
          sizes={`${size}px`}
          className="object-cover"
          onError={() => setFailed(true)}
        />
      ) : (
        <span className="flex h-full items-center justify-center text-sm font-bold text-text-muted">
          {(streamer.channelName ?? streamer.username).charAt(0).toUpperCase()}
        </span>
      )}
    </div>
  );
}
