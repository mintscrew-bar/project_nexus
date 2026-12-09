"use client";

import { useEffect, useMemo } from "react";
import { Lock } from "lucide-react";
import { cn } from "@/lib/utils";
import { getRoomEntry, roomModeLabel } from "@/components/domain/room-entry";
import { useAuthStore } from "@/stores/auth-store";
import { useFriendStore } from "@/stores/friend-store";

interface DesktopRoomCardProps {
  room: any;
  currentUserId?: string;
  /** 사이트 방 카드와 같은 들어가기 동작 */
  onClick: () => void;
  /** 놓이는 자리에 맞춘 바탕 — 같은 색 블록 안(앱 홈)에선 한 단계 다르게 */
  className?: string;
}

const STATUS_TEXT: Record<string, string> = {
  WAITING: "대기 중",
  TEAM_SELECTION: "팀 구성 중",
  DRAFT: "드래프트 중",
  DRAFT_COMPLETED: "드래프트 완료",
  ROLE_SELECTION: "역할 선택 중",
  IN_PROGRESS: "경기 진행 중",
  COMPLETED: "끝남",
};

const PLATFORM: Record<string, string> = { CHZZK: "치지직", SOOP: "숲" };

/** 참가자 얼굴은 다섯까지, 나머지는 「+N」 */
const FACE_COUNT = 5;

/** 친구 id 모음 — 친구 목록이 아직 없으면 한 번 받아 온다(방 카드의 「친구 N명」) */
function useFriendIds(): Set<string> {
  const me = useAuthStore((s) => s.user?.id);
  const friends = useFriendStore((s) => s.friends);
  useEffect(() => {
    // 친구 목록은 가게에 한 번 받아 두면 다른 카드가 같이 쓴다
    if (me && friends.length === 0)
      void useFriendStore.getState().fetchFriends();
  }, [me, friends.length]);
  return useMemo(
    () =>
      new Set(
        friends
          .filter((f) => f.status === "ACCEPTED")
          .map((f) => (f.userId === me ? f.friendId : f.userId)),
      ),
    [friends, me],
  );
}

type CardParticipant = {
  userId?: string;
  role?: string;
  user?: { avatar?: string | null; username?: string };
};

/**
 * 데스크톱 앱 방 카드(시안 T1b — docs/features/desktop-app-mockups/room-cards.html).
 * 왼쪽 인원 칸: 맨 위 팀 구성 방식, 큰 인원 숫자, 칸 자체가 채운 비율만큼 아래서 차오른다.
 * 오른쪽: 방 이름(비공개 자물쇠) → 방장 → 참가자 얼굴·친구 수 → 상태와 들어가기 버튼.
 * 색은 회색·흰색 바탕 — 강조색은 버튼과 내 방, 빨강은 방송 중 점에만.
 * 버튼 없이 카드 전체를 눌러도 들어간다. 들어갈 수 없는 방(진행 중인 남의 방)은 눌리지 않는다(room-entry).
 */
