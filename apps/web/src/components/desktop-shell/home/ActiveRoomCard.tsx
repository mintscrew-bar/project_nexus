"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { GAMES } from "@nexus/types";
import { cn } from "@/lib/utils";
import { desktopApi } from "@/lib/api-client";
import { useAuthStore } from "@/stores/auth-store";
import {
  ROOM_STEP_COUNT,
  roomStatusLabel,
  roomStepIndex,
} from "./room-progress";

/** 참가 중인 방 — 누르면 로비로 돌아간다. 참가 중인 방이 없으면 그리지 않는다 */
export function ActiveRoomCard() {
  // 로그아웃이면 묻지 않는다(30초마다 401 이 나지 않게)
  const loggedIn = useAuthStore((s) => s.isAuthenticated);
  const { data } = useQuery({
    queryKey: ["desktop", "home"],
    queryFn: desktopApi.home,
    enabled: loggedIn,
    refetchInterval: 30_000,
  });
  const room = data?.activeRoom;
  if (!room) return null;
  const step = roomStepIndex(room.status);

  return (
    <Link
      href={`/${GAMES[room.gameTitle].slug}/tournaments/${room.id}/lobby`}
      className="group flex items-center gap-5 rounded-2xl bg-gradient-to-r from-accent-primary/25 via-accent-primary/5 to-transparent bg-bg-tertiary p-5 transition-colors hover:bg-bg-elevated"
    >
      <div className="min-w-0 flex-1">
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-accent-success/15 px-2.5 py-0.5 text-[11px] font-extrabold text-accent-success">
          ● 참가 중인 방
        </span>
        <p className="mt-1.5 truncate text-lg font-black text-text-primary">
          {room.name}
        </p>
        <p className="whitespace-nowrap text-[13px] text-text-muted">
          {roomStatusLabel(room.status)} · {room.currentPlayers}/
          {room.maxParticipants}명
          {room.hostName ? ` · 방장 ${room.hostName}` : ""}
        </p>
        <div className="mt-3 flex gap-1.5">
          {Array.from({ length: ROOM_STEP_COUNT }, (_, i) => (
            <span
              key={i}
              className={cn(
                "h-1.5 flex-1 rounded-full",
                i < step ? "bg-accent-primary" : "bg-bg-elevated",
              )}
            />
          ))}
        </div>
      </div>
      <span className="whitespace-nowrap rounded-xl bg-accent-primary px-4 py-2.5 text-[13px] font-extrabold text-white">
        방으로 돌아가기
      </span>
    </Link>
  );
}
