"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Lock, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { getRoomEntry } from "@/components/domain/room-entry";
import { useFriendIds } from "@/components/desktop-shell/DesktopRoomCard";
import { HomeSection } from "./HomeSection";
import { lobbyHref, type HomeRoom } from "./home-data";
import { roomStatusLabel } from "./room-progress";
import {
  enterLabel,
  MODE_TINT,
  PLATFORM_LABEL,
  roomModeShort,
} from "./room-look";

const AVATAR_FALLBACK = "/images/placeholders/non-avatar-256.png";
/** 홈에 보여 주는 방 수(두 칸씩 세 줄) — 나머지는 「전체」에서 */
const ROOMS_SHOWN = 6;
/** 한 칸에 얼굴을 몇 명까지 — 넘으면 「+N」 */
const FACES_SHOWN = 4;
/** 방이 이 수 이하면 방 칸 자리에 「새 내전 열기」 칸을 같이 놓는다 — 평소(방 0~1개)에 홈이 비지 않게 */
const FEW_ROOMS = 2;

/** 방이 열린 지 얼마나 됐는지 — 며칠 묵은 방인지 숨기지 않는다 */
function openedAgo(iso?: string | null) {
  if (!iso) return null;
  const min = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000);
  if (!Number.isFinite(min) || min < 0) return null;
  if (min < 1) return "방금 열림";
  if (min < 60) return `${min}분 전 열림`;
  if (min < 60 * 24) return `${Math.floor(min / 60)}시간 전 열림`;
  return `${Math.floor(min / (60 * 24))}일 전 열림`;
}

/**
 * 앱 홈 「열린 내전」(2026-12-16 다시 짬) — 방을 한 줄에 두 칸씩, 누가 들어와 있는지 얼굴까지.
 * 큰 칸 하나에 방 하나를 포스터처럼 띄우던 것(HomeHero)은 평소 방이 0~1개라 화면 절반이 비어 보였다.
 * 방이 적거나 홀수 개면 방 칸과 같은 자리에 점선 「새 내전 열기」 칸을 놓는다(누르면 방 만들기 창).
 */
export function RoomBoard({
  rooms,
  loaded,
  currentUserId,
}: {
  rooms: HomeRoom[];
  /** 방 목록을 한 번이라도 받았는지 — 받기 전에는 「없어요」를 띄우지 않는다 */
  loaded: boolean;
  currentUserId?: string;
}) {
  const shown = rooms.slice(0, ROOMS_SHOWN);
  // 방이 적거나, 두 칸씩 놓고 옆 칸이 남으면 그 자리에 「새 내전 열기」 칸 — 아니면 제목 줄에 단추
  const slot = rooms.length <= FEW_ROOMS || shown.length % 2 === 1;

  return (
    <HomeSection
      data-home-rooms=""
      title="열린 내전"
      count={rooms.length > 0 ? `${rooms.length}개` : undefined}
      moreHref="/lol/tournaments"
      actions={
        slot ? undefined : (
          <Link
            href={NEW_ROOM_HREF}
            className="whitespace-nowrap rounded-md bg-bg-tertiary px-3 py-1.5 text-xs font-extrabold text-text-primary transition-colors hover:bg-bg-elevated"
          >
            방 만들기
          </Link>
        )
      }
    >
      {loaded || rooms.length > 0 ? (
        <ul className="grid grid-cols-2 gap-1.5">
          {shown.map((room) => (
            <li key={room.id} className="min-w-0">
              <RoomCard room={room} currentUserId={currentUserId} />
            </li>
          ))}
          {slot && (
            // 방이 홀수면 남는 옆 칸을, 짝수(0·2개)면 한 줄을 통째로 쓴다
            <li
              className={cn("min-w-0", shown.length % 2 === 0 && "col-span-2")}
            >
              <NewRoomSlot empty={rooms.length === 0} />
            </li>
          )}
        </ul>
      ) : (
        <p className="rounded-lg bg-bg-tertiary px-4 py-3.5 text-[13px] text-text-muted">
          내전 불러오는 중…
        </p>
      )}
    </HomeSection>
  );
}

/** 방 만들기 창을 바로 여는 주소(내전 목록의 ?create) */
const NEW_ROOM_HREF = "/lol/tournaments?create=1";

/**
 * 「새 내전 열기」 칸 — 방 칸과 같은 자리·같은 높이의 빈 방. 점선 테두리에 더하기.
 * 누르면 방 만들기 창이 열린다(팀 구성 방식은 그 창에서 고른다 — 칸 안에 방식 단추를 넣었다가 뺐다).
 */
function NewRoomSlot({ empty }: { empty: boolean }) {
  return (
    <Link
      href={NEW_ROOM_HREF}
      data-home-new-room
      className="group grid h-[72px] grid-cols-[68px_minmax(0,1fr)_auto] items-center overflow-hidden rounded-lg border border-dashed border-white/[0.14] transition-colors hover:border-white/30 hover:bg-white/[0.03]"
    >
      <span className="grid h-full place-items-center text-text-muted transition-colors group-hover:text-text-primary">
        <Plus className="h-5 w-5" aria-hidden />
      </span>
      <span className="min-w-0 pr-3">
        <span className="block truncate text-[14.5px] font-extrabold leading-tight text-text-primary">
          {empty ? "지금 열린 내전이 없어요" : "새 내전 열기"}
        </span>
        <span className="mt-1.5 block truncate text-[12px] text-text-muted">
          {empty
            ? "방을 열고 친구를 불러 보세요. 10명부터 40명까지 열 수 있어요."
            : "10명부터 40명까지 열 수 있어요"}
        </span>
      </span>
      <span className="pr-2.5">
        <span className="block whitespace-nowrap rounded-md bg-white/10 px-3 py-2 text-[12.5px] font-extrabold text-text-primary transition-colors group-hover:bg-accent-primary group-hover:text-white">
          방 만들기
        </span>
      </span>
    </Link>
  );
}