export function DesktopRoomCard({
  room,
  currentUserId,
  onClick,
  className,
}: DesktopRoomCardProps) {
  const { currentPlayers, isFull, canEnter, enterAs, occupancy } = getRoomEntry(
    room,
    currentUserId,
  );
  const friendIds = useFriendIds();
  const mine = enterAs === "return";
  const live = room.hostLive as { platform?: string } | null | undefined;
  const participants: CardParticipant[] = (room.participants ?? []).filter(
    (p: CardParticipant) => p.role !== "SPECTATOR",
  );
  const faces = participants.slice(0, FACE_COUNT);
  const friendsInRoom = participants.filter(
    (p) => p.userId && p.userId !== currentUserId && friendIds.has(p.userId),
  ).length;
  const status = STATUS_TEXT[room.status] ?? room.status;
  const hostName: string = room.hostName ?? room.host?.username ?? "";
  const hostAvatar: string | null = room.host?.avatar ?? null;

  return (
    <div
      data-desktop-room-card
      data-enterable={canEnter ? "true" : "false"}
      role={canEnter ? "link" : undefined}
      tabIndex={canEnter ? 0 : undefined}
      onClick={canEnter ? onClick : undefined}
      onKeyDown={(e) => {
        if (canEnter && (e.key === "Enter" || e.key === " ")) onClick();
      }}
      className={cn(
        "group grid min-h-[168px] grid-cols-[112px_minmax(0,1fr)] overflow-hidden rounded-lg bg-bg-tertiary transition-colors",
        canEnter ? "cursor-pointer hover:bg-bg-elevated" : "opacity-70",
        className,
      )}
    >
      {/* 인원 칸 — 채운 비율만큼 아래서 차오른다(내 방은 옅은 강조색, 방송 방은 옅은 빨강) */}
      <div
        className={cn(
          "relative flex flex-col items-center justify-center gap-0.5 overflow-hidden px-2",
          mine
            ? "bg-accent-primary/10"
            : live
              ? "bg-accent-danger/[0.08]"
              : "bg-white/[0.03]",
        )}
      >
        <span
          aria-hidden
          className={cn(
            "absolute inset-x-0 bottom-0 transition-[height] duration-500",
            mine
              ? "bg-accent-primary/20"
              : live
                ? "bg-accent-danger/15"
                : "bg-white/[0.06]",
          )}
          style={{ height: `${occupancy}%` }}
        />
        <span className="relative mb-1.5 max-w-full truncate text-xs font-bold text-text-secondary">
          {roomModeLabel(room.teamMode)}
        </span>
        <b className="relative text-[32px] font-extrabold leading-none tabular-nums text-text-primary">
          {currentPlayers}
        </b>
        <span className="relative text-xs tabular-nums text-text-muted">
          / {room.maxParticipants}명
        </span>
      </div>

      <div className="flex min-w-0 flex-col gap-2 px-[18px] py-4">
        <p className="flex min-w-0 items-center gap-1.5 text-[17px] font-extrabold text-text-primary">
          {room.isPrivate && (
            <Lock
              className="h-3.5 w-3.5 shrink-0 text-text-muted"
              aria-label="비공개"
            />
          )}
          <span className="truncate">{room.name}</span>
        </p>
        <p className="flex min-w-0 items-center gap-1.5 text-[12.5px] text-text-muted">
          {hostAvatar && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={hostAvatar}
              alt=""
              className="h-5 w-5 shrink-0 rounded-full object-cover"
            />
          )}
          <span className="truncate font-semibold text-text-secondary">
            {hostName}
          </span>
          {room.discordGuildId && <span className="shrink-0">· Discord</span>}
        </p>

        {/* 참가자 얼굴 · 친구 수 — 목록에 참가자 사진이 있을 때만 */}
        {faces.length > 0 && (
          <div className="flex items-center">
            <div className="flex">
              {faces.map((p, i) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  key={p.userId ?? i}
                  src={
                    p.user?.avatar || "/images/placeholders/non-avatar-64.png"
                  }
                  alt={p.user?.username ?? ""}
                  className={cn(
                    "h-6 w-6 rounded-full border-2 border-bg-secondary object-cover",
                    i > 0 && "-ml-1.5",
                  )}
                />
              ))}
            </div>
            {currentPlayers > faces.length && (
              <span className="ml-1.5 text-[11px] font-bold tabular-nums text-text-muted">
                +{currentPlayers - faces.length}
              </span>
            )}
            {friendsInRoom > 0 && (
              <span className="ml-2.5 inline-flex items-center gap-1 whitespace-nowrap text-xs text-text-secondary">
                <span className="h-1.5 w-1.5 rounded-full bg-accent-success" />
                친구 {friendsInRoom}명
              </span>
            )}
          </div>
        )}

        <div className="mt-auto flex items-center gap-3 text-xs text-text-muted">
          {mine ? (
            <span className="whitespace-nowrap font-bold text-accent-primary">
              참가 중 · {status}
            </span>
          ) : live ? (
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-text-secondary">
              <span className="h-1.5 w-1.5 rounded-full bg-accent-danger" />
              {PLATFORM[live.platform ?? ""] ?? ""} 방송 중
            </span>
          ) : (
            <span className="whitespace-nowrap">
              {status}
              {room.streamerMode ? " · 스트리머 모드" : ""}
            </span>
          )}
          {canEnter && (
            <span
              className={cn(
                "ml-auto whitespace-nowrap rounded-md px-3.5 py-1.5 text-xs font-extrabold",
                room.isPrivate && !mine
                  ? "bg-bg-elevated text-text-primary"
                  : "bg-accent-primary text-white",
              )}
            >
              {mine
                ? "돌아가기"
                : enterAs === "watch" && isFull
                  ? "관전하기"
                  : "들어가기"}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
