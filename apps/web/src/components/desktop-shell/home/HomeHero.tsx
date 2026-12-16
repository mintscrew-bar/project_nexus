"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Lock } from "lucide-react";
import { cn } from "@/lib/utils";
import { getRoomEntry, roomModeLabel } from "@/components/domain/room-entry";
import {
  findCosmetic,
  useCosmeticCatalog,
} from "@/components/cosmetics/catalog";
import { LiveBanner } from "@/components/cosmetics/live-banner";
import { useUserLoadout } from "@/components/cosmetics/useCosmeticLoadouts";
import { useFriendIds } from "@/components/desktop-shell/DesktopRoomCard";
import { roomStatusLabel } from "./room-progress";
import { lobbyHref, type HomeRoom } from "./home-data";
import { enterLabel, MODE_GLOW, PLATFORM_LABEL } from "./room-look";

/** 자리 칸은 한 줄에 스무 개 — 40인 방이 두 줄 */
const SEATS_PER_ROW = 20;

/**
 * 앱 홈 큰 내전 칸(시안 A 스크롤, 2026-12-16) — 지금 들어갈 만한 방 하나를 화면 폭 전체로.
 * 내가 참가 중인 방이 있으면 그 방, 없으면 사람이 가장 많은 모집 방. 점을 눌러 다음 방으로 넘긴다
 * (저절로 넘어가지 않는다 — 아래 「다른 내전」 줄이 같이 바뀌어 어지럽다).
 * 바탕은 방장이 단 프로필 배경. 없으면 팀 구성 방식 색 빛.
 * 글자와 버튼은 왼쪽에 모은다 — 친구창(오른쪽 288px)이 열려도 가려지지 않는다.
 */