/**
 * 방 한 칸 — 앞에 방식, 가운데 윗줄에 이름과 인원 · 아랫줄에 방장·열린 지와 들어와 있는 얼굴, 끝에 들어가기.
 * 칸 전체가 눌린다.
 */
function RoomCard({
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
  const mine = enterAs === "return";
  const live = room.hostLive as { platform?: string } | null | undefined;
  const hostName: string = room.hostName ?? room.host?.username ?? "";
  const players = (
    (room.participants ?? []) as {
      userId?: string;
      role?: string;
      user?: { username?: string; avatar?: string | null };
    }[]
  ).filter((p) => p.role !== "SPECTATOR");
  const friendsInRoom = players.filter(
    (p) => p.userId && p.userId !== currentUserId && friendIds.has(p.userId),
  ).length;
  // 아랫줄 — 좁은 칸이라 눈에 띄어야 할 것부터: 친구, 방송, 방장, 진행 단계(대기가 아니면) 또는 열린 지, 디스코드
  const meta = [
    friendsInRoom > 0 && `친구 ${friendsInRoom}명`,
    live && `${PLATFORM_LABEL[live.platform ?? ""] ?? ""} 방송 중`.trim(),
    hostName && `방장 ${hostName}`,
    room.status && room.status !== "WAITING"
      ? roomStatusLabel(room.status)
      : openedAgo(room.createdAt),
    room.discordGuildId && "디스코드 음성",
  ].filter(Boolean) as string[];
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
        "group grid h-[72px] grid-cols-[68px_minmax(0,1fr)_auto] items-center overflow-hidden rounded-lg transition-colors",
        // 내가 참가 중인 방은 금빛 바탕으로 — 맨 앞에 온다
        mine ? "bg-amber-400/[0.12]" : "bg-bg-tertiary",
        canEnter
          ? mine
            ? "cursor-pointer hover:bg-amber-400/[0.18]"
            : "cursor-pointer hover:bg-bg-elevated"
          : "opacity-70",
      )}
    >
      <div
        className={cn(
          "flex h-full flex-col items-center justify-center px-1 text-center",
          MODE_TINT[room.teamMode] ?? MODE_TINT.MANUAL_TEAM,
        )}
      >
        <span className="max-w-full truncate text-[11.5px] font-extrabold text-text-primary">
          {roomModeShort(room.teamMode)}
        </span>
        <span className="text-[10.5px] font-semibold tabular-nums text-text-secondary">
          {room.maxParticipants}인
        </span>
      </div>

      <div className="min-w-0 pl-3 pr-2.5">
        <div className="flex items-center gap-2">
          <p
            title={room.name}
            className="flex min-w-0 flex-1 items-center gap-1.5 text-[14.5px] font-extrabold leading-tight text-text-primary"
          >
            {mine && (
              <span className="whitespace-nowrap rounded bg-amber-400 px-1.5 py-0.5 text-[10px] font-black text-black">
                참가 중
              </span>
            )}
            {room.isPrivate && (
              <Lock
                className="h-3 w-3 flex-none text-text-muted"
                aria-label="비공개"
              />
            )}
            <span className="truncate">{room.name}</span>
          </p>
          <span className="whitespace-nowrap text-[12px] tabular-nums text-text-muted">
            <b className="text-[15px] font-black text-text-primary">
              {currentPlayers}
            </b>{" "}
            / {room.maxParticipants}명
          </span>
        </div>
        <div className="mt-1.5 flex items-center gap-2">
          <p className="min-w-0 flex-1 truncate text-[12px] text-text-muted">
            {meta.join(", ")}
          </p>
          {players.length > 0 && (
            <div className="flex flex-none items-center" aria-hidden>
              {players.slice(0, FACES_SHOWN).map((p, i) => (
                <span
                  key={p.userId ?? i}
                  title={p.user?.username}
                  className={cn(
                    "relative h-5 w-5 overflow-hidden rounded-full bg-bg-elevated ring-2 ring-bg-tertiary",
                    i > 0 && "-ml-1.5",
                  )}
                >
                  <Image
                    src={p.user?.avatar || AVATAR_FALLBACK}
                    alt=""
                    fill
                    sizes="20px"
                  />
                </span>
              ))}
              {players.length > FACES_SHOWN && (
                <span className="ml-1 text-[11px] font-bold tabular-nums text-text-muted">
                  +{players.length - FACES_SHOWN}
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {label ? (
        <div className="pr-2.5">
          <span
            className={cn(
              "block whitespace-nowrap rounded-md px-3 py-2 text-[12.5px] font-extrabold transition-colors",
              mine
                ? "bg-amber-400 text-black"
                : enterAs === "join"
                  ? "bg-accent-primary text-white group-hover:brightness-110"
                  : "bg-white/10 text-text-primary group-hover:bg-white/20",
            )}
          >
            {label}
          </span>
        </div>
      ) : (
        <span className="pr-3 text-xs font-bold text-text-muted">
          {roomStatusLabel(room.status)}
        </span>
      )}
    </div>
  );
}
