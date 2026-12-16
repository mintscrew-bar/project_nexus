"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Lock } from "lucide-react";
import { cn } from "@/lib/utils";
import { getRoomEntry } from "@/components/domain/room-entry";
import { useFriendIds } from "@/components/desktop-shell/DesktopRoomCard";
import { HomeSection } from "./HomeSection";
import { lobbyHref, type HomeRoom } from "./home-data";
import {
  enterLabel,
  MODE_TINT,
  PLATFORM_LABEL,
  roomModeShort,
} from "./room-look";

/**
 * 앱 홈 「다른 내전」(시안 A 스크롤, 2026-12-16) — 큰 칸에 올라가지 않은 방을 한 줄 네 칸으로.
 * 칸 전체를 누르면 들어간다(들어갈 수 없는 방은 눌리지 않는다 — room-entry 규칙 그대로).
 * 오른쪽 글자 칩은 눌렀을 때 무슨 일이 일어나는지 알려 주는 표시일 뿐 따로 눌리는 버튼이 아니다.
 */
export function OtherRooms({
  rooms,
  currentUserId,
}: {
  rooms: HomeRoom[];
  currentUserId?: string;
}) {
  return (
    <HomeSection
      data-home-rooms=""
      title="다른 내전"
      moreHref="/lol/tournaments"
      actions={
        <Link
          href="/lol/tournaments"
          className="rounded-md bg-bg-tertiary px-3 py-1.5 text-xs font-bold text-text-primary transition-colors hover:bg-bg-elevated"
        >
          방 만들기
        </Link>
      }
    >
      {rooms.length === 0 ? (
        <p className="rounded-lg bg-bg-tertiary px-4 py-5 text-[13px] text-text-muted">
          다른 모집 방이 없어요. 방을 열어 친구를 불러 보세요.
        </p>
      ) : (
        <div className="grid grid-cols-4 gap-3">
          {rooms.map((room) => (
            <RoomChip key={room.id} room={room} currentUserId={currentUserId} />
          ))}
        </div>
      )}
    </HomeSection>
  );
}

function RoomChip({
  room,
  currentUserId,
}: {
  room: HomeRoom;
  currentUserId?: string;
}) {
  const router = useRouter();
  const friendIds = useFriendIds();
  const { currentPlayers, enterAs, canEnter } = getRoomEntry(
    room,
    currentUserId,
  );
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
  const left = room.maxParticipants - currentPlayers;
  // 둘째 줄 — 친구가 있으면 그것부터, 방송 중이면 방송, 아니면 남은 자리
  const sub = [
    hostName,
    friendsInRoom > 0
      ? `친구 ${friendsInRoom}명`
      : live
        ? `${PLATFORM_LABEL[live.platform ?? ""] ?? ""} 방송 중`
        : left > 0
          ? `${left}자리 남음`
          : "자리 없음",
  ]
    .filter(Boolean)
    .join(", ");
  const enter = () => router.push(lobbyHref(room));
  const label = enterLabel(enterAs);

  return (
    <div
      data-home-room
      role={canEnter ? "link" : undefined}
      tabIndex={canEnter ? 0 : undefined}
      onClick={canEnter ? enter : undefined}
      onKeyDown={(e) => {
        if (canEnter && (e.key === "Enter" || e.key === " ")) enter();
      }}
      className={cn(
        "group grid h-[76px] grid-cols-[74px_minmax(0,1fr)_auto] overflow-hidden rounded-lg bg-bg-tertiary transition-colors",
        canEnter ? "cursor-pointer hover:bg-bg-elevated" : "opacity-70",
      )}
    >
      <div
        className={cn(
          "flex flex-col items-center justify-center gap-px px-1 text-center",
          MODE_TINT[room.teamMode] ?? MODE_TINT.MANUAL_TEAM,
        )}
      >
        <span className="max-w-full truncate text-[10.5px] font-extrabold text-text-secondary">
          {roomModeShort(room.teamMode)}
        </span>
        <b className="text-[22px] font-black leading-none tabular-nums text-text-primary">
          {currentPlayers}
        </b>
        <span className="text-[10.5px] font-semibold tabular-nums text-text-muted">
          / {room.maxParticipants}명
        </span>
      </div>
      <div className="flex min-w-0 flex-col justify-center gap-0.5 px-3">
        {/* 긴 방 이름은 자르지 않고 두 줄까지 — 네 칸 폭에서 「토요 40인 대규모 …」처럼 끝이 잘렸다 */}
        <p className="line-clamp-2 break-keep text-[14px] font-extrabold leading-[1.22] text-text-primary">
          {room.isPrivate && (
            <Lock
              className="mr-1 inline h-3 w-3 -translate-y-px text-text-muted"
              aria-label="비공개"
            />
          )}
          {room.name}
        </p>
        <p className="truncate text-[11.5px] text-text-muted">{sub}</p>
      </div>
      {label && (
        <div className="flex items-center pr-3">
          <span className="whitespace-nowrap rounded-md bg-white/10 px-3 py-1.5 text-xs font-extrabold text-text-primary transition-colors group-hover:bg-accent-primary group-hover:text-white">
            {label === "참가하기"
              ? "참가"
              : label === "관전하기"
                ? "관전"
                : label}
          </span>
        </div>
      )}
    </div>
  );
}