export function HomeHero({
  room,
  count,
  index,
  onIndex,
  currentUserId,
}: {
  room: HomeRoom | null;
  /** 넘겨 볼 수 있는 방 수 */
  count: number;
  index: number;
  onIndex: (i: number) => void;
  currentUserId?: string;
}) {
  const router = useRouter();
  // 관리자가 추가한 배경 상품의 그림 정의가 들어오면 다시 그린다
  useCosmeticCatalog();
  const friendIds = useFriendIds();
  // 「참가 중인 방」 요약에는 방장 id 가 없다 — 그때는 배경 없이 방식 색
  const hostId: string | undefined = room?.hostId ?? room?.host?.id;
  const hostLoadout = useUserLoadout(hostId);
  const banner = findCosmetic(hostLoadout.PROFILE_BANNER)?.liveBanner;

  if (!room) {
    return (
      <section
        data-home-hero
        className="relative flex h-[346px] flex-col justify-center overflow-hidden rounded-xl bg-bg-tertiary px-[38px]"
      >
        <h1 className="text-[40px] font-black leading-[1.08] tracking-[-0.055em] text-text-primary">
          지금 열린 내전이 없어요
        </h1>
        <p className="mt-2.5 text-[15px] text-text-secondary">
          방을 열고 친구를 불러 보세요. 10명부터 40명까지 열 수 있어요.
        </p>
        <div className="mt-6">
          <Link
            href="/lol/tournaments"
            className="inline-flex h-11 items-center rounded-lg bg-text-primary px-[26px] text-[15px] font-black text-bg-primary"
          >
            방 만들기
          </Link>
        </div>
      </section>
    );
  }

  const { currentPlayers, enterAs, canEnter } = getRoomEntry(
    room,
    currentUserId,
  );
  const mine = enterAs === "return";
  const live = room.hostLive as { platform?: string } | null | undefined;
  const hostName: string = room.hostName ?? room.host?.username ?? "";
  const friendsInRoom = (
    (room.participants ?? []) as { userId?: string; role?: string }[]
  ).filter(
    (p) =>
      p.role !== "SPECTATOR" &&
      p.userId &&
      p.userId !== currentUserId &&
      friendIds.has(p.userId),
  ).length;
  const label = enterLabel(enterAs);
  const seatCols = Math.min(SEATS_PER_ROW, room.maxParticipants);

  return (
    <section
      data-home-hero
      className="relative h-[346px] overflow-hidden rounded-xl bg-[#0b0b10] text-white"
    >
      {banner ? (
        <LiveBanner code={banner} className="absolute inset-0" />
      ) : (
        <div
          aria-hidden
          className="absolute inset-0"
          style={{
            background: `radial-gradient(ellipse 60% 90% at 82% 18%, ${MODE_GLOW[room.teamMode] ?? MODE_GLOW.MANUAL_TEAM}, transparent 70%)`,
          }}
        />
      )}
      {/* 왼쪽 글자가 그림 위에서도 읽히게 — 왼쪽과 아래를 어둡게 */}
      <div
        aria-hidden
        className="absolute inset-0"
        style={{
          background:
            "linear-gradient(90deg, rgba(8,8,12,.96) 0, rgba(8,8,12,.8) 34%, rgba(8,8,12,.1) 70%), linear-gradient(0deg, rgba(8,8,12,.75), transparent 42%)",
        }}
      />

      <div className="absolute inset-0 flex max-w-[760px] flex-col px-[38px] py-[30px]">
        <div className="flex flex-wrap items-center gap-1.5">
          <Chip>
            {mine
              ? `참가 중, ${roomStatusLabel(room.status)}`
              : room.status === "WAITING"
                ? "모집 중"
                : roomStatusLabel(room.status)}
          </Chip>
          <Chip>{roomModeLabel(room.teamMode)}</Chip>
          {live && (
            <Chip className="bg-accent-danger">
              {PLATFORM_LABEL[live.platform ?? ""] ?? ""} 방송 중
            </Chip>
          )}
          {room.isPrivate && (
            <Chip>
              <Lock className="h-3 w-3" aria-hidden />
              비공개
            </Chip>
          )}
        </div>
        <h1 className="mt-4 line-clamp-2 break-keep text-[46px] font-black leading-[1.06] tracking-[-0.055em]">
          {room.name}
        </h1>
        <p className="mt-2.5 truncate text-[15px] text-white/75">
          {hostName && `방장 ${hostName}`}
          {room.discordGuildId && ", 디스코드 음성 연동"}
          {friendsInRoom > 0 && `, 친구 ${friendsInRoom}명 참가 중`}
        </p>

        <div className="mt-auto flex items-end gap-4">
          <div
            aria-hidden
            className="grid gap-1"
            style={{ gridTemplateColumns: `repeat(${seatCols}, 12px)` }}
          >
            {Array.from({ length: room.maxParticipants }, (_, i) => (
              <i
                key={i}
                className={cn(
                  "h-3 w-3 rounded-[3px]",
                  i < currentPlayers ? "bg-accent-gold" : "bg-white/20",
                )}
              />
            ))}
          </div>
          <b className="text-[30px] font-black leading-none tracking-[-0.03em] tabular-nums">
            {currentPlayers}
            <span className="ml-1 text-sm font-bold text-white/75">
              / {room.maxParticipants}명
            </span>
          </b>
        </div>

        <div className="mt-5 flex items-center gap-[18px]">
          {canEnter && label ? (
            <button
              type="button"
              onClick={() => router.push(lobbyHref(room))}
              className="inline-flex h-11 items-center rounded-lg bg-white px-[26px] text-[15px] font-black text-[#111] transition-colors hover:bg-white/85"
            >
              {label}
            </button>
          ) : (
            <span className="inline-flex h-11 items-center rounded-lg bg-white/10 px-5 text-sm font-bold text-white/70">
              지금은 들어갈 수 없어요
            </span>
          )}
          {count > 1 && (
            <div className="flex items-center gap-1.5">
              {Array.from({ length: count }, (_, i) => (
                <button
                  key={i}
                  type="button"
                  aria-label={`${i + 1}번째 내전 보기`}
                  aria-current={i === index ? "true" : undefined}
                  onClick={() => onIndex(i)}
                  className="grid h-6 place-items-center px-0.5"
                >
                  <span
                    className={cn(
                      "h-1.5 rounded-full transition-all",
                      i === index ? "w-[18px] bg-white" : "w-1.5 bg-white/40",
                    )}
                  />
                </button>
              ))}
              <button
                type="button"
                onClick={() => onIndex((index + 1) % count)}
                className="ml-1 text-xs font-bold text-white/75 hover:text-white"
              >
                다음 내전
              </button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function Chip({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-md bg-white/15 px-2.5 text-xs font-extrabold text-white",
        className,
      )}
    >
      {children}
    </span>
  );
}
