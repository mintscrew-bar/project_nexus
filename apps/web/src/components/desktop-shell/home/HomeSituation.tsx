"use client";

import Image from "next/image";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { GAMES } from "@nexus/types";
import { cn } from "@/lib/utils";
import { desktopApi, roomApi } from "@/lib/api-client";
import { useAuthStore } from "@/stores/auth-store";
import { UserName } from "@/components/cosmetics/UserName";
import { LiveBanner } from "@/components/cosmetics/live-banner";
import {
  findCosmetic,
  useCosmeticCatalog,
} from "@/components/cosmetics/catalog";
import { useUserLoadout } from "@/components/cosmetics/useCosmeticLoadouts";
import {
  ROOM_STEP_COUNT,
  roomStatusLabel,
  roomStepIndex,
} from "./room-progress";

const TEAM_MODE: Record<string, string> = {
  AUCTION: "경매",
  SNAKE_DRAFT: "스네이크",
  AUTO_BALANCE: "자동 밸런스",
  CAPTAIN_DRAFT: "팀장 드래프트",
  FREE_SELECT: "자유 팀 선택",
};

const lobbyHref = (room: { id: string; gameTitle?: string | null }) =>
  `/${GAMES[(room.gameTitle ?? "LOL") as "LOL" | "PUBG"].slug}/tournaments/${room.id}/lobby`;

/**
 * 앱 홈 맨 위 「지금 할 일」 칸(시안 H4) — 상황에 따라 바뀐다.
 * 1) 참가 중인 방이 있으면 그 방 진행 상황·방으로 가기
 * 2) 없으면 지금 자리가 남은 모집 중 내전 하나·들어가기
 * 3) 그것도 없으면 인사 + 방 만들기·내전 찾기
 * 바탕은 내 프로필 배경(꾸미기: 프로필 배경 장식 → 올린 배경 → 기본) — 넓은 배너 전용 자리.
 */
export function HomeSituation() {
  const user = useAuthStore((s) => s.user);
  const loggedIn = useAuthStore((s) => s.isAuthenticated);
  useCosmeticCatalog();
  const loadout = useUserLoadout(user?.id);
  const bannerFx = findCosmetic(loadout.PROFILE_BANNER)?.liveBanner;
  const uploaded = (user as { profileBanner?: string | null } | null)
    ?.profileBanner;

  // 로그아웃이면 묻지 않는다(30초마다 401 이 나지 않게)
  const { data: home } = useQuery({
    queryKey: ["desktop", "home"],
    queryFn: desktopApi.home,
    enabled: loggedIn,
    refetchInterval: 30_000,
  });
  const { data: recruiting } = useQuery({
    queryKey: ["desktop", "recruiting-rooms"],
    queryFn: () =>
      roomApi.getRooms({ gameTitle: "LOL", status: "WAITING", limit: 6 }),
    refetchInterval: 30_000,
  });
  const active = home?.activeRoom ?? null;
  const open = ((recruiting?.items ?? []) as any[]).find(
    (room) =>
      (room.currentPlayers ?? room.participants?.length ?? 0) <
      room.maxParticipants,
  );

  return (
    <section
      data-home-situation
      className="relative h-[176px] shrink-0 overflow-hidden rounded-lg bg-bg-tertiary"
    >
      <div className="absolute inset-0 bg-gradient-to-br from-accent-primary/25 to-accent-primary/5" />
      {uploaded && (
        <Image
          src={uploaded}
          alt=""
          fill
          unoptimized
          className="pointer-events-none object-cover opacity-60"
        />
      )}
      {bannerFx && (
        <div className="absolute inset-0 opacity-70">
          <LiveBanner code={bannerFx} className="h-full w-full object-cover" />
        </div>
      )}
      <div className="absolute inset-0 bg-gradient-to-r from-bg-secondary via-bg-secondary/80 to-transparent" />

      <div className="relative flex h-full flex-col px-6 py-5">
        {active ? (
          <>
            <span className="text-xs font-bold text-text-secondary">
              참가 중인 방 · {roomStatusLabel(active.status)}
            </span>
            <p className="mt-1.5 truncate text-[22px] font-black text-text-primary">
              {active.name}
            </p>
            <p className="whitespace-nowrap text-[13px] text-text-muted">
              {TEAM_MODE[active.teamMode] ?? active.teamMode}
              {active.hostName ? ` · 방장 ${active.hostName}` : ""}
              {` · ${active.currentPlayers}/${active.maxParticipants}명`}
            </p>
            <div className="mt-3 flex max-w-[420px] gap-1.5">
              {Array.from({ length: ROOM_STEP_COUNT }, (_, i) => (
                <span
                  key={i}
                  className={cn(
                    "h-1.5 flex-1 rounded-sm",
                    i < roomStepIndex(active.status)
                      ? "bg-accent-primary"
                      : "bg-bg-elevated",
                  )}
                />
              ))}
            </div>
            <div className="mt-auto flex gap-2">
              <Link
                href={lobbyHref(active)}
                className="inline-flex h-9 items-center rounded-md bg-accent-primary px-4 text-[13px] font-extrabold text-white transition-colors hover:bg-accent-hover"
              >
                방으로 가기
              </Link>
            </div>
          </>
        ) : open ? (
          <>
            <span className="text-xs font-bold text-text-secondary">
              지금 들어갈 수 있는 내전
            </span>
            <p className="mt-1.5 truncate text-[22px] font-black text-text-primary">
              {open.name}
            </p>
            <p className="whitespace-nowrap text-[13px] text-text-muted">
              {TEAM_MODE[open.teamMode] ?? open.teamMode}
              {open.hostName ? ` · 방장 ${open.hostName}` : ""}
              {` · ${open.currentPlayers ?? open.participants?.length ?? 0}/${open.maxParticipants}명`}
            </p>
            <div className="mt-auto flex gap-2">
              <Link
                href={lobbyHref(open)}
                className="inline-flex h-9 items-center rounded-md bg-accent-primary px-4 text-[13px] font-extrabold text-white transition-colors hover:bg-accent-hover"
              >
                들어가기
              </Link>
              <Link
                href="/lol/tournaments"
                className="inline-flex h-9 items-center rounded-md bg-bg-elevated px-4 text-[13px] font-extrabold text-text-primary transition-colors hover:bg-bg-tertiary"
              >
                다른 방 찾기
              </Link>
            </div>
          </>
        ) : (
          <>
            <p className="text-[22px] font-black text-text-primary">
              안녕하세요,{" "}
              {user ? (
                <UserName userId={user.id}>{user.username}</UserName>
              ) : (
                "넥서스"
              )}
              님
            </p>
            <p className="mt-1 text-[13px] text-text-muted">
              지금 모집 중인 내전이 없어요. 직접 열어 친구를 불러 보세요.
            </p>
            <div className="mt-auto flex gap-2">
              <Link
                href="/lol/tournaments"
                className="inline-flex h-9 items-center rounded-md bg-accent-primary px-4 text-[13px] font-extrabold text-white transition-colors hover:bg-accent-hover"
              >
                방 만들기
              </Link>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
